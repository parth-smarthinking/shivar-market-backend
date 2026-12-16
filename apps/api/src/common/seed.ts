import { BASE, BUYERS, CROP_ROWS, FARMING, FIRST, LAST, MARKET_ROWS, VILLAGE_ROWS } from './catalogue.js';
import { MARKETS, addDays, homeMarket, endOfDay, istTime, sha } from './core.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';

/** Demo fixtures of the approved "Village markets" design. Fixed clock 15 Dec 2026 10:00 IST. All identities are fictional. */
export const DEMO_DAY = '2026-12-15';

const r10 = (x: number) => Math.round(x / 10) * 10;
const wd = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay();
const pad = (n: number) => String(n).padStart(2, '0');

const refRate = (c: string, home = 'BAR') => BASE[c][home] ?? BASE[c][MARKETS.find((m) => BASE[c][m])!];

export function generatePrices(today = DEMO_DAY) {
  const rows: {
    marketCode: string; productCode: string; tradeDate: string; status: string;
    minPaise: number | null; modalPaise: number | null; maxPaise: number | null; sourceRef: string | null;
  }[] = [];
  const none = { minPaise: null, modalPaise: null, maxPaise: null, sourceRef: null };
  for (const c in BASE)
    for (const m in BASE[c]) {
      const b = BASE[c][m];
      const sd = c.charCodeAt(0) * 0.7 + m.charCodeAt(1) * 0.3;
      for (let i = 29; i >= 0; i--) {
        const d = addDays(today, -i);
        const base = { marketCode: m, productCode: c, tradeDate: d };
        if (i >= 7 && wd(d) === 0) { rows.push({ ...base, status: 'closed', ...none }); continue; }
        if (i === 18 && m === 'PUN' && c === 'TO') { rows.push({ ...base, status: 'missing', ...none }); continue; }
        const mod = i === 0 ? b : r10(b * (1 + Math.sin(i * 1.1 + sd) * 0.05 + Math.cos(i * 0.31 + sd) * 0.035 + i * 0.0025));
        let min = r10(mod * 0.9);
        let max = r10(mod * 1.09);
        // BRD values for Grade A red onion on the demo day
        if (c === 'ON' && i === 0 && m === 'BAR') { min = 2000; max = 2400; }
        if (c === 'ON' && i === 0 && m === 'PUN') { min = 2150; max = 2550; }
        rows.push({ ...base, status: 'ok', minPaise: min * 100, modalPaise: mod * 100, maxPaise: max * 100, sourceRef: `${m}-${d.slice(5).replace('-', '')}-${c}` });
      }
    }
  for (const [m, b0] of [['PUN', 1780], ['LSL', 1850]] as const)
    for (let i = 6; i >= 0; i--) {
      const d = addDays(today, -i);
      const mod = i === 0 ? b0 : r10(b0 * (1 + Math.sin(i * 1.7 + b0) * 0.05));
      rows.push({ marketCode: m, productCode: 'ONB', tradeDate: d, status: 'ok', minPaise: r10(mod * 0.9) * 100,
        modalPaise: mod * 100, maxPaise: r10(mod * 1.08) * 100, sourceRef: `${m}-${d.slice(5).replace('-', '')}-ONB` });
    }
  return rows;
}

type Grant = [role: string, village: string, state?: string];
const farmer = (code: string, nameEn: string, nameMr: string, tail: string, village: string) => ({
  code, nameEn, nameMr, phone: `+91980000${tail}`, mask: `+91 98✱✱✱✱ ${tail}`, color: '#5FE08F', grants: [['farmer', village]] as Grant[] });
const buyer = (villages: string[], state = 'active') => villages.map((v): Grant => ['buyer', v, state]);

