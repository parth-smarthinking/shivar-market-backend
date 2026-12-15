import { addDays, endOfDay, istTime, sha } from './core.js';
import type { PrismaClient } from '../generated/prisma/client.js';

/** Demo fixtures from BRD §22. Fixed clock 15 Dec 2026 10:00 IST. All identities are fictional. */
export const DEMO_DAY = '2026-12-15';

const r10 = (x: number) => Math.round(x / 10) * 10;
const wd = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay();

export function generatePrices(today = DEMO_DAY) {
  const BASE: Record<string, Record<string, number>> = {
    ON: { BAR: 2200, PUN: 2350 },
    TO: { BAR: 1450, PUN: 1600 },
    MZ: { BAR: 2050, PUN: 2120 },
  };
  const rows: {
    marketCode: string; productCode: string; tradeDate: string; status: string;
    minPaise: number | null; modalPaise: number | null; maxPaise: number | null; sourceRef: string | null;
  }[] = [];
  for (const c in BASE)
    for (const m in BASE[c]) {
      const b = BASE[c][m];
      const sd = c.charCodeAt(0) * 0.7 + m.charCodeAt(1) * 0.3;
      for (let i = 29; i >= 0; i--) {
        const d = addDays(today, -i);
        const base = { marketCode: m, productCode: c, tradeDate: d };
        if (i >= 7 && wd(d) === 0) { rows.push({ ...base, status: 'closed', minPaise: null, modalPaise: null, maxPaise: null, sourceRef: null }); continue; }
        if (i === 18 && m === 'PUN' && c === 'TO') { rows.push({ ...base, status: 'missing', minPaise: null, modalPaise: null, maxPaise: null, sourceRef: null }); continue; }
        const mod = i === 0 ? b : r10(b * (1 + Math.sin(i * 1.1 + sd) * 0.05 + Math.cos(i * 0.31 + sd) * 0.035 + i * 0.0025));
        rows.push({ ...base, status: 'ok', minPaise: r10(mod * 0.9) * 100, modalPaise: mod * 100, maxPaise: r10(mod * 1.09) * 100,
          sourceRef: `${m}-${d.slice(5).replace('-', '')}-${c}` });
      }
    }
  for (let i = 6; i >= 0; i--) {
    const d = addDays(today, -i);
    const mod = i === 0 ? 1780 : r10(1780 * (1 + Math.sin(i * 1.7) * 0.05));
    rows.push({ marketCode: 'PUN', productCode: 'ONB', tradeDate: d, status: 'ok', minPaise: r10(mod * 0.9) * 100,
      modalPaise: mod * 100, maxPaise: r10(mod * 1.08) * 100, sourceRef: `PUN-${d.slice(5).replace('-', '')}-ONB` });
  }
  return rows;
}

export const USERS = [
  { code: 'F01', nameEn: 'Sunita Pawar', nameMr: 'सुनीता पवार', phone: '+919800000421', mask: '+91 98✱✱✱✱ 0421', color: '#5FE08F', grants: [['farmer', 'PIM']] },
  { code: 'F02', nameEn: 'Ganesh Jadhav', nameMr: 'गणेश जाधव', phone: '+919800000422', mask: '+91 98✱✱✱✱ 0422', color: '#5FE08F', grants: [['farmer', 'PIM']] },
  { code: 'F03', nameEn: 'Asha Shinde', nameMr: 'आशा शिंदे', phone: '+919800000423', mask: '+91 98✱✱✱✱ 0423', color: '#5FE08F', grants: [['farmer', 'PIM']] },
  { code: 'F04', nameEn: 'Vijay More', nameMr: 'विजय मोरे', phone: '+919800000424', mask: '+91 98✱✱✱✱ 0424', color: '#5FE08F', grants: [['farmer', 'DOR']] },
  { code: 'F05', nameEn: 'Lata Gaikwad', nameMr: 'लता गायकवाड', phone: '+919800000425', mask: '+91 98✱✱✱✱ 0425', color: '#5FE08F', grants: [['farmer', 'DOR']] },
  { code: 'B01', nameEn: 'Shree Ganesh Traders', nameMr: 'श्री गणेश ट्रेडर्स', phone: '+919700001180', mask: '+91 97✱✱✱✱ 1180', color: '#6CB8FF', grants: [['buyer', 'PIM'], ['buyer', 'DOR']] },
  { code: 'B02', nameEn: 'Baramati Fresh Co.', nameMr: 'बारामती फ्रेश कं.', phone: '+919000007712', mask: '+91 90✱✱✱✱ 7712', color: '#8FD3FF', grants: [['buyer', 'PIM'], ['buyer', 'DOR']] },
  { code: 'B03', nameEn: 'Kisan Agro Mart', nameMr: 'किसान ॲग्रो मार्ट', phone: '+919100005501', mask: '+91 91✱✱✱✱ 5501', color: '#8FD3FF', grants: [['buyer', 'PIM', 'pending']] },
  { code: 'O01', nameEn: 'Rahul Kadam', nameMr: 'राहुल कदम', phone: '+919400003305', mask: '+91 94✱✱✱✱ 3305', color: '#F6C45D', grants: [['gp', 'PIM']] },
  { code: 'O02', nameEn: 'Priya Salunkhe', nameMr: 'प्रिया साळुंखे', phone: '+919400003306', mask: '+91 94✱✱✱✱ 3306', color: '#F6C45D', grants: [['gp', 'PIM']] },
  { code: 'A01', nameEn: 'Meera Joshi', nameMr: 'मीरा जोशी', phone: '+919900006620', mask: '+91 99✱✱✱✱ 6620', color: '#FF6E99', grants: [['admin', '*']] },
] as const;

