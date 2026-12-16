// Writes the freshly seeded demo database to apps/web/public/demo.json for the standalone app.
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(import.meta.dirname, '../..');
const dir = mkdtempSync(path.join(tmpdir(), 'village-markets-'));
const file = path.join(dir, 'seed.db');
execSync('npx prisma migrate deploy && npx prisma db seed', { cwd: path.join(root, 'api'), env: { ...process.env, DATABASE_URL: 'file:' + file }, stdio: 'ignore' });
const { CROP_ROWS, MARKET_ROWS, VILLAGE_ROWS } = await import(path.join(root, 'api/src/common/catalogue.ts'));
const db = new DatabaseSync(file);
const all = (q) => db.prepare(q).all();
const ist = (s) => new Date(Date.parse(s) + 330 * 60000).toISOString().slice(0, 16);
const seq = (a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1));
const users = all('select * from User');
const who = Object.fromEntries(users.map((u) => [u.id, u.code]));
const listings = all('select * from Listing'), requests = all('select * from DemandRequest'), offers = all('select * from Offer');
const code = Object.fromEntries([...listings, ...requests, ...offers].map((r) => [r.id, r.code]));
const product = Object.fromEntries(all('select * from Product').map((p) => [p.code, p]));
const rs = (p) => (p == null ? null : p / 100);

const out = {
  catalogue: {
    villages: VILLAGE_ROWS.map((x) => ({ code: x.code, en: x.en, mr: x.mr, home: x.home, main: x.crops.split(' ')[0] })),
    markets: MARKET_ROWS.map(([c, en, mr]) => ({ code: c, en, mr })),
    crops: CROP_ROWS.map(([c, en, mr, variety, color]) => ({ code: c, en, mr, variety, color })),
  },
  prices: all('select * from PriceObservation where current=1 order by tradeDate').map((o) => ({
    c: product[o.productCode].crop, g: product[o.productCode].grade, m: o.marketCode, d: o.tradeDate,
    ...(o.status === 'ok' ? { min: rs(o.minPaise), mod: rs(o.modalPaise), max: rs(o.maxPaise), src: o.sourceRef } : { [o.status]: 1 }),
  })),
  db: {
    villages: Object.fromEntries(VILLAGE_ROWS.map((x) => [x.code, { n: x.registered, d: x.eligible }])),
    users: users.map((u) => ({ id: u.code, en: u.nameEn, mr: u.nameMr, ph: u.phoneMasked, c: u.color, notice: true, assist: true })),
    members: all('select * from Membership order by createdAt, rowid').map((m) => ({ u: who[m.userId], gp: m.villageCode, role: m.role, st: m.state })),
    lots: listings.map((l) => ({ id: l.code, own: who[l.farmerId], act: who[l.actorId], gp: l.villageCode, pr: l.productCode, day: l.day, total: l.totalCkg, open: l.openCkg, ask: rs(l.askPaise), notes: l.notes, st: l.status, why: l.reason ?? undefined, hid: !!l.hidden, exp: ist(l.expiresAt), ver: 1 })).sort(seq),
    reqs: requests.map((r) => ({ id: r.code, own: who[r.buyerId], gp: r.villageCode, pr: r.productCode, day: r.day, total: r.totalCkg, open: r.openCkg, tgt: rs(r.targetPaise), st: r.status, exp: ist(r.expiresAt), ver: 1 })).sort(seq),
    quotes: offers.map((o) => ({ id: o.code, lot: code[o.listingId], req: code[o.requestId], by: who[o.buyerId], q: o.qtyCkg, rate: rs(o.ratePaise), pickup: o.pickup, exp: ist(o.expiresAt), st: o.status })).sort(seq),
    sales: all('select s.*, r.saleId rev from Sale s left join Reversal r on r.saleId=s.id').map((s) => ({ id: s.code, o: code[s.offerId], q: s.qtyCkg, rate: rs(s.ratePaise), rev: !!s.rev })).sort(seq),
    feeds: Object.fromEntries(all('select * from Feed').map((f) => [f.marketCode, { st: f.status, chk: ist(f.checkedAt).slice(11) }])),
    batches: all('select * from ImportBatch order by receivedAt, id').map((b) => ({ id: b.id, m: b.marketCode, sum: b.checksum, acc: b.accepted, rej: b.rejected, t: ist(b.receivedAt).slice(11) })),
    rejected: all('select * from RejectedRow').map((r) => ({ b: r.batchId, row: r.rowNo, reason: r.reason, raw: r.raw })),
    reviews: all('select * from Review order by code').map((r) => ({ id: r.code, gp: r.villageCode, kind: r.kind, target: who[r.targetId] ?? r.targetId, by: who[r.actorId], reason: r.reason, detail: r.detail, st: r.state })),
    audit: all('select * from AuditEvent order by seq desc').map((a) => ({ t: ist(a.at).slice(11), a: a.actor, e: a.detail ?? a.action })),
    next: Object.fromEntries(all('select * from Counter').map((c) => [c.name, c.value])),
    consent: null, keys: {},
  },
};
db.close();
rmSync(dir, { recursive: true, force: true });
mkdirSync(path.join(root, 'web/public'), { recursive: true });
const json = JSON.stringify(out);
writeFileSync(path.join(root, 'web/public/demo.json'), json);
console.log(`demo.json ${(json.length / 1e6).toFixed(1)} MB: ${out.db.lots.length} lots, ${out.prices.length} prices`);
