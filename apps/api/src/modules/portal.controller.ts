import { Controller, Get, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public, type Principal } from '../common/auth.js';
import { CROP_ROWS, MARKET_ROWS, VILLAGE_ROWS } from '../common/catalogue.js';
import { activity, boards } from '../common/balance.js';
import { IDENTITIES, MARKETS, NOW, TODAY, VILLAGES, addDays, inr, reqId, toIst } from '../common/core.js';
import { PrismaService } from '../common/prisma.service.js';
import type { DemandRequest, Listing, Offer } from '../generated/prisma/client.js';

const num = (paise: number | null | undefined) => (paise == null ? null : Number(inr(paise)));
const local = (d: Date) => toIst(d)!.slice(0, 16); // 2026-12-15T18:00, IST wall clock
const lotView = (l: Listing, names?: Map<string, string>) => ({
  id: l.code, gp: l.villageCode, pr: l.productCode, day: l.day, total: l.totalCkg / 100, open: l.openCkg / 100, st: l.status, hid: l.hidden,
  exp: local(l.expiresAt), ask: num(l.askPaise), notes: l.notes,
  ...(names ? { own: names.get(l.farmerId), act: names.get(l.actorId), why: l.reason ?? undefined, ver: l.version } : {}),
});
const requestView = (r: DemandRequest, own: string) => ({
  id: r.code, gp: r.villageCode, pr: r.productCode, day: r.day, total: r.totalCkg / 100, open: r.openCkg / 100,
  st: r.status === 'filled' ? 'closed' : r.status, own, exp: local(r.expiresAt), tgt: num(r.targetPaise), ver: r.version,
});
const QUOTE_STATE: Record<string, string> = { quoted: 'open', invalidated: 'closed' };
const quoteView = (o: Offer & { listing: Listing; request: DemandRequest }, by?: string) => ({
  id: o.code, lot: o.listing.code, req: o.request.code, by, rate: num(o.ratePaise)!, kg: o.qtyCkg / 100,
  terms: o.pickup === 'farm_pickup' ? 'farm' : 'market', exp: local(o.expiresAt), st: QUOTE_STATE[o.status] ?? o.status,
});
/** L99 before L100 */
const seq = (a: { id: string }, b: { id: string }) => Number(a.id.slice(1)) - Number(b.id.slice(1));
const shortSum = (s: string) => (s.length <= 10 ? s : `${s.slice(0, 4)}…${s.slice(-4)}`);

/** Read models for the web portal. Each role only receives what its own screens show. */
@ApiTags('portal')
@Public()
@Controller('portal')
export class PortalController {
  constructor(private prisma: PrismaService) {}

  @Get('prices')
  @ApiOperation({ summary: 'S01: 30 days of observations for every market and crop, used by the board, ticker and trend chart' })
  async prices() {
    const db = this.prisma.db;
    const today = TODAY();
    const [rows, products] = await Promise.all([
      db.priceObservation.findMany({ where: { current: true, tradeDate: { gte: addDays(today, -29), lte: today } }, orderBy: { tradeDate: 'asc' } }),
      db.product.findMany(),
    ]);
    const product = new Map(products.map((p) => [p.code, p]));
    return {
      data: rows.map((o) => ({
        c: product.get(o.productCode)!.crop, g: product.get(o.productCode)!.grade, m: o.marketCode, d: o.tradeDate,
        ...(o.status === 'ok' ? { min: num(o.minPaise), mod: num(o.modalPaise), max: num(o.maxPaise), src: o.sourceRef } : { [o.status]: 1 }),
      })),
      catalogue: {
        villages: VILLAGE_ROWS.map((x) => ({ code: x.code, en: x.en, mr: x.mr, home: x.home, main: x.crops.split(' ')[0] })),
        markets: MARKET_ROWS.map(([code, en, mr]) => ({ code, en, mr })),
        crops: CROP_ROWS.map(([code, en, mr, variety, color]) => ({ code, en, mr, variety, color })),
      },
      meta: { requestId: reqId() },
    };
  }

