/* The API for the standalone app: same routes, rules and answers as apps/api, with the data kept on this device.
   Used only when the app is built with NEXT_PUBLIC_STANDALONE=1. Keep the rules in step with apps/api. */
const KEY = 'village-markets-data-v1', SESSION = 'village-markets-user';
const NOW = '2026-12-15T10:00', TODAY = NOW.slice(0, 10), OTP = '123456', LIMIT = 500 * 10000;
let file, db, challenges = {};

class Refused extends Error { constructor(status, code, info = {}) { super(code); Object.assign(this, { status, code, info }); } }
const no = (status, code, info) => { throw new Refused(status, code, info); };
const load = async () => {
  if (db) return;
  file = await (await fetch('/demo.json')).json();
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
  if (!db?.lots) db = structuredClone(file.db);
};
const save = () => localStorage.setItem(KEY, JSON.stringify(db));

/* ---------- helpers ---------- */
const digits = (s) => String(s ?? '').replace(/[०-९]/g, (d) => '०१२३४५६७८९'.indexOf(d)).replace(/,/g, '').trim();
const scaled = (raw, places, field) => {
  const m = /^(\d{1,9})(?:\.(\d+))?$/.exec(digits(raw));
  if (!m) no(422, 'INVALID_NUMBER', { field });
  if ((m[2] ?? '').length > places) no(422, 'TOO_MANY_DECIMALS', { field });
  return Number(m[1]) * 10 ** places + Number((m[2] ?? '').padEnd(places, '0') || 0);
};
const quantity = (raw, unit) => {
  if (unit !== 'q' && unit !== 'kg') no(422, 'VALIDATION', { field: 'unit' });
  const v = scaled(raw, unit === 'kg' ? 2 : 4, 'quantity');
  if (v <= 0) no(422, 'QUANTITY_NOT_POSITIVE');
  if (v > LIMIT) no(422, 'QUANTITY_ABOVE_LIMIT');
  return v;
};
const money = (raw, field) => { const v = scaled(raw, 2, field); if (v <= 0) no(422, 'RATE_NOT_POSITIVE', { field }); return v / 100; };
const optional = (raw, field) => (raw === null || raw === undefined || raw === '' ? null : money(raw, field));
const day = (d) => { const t = Date.parse(d + 'T12:00:00Z'); if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== d) no(422, 'VALIDATION', { field: 'day' }); if (d < TODAY) no(422, 'PAST_DAY'); return d; };
const expiry = (d, v) => {
  const at = !v ? d + 'T23:59' : /^\d{2}:\d{2}$/.test(v) ? `${d}T${v}` : String(v).slice(0, 16);
  if (Number.isNaN(Date.parse(at))) no(422, 'INVALID_EXPIRY');
  if (at <= NOW) no(422, 'EXPIRY_IN_PAST');
  return at;
};
const contact = (s) => /(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/.test(digits(s)) || /\S+@\S+\.\S+/.test(s);
const reason = (s, min = 3) => { const v = String(s ?? '').trim(); if (v.length < min) no(422, 'REASON_REQUIRED', { field: 'reason' }); return v.slice(0, 200); };
const code = (name, prefix) => prefix + String(db.next[name]++).padStart(2, '0');
const by = (list, id) => db[list].find((x) => x.id === id);
const audit = (e, a = me()) => { db.audit.unshift({ t: NOW.slice(11), a, e }); db.audit.length = Math.min(db.audit.length, 400); };
const me = () => localStorage.getItem(SESSION);
const grantsOf = (u) => db.members.filter((m) => m.u === u && m.st === 'active');
const signedIn = (...roles) => {
  const id = me(), g = id && grantsOf(id)[0];
  if (!g) no(401, 'UNAUTHENTICATED');
  if (roles.length && !roles.includes(g.role)) no(403, 'ROLE_NOT_ALLOWED');
  return { id, role: g.role, gp: g.gp === '*' ? 'PIM' : g.gp, gps: grantsOf(id).filter((m) => m.role === g.role).map((m) => m.gp) };
};
const granted = (p, gp) => { const v = gp ?? p.gp; if (!p.gps.includes(v)) no(403, 'OTHER_GP'); return v; };
const fresh = (r, ver) => { if (ver !== undefined && ver !== r.ver) no(412, 'STALE_VERSION'); };
const live = (x) => x.st === 'open' && !x.hid && x.exp > NOW;
const closeQuotes = (test) => db.quotes.forEach((q) => { if (q.st === 'quoted' && test(q)) q.st = 'invalidated'; });
const quoteState = (q) => (q.st === 'quoted' && q.exp <= NOW ? 'expired' : q.st);
/** The same key returns the first answer again; the same key with other data is refused. */
const once = (p, key, body, work) => {
  if (!key) no(400, 'IDEMPOTENCY_KEY_REQUIRED');
  const k = p.id + '|' + key, text = JSON.stringify(body), prior = db.keys[k];
  if (prior) { if (prior.text !== text) no(409, 'IDEMPOTENCY_MISMATCH'); return prior.data; }
  const data = work();
  db.keys[k] = { text, data };
  const ks = Object.keys(db.keys);
  if (ks.length > 200) delete db.keys[ks[0]];
  return data;
};

/* ---------- what each role may read ---------- */
const lotOut = (l, full) => ({ id: l.id, gp: l.gp, pr: l.pr, day: l.day, total: l.total / 100, open: l.open / 100, st: l.st, hid: l.hid, exp: l.exp, ask: l.ask, notes: l.notes, ...(full ? { own: l.own, act: l.act, why: l.why, ver: l.ver } : {}) });
const quoteOut = (q) => ({ id: q.id, lot: q.lot, req: q.req, by: q.by, rate: q.rate, kg: q.q / 100, terms: q.pickup === 'farm_pickup' ? 'farm' : 'market', exp: q.exp, st: { quoted: 'open', invalidated: 'closed' }[q.st] ?? q.st });
const saleOut = (s, lots, quotes) => { const q = quotes.get(s.o), l = lots.get(q.lot); return { id: s.id, q: s.o, lot: l.id, gp: l.gp, pr: l.pr, day: l.day, kg: s.q / 100, rate: s.rate, rev: s.rev }; };
const IDS = ['F01', 'B01', 'B02', 'O01', 'O02', 'A01'];

function state() {
  const bal = {}, rows = {}, lots = new Map(db.lots.map((l) => [l.id, l])), quotes = new Map(db.quotes.map((q) => [q.id, q]));
  const at = (x) => (bal[`${x.gp}|${x.pr}|${x.day}`] ??= { s: 0, d: 0, sold: 0 });
  const row = (x) => (rows[`${x.gp}|${x.pr}`] ??= { lots: 0, farmers: new Set(), reqs: 0, buyers: new Set(), asks: [], sales: 0, q: 0, v: 0 });
  for (const l of db.lots) if (live(l)) { at(l).s += l.open / 100; if (l.day === TODAY && l.open > 0) { const r = row(l); r.lots++; r.farmers.add(l.own); if (l.ask) r.asks.push(l.ask); } }
  for (const x of db.reqs) if (live(x)) { at(x).d += x.open / 100; if (x.day === TODAY && x.open > 0) { const r = row(x); r.reqs++; r.buyers.add(x.own); } }
  const from = new Date(Date.parse(TODAY) - 6 * 864e5).toISOString().slice(0, 10);
  for (const s of db.sales) if (!s.rev) { const l = lots.get(quotes.get(s.o).lot); at(l).sold += s.q / 100; if (l.day >= from && l.day <= TODAY) { const r = row(l); r.sales++; r.q += s.q; r.v += s.q * s.rate; } }
  const act = Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, { lots: r.lots, farmers: r.farmers.size, reqs: r.reqs, buyers: r.buyers.size, sales: r.sales, ask: r.asks.length >= 2 ? Math.round(r.asks.reduce((a, b) => a + b, 0) / r.asks.length) : null, rate: r.sales >= 3 && r.q ? Math.round(r.v / r.q) : null }]));
  const everywhere = file.catalogue.villages.map((v) => v.code);
  const identities = IDS.map((id) => { const u = by('users', id), g = grantsOf(id), role = g[0]?.role ?? 'visitor', gps = g.filter((m) => m.role === role).map((m) => m.gp); return { id, role, en: u.en, mr: u.mr, ph: u.ph, c: u.c, gps: gps.includes('*') ? everywhere : gps }; });
  const base = { user: null, role: 'visitor', csrf: null, bal, act, feeds: db.feeds, identities };
  if (!me() || !grantsOf(me()).length) return base;
  const p = signedIn(), u = by('users', p.id), own = { ...base, user: p.id, role: p.role, village: p.gp, consent: { notice: u.notice, assist: u.assist } };
  if (p.role === 'farmer') {
    const mine = db.lots.filter((l) => l.own === p.id), ids = new Set(mine.map((l) => l.id)), qs = db.quotes.filter((q) => ids.has(q.lot));
    return { ...own, lots: mine.map((l) => lotOut(l, true)), quotes: qs.map(quoteOut), people: [...new Set(qs.map((q) => q.by))].map((id) => { const u = by('users', id); return { id, en: u.en, mr: u.mr }; }), reqs: [...new Set(qs.map((q) => q.req))].map((id) => ({ id, open: by('reqs', id).open / 100 })), sales: db.sales.filter((s) => ids.has(quotes.get(s.o).lot)).map((s) => saleOut(s, lots, quotes)) };
  }
  if (p.role === 'buyer') {
    const qs = db.quotes.filter((q) => q.by === p.id), linked = new Set(qs.map((q) => q.lot));
    return { ...own, lots: db.lots.filter((l) => linked.has(l.id) || (p.gps.includes(l.gp) && live(l) && l.open > 0)).map((l) => lotOut(l)), reqs: db.reqs.filter((r) => r.own === p.id).map((r) => ({ ...r, total: r.total / 100, open: r.open / 100, st: r.st === 'filled' ? 'closed' : r.st })), quotes: qs.map(quoteOut) };
  }
  if (p.role === 'gp') {
    const desk = new Set(db.members.filter((m) => m.role === 'gp' && m.gp === p.gp).map((m) => m.u)), flags = db.reviews.filter((r) => r.kind === 'flag' && r.gp === p.gp);
    return { ...own, cov: db.villages[p.gp], buyers: db.members.filter((m) => m.gp === p.gp && m.role === 'buyer' && m.st === 'active').length,
      apps: db.reviews.filter((r) => r.kind === 'buyer_application' && (r.gp === p.gp || desk.has(r.by))).map((r) => ({ id: r.target, review: r.id, name: by('users', r.target).en, gp: r.gp, by: r.by, proof: r.detail, st: r.st === 'approved' ? 'verified' : r.st })),
      flags: flags.map((f) => ({ id: f.id, lot: f.target, why: f.reason })), lots: flags.map((f) => lotOut(lots.get(f.target))),
      sales: db.sales.map((s) => saleOut(s, lots, quotes)).filter((s) => s.gp === p.gp), assist: db.consent?.by === p.id ? { f: db.consent.f, code: db.consent.code } : null };
  }
  const order = file.catalogue.markets.map((m) => m.code), opening = '-' + TODAY.slice(5).replace('-', ''), rank = (b) => (b.id.endsWith(opening) ? order.indexOf(b.m) : order.length);
  const batches = [...db.batches].sort((a, b) => rank(a) - rank(b)), byRole = {};
  for (const m of db.members) if (IDS.includes(m.u) && m.st === 'active') (byRole[`${m.u}|${m.role}`] ??= { u: m.u, role: m.role, gp: [] }).gp.push(m.gp === '*' ? 'All' : m.gp);
  return { ...own, batches: batches.map((b) => ({ ...b, sum: b.sum.length <= 10 ? b.sum : `${b.sum.slice(0, 4)}…${b.sum.slice(-4)}` })), quar: db.rejected.map((r) => ({ ...r, m: r.b.slice(0, 3) })), grants: Object.values(byRole).sort((a, b) => IDS.indexOf(a.u) - IDS.indexOf(b.u)).map((g) => ({ ...g, gp: g.gp.join(', ') })), audit: db.audit.slice(0, 200) };
}

