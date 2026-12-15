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