  @Get('state')
  @ApiOperation({ summary: 'Everything the signed-in role may see. Visitors get village totals, feeds and the demo identities only.' })
  async state(@Req() req: Request & { principal?: Principal }) {
    const db = this.prisma.db;
    const p = req.principal;
    const [bal, act, feeds, people] = await Promise.all([
      boards(db),
      activity(db, TODAY(), addDays(TODAY(), -6)),
      db.feed.findMany(),
      db.user.findMany({ where: { code: { in: [...IDENTITIES] } }, include: { memberships: { where: { state: 'active' }, orderBy: { createdAt: 'asc' } } } }),
    ]);
    const villagesOf = (codes: string[]) => (codes.includes('*') ? [...VILLAGES] : [...new Set(codes)]);
    const identities = people
      .sort((a, b) => IDENTITIES.indexOf(a.code as 'F01') - IDENTITIES.indexOf(b.code as 'F01'))
      .map((u) => {
        const role = u.memberships[0]?.role ?? 'visitor';
        return { id: u.code, role, en: u.nameEn, mr: u.nameMr, ph: u.phoneMasked, c: u.color, gps: villagesOf(u.memberships.filter((m) => m.role === role).map((m) => m.villageCode)) };
      });
    const base = {
      user: null as string | null, role: 'visitor', csrf: null as string | null, clock: toIst(NOW()),
      bal: Object.fromEntries(Object.entries(bal).map(([k, b]) => [k, { s: b.s / 100, d: b.d / 100, sold: b.sold / 100 }])),
      act,
      feeds: Object.fromEntries(MARKETS.map((m) => { const f = feeds.find((x) => x.marketCode === m); return [m, { st: f?.status ?? 'unavailable', chk: f ? local(f.checkedAt).slice(11) : '' }]; })),
      identities,
    };
    if (!p) return { data: base };

    const [me, session] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: p.userId }, include: { memberships: { where: { state: 'active', role: p.role } } } }),
      db.session.findUniqueOrThrow({ where: { id: p.sessionId } }),
    ]);
    const own = { ...base, user: p.code, role: p.role, csrf: session.csrf, village: p.village, consent: { notice: me.privacyNotice, assist: me.allowAssist } };
    if (p.role === 'farmer') return { data: { ...own, ...(await this.farmer(p)) } };
    if (p.role === 'buyer') return { data: { ...own, ...(await this.buyer(p, me.memberships.map((m) => m.villageCode))) } };
    if (p.role === 'gp') return { data: { ...own, ...(await this.operator(p)) } };
    return { data: { ...own, ...(await this.admin()) } };
  }

  private async farmer(p: Principal) {
    const db = this.prisma.db;
    const lots = await db.listing.findMany({ where: { farmerId: p.userId }, orderBy: { code: 'asc' } });
    const [offers, users, sales] = await Promise.all([
      db.offer.findMany({ where: { listingId: { in: lots.map((l) => l.id) } }, include: { listing: true, request: true }, orderBy: { createdAt: 'asc' } }),
      db.user.findMany({ where: { OR: [{ id: p.userId }, { memberships: { some: { role: { in: ['buyer', 'gp'] } } } }] }, select: { id: true, code: true, nameEn: true, nameMr: true } }),
      db.sale.findMany({ where: { farmerId: p.userId }, include: { offer: { include: { listing: true } }, reversal: true }, orderBy: { code: 'asc' } }),
    ]);
    const code = new Map(users.map((u) => [u.id, u.code]));
    return {
      lots: lots.map((l) => lotView(l, code)).sort(seq),
      quotes: offers.map((o) => quoteView(o, code.get(o.buyerId))),
      people: users.filter((u) => offers.some((o) => o.buyerId === u.id)).map((u) => ({ id: u.code, en: u.nameEn, mr: u.nameMr })),
      // Only what is left on a request linked to a quote this farmer received: it caps the quantity of a sale.
      reqs: [...new Map(offers.map((o) => [o.request.code, { id: o.request.code, open: o.request.openCkg / 100 }])).values()],
      sales: sales.map((s) => ({ id: s.code, q: s.offer.code, lot: s.offer.listing.code, gp: s.offer.listing.villageCode, pr: s.offer.listing.productCode, day: s.offer.listing.day, kg: s.qtyCkg / 100, rate: num(s.ratePaise), rev: !!s.reversal })),
    };
  }

  /** Buyers never receive the farmer behind a lot, nor another buyer's quotes. */
  private async buyer(p: Principal, villages: string[]) {
    const db = this.prisma.db;
    const offers = await db.offer.findMany({ where: { buyerId: p.userId }, include: { listing: true, request: true }, orderBy: { createdAt: 'asc' } });
    const [lots, reqs] = await Promise.all([
      db.listing.findMany({
        where: { OR: [{ villageCode: { in: villages }, status: 'open', hidden: false, expiresAt: { gt: NOW() }, openCkg: { gt: 0 } }, { id: { in: offers.map((o) => o.listingId) } }] },
        orderBy: { createdAt: 'asc' },
      }),
      db.demandRequest.findMany({ where: { buyerId: p.userId }, orderBy: { createdAt: 'asc' } }),
    ]);
    return {
      lots: lots.map((l) => lotView(l)).sort(seq),
      reqs: reqs.map((r) => requestView(r, p.code)).sort(seq),
      quotes: offers.map((o) => quoteView(o, p.code)),
    };
  }

  private async operator(p: Principal) {
    const db = this.prisma.db;
    const operators = await db.membership.findMany({ where: { role: 'gp', villageCode: p.village }, select: { userId: true } });
    const [village, buyers, reviews, users, sales, consent] = await Promise.all([
      db.village.findUniqueOrThrow({ where: { code: p.village } }),
      db.membership.count({ where: { villageCode: p.village, role: 'buyer', state: 'active' } }),
      db.review.findMany({
        where: { OR: [{ villageCode: p.village }, { kind: 'buyer_application', actorId: { in: operators.map((o) => o.userId) } }] },
        orderBy: { code: 'asc' },
      }),
      db.user.findMany({ select: { id: true, code: true, nameEn: true, nameMr: true } }),
      db.sale.findMany({ where: { offer: { listing: { villageCode: p.village } } }, include: { offer: { include: { listing: true } }, reversal: true }, orderBy: { code: 'asc' } }),
      db.consent.findFirst({ where: { actorId: p.userId, villageCode: p.village, usedAt: null, expiresAt: { gt: NOW() } } }),
    ]);
    const user = new Map(users.map((u) => [u.id, u]));
    const flags = reviews.filter((r) => r.kind === 'flag');
    const lots = await db.listing.findMany({ where: { code: { in: flags.map((f) => f.targetId) } } });
    return {
      cov: { n: village.registeredFarmers, d: village.eligibleFarmers },
      buyers,
      apps: reviews.filter((r) => r.kind === 'buyer_application').map((r) => ({
        id: user.get(r.targetId)?.code ?? r.targetId, review: r.code, name: user.get(r.targetId)?.nameEn ?? '', gp: r.villageCode, by: user.get(r.actorId)?.code ?? '', proof: r.detail,
        st: r.state === 'approved' ? 'verified' : r.state,
      })),
      flags: flags.map((f) => ({ id: f.code, lot: f.targetId, why: f.reason })),
      lots: lots.map((l) => lotView(l)),
      sales: sales.map((s) => ({ id: s.code, gp: p.village, pr: s.offer.listing.productCode, day: s.offer.listing.day, kg: s.qtyCkg / 100, rate: num(s.ratePaise), rev: !!s.reversal })),
      assist: consent ? { f: user.get(consent.ownerId)!.code, code: consent.code } : null,
    };
  }

  private async admin() {
    const db = this.prisma.db;
    const [batches, grants, audit] = await Promise.all([
      db.importBatch.findMany({ include: { rejectedRows: { orderBy: { rowNo: 'asc' } } } }),
      db.membership.findMany({ where: { state: 'active', user: { code: { in: [...IDENTITIES] } } }, include: { user: true }, orderBy: { createdAt: 'asc' } }),
      db.auditEvent.findMany({ orderBy: { seq: 'desc' }, take: 200 }),
    ]);
    // Opening batch of every feed first, later files after them in arrival order.
    const today = '-' + TODAY().slice(5).replace('-', '');
    const rank = (b: { id: string; marketCode: string }) => (b.id.endsWith(today) ? MARKETS.indexOf(b.marketCode) : MARKETS.length);
    batches.sort((a, b) => rank(a) - rank(b) || a.receivedAt.getTime() - b.receivedAt.getTime() || a.id.localeCompare(b.id));
    const byRole = new Map<string, { u: string; role: string; gp: string[] }>();
    for (const g of grants) {
      const k = `${g.user.code}|${g.role}`;
      if (!byRole.has(k)) byRole.set(k, { u: g.user.code, role: g.role, gp: [] });
      byRole.get(k)!.gp.push(g.villageCode === '*' ? 'All' : g.villageCode);
    }
    return {
      batches: batches.map((b) => ({ id: b.id, m: b.marketCode, sum: shortSum(b.checksum), acc: b.accepted, rej: b.rejected, t: local(b.receivedAt).slice(11) })),
      quar: batches.flatMap((b) => b.rejectedRows.map((r) => ({ b: b.id, m: b.marketCode, row: r.rowNo, reason: r.reason, raw: r.raw }))),
      grants: [...byRole.values()].sort((a, b) => IDENTITIES.indexOf(a.u as 'F01') - IDENTITIES.indexOf(b.u as 'F01')).map((g) => ({ ...g, gp: g.gp.join(', ') })),
      audit: audit.map((a) => ({ t: local(a.at).slice(11), a: a.actor, e: a.detail ?? [a.action, a.target, a.reason].filter(Boolean).join(' · ') })),
    };
  }
}