function report(gp, format) {
  const s = state(), home = file.catalogue.villages.find((v) => v.code === gp).home, order = [home, ...file.catalogue.markets.map((m) => m.code)];
  const rows = file.catalogue.crops.flatMap(({ code: c }) => {
    const b = s.bal[`${gp}|${c}|${TODAY}`] ?? { s: 0, d: 0, sold: 0 }, all = s.sales.filter((x) => x.pr === c), kept = all.filter((x) => !x.rev), q = kept.reduce((a, x) => a + x.kg, 0);
    if (!b.s && !b.d && !all.length) return [];
    const today = file.prices.filter((x) => x.c === c && x.g === 'A' && x.d === TODAY && x.mod), bench = order.map((m) => today.find((x) => x.m === m)).find(Boolean);
    return [{ gp, product: c + '-A', day: TODAY, open_supply_q: b.s / 100, open_demand_q: b.d / 100, gap_q: (b.d - b.s) / 100, sold_q: b.sold / 100, realised_rate: q ? Math.round((kept.reduce((a, x) => a + x.kg * x.rate, 0) / q) * 100) / 100 : null, benchmark_modal: bench?.mod ?? null }];
  });
  const at = TODAY + 'T10:00:00+05:30', filters = { gp, date_from: new Date(Date.parse(TODAY) - 6 * 864e5).toISOString().slice(0, 10), date_to: TODAY, products: rows.map((r) => r.product.slice(0, -2)).join(','), comparison_market: home + ' (or first market trading the crop)' };
  const content = format === 'json' ? JSON.stringify({ generated_at: at, actor_role: 'gp_operator', filters, unit: 'q', row_count: rows.length, simulated: true, rows }, null, 2)
    : [`# generated_at=${at}; gp=${gp}; range=${filters.date_from}..${TODAY}; unit=q; simulated=true`, Object.keys(rows[0] ?? { gp: 1 }).join(','), ...rows.map((r) => Object.values(r).map((v) => v ?? '').join(','))].join('\n');
  return { content, n: rows.length };
}