export const USERS = [
  farmer('F01', 'Sunita Pawar', 'सुनीता पवार', '0421', 'PIM'),
  farmer('F02', 'Ganesh Jagtap', 'गणेश जगताप', '0422', 'PIM'),
  farmer('F03', 'Anita More', 'अनिता मोरे', '0423', 'PIM'),
  farmer('F04', 'Vijay Shinde', 'विजय शिंदे', '0424', 'DOR'),
  farmer('F05', 'Lata Gaikwad', 'लता गायकवाड', '0425', 'DOR'),
  farmer('F06', 'Sachin Bhosale', 'सचिन भोसले', '0426', 'KAT'),
  farmer('F07', 'Kavita Jadhav', 'कविता जाधव', '0427', 'MAL'),
  farmer('F08', 'Dattatray Kale', 'दत्तात्रय काळे', '0428', 'SUP'),
  farmer('F09', 'Pooja Nimbalkar', 'पूजा निंबाळकर', '0429', 'MOR'),
  { code: 'B01', nameEn: 'Shree Ganesh Traders', nameMr: 'श्री गणेश ट्रेडर्स', phone: '+919700001180', mask: '+91 97✱✱✱✱ 1180', color: '#6CB8FF', grants: buyer(['PIM', 'DOR', 'KAT', 'MAL', 'NAR', 'HIW', 'RAL', 'BHI', 'SAV', 'NRS', 'AJN', 'GHO']) },
  { code: 'B02', nameEn: 'Baramati Fresh Co.', nameMr: 'बारामती फ्रेश कं.', phone: '+919000007712', mask: '+91 90✱✱✱✱ 7712', color: '#8FD3FF', grants: buyer(['PIM', 'DOR', 'SUP', 'MOR', 'VIN', 'MOH', 'TAN', 'KAD', 'PAT', 'KUR', 'BOR', 'PUS', 'DHA']) },
  { code: 'B03', nameEn: 'Kisan Agro Mart', nameMr: 'किसान ॲग्रो मार्ट', phone: '+919100005501', mask: '+91 91✱✱✱✱ 5501', color: '#8FD3FF', grants: buyer(['PIM'], 'pending') },
  { code: 'B04', nameEn: 'Sahyadri Agro Exports', nameMr: 'सह्याद्री ॲग्रो एक्स्पोर्ट्स', phone: '+919100005502', mask: '+91 91✱✱✱✱ 5502', color: '#8FD3FF', grants: buyer(['KAT'], 'pending') },
  { code: 'B05', nameEn: 'Nira Valley Traders', nameMr: 'नीरा व्हॅली ट्रेडर्स', phone: '+919100005503', mask: '+91 91✱✱✱✱ 5503', color: '#8FD3FF', grants: buyer(['SUP']) },
  { code: 'O01', nameEn: 'Rahul Kadam', nameMr: 'राहुल कदम', phone: '+919400003305', mask: '+91 94✱✱✱✱ 3305', color: '#F6C45D', grants: [['gp', 'PIM']] as Grant[] },
  { code: 'O02', nameEn: 'Swati Deshmukh', nameMr: 'स्वाती देशमुख', phone: '+919300004418', mask: '+91 93✱✱✱✱ 4418', color: '#FFD57A', grants: [['gp', 'PIM']] as Grant[] },
  { code: 'A01', nameEn: 'Meera Joshi', nameMr: 'मीरा जोशी', phone: '+919900006620', mask: '+91 99✱✱✱✱ 6620', color: '#FF6E99', grants: [['admin', '*']] as Grant[] },
];

/** Five more fictional growers in every village: F10, F11 … */
const GROWERS: Record<string, string[]> = {};
VILLAGE_ROWS.forEach((vl, i) => {
  GROWERS[vl.code] = [];
  for (let k = 0; k < 5; k++) {
    const n = i * 5 + k;
    const a = FIRST[(n * 7) % FIRST.length];
    const b = LAST[(n * 5 + i) % LAST.length];
    const code = 'F' + (10 + n);
    USERS.push(farmer(code, `${a[0]} ${b[0]}`, `${a[1]} ${b[1]}`, String(1000 + n), vl.code));
    GROWERS[vl.code].push(code);
  }
});
BUYERS.forEach(([code, nameEn, nameMr, where], i) =>
  USERS.push({ code, nameEn, nameMr, phone: `+9195000020${pad(i)}`, mask: `+91 95✱✱✱✱ 20${pad(i)}`, color: '#8FD3FF', grants: buyer(where.split(' ')) }));
