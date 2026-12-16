// End-to-end check of the BRD §22 demo script against a running API.
// Usage: node scripts/smoke.mjs [baseUrl]   (default http://127.0.0.1:4000/api/v1)
const B = process.argv[2] ?? 'http://127.0.0.1:4000/api/v1';
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) fails++; };

async function session(user) {
  let cookie = '', csrf = '';
  const call = async (method, path, body, headers = {}) => {
    const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrf, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : null };
  };
  const c = await call('POST', '/auth/challenges', { user });
  const v = await call('POST', '/auth/verify', { challengeId: c.body.data.challengeId, code: '123456', acceptTerms: true });
  csrf = v.body.data.csrf;
  return call;
}
const pub = async (path) => (await fetch(B + path)).json();
const board = async (v = 'PIM') => (await pub(`/summary?village=${v}&product=ON&date=2026-12-15`)).data;

await fetch(B + '/demo/reset', { method: 'POST' });
const p = (await pub('/prices?village=PIM&crop=ON&grade=A')).data.rows;
ok(p[0].modal === '2200.00' && p[1].modal === '2350.00', 'T01 Baramati ₹2,200 and Pune ₹2,350 with source ' + p[0].source);
const cat = (await pub('/portal/prices')).catalogue;
ok(cat.villages.length === 30 && cat.markets.length === 27 && cat.crops.length === 23, 'Catalogue: 30 villages, 27 markets, 23 crops');
const pb = (await pub('/prices?village=PIM&crop=ON&grade=B')).data.rows;
ok(pb.some((r) => !r.comparable), 'T01 Grade B drops the incompatible Baramati row');

const f = await session('F01');
await f('PATCH', '/me', { village: 'PIM' });
const lot = { product: 'ON', day: '2026-12-15', quantity: '12', unit: 'q', expiresAt: '2026-12-15T18:00:00+05:30' };
const l1 = await f('POST', '/listings', lot, { 'idempotency-key': 'demo-pim-09' });
ok(l1.status === 201 && /^L\d+$/.test(l1.body.data.id) && l1.body.data.openKg === '1200.00', 'T02 publish 12 q → 1,200 kg');
const LOT = l1.body.data.id;
const l2 = await f('POST', '/listings', lot, { 'idempotency-key': 'demo-pim-09' });
ok(l2.body.data.id === LOT && l2.body.replayed, 'T02 replay returns the same lot');
const l3 = await f('POST', '/listings', { ...lot, quantity: '13' }, { 'idempotency-key': 'demo-pim-09' });
ok(l3.status === 409, 'T02 altered retry → 409');
ok((await f('POST', '/listings', { ...lot, quantity: '-2' }, { 'idempotency-key': 'neg-quantity-1' })).status === 422, 'T02 negative quantity rejected');
let b = await board();
ok(b.supplyQ === '30.0000' && b.demandQ === '42.0000' && b.gapQ === '12.0000', `T02 board 30 q vs 42 q, gap 12 (got ${b.supplyQ}/${b.demandQ})`);
const d = await board('DOR');
ok(d.supplyQ === '25.0000' && d.demandQ === '20.0000', 'T03 Dorlewadi 25 q vs 20 q, no leakage');

const b1 = await session('B01');
const q = await b1('POST', '/offers', { listingId: LOT, requestId: 'R01', quantity: '12', rate: '2300', pickup: 'farm_pickup', expiresAt: '16:00' }, { 'idempotency-key': 'demo-offer-01' });
ok(q.status === 201 && /^Q\d+$/.test(q.body.data.id), 'T04 B01 quotes at ₹2,300/q for 12 q');
const QUOTE = q.body.data.id;
b = await board();
ok(b.demandQ === '42.0000', 'T04 demand unchanged at 42 q');
const b2 = await session('B02');
const b2l = await b2('GET', '/listings');
ok(!b2l.body.data.find((x) => x.id === LOT).myQuote && !JSON.stringify(b2l.body).includes(QUOTE), 'T04 B02 cannot see B01 private quote');
const b2r = await b2('GET', '/requests');
ok(b2r.body.data.find((r) => r.id === 'R02').openQ === '18.0000', 'T04 R02 remains 18 q');

const cmp = await f('POST', '/compare', { offerId: QUOTE, costs: { BAR: '600', PUN: '1680', quote: '0' } });
const nets = Object.fromEntries(cmp.body.data.rows.map((r) => [r.key, r.net]));
ok(nets.BAR === '25800.00' && nets.PUN === '26520.00' && nets.quote === '27600.00' && cmp.body.data.best === 'quote' && cmp.body.data.leadOverNext === '1080.00', 'T04 nets 25,800 / 26,520 / 27,600, pickup leads by ₹1,080');
const cmp2 = await f('POST', '/compare', { offerId: QUOTE, costs: { BAR: '600', PUN: '', quote: '0' } });
ok(cmp2.body.data.ranked === false, 'T04 missing cost disables ranking');

const s1 = await f('POST', '/sales', { offerId: QUOTE, quantity: '5', rate: '2300' }, { 'idempotency-key': 'demo-sale-01' });
ok(s1.status === 201 && s1.body.data.gross === '11500.00' && s1.body.data.listing.openQ === '7.0000' && s1.body.data.request.openQ === '19.0000', 'T05 sale 5 q = ₹11,500, lot 7 q, R01 19 q');
b = await board();
ok(b.supplyQ === '25.0000' && b.demandQ === '37.0000' && b.soldQ === '5.0000', 'T05 board 25 q vs 37 q, 5 q sold');
const s2 = await f('POST', '/sales', { offerId: QUOTE, quantity: '5', rate: '2300' }, { 'idempotency-key': 'demo-sale-01' });
ok(s2.body.data.id === s1.body.data.id, 'T05 retry returns original receipt');
const s3 = await f('POST', '/sales', { offerId: QUOTE, quantity: '2', rate: '2300' }, { 'idempotency-key': 'demo-sale-02' });
ok(s3.status === 409, 'T05 selling the same quote again fails');

const o = await session('O01');
ok((await o('GET', '/gp/reports?village=DOR')).status === 403, 'T10 GP operator blocked from another GP');
const ex = await o('POST', '/exports', { format: 'csv' });
ok(ex.status === 201 && ex.body.data.rowCount >= 8, `T08 CSV export with ${ex.body.data.rowCount} rows`);
const a = await session('A01');
const rows = [{ product: 'ON', date: '2026-12-15', min: 2000, modal: 2210, max: 2400 }, { product: 'ON', date: '2026-12-15', min: 2500, modal: 2210, max: 2400 }];
const i1 = await a('POST', '/imports', { market: 'PUN', rows });
ok(i1.body.data.accepted === 1 && i1.body.data.rejected === 1, 'T09 bad range quarantined');
const i2 = await a('POST', '/imports', { market: 'PUN', rows });
ok(i2.body.data.duplicate === true, 'T09 replay adds no duplicate');
const anon = await fetch(B + '/listings');
ok(anon.status === 401, 'T10 private route needs a session');
console.log(fails ? `\n${fails} check(s) failed` : '\nAll demo checks passed');
await fetch(B + '/demo/reset', { method: 'POST' });
process.exit(fails ? 1 : 0);