/* ---------- routes ---------- */
const ROUTES = {
  'GET /portal/prices': () => file.prices,
  'GET /portal/state': () => state(),
  'POST /demo/reset': () => { db = structuredClone(file.db); localStorage.removeItem(SESSION); return { reset: true }; },
  'POST /auth/challenges': (b) => { const id = String(Math.random()).slice(2); challenges[id] = { user: b.user, tries: 0 }; return { challengeId: id }; },
  'POST /auth/verify': (b) => {
    const c = challenges[b.challengeId];
    if (!c || c.tries >= 5) no(401, 'CHALLENGE_EXPIRED');
    if (digits(b.code) !== OTP || !by('users', c.user)) { c.tries++; no(401, 'WRONG_CODE'); }
    if (!b.acceptTerms) no(422, 'TERMS_REQUIRED');
    delete challenges[b.challengeId];
    const g = grantsOf(c.user)[0];
    if (!g) no(403, 'APPROVAL_PENDING');
    localStorage.setItem(SESSION, c.user);
    audit(`Signed in as ${g.role}`);
    return { user: c.user };
  },
  'POST /auth/logout': () => { const p = signedIn(); audit('Signed out'); if (db.consent?.by === p.id) db.consent = null; localStorage.removeItem(SESSION); },
  'PATCH /me/consents': (b) => { const p = signedIn(); by('users', p.id)[b.purpose === 'notice' ? 'notice' : 'assist'] = !!b.granted; audit(`Consent ${b.purpose} ${b.granted ? 'granted' : 'withdrawn'}`); },
  'POST /listings': (b, o) => {
    const p = signedIn('farmer', 'gp'), gp = granted(p, b.village), total = quantity(b.quantity, b.unit), ask = optional(b.ask, 'ask');
    if (!file.catalogue.crops.some((c) => c.code === b.product)) no(422, 'VALIDATION', { field: 'product' });
    day(b.day);
    const notes = String(b.notes ?? '');
    if (notes.length > 250) no(422, 'VALIDATION', { field: 'notes' });
    if (contact(notes)) no(422, 'CONTACT_IN_NOTES');
    const exp = expiry(b.day, b.expiresAt);
    return once(p, o.key, b, () => {
      if (p.role === 'gp' && (!db.consent || db.consent.by !== p.id || db.consent.code !== b.consent)) no(403, 'CONSENT_REQUIRED');
      const own = p.role === 'gp' ? db.consent.f : p.id, id = code('listing', 'L');
      db.lots.push({ id, own, act: p.id, gp, pr: b.product, day: b.day, total, open: total, ask, notes, st: 'open', hid: false, exp, ver: 1 });
      audit(`Published ${id}: ${total / 100} kg ${b.product} in ${gp}${own === p.id ? '' : ` (assisted by ${p.id} for ${own})`}`);
      return { id };
    });
  },
  'PATCH /listings/:id': (b, o, id) => {
    const p = signedIn('farmer'), l = by('lots', id);
    if (!l || l.own !== p.id) no(404, 'NOT_FOUND');
    fresh(l, o.ver);
    if (l.st !== 'open') no(409, 'NOT_OPEN');
    if (b.action === 'withdraw') { l.why = reason(b.reason, 1); l.st = 'withdrawn'; closeQuotes((q) => q.lot === id); audit(`Withdrew ${id}: ${l.why}`); }
    else { const total = quantity(b.quantity, b.unit ?? 'q'), gone = l.total - l.open; if (total <= gone) no(409, 'BELOW_SOLD'); l.total = total; l.open = total - gone; closeQuotes((q) => q.lot === id && q.q > l.open); audit(`Edited ${id}: total ${total / 100} kg`); }
    l.ver++;
  },
  'POST /requests': (b, o) => {
    const p = signedIn('buyer'), gp = granted(p, b.village), total = quantity(b.quantity, b.unit), tgt = optional(b.target, 'target');
    if (!file.catalogue.crops.some((c) => c.code === b.product)) no(422, 'VALIDATION', { field: 'product' });
    day(b.day);
    const exp = expiry(b.day, b.expiresAt);
    return once(p, o.key, b, () => { const id = code('request', 'R'); db.reqs.push({ id, own: p.id, gp, pr: b.product, day: b.day, total, open: total, tgt, st: 'open', exp, ver: 1 }); audit(`Posted demand ${id}`); return { id }; });
  },
  'PATCH /requests/:id': (b, o, id) => {
    const p = signedIn('buyer'), r = by('reqs', id);
    if (!r || r.own !== p.id) no(404, 'NOT_FOUND');
    fresh(r, o.ver);
    if (r.st !== 'open') no(409, 'NOT_OPEN');
    r.st = 'closed'; r.ver++; closeQuotes((q) => q.req === id); audit(`Closed request ${id}`);
  },
  'POST /offers': (b, o) => {
    const p = signedIn('buyer'), q = quantity(b.quantity, b.unit ?? 'q'), rate = money(b.rate, 'rate');
    if (!['farm_pickup', 'delivered'].includes(b.pickup)) no(422, 'VALIDATION', { field: 'pickup' });
    return once(p, o.key, b, () => {
      const l = by('lots', b.listingId), r = by('reqs', b.requestId);
      if (!l || !p.gps.includes(l.gp) || l.hid || !r || r.own !== p.id) no(404, 'NOT_FOUND');
      if (!live(l)) no(409, 'LOT_UNAVAILABLE');
      if (!live(r)) no(409, 'REQUEST_UNAVAILABLE');
      if (l.gp !== r.gp || l.pr !== r.pr || l.day !== r.day) no(409, 'MISMATCHED_RECORDS');
      if (q > l.open || q > r.open) no(409, 'INSUFFICIENT_QUANTITY');
      const exp = expiry(l.day, b.expiresAt);
      if (exp > l.exp || exp > r.exp) no(422, 'EXPIRY_AFTER_RECORDS');
      const prior = db.quotes.find((x) => x.lot === l.id && x.by === p.id && x.st === 'quoted');
      if (prior) prior.st = 'superseded';
      const id = code('offer', 'Q');
      db.quotes.push({ id, lot: l.id, req: r.id, by: p.id, q, rate, pickup: b.pickup, exp, st: 'quoted' });
      audit(`Quote ${id} on ${l.id} linked to ${r.id}: ${q / 10000} q at ₹${rate}`);
      return { id };
    });
  },
  'PATCH /offers/:id': (b, o, id) => {
    const p = signedIn('farmer', 'buyer'), q = by('quotes', id);
    if (!q || (q.by !== p.id && by('lots', q.lot).own !== p.id)) no(404, 'NOT_FOUND');
    if ((b.action === 'decline') !== (p.role === 'farmer')) no(403, 'ROLE_NOT_ALLOWED');
    if (quoteState(q) !== 'quoted') no(409, 'OFFER_NOT_OPEN');
    q.st = b.action === 'decline' ? 'declined' : 'withdrawn';
    audit(`${b.action === 'decline' ? 'Declined' : 'Withdrew'} quote ${id}`);
  },
  'POST /sales': (b, o) => {
    const p = signedIn('farmer'), n = quantity(b.quantity, b.unit ?? 'q'), rate = money(b.rate, 'rate');
    return once(p, o.key, b, () => {
      const q = by('quotes', b.offerId), l = q && by('lots', q.lot), r = q && by('reqs', q.req);
      if (!q || l.own !== p.id) no(404, 'NOT_FOUND');
      if (db.sales.some((s) => s.o === q.id)) no(409, 'ALREADY_SOLD');
      if (quoteState(q) !== 'quoted') no(409, 'OFFER_NOT_OPEN');
      if (l.st !== 'open' || l.hid || r.st !== 'open') no(409, 'NOT_OPEN');
      if (n > q.q || n > l.open || n > r.open) no(409, 'INSUFFICIENT_QUANTITY');
      l.open -= n; r.open -= n; l.ver++; r.ver++;
      if (!l.open) l.st = 'sold';
      if (!r.open) r.st = 'filled';
      q.st = 'used';
      closeQuotes((x) => (x.lot === l.id && x.q > l.open) || (x.req === r.id && x.q > r.open));
      const id = code('sale', 'S');
      db.sales.push({ id, o: q.id, q: n, rate, rev: false });
      audit(`Sale ${id} confirmed on ${q.id}: ${n / 10000} q at ₹${rate} (farmer-reported)`);
      return { id };
    });
  },
  'POST /exports': (b) => { const p = signedIn('gp'); if (!['csv', 'json'].includes(b.format)) no(422, 'VALIDATION'); const r = report(p.gp, b.format); audit(`Exported ${b.format.toUpperCase()} for ${p.gp}: ${r.n} rows, no contact data`); return { content: r.content, rowCount: r.n }; },
  'PATCH /reviews/:id': (b, o, id) => {
    const p = signedIn('gp', 'admin'), r = by('reviews', id), why = reason(b.reason);
    if (!r || r.kind !== 'buyer_application') no(404, 'NOT_FOUND');
    if (p.role === 'gp' && r.gp !== p.gp && !db.members.some((m) => m.u === r.by && m.role === 'gp' && m.gp === p.gp)) no(403, 'OTHER_GP');
    if (r.st !== 'pending') no(409, 'NOT_OPEN');
    if (r.by === p.id) no(403, 'SAME_OPERATOR');
    const yes = b.decision === 'approve';
    r.st = yes ? 'approved' : 'rejected';
    db.members.forEach((m) => { if (m.u === r.target && m.gp === r.gp && m.role === 'buyer') m.st = yes ? 'active' : 'revoked'; });
    audit(`Buyer application ${r.target} ${yes ? 'verified' : 'rejected'} (reason: ${why})`);
  },
  'PATCH /flags/:id': (b, o, id) => {
    const p = signedIn('gp', 'admin'), r = by('reviews', id), l = r?.kind === 'flag' && by('lots', r.target);
    if (!l) no(404, 'NOT_FOUND');
    if (p.role === 'gp' && r.gp !== p.gp) no(403, 'OTHER_GP');
    if (!b.hidden && (l.st !== 'open' || l.exp <= NOW)) no(409, 'NOT_ELIGIBLE');
    l.hid = !!b.hidden; l.ver++;
    audit(l.hid ? `Hid flagged ${l.id}: ${r.reason}` : `Restored ${l.id} after ownership and expiry recheck`);
  },
  'POST /consents': (b) => {
    const p = signedIn('gp');
    if (!b.farmerAgreed) no(422, 'CONSENT_REQUIRED');
    if (!db.members.some((m) => m.u === b.farmer && m.role === 'farmer' && m.gp === p.gp && m.st === 'active')) no(404, 'NOT_FOUND');
    if (!by('users', b.farmer).assist) no(403, 'CONSENT_WITHDRAWN');
    db.consent = { code: code('consent', 'C'), by: p.id, f: b.farmer };
    audit(`Assisted session started for ${b.farmer}`);
    return { id: db.consent.code };
  },
  'POST /consents/:id/end': () => { const p = signedIn('gp'); if (db.consent?.by === p.id) { audit(`Assisted session ended for ${db.consent.f}`); db.consent = null; } },
  'POST /admin/grants': (b) => {
    signedIn('admin');
    const why = reason(b.reason, 1);
    if (!by('users', b.user)) no(404, 'NOT_FOUND');
    if (!['farmer', 'buyer', 'gp'].includes(b.role) || !db.villages[b.village]) no(422, 'VALIDATION');
    const m = db.members.find((x) => x.u === b.user && x.role === b.role && x.gp === b.village);
    if (m) m.st = 'active'; else db.members.push({ u: b.user, gp: b.village, role: b.role, st: 'active' });
    audit(`Granted ${b.role} in ${b.village} to ${b.user}. Reason: ${why}`);
  },
  'PATCH /admin/feeds/:id': (b, o, id) => { signedIn('admin'); const f = db.feeds[id]; if (!f) no(404, 'NOT_FOUND'); f.st = b.status; if (b.status === 'fresh') f.chk = NOW.slice(11); audit(`${id === 'PUN' ? 'Pune' : id} feed ${b.status === 'fresh' ? 'reconnected' : 'disconnected: missed 09:30–10:00 window, steward alerted'}`); },
  'POST /imports/:id/replay': (b, o, id) => { signedIn('admin'); if (!by('batches', id)) no(404, 'NOT_FOUND'); audit(`Replayed ${id}: duplicate checksum, 0 new observations`); },
  'POST /imports': (b) => {
    signedIn('admin');
    const text = JSON.stringify(b), same = db.batches.find((x) => x.text === text);
    if (same) { audit(`Replayed ${same.id}: duplicate checksum, 0 new observations`); return { id: same.id, duplicate: true }; }
    const bad = b.rows.flatMap((r, i) => { const why = r.min > r.modal ? 'MIN_GT_MODAL' : r.modal > r.max ? 'MODAL_GT_MAX' : null; return why ? [{ row: r.line ?? i + 1, reason: why, raw: String(r.raw ?? JSON.stringify(r)).slice(0, 200) }] : []; });
    const stem = `${b.market}-${TODAY.slice(5).replace('-', '')}`, n = db.batches.filter((x) => x.id.startsWith(stem)).length, id = n ? stem + String.fromCharCode(97 + n) : stem;
    let h = 2166136261; for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    const sum = (h >>> 0).toString(16).padStart(8, '0');
    db.batches.push({ id, m: b.market, sum: sum + sum.split('').reverse().join(''), acc: b.rows.length - bad.length, rej: bad.length, t: NOW.slice(11), text });
    db.rejected.push(...bad.map((r) => ({ b: id, ...r })));
    audit(`Imported ${id}: ${b.rows.length - bad.length} accepted, ${bad.length} rejected${bad.length ? ` (${[...new Set(bad.map((r) => r.reason))].join(', ')})` : ''}`);
    return { id, duplicate: false };
  },
};

/** Same shape as the HTTP client in api.js */
export async function localApi(path, { method = 'GET', body = {}, key, ver } = {}) {
  await load();
  const parts = path.split('/');
  for (const [route, fn] of Object.entries(ROUTES)) {
    const [m, want] = route.split(' '), w = want.split('/');
    if (m !== method || w.length !== parts.length || !w.every((x, i) => x[0] === ':' || x === parts[i])) continue;
    const before = method === 'GET' ? null : JSON.stringify(db);
    try {
      const data = structuredClone(fn(body, { key, ver }, parts[w.findIndex((x) => x[0] === ':')]) ?? null);
      if (method !== 'GET') save();
      return { data, ...(path === '/portal/prices' ? { catalogue: file.catalogue } : {}) };
    } catch (e) {
      if (before) db = JSON.parse(before); // a refused action leaves nothing half done
      throw e;
    }
  }
  return no(404, 'NOT_FOUND');
}
if (typeof window !== 'undefined') window.villageMarketsApi = localApi; // for the automated screen tests