USERS.push(
  { code: 'B30', nameEn: 'Nira Canal Fruits', nameMr: 'नीरा कालवा फ्रुट्स', phone: '+919500003001', mask: '+91 95✱✱✱✱ 3001', color: '#8FD3FF', grants: buyer(['PIM'], 'pending') },
  { code: 'B31', nameEn: 'Karha Grain Traders', nameMr: 'कऱ्हा ग्रेन ट्रेडर्स', phone: '+919500003002', mask: '+91 95✱✱✱✱ 3002', color: '#8FD3FF', grants: buyer(['PIM'], 'pending') },
);
const buyersIn = (village: string, not = '') => USERS.filter((u) => u.code !== not && u.grants.some((g) => g[0] === 'buyer' && g[1] === village && g[2] !== 'pending')).map((u) => u.code);

/** Same numbers on every reset */
const random = (seedNo: number) => () => {
  seedNo = (seedNo + 0x6d2b79f5) | 0;
  let t = Math.imul(seedNo ^ (seedNo >>> 15), 1 | seedNo);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** Usual size of one lot in quintals */
const LOT_Q: Record<string, [number, number]> = { PD: [20, 60], CT: [10, 40], SB: [10, 40], BN: [30, 90], OR: [20, 70], MS: [15, 50], JG: [8, 30], TM: [5, 22], ST: [1, 6], GR: [8, 30], PG: [5, 20], CK: [5, 18], GN: [5, 25] };

/** [village, crop, supply q, demand q, note] on top of the eight BRD lots and requests */
const MORE: [string, string, number, number, string][] = [
  ['PIM', 'SB', 25, 40, 'Cleaned, 60 kg bags'], ['PIM', 'WH', 12, 10, 'Lokwan, sun-dried'], ['PIM', 'CP', 8, 15, ''], ['PIM', 'PG', 6, 9, 'Bhagwa, export size'], ['PIM', 'GC', 0, 5, ''],
  ['DOR', 'SB', 30, 20, ''], ['DOR', 'JW', 14, 18, 'Maldandi jowar'], ['DOR', 'PT', 10, 12, ''], ['DOR', 'GC', 4, 0, 'Picked this morning'],
  ['KAT', 'ON', 22, 30, 'Stored onion, 50 kg bags'], ['KAT', 'SB', 40, 35, ''], ['KAT', 'WH', 18, 12, ''], ['KAT', 'PG', 12, 20, 'Grade A arils'],
  ['MAL', 'ON', 15, 10, ''], ['MAL', 'TO', 18, 22, 'Crates ready by 11:00'], ['MAL', 'MZ', 26, 30, 'Moisture under 14%'], ['MAL', 'CP', 10, 14, ''],
  ['SUP', 'ON', 28, 24, ''], ['SUP', 'JW', 20, 26, ''], ['SUP', 'CP', 12, 10, 'Kabuli and desi mixed lot'], ['SUP', 'PT', 8, 14, ''],
  ['MOR', 'ON', 10, 18, ''], ['MOR', 'TO', 12, 9, ''], ['MOR', 'MZ', 20, 16, ''], ['MOR', 'GC', 6, 10, ''],
];
const TOMORROW: [string, string, number, number][] = [['PIM', 'ON', 9, 14], ['KAT', 'ON', 12, 6], ['SUP', 'JW', 8, 12], ['MAL', 'TO', 10, 10]];
const OWN: Record<string, string[]> = { PIM: ['F02', 'F03'], DOR: ['F04', 'F05'], KAT: ['F06'], MAL: ['F07'], SUP: ['F08'], MOR: ['F09'] };
const B01_VILLAGES = ['PIM', 'DOR', 'KAT', 'MAL'];
const B02_VILLAGES = ['PIM', 'DOR', 'SUP', 'MOR'];

const CHECKED: Record<string, string> = { BAR: '09:15', PUN: '09:15', LSL: '09:05', SAT: '09:20', SOL: '09:10', AHM: '09:25', VSH: '08:55' };
const SUMS: Record<string, string> = { BAR: '9f3a…c21e', PUN: '4be1…07d9', LSL: '1c77…ae40', SAT: '58d2…9b13', SOL: 'e04f…3c88', AHM: 'a921…5f02', VSH: '7d6b…e1a9' };
const FEEDS = MARKETS.map((m, i): [string, string, string] => [m, CHECKED[m] ?? `0${8 + (i % 2)}:${pad((i * 7) % 30 + 5)}`, SUMS[m] ?? sha(m + DEMO_DAY)]);

const chunks = <T,>(xs: T[], n = 200) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export async function seed(db: PrismaClient, today = DEMO_DAY) {
  const EOD = endOfDay(today);
  const next = addDays(today, 1);
  await db.$transaction(async (tx) => {
    // wipe in dependency order
    for (const m of ['reversal', 'sale', 'offer', 'listing', 'demandRequest', 'review', 'consent', 'idempotencyKey', 'auditEvent',
      'export', 'counter', 'rejectedRow', 'importBatch', 'priceObservation', 'feed', 'session', 'challenge', 'membership', 'user',
      'villageMarket', 'product', 'market', 'village'] as const) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (tx as any)[m].deleteMany();
    }
    await tx.village.createMany({ data: VILLAGE_ROWS.map((x) => ({ code: x.code, nameEn: x.en, nameMr: x.mr, taluka: x.taluka, district: x.district, eligibleFarmers: x.eligible, registeredFarmers: x.registered })) });
    await tx.market.createMany({ data: MARKET_ROWS.map(([code, nameEn, nameMr, district]) => ({ code, nameEn, nameMr, district })) });
    await tx.villageMarket.createMany({ data: VILLAGE_ROWS.flatMap((x) => MARKETS.map((m) => ({ villageCode: x.code, marketCode: m, isBenchmark: m === x.home }))) });
    await tx.product.createMany({ data: [
      ...CROP_ROWS.map(([code, cropEn, cropMr, variety, color]) => ({ code, crop: code, cropEn, cropMr, variety, grade: 'A', color })),
      { code: 'ONB', crop: 'ON', cropEn: 'Red onion', cropMr: 'लाल कांदा', variety: 'Red', grade: 'B', color: '#C8285F' },
    ] });

    const ids: Record<string, string> = {};
    const t0 = istTime(today, '08:00').getTime();
    for (const u of USERS) {
      const row = await tx.user.create({ data: { code: u.code, nameEn: u.nameEn, nameMr: u.nameMr, phoneMasked: u.mask, phoneLookup: sha(u.phone), color: u.color } });
      ids[u.code] = row.id;
      // Grants keep their listed order; the oldest one is the role a person signs in with.
      await tx.membership.createMany({ data: u.grants.map((g, i) => ({ userId: row.id, role: g[0], villageCode: g[1], state: g[2] ?? 'active', createdAt: new Date(t0 + i * 1000) })) });
    }

    const prices = generatePrices(today);
    const checked = Object.fromEntries(FEEDS.map(([m, at]) => [m, istTime(today, at)]));
    await tx.priceObservation.createMany({ data: prices.map((p) => ({ ...p, fetchedAt: checked[p.marketCode], batchId: `${p.marketCode}-1215` })) });
    await tx.feed.createMany({ data: FEEDS.map(([m]) => ({ marketCode: m, status: 'fresh', checkedAt: checked[m] })) });
    const accepted = (m: string) => prices.filter((p) => p.marketCode === m && p.tradeDate === today && p.modalPaise).length;
    await tx.importBatch.createMany({ data: FEEDS.map(([m, , sum]) => ({ id: `${m}-1215`, marketCode: m, checksum: sum, state: 'published', accepted: accepted(m), rejected: 0, rows: '[]', receivedAt: checked[m] })) });
    const y = addDays(today, -1);
    const stem = y.slice(5).replace('-', '');
    const badRows: Record<string, [string, string]> = {
      AKL: ['UNKNOWN_UNIT', `AKL,COTTON,LONG STAPLE,A,${y},min=90,modal=92,max=95,unit=INR/kg?`],
      KOP: ['UNMAPPED_PRODUCT', `KOP,JAGGERY POWDER,-,A,${y},min=5600,modal=5900,max=6200`],
      HNG: ['MIN_GT_MODAL', `HNG,TURMERIC,RAJAPURI,A,${y},min=15900,modal=14500,max=16200`],
      NGP: ['INVALID_DATE', 'NGP,ORANGE,NAGPUR,A,2026-14-12,min=2600,modal=3200,max=3800'],
    };
    await tx.importBatch.createMany({ data: FEEDS.map(([m, at]) => ({ id: `${m}-${stem}`, marketCode: m, checksum: sha(m + y), state: 'published',
      accepted: prices.filter((p) => p.marketCode === m && p.tradeDate === y && p.modalPaise).length, rejected: badRows[m] ? 1 : 0, rows: '[]', receivedAt: istTime(y, at) })) });
    await tx.rejectedRow.createMany({ data: Object.entries(badRows).map(([m, [reason, raw]], i) => ({ batchId: `${m}-${stem}`, rowNo: 4 + i * 3, reason, raw })) });

    const listings: Prisma.ListingCreateManyInput[] = [];
    const requests: Prisma.DemandRequestCreateManyInput[] = [];
    let li = 1;
    let ri = 1;
    const lot = (v: string, p: string, q: number, owner: string, extra: object = {}, day = today) =>
      listings.push({ code: 'L' + pad(li++), villageCode: v, productCode: p, day, totalCkg: q * 10000, openCkg: q * 10000, farmerId: ids[owner], actorId: ids[owner], expiresAt: endOfDay(day), ...extra });
    const want = (v: string, p: string, q: number, owner: string, expiresAt: Date = EOD, target: number | null = null, day = today) =>
      requests.push({ code: 'R' + pad(ri++), villageCode: v, productCode: p, day, totalCkg: q * 10000, openCkg: q * 10000, buyerId: ids[owner], expiresAt, targetPaise: target === null ? null : target * 100 });

    lot('PIM', 'ON', 10, 'F02', { notes: 'Dry, sorted, 50 kg bags' });
    lot('PIM', 'ON', 8, 'F03', { askPaise: 225000 });
    lot('PIM', 'ON', 7, 'F02', { status: 'withdrawn', reason: 'Crop kept for storage' });
    lot('PIM', 'TO', 20, 'F01', { askPaise: 150000, notes: 'Crates ready by 11:00' });
    lot('PIM', 'MZ', 30, 'F03', { notes: 'Moisture under 14%' });
    lot('DOR', 'ON', 25, 'F04');
    lot('DOR', 'TO', 14, 'F05');
    lot('DOR', 'MZ', 16, 'F05', { askPaise: 200000 });
    want('PIM', 'ON', 24, 'B01', istTime(today, '18:00'), 2300);
    want('PIM', 'ON', 18, 'B02', istTime(today, '20:00'));
    want('PIM', 'ON', 10, 'B01', istTime(today, '09:00')); // already expired: excluded (T03)
    want('PIM', 'TO', 20, 'B02', EOD, 1500);
    want('PIM', 'MZ', 22, 'B01');
    want('DOR', 'ON', 20, 'B01');
    want('DOR', 'TO', 18, 'B02');
    want('DOR', 'MZ', 25, 'B02');

    MORE.forEach(([v, p, sq, dq, note], i) => {
      const o = OWN[v];
      if (sq) {
        const a = Math.ceil(sq * 0.6);
        const parts = sq > 12 && o.length > 1 ? [a, sq - a] : [sq];
        parts.forEach((q, j) => lot(v, p, q, o[j % o.length], { askPaise: i % 3 ? null : r10(refRate(p) * 1.02) * 100, notes: j ? '' : note }));
      }
      if (dq) {
        const by = B01_VILLAGES.includes(v) && (i % 2 || !B02_VILLAGES.includes(v)) ? 'B01' : 'B02';
        want(v, p, dq, by, i % 4 ? EOD : istTime(today, '19:00'), i % 3 ? null : r10(refRate(p) * 0.98));
      }
    });
    TOMORROW.forEach(([v, p, sq, dq]) => {
      lot(v, p, sq, OWN[v][0], {}, next);
      want(v, p, dq, B01_VILLAGES.includes(v) ? 'B01' : 'B02', endOfDay(next), null, next);
    });

    /* ---------- statewide activity ---------- */
    const rnd = random(20261215);
    const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
    const money = (x: number) => r10(x) * 100;
    const events: { at: string; actor: string; action: string; target: string; villageCode: string; detail: string }[] = [];
    const clock = () => `0${between(6, 9)}:${pad(between(0, 59))}`;
    const note = (p: string) => pick(FARMING[p]);
    const offers: Prisma.OfferCreateManyInput[] = [];
    const sales: Prisma.SaleCreateManyInput[] = [];
    const reversals: Prisma.ReversalCreateManyInput[] = [];
    const madeAt = (n: number) => new Date(t0 + n * 1000);
    let qi = 1;
    let si = 1;
    const last = <T,>(xs: T[]) => xs[xs.length - 1];
    /** Private quote on an existing lot and request */
    const quote = (l: Prisma.ListingCreateManyInput, r: Prisma.DemandRequestCreateManyInput, q: number, rate: number, extra: object = {}) => {
      l.id ??= crypto.randomUUID();
      r.id ??= crypto.randomUUID();
      const until = new Date(Math.min(+new Date(l.expiresAt), +new Date(r.expiresAt), +istTime(l.day, '18:00')));
      offers.push({ id: crypto.randomUUID(), code: 'Q' + pad(qi), listingId: l.id, requestId: r.id, buyerId: r.buyerId, qtyCkg: q * 10000, ratePaise: r10(rate) * 100,
        pickup: rnd() < 0.7 ? 'farm_pickup' : 'delivered', expiresAt: until, createdAt: madeAt(qi++), ...extra });
      return last(offers);
    };
    /** A completed sale. Both records close unless something is left on them. */
    const sold = (v: string, p: string, owner: string, by: string, q: number, rate: number, day = today, left = 0, reversed = false) => {
      lot(v, p, q + left, owner, { notes: note(p) }, day);
      const l = last(listings);
      want(v, p, q, by, endOfDay(day), null, day);
      const r = last(requests);
      const o = quote(l, r, q, rate, { status: 'used' });
      const back = reversed ? q : 0;
      Object.assign(l, { openCkg: (left + back) * 10000, status: left || back ? 'open' : 'sold' });
      Object.assign(r, { openCkg: back * 10000, status: back ? 'open' : 'filled' });
      const gross = Math.round(q * o.ratePaise);
      const id = crypto.randomUUID();
      const code = 'S' + pad(si++);
      const home = prices.find((x) => x.productCode === p && x.marketCode === homeMarket(v) && x.tradeDate === day);
      sales.push({ id, code, offerId: o.id!, farmerId: l.farmerId, qtyCkg: q * 10000, ratePaise: o.ratePaise, grossPaise: gross, soldAt: istTime(day, '09:00'), benchmarkPaise: home?.modalPaise ?? null });
      if (reversed) reversals.push({ saleId: id, reviewerId: ids.O01, reason: 'Quantity entered twice', reversedAt: istTime(day, '09:30') });
      if (day === today && events.length < 110) events.push({ at: clock(), actor: owner, action: 'sale.record', target: code, villageCode: v, detail: `Sale ${code} confirmed on ${o.code}: ${q} q at ₹${o.ratePaise / 100} (farmer-reported)` });
    };
    const ago = (n: number) => addDays(today, -n);

    // Sunita Pawar (F01): open lots with live quotes, plus a week of history. Pimpali onion totals for today stay as in the BRD.
    const f01Tomato = listings.find((l) => l.code === 'L04')!;
    const tomatoWanted = requests.find((r) => r.code === 'R04')!;
    quote(f01Tomato, tomatoWanted, 12, 1520);
    want('PIM', 'TO', 15, 'B01', EOD, 1480);
    quote(f01Tomato, last(requests), 15, 1490);
    for (const [p, q, ask, bids] of [['SB', 16, 7600, [['B10', 10, 7520], ['B02', 16, 7450]]], ['WH', 10, 2950, [['B01', 8, 2900]]], ['GR', 9, 7300, [['B17', 9, 7150], ['B01', 6, 7050]]], ['JG', 12, null, [['B13', 12, 5150]]]] as [string, number, number | null, [string, number, number][]][]) {
      lot('PIM', p, q, 'F01', { askPaise: ask && ask * 100, notes: note(p) });
      const l = last(listings);
      for (const [by, n, rate] of bids) { want('PIM', p, n + 2, by, EOD, null); quote(l, last(requests), n, rate); }
    }
    lot('PIM', 'TR', 7, 'F01', { status: 'withdrawn', reason: 'Keeping for storage' });
    sold('PIM', 'ON', 'F01', 'B01', 14, 2260, ago(3));
    sold('PIM', 'MZ', 'F01', 'B02', 20, 2080, ago(2));
    sold('PIM', 'TO', 'F01', 'B02', 10, 1460, ago(5));
    sold('PIM', 'CP', 'F01', 'B01', 6, 5650, ago(6));
    // Pimpali sales today by other growers, for the GP desk
    sold('PIM', 'TO', 'F02', 'B02', 12, 1490);
    sold('PIM', 'SB', 'F03', 'B10', 10, 7480);
    sold('PIM', 'WH', GROWERS.PIM[0], 'B01', 8, 2890);
    sold('PIM', 'MZ', GROWERS.PIM[1], 'B01', 18, 2090);
    sold('PIM', 'JG', GROWERS.PIM[2], 'B13', 9, 5120);
    sold('PIM', 'CP', GROWERS.PIM[3], 'B02', 5, 5640, today, 0, true);

    /** A week of earlier sales, so the seven-day chart has a bar for most days. B01 and B02 are left out to keep their screens short. */
    const history = (v: string, p: string, rate: number) => {
      const [lo, hi] = LOT_Q[p] ?? [6, 35];
      const regulars = buyersIn(v).filter((b) => b !== 'B01' && b !== 'B02');
      for (let d = 6; d >= 1; d--) if (rnd() < 0.8) sold(v, p, pick(GROWERS[v]), pick(regulars), between(lo, hi), rate * (0.96 + rnd() * 0.06), ago(d));
    };
    for (const p of ['ON', 'TO', 'SB']) history('PIM', p, refRate(p));
    for (const [v, p] of MORE) if (v !== 'PIM') history(v, p, refRate(p));
    for (const v of ['DOR']) for (const p of ['ON', 'TO', 'MZ']) history(v, p, refRate(p));

    for (const vl of VILLAGE_ROWS) {
      const v = vl.code;
      const growers = GROWERS[v];
      const buyers = buyersIn(v);
      for (const p of vl.crops.split(' ')) {
        const [lo, hi] = LOT_Q[p] ?? [6, 35];
        const rate = refRate(p, vl.home);
        const specialist = buyers.filter((b) => b !== 'B01' && b !== 'B02');
        const lotsHere = between(2, 3);
        for (let i = 0; i < lotsHere; i++) {
          const owner = pick(growers);
          const q = between(lo, hi);
          lot(v, p, q, owner, { askPaise: rnd() < 0.6 ? money(rate * (1 + rnd() * 0.04)) : null, notes: note(p) });
          const l = last(listings);
          if (events.length < 60) events.push({ at: clock(), actor: owner, action: 'listing.publish', target: l.code, villageCode: v, detail: `Published ${l.code}: ${q * 100} kg ${p} in ${v}` });
          if (rnd() < 0.8) {
            const by = pick(i % 2 && specialist.length ? specialist : buyers);
            want(v, p, between(Math.ceil(q * 0.6), Math.ceil(q * 1.5)), by, rnd() < 0.7 ? EOD : istTime(today, '19:00'), rnd() < 0.5 ? r10(rate * (0.97 + rnd() * 0.03)) : null);
            const r = last(requests);
            if (rnd() < 0.55) quote(l, r, Math.min(q, r.openCkg / 10000), rate * (0.98 + rnd() * 0.05), { status: pick(['quoted', 'quoted', 'quoted', 'declined', 'withdrawn']) });
          }
        }
        if (v !== 'PIM') sold(v, p, pick(growers), pick(buyers), between(lo, hi), rate * (0.99 + rnd() * 0.05));
        if (rnd() < 0.6) sold(v, p, pick(growers), pick(buyers), between(lo, hi), rate * (0.97 + rnd() * 0.05), ago(between(1, 6)));
        if (v !== 'PIM') history(v, p, rate);
        if (rnd() < 0.5) {
          lot(v, p, between(lo, hi), pick(growers), { notes: note(p) }, next);
          want(v, p, between(lo, hi), pick(buyers), endOfDay(next), null, next);
        }
      }
    }
    for (const batch of chunks(listings)) await tx.listing.createMany({ data: batch.map((l, i) => ({ createdAt: madeAt(i), ...l })) });
    for (const batch of chunks(requests)) await tx.demandRequest.createMany({ data: batch });
    for (const batch of chunks(offers)) await tx.offer.createMany({ data: batch });
    for (const batch of chunks(sales)) await tx.sale.createMany({ data: batch });
    await tx.reversal.createMany({ data: reversals });

    await tx.counter.createMany({ data: [
      { name: 'listing', value: li }, { name: 'request', value: ri }, { name: 'offer', value: qi },
      { name: 'sale', value: si }, { name: 'review', value: 9 }, { name: 'consent', value: 1 },
    ] });
    const flagged = (p: string) => listings.find((l) => l.villageCode === 'PIM' && l.productCode === p && l.status !== 'sold' && l.farmerId !== ids.F01 && l.day === today)!.code;
    const app = (code: string, v: string, target: string, by: string, detail: string, extra: object = {}) => ({
      code, villageCode: v, kind: 'buyer_application', targetId: ids[target], actorId: ids[by], reason: 'New buyer application', detail, ...extra });
    await tx.review.createMany({ data: [
      app('RV01', 'PIM', 'B03', 'O02', 'GST certificate (simulated)'),
      app('RV02', 'KAT', 'B04', 'O01', 'APMC trader licence (simulated)'),
      app('RV03', 'SUP', 'B05', 'O02', 'GST certificate (simulated)', { state: 'approved', decision: 'approve', decidedBy: ids.O01 }),
      { code: 'RV04', villageCode: 'PIM', kind: 'flag', targetId: 'L05', actorId: ids.B02, reason: 'Possible phone number in note' },
      app('RV05', 'PIM', 'B30', 'O02', 'FSSAI licence (simulated)'),
      app('RV06', 'PIM', 'B31', 'O02', 'APMC trader licence (simulated)'),
      { code: 'RV07', villageCode: 'PIM', kind: 'flag', targetId: flagged('SB'), actorId: ids.B10, reason: 'Moisture looks higher than stated' },
      { code: 'RV08', villageCode: 'PIM', kind: 'flag', targetId: flagged('GR'), actorId: ids.B17, reason: 'Photo does not match the grade' },
    ] });
    const imports = FEEDS.map(([m, at]) => ({ at, actor: 'system', action: 'import.published', target: `${m}-1215`, villageCode: null, detail: `Imported ${m}-1215: ${accepted(m)} accepted, 0 rejected` }));
    await tx.auditEvent.createMany({ data: [...events, ...imports].sort((a, b) => a.at.localeCompare(b.at)).map((e) => ({ ...e, at: istTime(today, e.at) })) });
  }, { timeout: 60000 });
}
