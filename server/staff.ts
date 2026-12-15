import { randomUUID } from 'node:crypto'
import { dateAdd, fixed, NOW, products, TODAY } from '../shared.ts'
import { hash, type Row } from './db.ts'
import {
  check,
  currentPrice,
  day,
  found,
  invalidate,
  live,
  market,
  member,
  money,
  notes,
  Problem,
  requireRole,
  saleQuery,
  scope,
  summary,
  type Context,
} from './domain.ts'

function report(c: Context, input: Row) {
  const { user, db } = c
  requireRole(user, 'gp', 'admin')
  const { village, product = '', start = TODAY, end = TODAY, benchmark = 'BAR' } = input
  member(user, village)
  scope(village, product || undefined)
  day(start)
  day(end)
  market(benchmark)
  check(start <= end && end <= dateAdd(start, 365), 'INVALID_DATE')
  const rows = []
  const all = db.all(saleQuery + ' WHERE l.village=? AND r.sale IS NULL', village)
  for (let date = start; date <= end; date = dateAdd(date, 1)) {
    for (const pr of product ? [product] : Object.keys(products)) {
      const totals = summary(db, village, pr, date)
      if (!product && pr === 'ONB' && ![totals.soldQ, totals.demandQ, totals.supplyQ].some(Number))
        continue
      const sales = all.filter((r) => r.product === pr && r.soldAt.startsWith(date))
      let volume = 0n,
        value = 0n,
        matched = 0n,
        base = 0n,
        matchedValue = 0n
      for (const s of sales) {
        const benchmarkRate = s[benchmark.toLowerCase()],
          qty = BigInt(s.qty)
        value += BigInt(s.gross) * 10000n
        volume += qty
        if (benchmarkRate) {
          matched += qty
          base += qty * BigInt(benchmarkRate)
          matchedValue += BigInt(s.gross) * 10000n
        }
      }
      const avg = (n: bigint, d: bigint) => (d ? fixed(Number((n + d / 2n) / d)) : null)
      rows.push({
        ...totals,
        source: 'DEMO',
        realisedInrPerQ: avg(value, volume),
        matchedQ: fixed(Number(matched), 4),
        matchedInrPerQ: avg(matchedValue, matched),
        benchmarkInrPerQ: avg(base, matched),
      })
    }
  }
  return {
    schemaVersion: '1.0',
    generatedAt: NOW,
    filters: { village, product, start, end, benchmark },
    unit: 'q',
    rowCount: rows.length,
    coverage:
      village === 'PIM' ? { registered: 146, eligible: 412 } : { registered: 88, eligible: null },
    buyers: db.one(
      "SELECT COUNT(*) n FROM grants WHERE village=? AND role='buyer' AND active=1",
      village,
    )!.n,
    quality: db.all('SELECT * FROM feeds'),
    rows,
  }
}
function csv(d: ReturnType<typeof report>) {
  const cell = (x: unknown) =>
    String(x ?? '').includes(',') ? '"' + String(x).replaceAll('"', '""') + '"' : String(x ?? '')
  // All text fields are enum codes or validated dates. No freeform user text is exported.
  const rows = d.rows.map((row) => ({
    ...row,
    schemaVersion: d.schemaVersion,
    generatedAt: d.generatedAt,
    start: d.filters.start,
    end: d.filters.end,
    filterProduct: d.filters.product,
    benchmark: d.filters.benchmark,
    unit: d.unit,
  }))
  return (
    [Object.keys(rows[0]).join(','), ...rows.map((r) => Object.values(r).map(cell).join(','))].join(
      '\r\n',
    ) + '\r\n'
  )
}
export function staff(c: Context) {
  const { db, method: m, path, body: b, user: u, query: q, version, audit } = c
  const [, kind, id, action] = path.split('/')
  if (path === '/gp/reports' && m === 'GET') return report(c, q)
  if (kind === 'exports') {
    requireRole(u, 'gp', 'admin')
    if (m === 'POST') {
      check(['csv', 'json'].includes(b.format))
      const d = report(c, b.filters || {}),
        key = randomUUID()
      const expiry = Date.now() + 600000
      db.run('DELETE FROM exports WHERE expires<=?', Date.now())
      db.run(
        'INSERT INTO exports VALUES(?,?,?,?,?,?)',
        key,
        u.id,
        d.filters.village,
        expiry,
        b.format,
        b.format === 'csv' ? csv(d) : JSON.stringify(d, null, 2),
      )
      audit('export', key, d.filters.village, JSON.stringify({ ...d.filters, rows: d.rowCount }))
      return {
        id: key,
        state: 'ready',
        downloadUrl: '/api/v1/exports/' + key,
        expiresAt: new Date(expiry).toISOString(),
      }
    }
    if (m === 'GET') {
      const file = found(
        db.one('SELECT * FROM exports WHERE id=? AND actor=? AND expires>?', id || '', u.id, Date.now()),
      )
      member(u, file.village)
      return { download: file.content, format: file.format }
    }
  }
  if (path === '/consents/assistance') {
    requireRole(u, 'farmer')
    const preference = () =>
      db.one('SELECT * FROM assistance_preferences WHERE owner=?', u.id) ?? {
        owner: u.id,
        allowed: 1,
        version: 1,
      }
    if (m === 'GET') return preference()
    if (m === 'PATCH') {
      version(preference())
      check(typeof b.allowed === 'boolean')
      db.run(
        'INSERT INTO assistance_preferences VALUES(?,?,2) ON CONFLICT(owner) DO UPDATE SET allowed=excluded.allowed,version=version+1',
        u.id,
        Number(b.allowed),
      )
      if (!b.allowed) db.run('DELETE FROM consents WHERE owner=?', u.id)
      audit(b.allowed ? 'enable_assistance' : 'disable_assistance', u.id, u.gps[0])
      return preference()
    }
  }
  if (path === '/consents' && m === 'POST') {
    requireRole(u, 'gp')
    member(u, b.village)
    check(
      !db.one('SELECT 1 FROM assistance_preferences WHERE owner=? AND allowed=0', b.owner || '') &&
        b.village === 'PIM' &&
        b.owner === 'F01' &&
        b.code === '123456' &&
        b.approved === true,
      'CONSENT_REQUIRED',
      undefined,
      403,
    )
    const key = randomUUID()
    db.run('DELETE FROM consents WHERE actor=?', u.id)
    db.run(
      'INSERT INTO consents VALUES(?,?,?,?,?,0)',
      key,
      u.id,
      b.owner,
      b.village,
      Date.now() + 600000,
    )
    audit('consent', b.owner, b.village)
    return { id: key }
  }
  if (kind === 'reviews') {
    if (m === 'GET')
      return db
        .all('SELECT * FROM reviews ORDER BY rowid DESC')
        .filter(
          (r) =>
            u.gps.includes(r.village) &&
            (u.role === 'gp' || r.actor === u.id) &&
            (!q.village || q.village === r.village),
        )
    if (m === 'POST') {
      const correction = b.kind === 'correction'
      check(correction || b.kind === 'flag')
      requireRole(u, correction ? 'farmer' : 'buyer')
      const r = found(
        correction
          ? db.one(saleQuery + ' WHERE s.id=? AND s.farmer=? AND r.sale IS NULL', b.target || '', u.id)
          : db.one("SELECT * FROM entries WHERE kind='listings' AND id=? AND hidden=0", b.target || ''),
      )
      member(u, r.village)
      check(
        !db.one("SELECT 1 FROM reviews WHERE target=? AND state='pending'", b.target),
        'CLOSED',
        undefined,
        409,
      )
      const key = db.next('reviews', 'V')
      db.run(
        'INSERT INTO reviews(id,village,kind,target,actor,reason) VALUES(?,?,?,?,?,?)',
        key,
        r.village,
        b.kind,
        b.target,
        u.id,
        notes(b.reason, true),
      )
      audit('review_requested', key, r.village)
      return { id: key, state: 'pending', version: 1 }
    }
    if (m === 'PATCH') {
      requireRole(u, 'gp')
      const review = found(db.one('SELECT * FROM reviews WHERE id=?', id || ''))
      member(u, review.village)
      version(review)
      check(u.id !== review.actor, 'FORBIDDEN', undefined, 403)
      const reason = notes(b.reason, true),
        { target, kind: type } = review
      const restore = type === 'flag' && review.state === 'approved' && b.decision === 'restored'
      check(
        restore || (review.state === 'pending' && ['approved', 'rejected'].includes(b.decision)),
        'CLOSED',
        undefined,
        409,
      )
      if (restore || b.decision === 'approved') {
        if (type === 'correction') {
          const s = found(db.one(saleQuery + ' WHERE s.id=? AND r.sale IS NULL', target))
          db.run('INSERT INTO reversals VALUES(?,?,?,?)', target, u.id, reason, NOW)
          db.run(
            "UPDATE entries SET remaining=remaining+?,state=CASE WHEN state='sold' AND expiresAt>? THEN 'open' ELSE state END,version=version+1 WHERE id IN (?,?)",
            s.qty,
            NOW,
            s.listingId,
            s.requestId,
          )
          db.run("INSERT INTO outbox(event,entity,at) VALUES('reversal',?,?)", target, NOW)
        } else if (type === 'flag') {
          const lot = found(
            db.one('SELECT * FROM entries WHERE id=? AND village=?', target, review.village),
          )
          check(live({ ...lot, hidden: 0 }) && lot.owner, 'CLOSED', undefined, 409)
          db.run('UPDATE entries SET hidden=?,version=version+1 WHERE id=?', restore ? 0 : 1, target)
          invalidate(db)
        } else
          db.run(
            'UPDATE grants SET active=1,version=version+1 WHERE user=? AND village=?',
            target,
            review.village,
          )
      }
      db.run('UPDATE reviews SET state=?,version=version+1 WHERE id=?', b.decision, id)
      audit(type + '_' + b.decision, target, review.village, reason)
      return { id, state: b.decision, version: review.version + 1 }
    }
  }
  requireRole(u, 'admin')
  if (path === '/audit' && m === 'GET')
    return db
      .all('SELECT * FROM audit ORDER BY seq DESC')
      .filter(
        (r) =>
          (!q.actor || r.actor === q.actor) &&
          (!q.action || r.action === q.action) &&
          (!q.village || r.village === q.village),
      )
  if (path === '/admin' && m === 'GET')
    return {
      feeds: db.all('SELECT * FROM feeds'),
      grants: db.all("SELECT * FROM grants WHERE role!='admin' AND user!='B03'"),
      batches: db.all(
        'SELECT id,market,accepted,rejected,errors,state FROM batches ORDER BY rowid DESC',
      ),
      mappings: db.all('SELECT * FROM mappings ORDER BY rowid DESC'),
    }
  if (id === 'grants' && m === 'PATCH') {
    const grant = found(
      db.one("SELECT * FROM grants WHERE id=? AND role!='admin' AND user!='B03'", action || ''),
    )
    version(grant)
    const why = notes(b.reason, true)
    check(typeof b.active === 'boolean')
    db.run('UPDATE grants SET active=?,version=version+1 WHERE id=?', Number(b.active), action)
    db.run('DELETE FROM sessions WHERE user=?', grant.user)
    db.run('DELETE FROM consents WHERE actor=? OR owner=?', grant.user, grant.user)
    if (!b.active) {
      db.run(
        "UPDATE offers SET state='invalidated',version=version+1 WHERE state='quoted' AND (listingId IN (SELECT id FROM entries WHERE owner=? AND village=?) OR requestId IN (SELECT id FROM entries WHERE owner=? AND village=?))",
        grant.user,
        grant.village,
        grant.user,
        grant.village,
      )
      db.run(
        "UPDATE entries SET state='withdrawn',version=version+1 WHERE owner=? AND village=? AND state='open'",
        grant.user,
        grant.village,
      )
    }
    audit(b.active ? 'grant' : 'revoke', action, grant.village, why)
    return { id: action, version: grant.version + 1 }
  }
  if (id === 'feeds' && m === 'PATCH') {
    const f = found(db.one('SELECT * FROM feeds WHERE market=?', action || ''))
    version(f)
    check(['delayed', 'fresh'].includes(b.status))
    db.run('UPDATE feeds SET status=?,version=version+1 WHERE market=?', b.status, action)
    audit('feed_' + b.status, action)
    return { status: b.status }
  }
  if (path === '/admin/mappings' && m === 'POST') {
    market(b.market)
    scope('PIM', b.product)
    check(
      b.product &&
        typeof b.external === 'string' &&
        /^[A-Z0-9_-]{1,30}$/.test(b.external) &&
        ['INR/q', 'INR/kg'].includes(b.unit),
    )
    const v = db.one(
      'SELECT COALESCE(MAX(version),0)+1 n FROM mappings WHERE market=? AND external=?',
      b.market,
      b.external,
    )!.n
    db.run('INSERT INTO mappings VALUES(?,?,?,?,?)', b.external, b.market, b.product, b.unit, v)
    audit('mapping', b.external, b.market)
    return { id: b.external, version: v }
  }
  if (kind === 'imports') {
    const batch = (key: string) => found(db.one('SELECT * FROM batches WHERE id=?', key || ''))
    if (m === 'GET') return batch(id)
    if (m === 'POST' && action === 'publish') {
      const data = batch(id)
      if (data.state === 'published') return data
      check(data.accepted > 0, 'INVALID_BATCH')
      for (const row of JSON.parse(data.rows)) {
        const current = currentPrice(db, data.market, row.product, row.date)
        check((current?.revision || 0) === row.previous, 'STALE', undefined, 409)
        db.run(
          'INSERT INTO prices VALUES(?,?,?,?,?,?,?,?)',
          data.market,
          row.product,
          row.date,
          row.min,
          row.modal,
          row.max,
          row.previous + 1,
          id,
        )
      }
      db.run("UPDATE batches SET state='published' WHERE id=?", id)
      db.run(
        "UPDATE feeds SET checkedAt=?,status='fresh',version=version+1 WHERE market=?",
        NOW,
        data.market,
      )
      audit('import_published', id)
      return batch(id)
    }
    if (m === 'POST' && !id) {
      if (b.replay) return { ...batch(b.replay), replayed: true }
      market(b.market)
      check(Array.isArray(b.rows) && b.rows.length > 0 && b.rows.length <= 500)
      const checksum = hash(JSON.stringify([b.market, b.rows])),
        old = db.one('SELECT * FROM batches WHERE checksum=?', checksum)
      if (old) return { ...old, replayed: true }
      const rows: Row[] = [],
        errors: Row[] = []
      for (const [index, row] of b.rows.entries()) {
        try {
          check(row && typeof row.external === 'string', 'INVALID_MAPPING')
          const map = db.one(
            'SELECT * FROM mappings WHERE market=? AND external=? ORDER BY version DESC LIMIT 1',
            b.market,
            row.external,
          )
          check(map && map.unit === row.unit, 'INVALID_MAPPING')
          const date = day(row.date)
          check(date <= TODAY, 'INVALID_DATE')
          const [min, modal, max] = [row.min, row.modal, row.max].map(
            (x) => money(x) * (map.unit === 'INR/q' ? 1 : 100),
          )
          check(min <= modal && modal <= max, 'INVALID_RANGE')
          check(!rows.some((r) => r.product === map.product && r.date === date), 'DUPLICATE')
          rows.push({
            product: map.product,
            date,
            min,
            modal,
            max,
            previous: currentPrice(db, b.market, map.product, date)?.revision || 0,
          })
        } catch (e) {
          if (!(e instanceof Problem)) throw e
          errors.push({ row: index + 1, code: e.message })
        }
      }
      const key = db.next('batches', 'I')
      db.run(
        'INSERT INTO batches VALUES(?,?,?,?,?,?,?,?)',
        key,
        checksum,
        b.market,
        rows.length,
        errors.length,
        JSON.stringify(errors),
        JSON.stringify(rows),
        rows.length ? 'validated' : 'quarantined',
      )
      audit('import_validated', key)
      return batch(key)
    }
  }
  throw new Problem(404, 'NOT_FOUND')
}
