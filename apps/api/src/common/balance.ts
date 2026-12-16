import { NOW } from './core.js';
import type { Tx } from './prisma.service.js';

/** BA-01: sum remaining kg on visible, open, unexpired lots and requests for one GP, product and day. */
export async function balance(db: Tx, village: string, product: string, day: string) {
  const now = NOW();
  const where = { villageCode: village, productCode: product, day, status: 'open', expiresAt: { gt: now } };
  const [s, d, sold] = await Promise.all([
    db.listing.aggregate({ _sum: { openCkg: true }, where: { ...where, hidden: false } }),
    db.demandRequest.aggregate({ _sum: { openCkg: true }, where }),
    db.sale.aggregate({
      _sum: { qtyCkg: true },
      where: { reversal: null, offer: { listing: { villageCode: village, productCode: product, day } } },
    }),
  ]);
  const supply = s._sum.openCkg ?? 0;
  const demand = d._sum.openCkg ?? 0;
  return { supplyCkg: supply, demandCkg: demand, gapCkg: demand - supply, soldCkg: sold._sum.qtyCkg ?? 0 };
}

/** Every village, crop and day with activity in one pass, keyed "PIM|ON|2026-12-15". Same rules as balance(). */
export async function boards(db: Tx) {
  const now = NOW();
  const by = ['villageCode', 'productCode', 'day'] as const;
  const where = { status: 'open', expiresAt: { gt: now } };
  const [s, d, sales] = await Promise.all([
    db.listing.groupBy({ by: [...by], _sum: { openCkg: true }, where: { ...where, hidden: false } }),
    db.demandRequest.groupBy({ by: [...by], _sum: { openCkg: true }, where }),
    db.sale.findMany({ where: { reversal: null }, select: { qtyCkg: true, offer: { select: { listing: { select: { villageCode: true, productCode: true, day: true } } } } } }),
  ]);
  const out: Record<string, { s: number; d: number; sold: number }> = {};
  const at = (r: { villageCode: string; productCode: string; day: string }) => (out[`${r.villageCode}|${r.productCode}|${r.day}`] ??= { s: 0, d: 0, sold: 0 });
  for (const r of s) at(r).s += r._sum.openCkg ?? 0;
  for (const r of d) at(r).d += r._sum.openCkg ?? 0;
  for (const r of sales) at(r.offer.listing).sold += r.qtyCkg;
  return out;
}

/**
 * Public activity figures per village and crop for the balance card. Averages are withheld below a minimum
 * number of records so that no single farmer's asking price or sale value can be read from them.
 */
export async function activity(db: Tx, today: string, from: string) {
  const open = { status: 'open', expiresAt: { gt: NOW() }, openCkg: { gt: 0 }, day: today };
  const [lots, reqs, sales] = await Promise.all([
    db.listing.findMany({ where: { ...open, hidden: false }, select: { villageCode: true, productCode: true, farmerId: true, askPaise: true } }),
    db.demandRequest.findMany({ where: open, select: { villageCode: true, productCode: true, buyerId: true } }),
    db.sale.findMany({ where: { reversal: null, offer: { listing: { day: { gte: from, lte: today } } } }, select: { qtyCkg: true, grossPaise: true, offer: { select: { listing: { select: { villageCode: true, productCode: true } } } } } }),
  ]);
  type Row = { lots: number; farmers: Set<string>; buyers: Set<string>; reqs: number; asks: number[]; sales: number; q: number; value: number };
  const rows: Record<string, Row> = {};
  const at = (r: { villageCode: string; productCode: string }) => (rows[`${r.villageCode}|${r.productCode}`] ??= { lots: 0, farmers: new Set(), buyers: new Set(), reqs: 0, asks: [], sales: 0, q: 0, value: 0 });
  for (const l of lots) { const r = at(l); r.lots++; r.farmers.add(l.farmerId); if (l.askPaise) r.asks.push(l.askPaise); }
  for (const x of reqs) { const r = at(x); r.reqs++; r.buyers.add(x.buyerId); }
  for (const s of sales) { const r = at(s.offer.listing); r.sales++; r.q += s.qtyCkg; r.value += s.grossPaise; }
  return Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, {
    lots: r.lots, farmers: r.farmers.size, reqs: r.reqs, buyers: r.buyers.size, sales: r.sales,
    ask: r.asks.length >= 2 ? Math.round(r.asks.reduce((a, b) => a + b, 0) / r.asks.length / 100) : null,
    rate: r.sales >= 3 && r.q ? Math.round((r.value * 100) / r.q) : null,
  }]));
}
