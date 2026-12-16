import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Me, Roles, type Principal } from '../common/auth.js';
import { balance } from '../common/balance.js';
import {
  ApiError, MARKETS, homeMarket, NOW, PRODUCTS, TODAY, audit, endOfDay, grossPaise, hasContact, inr, isDay, istTime, kgStr, nextCode, notFound,
  parse, plainKg, plainQ, plainRs, qStr, reqId, toCkg, toIst, toPaise,
} from '../common/core.js';
import { idempotent } from '../common/idempotency.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import type { DemandRequest, Listing, Offer } from '../generated/prisma/client.js';

const dayRe = z.string().refine(isDay, 'INVALID_DATE');
const LIMIT_CKG = 500 * 10000; // village limit for one lot or request
const expiry = (day: string, v?: string | null) => {
  const at = !v ? endOfDay(day) : /^\d{2}:\d{2}$/.test(v) ? istTime(day, v) : new Date(v);
  if (Number.isNaN(at.getTime())) throw new ApiError(422, 'INVALID_EXPIRY', { field: 'expiresAt' });
  return at;
};
const withinLimit = (ckg: number) => {
  if (ckg > LIMIT_CKG) throw new ApiError(422, 'QUANTITY_ABOVE_LIMIT', { field: 'quantity', maxQ: '500' });
};
const offerState = (o: Offer) => (o.status === 'quoted' && o.expiresAt <= NOW() ? 'expired' : o.status);
const ifMatch = (h: string | undefined, version: number) => {
  if (h !== undefined && h.replace(/"/g, '') !== String(version)) throw new ApiError(412, 'STALE_VERSION', { version });
};

export function listingView(l: Listing, owner = true) {
  return {
    id: l.code, village: l.villageCode, product: l.productCode, day: l.day,
    totalQ: qStr(l.totalCkg), openQ: qStr(l.openCkg), openKg: kgStr(l.openCkg), soldQ: qStr(l.totalCkg - l.openCkg),
    ask: inr(l.askPaise), notes: l.notes, expiresAt: toIst(l.expiresAt),
    state: l.status === 'open' && l.hidden ? 'hidden' : l.status === 'open' && l.expiresAt <= NOW() ? 'expired' : l.status,
    ...(owner ? { reason: l.reason, version: l.version, assisted: l.actorId !== l.farmerId } : {}),
  };
}
function requestView(r: DemandRequest) {
  return {
    id: r.code, village: r.villageCode, product: r.productCode, day: r.day, totalQ: qStr(r.totalCkg), openQ: qStr(r.openCkg),
    target: inr(r.targetPaise), expiresAt: toIst(r.expiresAt), version: r.version,
    state: r.status === 'open' && r.expiresAt <= NOW() ? 'expired' : r.status,
  };
}

async function invalidateExcess(tx: Tx, where: { listingId?: string; requestId?: string }, openCkg: number, actor: string) {
  const hit = await tx.offer.findMany({ where: { ...where, status: 'quoted', qtyCkg: { gt: openCkg } } });
  for (const o of hit) {
    await tx.offer.update({ where: { id: o.id }, data: { status: 'invalidated', version: { increment: 1 } } });
    await audit(tx, actor, 'offer.invalidated', o.code, null, 'Quantity no longer available');
  }
}

@ApiTags('portal')
@Controller()
export class TradeController {
  constructor(private prisma: PrismaService) {}

  /** Villages where this person holds an active grant for their current role. */
  private async villages(p: Principal) {
    const rows = await this.prisma.db.membership.findMany({ where: { userId: p.userId, role: p.role, state: 'active' } });
    return rows.map((m) => m.villageCode);
  }
  private async granted(p: Principal, village?: string) {
    const v = village ?? p.village;
    if (!(await this.villages(p)).includes(v)) throw new ApiError(403, 'OTHER_GP');
    return v;
  }

  /* ---------------- listings (S04, S05, S06) ---------------- */
  @Post('listings')
  @Roles('farmer', 'gp')
  @ApiOperation({ summary: 'Publish a lot. Requires Idempotency-Key. GP operators need a farmer consent code.' })
  async createListing(@Me() p: Principal, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    const b = parse(
      z.object({
        product: z.enum(PRODUCTS), day: dayRe, quantity: z.union([z.string(), z.number()]),
        unit: z.enum(['q', 'kg']), ask: z.union([z.string(), z.number()]).nullish(), notes: z.string().max(250).default(''),
        expiresAt: z.string().nullish(), consent: z.string().optional(), village: z.string().optional(),
      }),
      body,
    );
    const village = await this.granted(p, b.village);
    const totalCkg = toCkg(b.quantity, b.unit);
    withinLimit(totalCkg);
    const askPaise = b.ask === null || b.ask === undefined || b.ask === '' ? null : toPaise(b.ask, 'ask');
    if (b.day < TODAY()) throw new ApiError(422, 'PAST_DAY', { field: 'day' });
    if (hasContact(b.notes)) throw new ApiError(422, 'CONTACT_IN_NOTES', { field: 'notes' });
    const exp = expiry(b.day, b.expiresAt);
    if (exp <= NOW()) throw new ApiError(422, 'EXPIRY_IN_PAST', { field: 'expiresAt' });

    return idempotent(this.prisma, p.userId, 'POST /listings', key, b, async (tx) => {
      let farmerId = p.userId;
      if (p.role === 'gp') {
        const c = b.consent ? await tx.consent.findUnique({ where: { code: b.consent } }) : null;
        if (!c || c.actorId !== p.userId || c.villageCode !== p.village || c.usedAt || c.expiresAt <= NOW())
          throw new ApiError(403, 'CONSENT_REQUIRED');
        farmerId = c.ownerId;
      }
      const code = await nextCode(tx, 'listing', 'L');
      const l = await tx.listing.create({
        data: { code, farmerId, actorId: p.userId, villageCode: village, productCode: b.product, day: b.day, totalCkg, openCkg: totalCkg,
          inputUnit: b.unit, askPaise, notes: b.notes, expiresAt: exp },
      });
      const helped = farmerId === p.userId ? '' : ` (assisted by ${p.code} for ${(await tx.user.findUniqueOrThrow({ where: { id: farmerId } })).code})`;
      await audit(tx, p.code, p.role === 'gp' ? 'listing.assisted' : 'listing.publish', code, village, null, `Published ${code}: ${plainKg(totalCkg)} kg ${b.product} in ${village}${helped}`);
      const bal = await balance(tx, village, b.product, b.day);
      return { data: listingView(l), balance: { supplyQ: qStr(bal.supplyCkg), demandQ: qStr(bal.demandCkg), gapQ: qStr(bal.gapCkg) }, meta: { requestId: reqId() } };
    });
  }

  @Get('listings')
  @Roles('farmer', 'buyer')
  @ApiOperation({ summary: 'Farmers get their own lots with quotes. Buyers get anonymised open supply.' })
  async listings(@Me() p: Principal, @Query('product') product?: string, @Query('status') status?: string) {
    const db = this.prisma.db;
    if (p.role === 'farmer') {
      const rows = await db.listing.findMany({
        where: { farmerId: p.userId, ...(product ? { productCode: product } : {}) },
        include: { offers: { include: { request: true, sale: true } } },
        orderBy: { createdAt: 'desc' },
      });
      const buyers = await db.user.findMany({ where: { id: { in: rows.flatMap((r) => r.offers.map((o) => o.buyerId)) } } });
      const data = rows
        .map((l) => ({
          ...listingView(l),
          offers: l.offers.map((o) => ({
            id: o.code, request: o.request.code, qtyQ: qStr(o.qtyCkg), rate: inr(o.ratePaise), pickup: o.pickup,
            expiresAt: toIst(o.expiresAt), state: offerState(o), sale: o.sale?.code ?? null,
            buyer: (() => { const u = buyers.find((x) => x.id === o.buyerId); return u ? { code: u.code, nameEn: u.nameEn, nameMr: u.nameMr } : null; })(),
          })),
        }))
        .filter((l) => !status || status === 'all' || l.state === status);
      return { data, meta: { requestId: reqId(), asOf: toIst(NOW()) } };
    }
    const rows = await db.listing.findMany({
      where: { villageCode: { in: await this.villages(p) }, status: 'open', hidden: false, expiresAt: { gt: NOW() }, openCkg: { gt: 0 }, ...(product ? { productCode: product } : {}) },
      orderBy: { code: 'asc' },
    });
    const mine = await db.offer.findMany({ where: { buyerId: p.userId, listingId: { in: rows.map((r) => r.id) } } });
    return {
      data: rows.map((l) => ({
        ...listingView(l, false),
        myQuote: (() => { const o = mine.filter((x) => x.listingId === l.id).sort((a, b) => b.version - a.version)[0]; return o ? { id: o.code, state: offerState(o), rate: inr(o.ratePaise), qtyQ: qStr(o.qtyCkg) } : null; })(),
      })),
      meta: { requestId: reqId(), asOf: toIst(NOW()) },
    };
  }

  @Patch('listings/:code')
  @Roles('farmer')
  @ApiOperation({ summary: 'Withdraw with a reason, or change the total above the sold amount. Requires If-Match.' })
  async patchListing(@Me() p: Principal, @Param('code') code: string, @Body() body: unknown, @Headers('if-match') im?: string) {
    const b = parse(
      z.object({ action: z.enum(['withdraw', 'resize']), reason: z.string().max(200).optional(), quantity: z.union([z.string(), z.number()]).optional(), unit: z.enum(['q', 'kg']).default('q') }),
      body,
    );
    return this.prisma.db.$transaction(async (tx) => {
      const l = await tx.listing.findUnique({ where: { code } });
      if (!l || l.farmerId !== p.userId) throw notFound();
      ifMatch(im, l.version);
      if (l.status !== 'open') throw new ApiError(409, 'NOT_OPEN');
      let next: Listing;
      if (b.action === 'withdraw') {
        if (!b.reason?.trim()) throw new ApiError(422, 'REASON_REQUIRED', { field: 'reason' });
        next = await tx.listing.update({ where: { id: l.id }, data: { status: 'withdrawn', reason: b.reason, version: { increment: 1 } } });
        await invalidateExcess(tx, { listingId: l.id }, -1, p.code);
        await audit(tx, p.code, 'listing.withdraw', code, l.villageCode, b.reason, `Withdrew ${code}: ${b.reason}`);
      } else {
        const total = toCkg(b.quantity, b.unit);
        withinLimit(total);
        const sold = l.totalCkg - l.openCkg;
        if (total <= sold) throw new ApiError(409, 'BELOW_SOLD', { soldQ: qStr(sold) });
        next = await tx.listing.update({ where: { id: l.id }, data: { totalCkg: total, openCkg: total - sold, version: { increment: 1 } } });
        await invalidateExcess(tx, { listingId: l.id }, total - sold, p.code);
        await audit(tx, p.code, 'listing.resize', code, l.villageCode, null, `Edited ${code}: total ${plainKg(total)} kg`);
      }
      return { data: listingView(next) };
    });
  }

  /* ---------------- buyer requests ---------------- */
  @Post('requests')
  @Roles('buyer')
  async createRequest(@Me() p: Principal, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    const b = parse(
      z.object({ product: z.enum(PRODUCTS), day: dayRe, quantity: z.union([z.string(), z.number()]), unit: z.enum(['q', 'kg']),
        target: z.union([z.string(), z.number()]).nullish(), expiresAt: z.string().nullish(), village: z.string().optional() }),
      body,
    );
    const village = await this.granted(p, b.village);
    const totalCkg = toCkg(b.quantity, b.unit);
    withinLimit(totalCkg);
    const targetPaise = b.target === null || b.target === undefined || b.target === '' ? null : toPaise(b.target, 'target');
    if (b.day < TODAY()) throw new ApiError(422, 'PAST_DAY', { field: 'day' });
    const exp = expiry(b.day, b.expiresAt);
    if (exp <= NOW()) throw new ApiError(422, 'EXPIRY_IN_PAST', { field: 'expiresAt' });
    return idempotent(this.prisma, p.userId, 'POST /requests', key, b, async (tx) => {
      const code = await nextCode(tx, 'request', 'R');
      const r = await tx.demandRequest.create({
        data: { code, buyerId: p.userId, villageCode: village, productCode: b.product, day: b.day, totalCkg, openCkg: totalCkg, inputUnit: b.unit, targetPaise, expiresAt: exp },
      });
      await audit(tx, p.code, 'request.create', code, village, null, `Posted demand ${code}`);
      return { data: requestView(r), meta: { requestId: reqId() } };
    });
  }

  @Get('requests')
  @Roles('buyer')
  async requests(@Me() p: Principal) {
    const rows = await this.prisma.db.demandRequest.findMany({ where: { buyerId: p.userId }, orderBy: { code: 'asc' } });
    return { data: rows.map(requestView), meta: { requestId: reqId() } };
  }

  @Patch('requests/:code')
  @Roles('buyer')
  async patchRequest(@Me() p: Principal, @Param('code') code: string, @Body() body: unknown, @Headers('if-match') im?: string) {
    parse(z.object({ action: z.literal('close') }), body);
    return this.prisma.db.$transaction(async (tx) => {
      const r = await tx.demandRequest.findUnique({ where: { code } });
      if (!r || r.buyerId !== p.userId) throw notFound();
      ifMatch(im, r.version);
      if (r.status !== 'open') throw new ApiError(409, 'NOT_OPEN');
      const next = await tx.demandRequest.update({ where: { id: r.id }, data: { status: 'closed', version: { increment: 1 } } });
      await invalidateExcess(tx, { requestId: r.id }, -1, p.code);
      await audit(tx, p.code, 'request.close', code, r.villageCode, null, `Closed request ${code}`);
      return { data: requestView(next) };
    });
  }

  /* ---------------- offers (S06, S07) ---------------- */
  @Post('offers')
  @Roles('buyer')
  @ApiOperation({ summary: 'Quote on a lot against your own request. One open quote per buyer and lot; a revision supersedes.' })
  async createOffer(@Me() p: Principal, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    const b = parse(
      z.object({ listingId: z.string(), requestId: z.string(), quantity: z.union([z.string(), z.number()]), unit: z.enum(['q', 'kg']).default('q'),
        rate: z.union([z.string(), z.number()]), pickup: z.enum(['farm_pickup', 'delivered']), expiresAt: z.string() }),
      body,
    );
    const qty = toCkg(b.quantity, b.unit);
    const rate = toPaise(b.rate);
    const villages = await this.villages(p);
    return idempotent(this.prisma, p.userId, 'POST /offers', key, b, async (tx) => {
      const l = await tx.listing.findUnique({ where: { code: b.listingId } });
      const r = await tx.demandRequest.findUnique({ where: { code: b.requestId } });
      if (!l || !villages.includes(l.villageCode) || l.hidden) throw notFound();
      if (!r || r.buyerId !== p.userId) throw notFound();
      const now = NOW();
      if (l.status !== 'open' || l.expiresAt <= now) throw new ApiError(409, 'LOT_UNAVAILABLE');
      if (r.status !== 'open' || r.expiresAt <= now) throw new ApiError(409, 'REQUEST_UNAVAILABLE');
      if (l.villageCode !== r.villageCode || l.productCode !== r.productCode || l.day !== r.day) throw new ApiError(409, 'MISMATCHED_RECORDS');
      if (qty > l.openCkg || qty > r.openCkg)
        throw new ApiError(409, 'INSUFFICIENT_QUANTITY', { field: 'quantity', availableQ: qStr(Math.min(l.openCkg, r.openCkg)) });
      const exp = expiry(l.day, b.expiresAt);
      if (exp <= now) throw new ApiError(422, 'EXPIRY_IN_PAST', { field: 'expiresAt' });
      if (exp > l.expiresAt || exp > r.expiresAt) throw new ApiError(422, 'EXPIRY_AFTER_RECORDS', { field: 'expiresAt' });
      const prior = await tx.offer.findFirst({ where: { listingId: l.id, buyerId: p.userId, status: 'quoted' } });
      if (prior) await tx.offer.update({ where: { id: prior.id }, data: { status: 'superseded', version: { increment: 1 } } });
      const code = await nextCode(tx, 'offer', 'Q');
      const o = await tx.offer.create({
        data: { code, listingId: l.id, requestId: r.id, buyerId: p.userId, qtyCkg: qty, ratePaise: rate, pickup: b.pickup, expiresAt: exp, replacesId: prior?.id },
      });
      await audit(tx, p.code, 'offer.quote', code, l.villageCode, null, `Quote ${code} on ${l.code} linked to ${r.code}: ${plainQ(qty)} q at ₹${plainRs(rate)}`);
      return { data: { id: code, state: 'quoted', version: 1, replaces: prior?.code ?? null, expiresAt: toIst(o.expiresAt) }, meta: { requestId: reqId() } };
    });
  }

  @Get('offers')
  @Roles('farmer', 'buyer')
  async offers(@Me() p: Principal) {
    const db = this.prisma.db;
    const where = p.role === 'buyer' ? { buyerId: p.userId } : { listing: { farmerId: p.userId } };
    const rows = await db.offer.findMany({ where, include: { listing: true, request: true, sale: true }, orderBy: { createdAt: 'desc' } });
    const users = await db.user.findMany({ where: { id: { in: rows.map((o) => o.buyerId) } } });
    return {
      data: rows.map((o) => ({
        id: o.code, listing: o.listing.code, request: o.request.code, product: o.listing.productCode, day: o.listing.day,
        qtyQ: qStr(o.qtyCkg), rate: inr(o.ratePaise), gross: inr(grossPaise(o.qtyCkg, o.ratePaise)), pickup: o.pickup,
        expiresAt: toIst(o.expiresAt), state: offerState(o), version: o.version, sale: o.sale?.code ?? null,
        buyer: (() => { const u = users.find((x) => x.id === o.buyerId); return u ? { code: u.code, nameEn: u.nameEn, nameMr: u.nameMr } : null; })(),
      })),
      meta: { requestId: reqId(), asOf: toIst(NOW()) },
    };
  }

  @Patch('offers/:code')
  @Roles('farmer', 'buyer')
  @ApiOperation({ summary: 'Farmer declines, buyer withdraws. Expired quotes cannot change.' })
  async patchOffer(@Me() p: Principal, @Param('code') code: string, @Body() body: unknown) {
    const { action } = parse(z.object({ action: z.enum(['decline', 'withdraw']) }), body);
    return this.prisma.db.$transaction(async (tx) => {
      const o = await tx.offer.findUnique({ where: { code }, include: { listing: true } });
      const party = o && (o.buyerId === p.userId || o.listing.farmerId === p.userId);
      if (!o || !party) throw notFound();
      if ((action === 'decline') !== (p.role === 'farmer')) throw new ApiError(403, 'ROLE_NOT_ALLOWED');
      if (offerState(o) !== 'quoted') throw new ApiError(409, 'OFFER_NOT_OPEN', { state: offerState(o) });
      await tx.offer.update({ where: { id: o.id }, data: { status: action === 'decline' ? 'declined' : 'withdrawn', version: { increment: 1 } } });
      await audit(tx, p.code, `offer.${action}`, code, o.listing.villageCode, null, `${action === 'decline' ? 'Declined' : 'Withdrew'} quote ${code}`);
      return { data: { id: code, state: action === 'decline' ? 'declined' : 'withdrawn' } };
    });
  }

  /* ---------------- OF-02 compare ---------------- */
  @Post('compare')
  @Roles('farmer')
  @ApiOperation({ summary: 'Equal-quantity net estimates. Ranking only when every cost is entered. No side effects.' })
  async compare(@Me() p: Principal, @Body() body: unknown) {
    const b = parse(
      z.object({ offerId: z.string(), costs: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).default({}) }),
      body,
    );
    const db = this.prisma.db;
    const o = await db.offer.findUnique({ where: { code: b.offerId }, include: { listing: true } });
    if (!o || o.listing.farmerId !== p.userId) throw notFound();
    const today = TODAY();
    const all = await db.priceObservation.findMany({ where: { productCode: o.listing.productCode, tradeDate: today, current: true, status: 'ok' } });
    all.sort((x, y) => y.modalPaise! - x.modalPaise! || MARKETS.indexOf(x.marketCode as 'BAR') - MARKETS.indexOf(y.marketCode as 'BAR'));
    // The home market (the village's own APMC, else the lowest rate) against the best-paying other market
    const home = all.find((r) => r.marketCode === homeMarket(o.listing.villageCode)) ?? all[all.length - 1];
    const refs = home ? [home, ...all.filter((r) => r !== home).slice(0, 1)] : [];
    const markets = await db.market.findMany();
    const options = [
      ...refs.map((r) => ({ key: r.marketCode, kind: 'reference', labelEn: markets.find((m) => m.code === r.marketCode)?.nameEn ?? r.marketCode,
        labelMr: markets.find((m) => m.code === r.marketCode)?.nameMr ?? r.marketCode, ratePaise: r.modalPaise!, pickup: 'delivered' })),
      { key: 'quote', kind: 'quote', labelEn: `Quote ${o.code}`, labelMr: `दर ${o.code}`, ratePaise: o.ratePaise, pickup: o.pickup },
    ].sort((a, b2) => (a.key === 'quote' ? 1 : b2.key === 'quote' ? -1 : 0));
    const rows = options.map((op) => {
      const raw = b.costs[op.key];
      const cost = raw === null || raw === undefined || raw === '' ? null : (() => { try { return raw === 0 || raw === '0' ? 0 : toPaise(raw, `costs.${op.key}`); } catch { return Number(String(raw)) === 0 ? 0 : (() => { throw new ApiError(422, 'INVALID_COST', { field: `costs.${op.key}` }); })(); } })();
      const gross = grossPaise(o.qtyCkg, op.ratePaise);
      return { key: op.key, kind: op.kind, labelEn: op.labelEn, labelMr: op.labelMr, pickup: op.pickup, rate: inr(op.ratePaise),
        gross: inr(gross), costs: inr(cost), net: cost === null ? null : inr(gross - cost), _net: cost === null ? null : gross - cost };
    });
    const complete = rows.every((r) => r._net !== null);
    const sorted = complete ? [...rows].sort((a, c) => c._net! - a._net!) : [];
    const best = sorted[0]?.key ?? null;
    const lead = complete && sorted.length > 1 ? inr(sorted[0]._net! - sorted[1]._net!) : null;
    return {
      data: { offer: o.code, qtyQ: qStr(o.qtyCkg), referenceDate: today, ranked: complete, best, leadOverNext: lead,
        rows: rows.map(({ _net, ...r }) => r), missing: rows.filter((r) => r._net === null).map((r) => r.key) },
      meta: { requestId: reqId(), note: 'Estimate only. Not a guaranteed price.' },
    };
  }

  /* ---------------- DB-04 commit a sale once ---------------- */
  @Post('sales')
  @Roles('farmer')
  @ApiOperation({ summary: 'Record an actual sale against a quote. One transaction; replay returns the same receipt.' })
  async sale(@Me() p: Principal, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    const b = parse(
      z.object({ offerId: z.string(), quantity: z.union([z.string(), z.number()]), unit: z.enum(['q', 'kg']).default('q'), rate: z.union([z.string(), z.number()]) }),
      body,
    );
    const qty = toCkg(b.quantity, b.unit);
    const rate = toPaise(b.rate);
    return idempotent(this.prisma, p.userId, 'POST /sales', key, b, async (tx) => {
      const o = await tx.offer.findUnique({ where: { code: b.offerId }, include: { listing: true, request: true, sale: true } });
      if (!o || o.listing.farmerId !== p.userId) throw notFound();
      if (o.sale) throw new ApiError(409, 'ALREADY_SOLD', { sale: o.sale.code });
      if (offerState(o) !== 'quoted') throw new ApiError(409, 'OFFER_NOT_OPEN', { state: offerState(o) });
      const l = o.listing;
      const r = o.request;
      if (l.status !== 'open' || l.hidden || r.status !== 'open') throw new ApiError(409, 'RECORD_NOT_OPEN');
      if (qty > o.qtyCkg || qty > l.openCkg || qty > r.openCkg)
        throw new ApiError(409, 'INSUFFICIENT_QUANTITY', { field: 'quantity', availableQ: qStr(Math.min(o.qtyCkg, l.openCkg, r.openCkg)) });
      // Optimistic lock on both parents: a competing write changes the version and this update matches 0 rows.
      const lu = await tx.listing.updateMany({ where: { id: l.id, version: l.version }, data: { openCkg: l.openCkg - qty, status: l.openCkg - qty === 0 ? 'sold' : 'open', version: { increment: 1 } } });
      const ru = await tx.demandRequest.updateMany({ where: { id: r.id, version: r.version }, data: { openCkg: r.openCkg - qty, status: r.openCkg - qty === 0 ? 'filled' : 'open', version: { increment: 1 } } });
      if (lu.count !== 1 || ru.count !== 1) throw new ApiError(409, 'CONCURRENT_CHANGE');
      await tx.offer.update({ where: { id: o.id }, data: { status: 'used', version: { increment: 1 } } });
      await invalidateExcess(tx, { listingId: l.id }, l.openCkg - qty, p.code);
      await invalidateExcess(tx, { requestId: r.id }, r.openCkg - qty, p.code);
      const bench = await tx.priceObservation.findFirst({ where: { productCode: l.productCode, tradeDate: l.day, marketCode: homeMarket(l.villageCode), status: 'ok', current: true } });
      const code = await nextCode(tx, 'sale', 'S');
      const gross = grossPaise(qty, rate);
      await tx.sale.create({ data: { code, offerId: o.id, farmerId: p.userId, qtyCkg: qty, ratePaise: rate, grossPaise: gross, soldAt: NOW(), benchmarkPaise: bench?.modalPaise ?? null } });
      await audit(tx, p.code, 'sale.record', code, l.villageCode, null, `Sale ${code} confirmed on ${o.code}: ${plainQ(qty)} q at ₹${plainRs(rate)} (farmer-reported)`);
      const bal = await balance(tx, l.villageCode, l.productCode, l.day);
      return {
        data: { id: code, offer: o.code, qtyQ: qStr(qty), rate: inr(rate), gross: inr(gross), soldAt: toIst(NOW()), farmerReported: true,
          listing: { id: l.code, openQ: qStr(l.openCkg - qty) }, request: { id: r.code, openQ: qStr(r.openCkg - qty) } },
        balance: { supplyQ: qStr(bal.supplyCkg), demandQ: qStr(bal.demandCkg), gapQ: qStr(bal.gapCkg) },
        meta: { requestId: reqId() },
      };
    });
  }

  @Get('sales')
  @Roles('farmer')
  async sales(@Me() p: Principal) {
    const rows = await this.prisma.db.sale.findMany({ where: { farmerId: p.userId }, include: { offer: { include: { listing: true } }, reversal: true }, orderBy: { soldAt: 'desc' } });
    const pending = await this.prisma.db.review.findMany({ where: { kind: 'correction', actorId: p.userId, state: 'pending' } });
    return {
      data: rows.map((s) => ({ id: s.code, offer: s.offer.code, listing: s.offer.listing.code, product: s.offer.listing.productCode,
        qtyQ: qStr(s.qtyCkg), rate: inr(s.ratePaise), gross: inr(s.grossPaise), soldAt: toIst(s.soldAt),
        state: s.reversal ? 'reversed' : pending.some((r) => r.targetId === s.code) ? 'correction_pending' : 'recorded' })),
    };
  }
}