export async function seed(db: PrismaClient, today = DEMO_DAY) {
  const EOD = endOfDay(today);
  await db.$transaction(async (tx) => {
    // wipe in dependency order
    for (const m of ['reversal', 'sale', 'offer', 'listing', 'demandRequest', 'review', 'consent', 'idempotencyKey', 'auditEvent',
      'export', 'counter', 'rejectedRow', 'importBatch', 'priceObservation', 'feed', 'session', 'challenge', 'membership', 'user',
      'villageMarket', 'product', 'market', 'village'] as const) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (tx as any)[m].deleteMany();
    }
    await tx.village.createMany({ data: [
      { code: 'PIM', nameEn: 'Pimpali', nameMr: 'पिंपळी', taluka: 'Baramati', district: 'Pune', eligibleFarmers: 420 },
      { code: 'DOR', nameEn: 'Dorlewadi', nameMr: 'डोर्लेवाडी', taluka: 'Baramati', district: 'Pune', eligibleFarmers: null },
    ] });
    await tx.market.createMany({ data: [
      { code: 'BAR', nameEn: 'Baramati APMC', nameMr: 'बारामती बाजार समिती', district: 'Pune' },
      { code: 'PUN', nameEn: 'Pune APMC', nameMr: 'पुणे बाजार समिती', district: 'Pune' },
    ] });
    await tx.villageMarket.createMany({ data: [
      { villageCode: 'PIM', marketCode: 'BAR', isBenchmark: true }, { villageCode: 'PIM', marketCode: 'PUN' },
      { villageCode: 'DOR', marketCode: 'BAR', isBenchmark: true }, { villageCode: 'DOR', marketCode: 'PUN' },
    ] });
    await tx.product.createMany({ data: [
      { code: 'ON', crop: 'ON', cropEn: 'Red onion', cropMr: 'लाल कांदा', variety: 'Red', grade: 'A', color: '#C8285F' },
      { code: 'ONB', crop: 'ON', cropEn: 'Red onion', cropMr: 'लाल कांदा', variety: 'Red', grade: 'B', color: '#C8285F' },
      { code: 'TO', crop: 'TO', cropEn: 'Tomato', cropMr: 'टोमॅटो', variety: 'Hybrid', grade: 'A', color: '#E5533D' },
      { code: 'MZ', crop: 'MZ', cropEn: 'Yellow maize', cropMr: 'पिवळा मका', variety: 'Yellow', grade: 'A', color: '#E3A21A' },
    ] });
    const ids: Record<string, string> = {};
    for (const u of USERS) {
      const row = await tx.user.create({ data: { code: u.code, nameEn: u.nameEn, nameMr: u.nameMr, phoneMasked: u.mask, phoneLookup: sha(u.phone), color: u.color } });
      ids[u.code] = row.id;
      for (const g of u.grants) await tx.membership.create({ data: { userId: row.id, role: g[0], villageCode: g[1], state: g[2] ?? 'active' } });
    }
    const fetchedAt = istTime(today, '09:40');
    await tx.priceObservation.createMany({ data: generatePrices(today).map((p) => ({ ...p, fetchedAt, batchId: `${p.marketCode}-1215` })) });
    await tx.feed.createMany({ data: [
      { marketCode: 'BAR', status: 'fresh', checkedAt: istTime(today, '09:40') },
      { marketCode: 'PUN', status: 'fresh', checkedAt: istTime(today, '09:55') },
    ] });
    await tx.importBatch.createMany({ data: [
      { id: 'BAR-1215', marketCode: 'BAR', checksum: '9f3a51c21e', state: 'published', accepted: 21, rejected: 0, rows: '[]', receivedAt: istTime(today, '09:40') },
      { id: 'PUN-1215', marketCode: 'PUN', checksum: '4be1c907d9', state: 'published', accepted: 28, rejected: 0, rows: '[]', receivedAt: istTime(today, '09:55') },
    ] });
    const L = (code: string, v: string, p: string, kg: number, owner: string, extra: object = {}) => ({
      code, villageCode: v, productCode: p, day: today, totalCkg: kg * 100, openCkg: kg * 100, farmerId: ids[owner], actorId: ids[owner], expiresAt: EOD, ...extra });
    await tx.listing.createMany({ data: [
      L('L01', 'PIM', 'ON', 1000, 'F02', { notes: 'Dry, sorted, 50 kg bags' }),
      L('L02', 'PIM', 'ON', 800, 'F03', { askPaise: 225000 }),
      L('L03', 'PIM', 'ON', 700, 'F02', { status: 'withdrawn', reason: 'Crop kept for storage' }),
      L('L04', 'PIM', 'TO', 2000, 'F01', { askPaise: 150000, notes: 'Crates ready by 11:00' }),
      L('L05', 'PIM', 'MZ', 3000, 'F03', { notes: 'Moisture under 14%' }),
      L('L06', 'DOR', 'ON', 2500, 'F04'),
      L('L07', 'DOR', 'TO', 1400, 'F05'),
      L('L08', 'DOR', 'MZ', 1600, 'F05', { askPaise: 200000 }),
    ] });
    const R = (code: string, v: string, p: string, kg: number, owner: string, exp: Date, target: number | null = null) => ({
      code, villageCode: v, productCode: p, day: today, totalCkg: kg * 100, openCkg: kg * 100, buyerId: ids[owner], expiresAt: exp, targetPaise: target });
    await tx.demandRequest.createMany({ data: [
      R('R01', 'PIM', 'ON', 2400, 'B01', istTime(today, '18:00'), 230000),
      R('R02', 'PIM', 'ON', 1800, 'B02', istTime(today, '20:00')),
      R('R03', 'PIM', 'ON', 1000, 'B01', istTime(today, '09:00')), // already expired: excluded (T03)
      R('R04', 'PIM', 'TO', 2000, 'B02', EOD, 150000),
      R('R05', 'PIM', 'MZ', 2200, 'B01', EOD),
      R('R06', 'DOR', 'ON', 2000, 'B01', EOD),
      R('R07', 'DOR', 'TO', 1800, 'B02', EOD),
      R('R08', 'DOR', 'MZ', 2500, 'B02', EOD),
    ] });
    await tx.counter.createMany({ data: [
      { name: 'listing', value: 9 }, { name: 'request', value: 9 }, { name: 'offer', value: 1 },
      { name: 'sale', value: 1 }, { name: 'review', value: 3 }, { name: 'consent', value: 1 },
    ] });
    await tx.review.createMany({ data: [
      { code: 'RV01', villageCode: 'PIM', kind: 'buyer_application', targetId: ids.B03, actorId: ids.O02, reason: 'New buyer application', detail: 'Kisan Agro Mart · GST certificate (simulated)' },
      { code: 'RV02', villageCode: 'PIM', kind: 'flag', targetId: 'L05', actorId: ids.B02, reason: 'Possible phone number in note' },
    ] });
    await tx.auditEvent.createMany({ data: [
      { actor: 'system', action: 'import.published', target: 'BAR-1215', reason: '21 accepted, 0 rejected', at: istTime(today, '09:40') },
      { actor: 'system', action: 'import.published', target: 'PUN-1215', reason: '28 accepted, 0 rejected', at: istTime(today, '09:55') },
    ] });
  }, { timeout: 30000 });
}
