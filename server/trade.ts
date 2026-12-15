import { EOD, fixed, gross, NOW, TODAY } from '../shared.ts'
import {
  amount,
  check,
  compare,
  day,
  entry,
  found,
  invalidate,
  live,
  member,
  money,
  notes,
  requireRole,
  sale,
  saleQuery,
  scope,
  summary,
  time,
  currentPrice,
  type Context,
  Problem,
} from './domain.ts'
import type { Row } from './db.ts'
export function trade(c: Context) {
  const { db, user: u, method: m, path, body: b, query: q, audit, version } = c
  const [, kind, id] = path.split('/')
  const read = (key: string, type: string) =>
    found(db.one('SELECT * FROM entries WHERE id=? AND kind=?', key || '', type))
  const list = (key: string) => read(key, 'listings'),
    request = (key: string) => read(key, 'requests')
  if (['listings', 'requests'].includes(kind)) {
    const supply = kind === 'listings',
      helper = supply && u.role === 'gp'
    if (m === 'GET') {
      requireRole(u, ...(supply ? ['buyer', 'farmer'] : ['buyer']))
      const rows = db
        .all('SELECT * FROM entries WHERE kind=? ORDER BY rowid DESC', kind)
        .filter(
          (r) =>
            u.gps.includes(r.village) &&
            (supply && u.role === 'buyer' ? live(r) : r.owner === u.id) &&
            (!q.village || r.village === q.village) &&
            (!q.product || r.product === q.product) &&
            (!q.day || r.day === q.day),
        )
      return id ? entry(found(rows.find((r) => r.id === id))) : rows.map(entry)
    }
    if (m === 'POST' && !id) {
      requireRole(u, ...(supply ? ['farmer', 'gp'] : ['buyer']))
      const { village, product } = b
      scope(village, product)
      check(product, 'INVALID_PRODUCT')
      member(u, village)
      const date = day(b.day),
        expires = time(b.expiresAt ?? date + EOD.slice(10))
      check(date >= TODAY && expires > NOW, 'INVALID_TIME', 'expiresAt')
      const qty = amount(b),
        rate = b.rateInrPerQ ? money(b.rateInrPerQ) : null
      let owner = u.id
      if (helper) {
        const proof = db.one(
          'SELECT * FROM consents WHERE id=? AND actor=? AND village=? AND used=0 AND expires>?',
          b.consentId || '',
          u.id,
          village,
          Date.now(),
        )
        check(
          proof &&
            db.one(
              "SELECT 1 FROM grants WHERE user=? AND role='farmer' AND active=1 AND village=?",
              proof.owner,
              village,
            ),
          'CONSENT_REQUIRED',
          undefined,
          403,
        )
        owner = proof.owner
        db.run('UPDATE consents SET used=1 WHERE id=?', proof.id)
      }
      const key = db.next('entries', supply ? 'L' : 'R')
      db.run(
        'INSERT INTO entries(id,kind,owner,actor,village,product,day,total,remaining,unit,rate,notes,expiresAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        key,
        kind,
        owner,
        u.id,
        village,
        product,
        date,
        qty,
        qty,
        b.unit,
        rate,
        supply ? notes(b.notes ?? '') : '',
        expires,
      )
      audit(helper ? 'assisted_publish' : 'publish', key, village)
      return entry(read(key, kind))
    }
    if (m === 'PATCH' && id) {
      requireRole(u, supply ? 'farmer' : 'buyer')
      const r = read(id, kind)
      found(r.owner === u.id && u.gps.includes(r.village) ? r : undefined)
      version(r)
      check(live(r), 'CLOSED', undefined, 409)
      if (b.state === 'withdrawn') {
        const reason = notes(b.reason, true)
        db.run("UPDATE entries SET state='withdrawn',version=version+1 WHERE id=?", id)
        audit('withdraw', id, r.village, reason)
      } else {
        const total = b.quantity === undefined ? r.total : amount(b),
          remaining = total - r.total + r.remaining
        check(remaining > 0, 'INSUFFICIENT_QUANTITY', 'quantity', 409)
        const expires = time(b.expiresAt ?? r.expiresAt)
        check(expires > NOW, 'INVALID_TIME')
        const rate = b.rateInrPerQ === undefined ? r.rate : b.rateInrPerQ ? money(b.rateInrPerQ) : null
        db.run(
          'UPDATE entries SET total=?,remaining=?,unit=?,rate=?,notes=?,expiresAt=?,version=version+1 WHERE id=?',
          total,
          remaining,
          b.quantity === undefined ? r.unit : b.unit,
          rate,
          notes(b.notes ?? r.notes),
          expires,
          id,
        )
        audit('edit', id, r.village)
      }
      invalidate(db)
      return entry(read(id, kind))
    }
  }
  const offer = (key: string) => found(db.one('SELECT * FROM offers WHERE id=?', key || ''))
  const view = (r: Row) => {
    const l = list(r.listingId)
    return {
      id: r.id,
      listingId: r.listingId,
      requestId: r.requestId,
      village: l.village,
      product: l.product,
      day: l.day,
      quantityKg: fixed(r.qty),
      rateInrPerQ: fixed(r.rate),
      pickup: r.pickup,
      expiresAt: r.expiresAt,
      state: r.state,
      version: r.version,
    }
  }
  if (kind === 'offers') {
    requireRole(u, 'farmer', 'buyer')
    if (m === 'GET')
      return db
        .all(
          'SELECT o.* FROM offers o JOIN entries l ON l.id=o.listingId WHERE l.owner=? OR o.buyer=? ORDER BY o.rowid DESC',
          u.id,
          u.id,
        )
        .map(view)
        .filter(
          (r) =>
            u.gps.includes(r.village) &&
            (!q.state || q.state === r.state) &&
            (!q.listingId || r.listingId === q.listingId),
        )
    if (m === 'PATCH' && id) {
      const o = offer(id),
        l = list(o.listingId)
      found((o.buyer === u.id || l.owner === u.id) && u.gps.includes(l.village) ? o : undefined)
      version(o)
      check(o.state === 'quoted', 'CLOSED', undefined, 409)
      const next = u.role === 'buyer' ? 'withdrawn' : 'declined'
      check(b.state === next, 'INVALID_STATE')
      db.run('UPDATE offers SET state=?,version=version+1 WHERE id=?', next, id)
      audit(next, id, l.village)
      return view(offer(id))
    }
    if (m === 'POST' && !id) {
      requireRole(u, 'buyer')
      const l = list(b.listingId),
        r = request(b.requestId)
      found(r.owner === u.id && u.gps.includes(l.village) ? r : undefined)
      check(l.village === r.village && l.product === r.product && l.day === r.day, 'MISMATCH')
      const qty = amount(b),
        rate = money(b.rateInrPerQ),
        expires = time(b.expiresAt)
      check(
        live(l) && live(r) && qty <= l.remaining && qty <= r.remaining,
        'INSUFFICIENT_QUANTITY',
        'quantity',
        409,
      )
      check(['farm_pickup', 'market_delivery'].includes(b.pickup), 'INVALID_PICKUP')
      check(
        expires > NOW && expires <= l.expiresAt && expires <= r.expiresAt,
        'INVALID_TIME',
        'expiresAt',
      )
      const previous = db.one(
        "SELECT id FROM offers WHERE buyer=? AND listingId=? AND state='quoted'",
        u.id,
        l.id,
      )
      if (previous)
        db.run("UPDATE offers SET state='superseded',version=version+1 WHERE id=?", previous.id)
      const key = db.next('offers', 'O')
      db.run(
        'INSERT INTO offers(id,listingId,requestId,buyer,qty,rate,pickup,expiresAt,replaces) VALUES(?,?,?,?,?,?,?,?,?)',
        key,
        l.id,
        r.id,
        u.id,
        qty,
        rate,
        b.pickup,
        expires,
        previous?.id ?? null,
      )
      audit('quote', key, l.village)
      return view(offer(key))
    }
  }
  if (path === '/sales' || path === '/compare') {
    requireRole(u, 'farmer')
    if (m === 'GET' && kind === 'sales')
      return db
        .all(saleQuery + ' WHERE s.farmer=? ORDER BY s.rowid DESC', u.id)
        .filter((r) => u.gps.includes(r.village))
        .map(sale)
    if (m === 'POST') {
      const o = offer(b.offerId),
        l = list(o.listingId),
        r = request(o.requestId)
      found(l.owner === u.id && u.gps.includes(l.village) ? l : undefined)
      check(o.state === 'quoted' && o.expiresAt > NOW && live(l) && live(r), 'CLOSED', undefined, 409)
      if (kind === 'compare') return compare(db, l, o, b.costs ?? {})
      const qty = amount(b),
        rate = money(b.rateInrPerQ),
        sold = time(b.soldAt ?? NOW)
      check(sold <= NOW && sold.startsWith(TODAY) && l.day === TODAY, 'INVALID_TIME')
      check(qty <= Math.min(l.remaining, r.remaining, o.qty), 'INSUFFICIENT_QUANTITY', 'quantity', 409)
      const key = db.next('sales', 'S')
      const benchmark = (market: string) => currentPrice(db, market, l.product, TODAY)?.modal ?? null
      db.run(
        'INSERT INTO sales VALUES(?,?,?,?,?,?,?,?,?)',
        key,
        o.id,
        u.id,
        qty,
        rate,
        gross(qty, rate),
        sold,
        benchmark('BAR'),
        benchmark('PUN'),
      )
      db.run(
        "UPDATE entries SET remaining=remaining-?,state=CASE WHEN remaining=? THEN 'sold' ELSE 'open' END,version=version+1 WHERE id IN (?,?)",
        qty,
        qty,
        l.id,
        r.id,
      )
      db.run("UPDATE offers SET state='sold',version=version+1 WHERE id=?", o.id)
      invalidate(db)
      audit('sale', key, l.village)
      db.run("INSERT INTO outbox(event,entity,at) VALUES('sale',?,?)", key, NOW)
      return {
        ...sale(db.one(saleQuery + ' WHERE s.id=?', key)!),
        listingOpenKg: fixed(l.remaining - qty),
        requestOpenKg: fixed(r.remaining - qty),
        summary: summary(db, l.village, l.product, l.day),
      }
    }
  }
  throw new Problem(404, 'NOT_FOUND')
}
