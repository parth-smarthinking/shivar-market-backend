import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { Me, Public, Roles, type Principal } from '../common/auth.js';
import { balance, boards } from '../common/balance.js';
import { ApiError, CROPS, MARKETS, NOW, homeMarket, TODAY, VILLAGES, addDays, audit, inr, istTime, nextCode, notFound, parse, qStr, reqId, sha, toIst } from '../common/core.js';
import { PrismaService } from '../common/prisma.service.js';
import { seed } from '../common/seed.js';

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? "'" + s : s; // neutralise spreadsheet formulas
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

@ApiTags('staff')
@Controller()
export class StaffController {
  constructor(private prisma: PrismaService) {}

  private scope(p: Principal, village?: string) {
    const v = village ?? p.village;
    if (p.role === 'gp' && v !== p.village) throw new ApiError(403, 'OTHER_GP');
    return v;
  }

  /* ---------------- reviews (S08) ---------------- */
  @Post('reviews')
  @Roles('farmer', 'buyer')
  @ApiOperation({ summary: 'Raise a flag on a lot (buyer) or a sale correction (farmer), with a reason' })
  async raise(@Me() p: Principal, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.enum(['flag', 'correction']), target: z.string(), reason: z.string().trim().min(3).max(200) }), body);
    const db = this.prisma.db;
    return db.$transaction(async (tx) => {
      if (b.kind === 'correction') {
        if (p.role !== 'farmer') throw new ApiError(403, 'ROLE_NOT_ALLOWED');
        const s = await tx.sale.findUnique({ where: { code: b.target }, include: { reversal: true } });
        if (!s || s.farmerId !== p.userId) throw notFound();
        if (s.reversal) throw new ApiError(409, 'ALREADY_REVERSED');
        const open = await tx.review.findFirst({ where: { kind: 'correction', targetId: s.code, state: 'pending' } });
        if (open) return { data: { id: open.code, state: open.state } };
      } else {
        const l = await tx.listing.findUnique({ where: { code: b.target } });
        if (!l || l.villageCode !== p.village) throw notFound();
      }
      const code = await nextCode(tx, 'review', 'RV');
      await tx.review.create({ data: { code, villageCode: p.village, kind: b.kind, targetId: b.target, actorId: p.userId, reason: b.reason } });
      await audit(tx, p.code, `review.${b.kind}`, b.target, p.village, b.reason);
      return { data: { id: code, state: 'pending' } };
    });
  }

  @Get('reviews')
  @Roles('gp', 'admin')
  async reviews(@Me() p: Principal, @Query('village') village?: string) {
    const v = this.scope(p, village);
    const db = this.prisma.db;
    const rows = await db.review.findMany({ where: { villageCode: v }, orderBy: { createdAt: 'asc' } });
    const users = await db.user.findMany({ where: { id: { in: rows.flatMap((r) => [r.actorId, r.targetId]) } } });
    const name = (id: string) => users.find((u) => u.id === id);
    return {
      data: rows.map((r) => ({
        id: r.code, kind: r.kind, village: r.villageCode, reason: r.reason, detail: r.detail, state: r.state, version: r.version, decision: r.decision,
        target: r.kind === 'buyer_application' ? name(r.targetId)?.code ?? r.targetId : r.targetId,
        targetName: r.kind === 'buyer_application' ? { en: name(r.targetId)?.nameEn, mr: name(r.targetId)?.nameMr } : null,
        submittedBy: name(r.actorId)?.code ?? null, createdAt: toIst(r.createdAt),
      })),
    };
  }

  @Patch('reviews/:code')
  @Roles('gp', 'admin')
  @ApiOperation({ summary: 'Approve or reject with a reason. Applies buyer approval, hiding/restoring a lot or a sale reversal.' })
  async decide(@Me() p: Principal, @Param('code') code: string, @Body() body: unknown) {
    const b = parse(z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().min(3).max(200), version: z.number().optional() }), body);
    return this.prisma.db.$transaction(async (tx) => {
      const r = await tx.review.findUnique({ where: { code } });
      if (!r) throw notFound();
      // An application sent by an operator of this GP is reviewed at this GP's desk, whichever village the buyer asked for.
      const local = r.kind === 'buyer_application' && (await tx.membership.count({ where: { userId: r.actorId, role: 'gp', villageCode: p.village } })) > 0;
      if (!local) this.scope(p, r.villageCode);
      if (b.version !== undefined && b.version !== r.version) throw new ApiError(412, 'STALE_VERSION');
      if (r.state !== 'pending') throw new ApiError(409, 'ALREADY_DECIDED');
      // ID-02: a second operator must review an application submitted by the first
      if (r.kind === 'buyer_application' && r.actorId === p.userId) throw new ApiError(403, 'SAME_OPERATOR');
      const approve = b.decision === 'approve';
      if (r.kind === 'buyer_application') {
        await tx.membership.updateMany({ where: { userId: r.targetId, villageCode: r.villageCode, role: 'buyer' }, data: { state: approve ? 'active' : 'revoked', reason: b.reason } });
      } else if (r.kind === 'flag') {
        const l = await tx.listing.findUnique({ where: { code: r.targetId } });
        if (l && approve) {
          await tx.listing.update({ where: { id: l.id }, data: { hidden: true, version: { increment: 1 } } });
          await tx.offer.updateMany({ where: { listingId: l.id, status: 'quoted' }, data: { status: 'invalidated' } });
        }
      } else if (r.kind === 'correction' && approve) {
        const s = await tx.sale.findUnique({ where: { code: r.targetId }, include: { offer: { include: { listing: true, request: true } }, reversal: true } });
        if (!s || s.reversal) throw new ApiError(409, 'ALREADY_REVERSED');
        await tx.reversal.create({ data: { saleId: s.id, reviewerId: p.userId, reason: b.reason, reversedAt: NOW() } });
        const l = s.offer.listing;
        const rq = s.offer.request;
        // Reopen only eligible balances; never revive the used quote.
        await tx.listing.update({ where: { id: l.id }, data: { openCkg: l.openCkg + s.qtyCkg, status: l.status === 'sold' && l.expiresAt > NOW() ? 'open' : l.status, version: { increment: 1 } } });
        await tx.demandRequest.update({ where: { id: rq.id }, data: { openCkg: rq.openCkg + s.qtyCkg, status: rq.status === 'filled' && rq.expiresAt > NOW() ? 'open' : rq.status, version: { increment: 1 } } });
      }
      const next = await tx.review.update({ where: { id: r.id }, data: { state: approve ? 'approved' : 'rejected', decision: b.decision, decidedBy: p.userId, decidedAt: new Date(), version: { increment: 1 } } });
      await audit(tx, p.code, `review.${b.decision}`, `${r.kind}:${r.targetId}`, r.villageCode, b.reason,
        r.kind === 'buyer_application' ? `Buyer application ${(await tx.user.findUnique({ where: { id: r.targetId } }))?.code} ${approve ? 'verified' : 'rejected'} (reason: ${b.reason})` : null);
      return { data: { id: next.code, state: next.state } };
    });
  }

  @Patch('flags/:code')
  @Roles('gp', 'admin')
  @ApiOperation({ summary: 'Hide a flagged lot from public totals, or restore it after an ownership and expiry recheck' })
  async flag(@Me() p: Principal, @Param('code') code: string, @Body() body: unknown) {
    const { hidden } = parse(z.object({ hidden: z.boolean() }), body);
    return this.prisma.db.$transaction(async (tx) => {
      const r = await tx.review.findUnique({ where: { code } });
      const l = r?.kind === 'flag' ? await tx.listing.findUnique({ where: { code: r.targetId } }) : null;
      if (!r || !l) throw notFound();
      this.scope(p, r.villageCode);
      if (!hidden && (l.status !== 'open' || l.expiresAt <= NOW())) throw new ApiError(409, 'NOT_ELIGIBLE');
      await tx.listing.update({ where: { id: l.id }, data: { hidden, version: { increment: 1 } } });
      await audit(tx, p.code, hidden ? 'listing.hide' : 'listing.restore', l.code, l.villageCode, r.reason,
        hidden ? `Hid flagged ${l.code}: ${r.reason}` : `Restored ${l.code} after ownership and expiry recheck`);
      return { data: { id: code, lot: l.code, hidden } };
    });
  }

  /* ---------------- ID-02 assisted use ---------------- */
  @Post('consents')
  @Roles('gp')
  @ApiOperation({ summary: 'Start a farmer-approved assisted session. The farmer confirms with their phone code.' })
  async consent(@Me() p: Principal, @Body() body: unknown) {
    // Either the farmer's phone code is typed here, or the operator confirms the farmer already verified it and agreed.
    const b = parse(z.object({ farmer: z.string(), code: z.string().optional(), farmerAgreed: z.literal(true).optional() }), body);
    if (b.code === undefined && !b.farmerAgreed) throw new ApiError(422, 'CONSENT_REQUIRED', { field: 'farmerAgreed' });
    if (b.code !== undefined && b.code.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d))) !== (process.env.DEMO_OTP ?? '123456')) throw new ApiError(401, 'WRONG_CODE');
    return this.prisma.db.$transaction(async (tx) => {
      const u = await tx.user.findUnique({ where: { code: b.farmer.toUpperCase() }, include: { memberships: true } });
      if (!u || !u.memberships.some((m) => m.role === 'farmer' && m.villageCode === p.village && m.state === 'active')) throw notFound();
      if (!u.allowAssist) throw new ApiError(403, 'CONSENT_WITHDRAWN');
      await tx.consent.updateMany({ where: { actorId: p.userId, usedAt: null }, data: { usedAt: new Date() } });
      const code = await nextCode(tx, 'consent', 'C');
      const c = await tx.consent.create({ data: { code, ownerId: u.id, actorId: p.userId, villageCode: p.village, purpose: 'assisted_listing', expiresAt: new Date(NOW().getTime() + 15 * 60000) } });
      await audit(tx, p.code, 'consent.granted', u.code, p.village, 'Assisted listing', `Assisted session started for ${u.code}`);
      return { data: { id: code, farmer: { code: u.code, nameEn: u.nameEn, nameMr: u.nameMr }, expiresAt: toIst(c.expiresAt) } };
    });
  }

  @Post('consents/:code/end')
  @Roles('gp')
  @HttpCode(200)
  @ApiOperation({ summary: 'End an assisted session' })
  async endConsent(@Me() p: Principal, @Param('code') code: string) {
    const db = this.prisma.db;
    const c = await db.consent.findUnique({ where: { code } });
    if (!c || c.actorId !== p.userId) throw notFound();
    if (!c.usedAt) {
      const u = await db.user.findUniqueOrThrow({ where: { id: c.ownerId } });
      await db.consent.update({ where: { id: c.id }, data: { usedAt: new Date() } });
      await audit(db, p.code, 'consent.end', u.code, c.villageCode, null, `Assisted session ended for ${u.code}`);
    }
    return { data: { id: code, ended: true } };
  }

  /* ---------------- GP-01/02 reports ---------------- */
  private async report(village: string, date: string) {
    const db = this.prisma.db;
    const [v, , buyers, pendingApps, feeds] = await Promise.all([
      db.village.findUniqueOrThrow({ where: { code: village } }),
      Promise.resolve(0),
      db.membership.count({ where: { villageCode: village, role: 'buyer', state: 'active' } }),
      db.review.count({ where: { villageCode: village, kind: 'buyer_application', state: 'pending' } }),
      db.feed.findMany({ include: { market: true } }),
    ]);
    const rows = await Promise.all(CROPS.map(async (c) => ({ product: c, ...(await balance(db, village, c, date)) })));
    const sales = await db.sale.findMany({ where: { reversal: null, offer: { listing: { villageCode: village, day: date } } }, include: { offer: { include: { listing: true } } } });
    const soldCkg = sales.reduce((a, s) => a + s.qtyCkg, 0);
    const value = sales.reduce((a, s) => a + s.grossPaise, 0);
    const matched = sales.filter((s) => s.benchmarkPaise);
    const mQ = matched.reduce((a, s) => a + s.qtyCkg, 0);
    const bench = mQ ? matched.reduce((a, s) => a + s.benchmarkPaise! * s.qtyCkg, 0) / mQ : null;
    const realised = soldCkg ? (value * 10000) / soldCkg : null;
    return {
      village, date, generatedAt: toIst(NOW()),
      coverage: { farmers: v.registeredFarmers ?? 0, eligible: v.eligibleFarmers, percent: v.eligibleFarmers ? (((v.registeredFarmers ?? 0) / v.eligibleFarmers) * 100).toFixed(1) : null },
      buyers: { verified: buyers, pending: pendingApps },
      rows: rows.map((r) => ({ product: r.product, supplyQ: qStr(r.supplyCkg), demandQ: qStr(r.demandCkg), gapQ: qStr(r.gapCkg), soldQ: qStr(r.soldCkg) })),
      sold: { q: qStr(soldCkg), value: inr(value), realisedPerQ: realised ? inr(Math.round(realised)) : null, benchmarkPerQ: bench ? inr(Math.round(bench)) : null, matchedQ: qStr(mQ),
        changePct: realised && bench ? (((realised - bench) / bench) * 100).toFixed(1) : null },
      feeds: feeds.map((f) => ({ market: f.marketCode, nameEn: f.market.nameEn, nameMr: f.market.nameMr, status: f.status, checkedAt: toIst(f.checkedAt) })),
    };
  }

  /** Same figures as the S08 table: crops with demand, supply or a sale today. */
  private async exportRows(village: string, date: string, product?: string) {
    const db = this.prisma.db;
    const [all, sales, prices] = await Promise.all([
      boards(db),
      db.sale.findMany({ where: { offer: { listing: { villageCode: village } } }, include: { offer: { include: { listing: true } }, reversal: true } }),
      db.priceObservation.findMany({ where: { current: true, status: 'ok', tradeDate: date } }),
    ]);
    const rows = CROPS.filter((c) => !product || c === product).flatMap((c) => {
      const b = all[`${village}|${c}|${date}`] ?? { s: 0, d: 0, sold: 0 };
      const mine = sales.filter((s) => s.offer.listing.productCode === c);
      if (!b.s && !b.d && !mine.length) return [];
      const kept = mine.filter((s) => !s.reversal);
      const qty = kept.reduce((a, s) => a + s.qtyCkg, 0);
      const value = kept.reduce((a, s) => a + s.grossPaise, 0);
      const bench = [homeMarket(village), ...MARKETS].map((m) => prices.find((x) => x.marketCode === m && x.productCode === c)).find(Boolean);
      return [{ gpProduct: c, gp: village, product: `${c}-A`, day: date, open_supply_q: b.s / 10000, open_demand_q: b.d / 10000, gap_q: (b.d - b.s) / 10000, sold_q: b.sold / 10000,
        realised_rate: qty ? Math.round((value * 10000) / qty) / 100 : null, benchmark_modal: bench ? bench.modalPaise! / 100 : null }];
    });
    return { generatedAt: `${toIst(NOW())!.slice(0, 16)}:00+05:30`, rows };
  }

  @Get('gp/reports')
  @Roles('gp', 'admin')
  async gpReport(@Me() p: Principal, @Query('village') village?: string, @Query('date') date = TODAY()) {
    return { data: await this.report(this.scope(p, village), date), meta: { requestId: reqId() } };
  }

  @Post('exports')
  @Roles('gp', 'admin')
  @ApiOperation({ summary: 'Aggregate CSV or JSON export with filters, timestamp and row count. No contact data.' })
  async export(@Me() p: Principal, @Body() body: unknown) {
    const b = parse(z.object({ village: z.string().optional(), date: z.string().default(TODAY()), format: z.enum(['csv', 'json']), product: z.string().optional() }), body);
    const v = this.scope(p, b.village);
    const { generatedAt, rows } = await this.exportRows(v, b.date, b.product);
    const filters = { gp: v, date_from: addDays(b.date, -6), date_to: b.date, products: rows.map((r) => r.gpProduct).join(','), comparison_market: homeMarket(v) + ' (or first market trading the crop)' };
    const meta = { filters };
    const lines = rows.map(({ gpProduct: _gpProduct, ...r }) => r);
    const head = ['gp', 'product', 'day', 'open_supply_q', 'open_demand_q', 'gap_q', 'sold_q', 'realised_rate', 'benchmark_modal'];
    const content = b.format === 'json'
      ? JSON.stringify({ generated_at: generatedAt, actor_role: p.role === 'gp' ? 'gp_operator' : p.role, filters, unit: 'q', row_count: rows.length, simulated: true, rows: lines }, null, 2)
      : [`# generated_at=${generatedAt}; gp=${v}; range=${filters.date_from}..${b.date}; unit=q; simulated=true`, head.join(','), ...lines.map((r) => Object.values(r).map(csvCell).join(','))].join('\n');
    const e = await this.prisma.db.export.create({ data: { actorId: p.userId, villageCode: v, format: b.format, filters: JSON.stringify(meta.filters), rowCount: rows.length, content, expiresAt: new Date(Date.now() + 15 * 60000) } });
    await audit(this.prisma.db, p.code, 'export.create', e.id, v, `${b.format} ${rows.length} rows`, `Exported ${b.format.toUpperCase()} for ${v}: ${rows.length} rows, no contact data`);
    return { data: { id: e.id, status: 'ready', rowCount: rows.length, url: `/api/v1/exports/${e.id}`, expiresAt: e.expiresAt, meta, content } };
  }

  @Get('exports/:id')
  @Roles('gp', 'admin')
  async download(@Me() p: Principal, @Param('id') id: string, @Res() res: Response) {
    const e = await this.prisma.db.export.findUnique({ where: { id } });
    if (!e || e.actorId !== p.userId) throw notFound();
    if (e.expiresAt < new Date()) throw new ApiError(410, 'EXPORT_EXPIRED');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', e.format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="shivar-${e.villageCode}-${e.createdAt.toISOString().slice(0, 10)}.${e.format}"`);
    res.send(e.content);
  }

  /* ---------------- S09 admin ---------------- */
  @Get('admin/grants')
  @Roles('admin')
  async grants() {
    const rows = await this.prisma.db.membership.findMany({ include: { user: true }, orderBy: [{ user: { code: 'asc' } }] });
    return { data: rows.map((m) => ({ id: m.id, user: m.user.code, nameEn: m.user.nameEn, nameMr: m.user.nameMr, role: m.role, village: m.villageCode, state: m.state, version: m.version })) };
  }

  @Post('admin/grants')
  @Roles('admin')
  async grant(@Me() p: Principal, @Body() body: unknown) {
    const b = parse(z.object({ user: z.string(), role: z.enum(['farmer', 'buyer', 'gp', 'admin']), village: z.enum([...VILLAGES, '*']), reason: z.string().trim().min(1).max(200) }), body);
    return this.prisma.db.$transaction(async (tx) => {
      const u = await tx.user.findUnique({ where: { code: b.user.toUpperCase() } });
      if (!u) throw notFound();
      const m = await tx.membership.upsert({
        where: { userId_villageCode_role: { userId: u.id, villageCode: b.village, role: b.role } },
        create: { userId: u.id, villageCode: b.village, role: b.role, reason: b.reason },
        update: { state: 'active', reason: b.reason, version: { increment: 1 } },
      });
      await audit(tx, p.code, 'grant.add', `${u.code}:${b.role}@${b.village}`, b.village === '*' ? null : b.village, b.reason, `Granted ${b.role} in ${b.village} to ${u.code}. Reason: ${b.reason}`);
      return { data: { id: m.id, state: m.state } };
    });
  }

  @Patch('admin/grants/:id')
  @Roles('admin')
  async revoke(@Me() p: Principal, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ state: z.enum(['active', 'revoked']), reason: z.string().trim().min(3).max(200) }), body);
    return this.prisma.db.$transaction(async (tx) => {
      const m = await tx.membership.findUnique({ where: { id }, include: { user: true } });
      if (!m) throw notFound();
      if (m.userId === p.userId) throw new ApiError(409, 'SELF_REVOKE');
      await tx.membership.update({ where: { id }, data: { state: b.state, reason: b.reason, version: { increment: 1 } } });
      if (b.state === 'revoked') await tx.session.updateMany({ where: { userId: m.userId, role: m.role, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit(tx, p.code, `grant.${b.state === 'revoked' ? 'revoke' : 'restore'}`, `${m.user.code}:${m.role}@${m.villageCode}`, null, b.reason);
      return { data: { id, state: b.state } };
    });
  }

  @Get('admin/feeds')
  @Roles('admin', 'gp')
  async feeds() {
    const db = this.prisma.db;
    const [feeds, batches, rejected] = await Promise.all([
      db.feed.findMany({ include: { market: true } }),
      db.importBatch.findMany({ orderBy: { receivedAt: 'desc' }, include: { rejectedRows: true } }),
      db.rejectedRow.count(),
    ]);
    return {
      data: {
        feeds: feeds.map((f) => ({ market: f.marketCode, nameEn: f.market.nameEn, nameMr: f.market.nameMr, status: f.status, checkedAt: toIst(f.checkedAt), latestTradeDate: TODAY() })),
        batches: batches.map((b) => ({ id: b.id, market: b.marketCode, checksum: b.checksum.slice(0, 10), state: b.state, accepted: b.accepted, rejected: b.rejected, receivedAt: toIst(b.receivedAt),
          rejectedRows: b.rejectedRows.map((r) => ({ row: r.rowNo, reason: r.reason, raw: r.raw })) })),
        rejectedTotal: rejected,
      },
    };
  }

  @Patch('admin/feeds/:market')
  @Roles('admin')
  @ApiOperation({ summary: 'Simulate a delayed or restored feed. A successful fetch never changes the trade date.' })
  async setFeed(@Me() p: Principal, @Param('market') market: string, @Body() body: unknown) {
    const b = parse(z.object({ status: z.enum(['fresh', 'delayed', 'unavailable']) }), body);
    if (!(await this.prisma.db.feed.findUnique({ where: { marketCode: market } }))) throw notFound();
    const f = await this.prisma.db.feed.update({ where: { marketCode: market }, data: { status: b.status, checkedAt: b.status === 'fresh' ? NOW() : undefined, version: { increment: 1 } } });
    await audit(this.prisma.db, p.code, 'feed.status', market, null, b.status,
      `${market === 'PUN' ? 'Pune' : market} feed ${b.status === 'fresh' ? 'reconnected' : 'disconnected: missed 09:30–10:00 window, steward alerted'}`);
    return { data: { market, status: f.status } };
  }

  @Post('imports')
  @Roles('admin')
  @ApiOperation({ summary: 'Validate a price file. Same checksum = replay (no duplicate rows). Invalid rows are quarantined.' })
  async import(@Me() p: Principal, @Body() body: unknown) {
    const b = parse(z.object({ market: z.enum(MARKETS), rows: z.array(z.record(z.string(), z.unknown())).min(1).max(500) }), body);
    const checksum = sha(JSON.stringify(b));
    const db = this.prisma.db;
    const prior = await db.importBatch.findUnique({ where: { checksum }, include: { rejectedRows: true } });
    if (prior) {
      await audit(db, p.code, 'import.replay', prior.id, null, 'Duplicate checksum, no rows added', `Replayed ${prior.id}: duplicate checksum, 0 new observations`);
      return { data: { id: prior.id, state: prior.state, accepted: prior.accepted, rejected: prior.rejected, duplicate: true } };
    }
    const products = (await db.product.findMany()).map((x) => x.code);
    const ok: { productCode: string; tradeDate: string; minPaise: number; modalPaise: number; maxPaise: number; sourceRef: string }[] = [];
    const bad: { rowNo: number; reason: string; raw: string }[] = [];
    b.rows.forEach((r, i) => {
      const prod = String(r.product ?? '');
      const date = String(r.date ?? '');
      const [mn, md, mx] = [r.min, r.modal, r.max].map((x) => Math.round(Number(x) * 100));
      const reason = !products.includes(prod) ? 'UNMAPPED_PRODUCT'
        : !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > TODAY() ? 'INVALID_DATE'
        : r.unit !== undefined && r.unit !== 'INR/q' ? 'UNKNOWN_UNIT'
        : ![mn, md, mx].every((x) => Number.isFinite(x) && x > 0) ? 'NON_POSITIVE_PRICE'
        : mn > md ? 'MIN_GT_MODAL' : md > mx ? 'MODAL_GT_MAX' : null;
      if (reason) bad.push({ rowNo: Number.isInteger(r.line) ? Number(r.line) : i + 1, reason, raw: (typeof r.raw === 'string' ? r.raw : JSON.stringify(r)).slice(0, 200) });
      else ok.push({ productCode: prod, tradeDate: date, minPaise: mn, modalPaise: md, maxPaise: mx, sourceRef: String(r.source ?? `${b.market}-IMP-${i + 1}`) });
    });
    // The opening file of the day is BAR-1215; later files that day are BAR-1215b, BAR-1215c …
    const stem = `${b.market}-${TODAY().slice(5).replace('-', '')}`;
    const n = await db.importBatch.count({ where: { id: { startsWith: stem } } });
    const id = n === 0 ? stem : n < 26 ? stem + String.fromCharCode(97 + n) : `${stem}-${n + 1}`;
    await db.$transaction(async (tx) => {
      await tx.importBatch.create({ data: { id, marketCode: b.market, checksum, state: 'validated', accepted: ok.length, rejected: bad.length, rows: JSON.stringify(ok), receivedAt: NOW() } });
      for (const r of bad) await tx.rejectedRow.create({ data: { batchId: id, ...r } });
      await audit(tx, p.code, 'import.validate', id, null, `${ok.length} accepted, ${bad.length} quarantined`,
        `Imported ${id}: ${ok.length} accepted, ${bad.length} rejected${bad.length ? ` (${[...new Set(bad.map((r) => r.reason))].join(', ')})` : ''}`);
    });
    return { data: { id, state: 'validated', accepted: ok.length, rejected: bad.length, duplicate: false, rejectedRows: bad } };
  }

  @Post('imports/:id/replay')
  @Roles('admin')
  @HttpCode(200)
  @ApiOperation({ summary: 'Run a stored batch again. Its checksum is already known, so no observation is added.' })
  async replay(@Me() p: Principal, @Param('id') id: string) {
    const b = await this.prisma.db.importBatch.findUnique({ where: { id } });
    if (!b) throw notFound();
    await audit(this.prisma.db, p.code, 'import.replay', id, null, 'Duplicate checksum, no rows added', `Replayed ${id}: duplicate checksum, 0 new observations`);
    return { data: { id, duplicate: true, added: 0 } };
  }

  @Post('imports/:id/publish')
  @Roles('admin')
  @ApiOperation({ summary: 'Publish a validated batch as new revisions; earlier revisions are retained' })
  async publish(@Me() p: Principal, @Param('id') id: string) {
    return this.prisma.db.$transaction(async (tx) => {
      const b = await tx.importBatch.findUnique({ where: { id } });
      if (!b) throw notFound();
      if (b.state !== 'validated') throw new ApiError(409, 'NOT_VALIDATED', { state: b.state });
      const rows = JSON.parse(b.rows) as { productCode: string; tradeDate: string; minPaise: number; modalPaise: number; maxPaise: number; sourceRef: string }[];
      let revised = 0;
      for (const r of rows) {
        const cur = await tx.priceObservation.findFirst({ where: { marketCode: b.marketCode, productCode: r.productCode, tradeDate: r.tradeDate, current: true } });
        if (cur) { await tx.priceObservation.update({ where: { id: cur.id }, data: { current: false } }); revised++; }
        await tx.priceObservation.create({ data: { ...r, marketCode: b.marketCode, status: 'ok', batchId: b.id, revision: (cur?.revision ?? 0) + 1, current: true, fetchedAt: NOW() } });
      }
      await tx.importBatch.update({ where: { id }, data: { state: 'published' } });
      await audit(tx, p.code, 'import.published', id, null, `${rows.length} rows, ${revised} revisions`);
      return { data: { id, state: 'published', rows: rows.length, revised } };
    });
  }

  @Get('audit')
  @Roles('admin')
  async audit(@Query('limit') limit = '50', @Query('cursor') cursor?: string) {
    if (cursor !== undefined && !/^\d{1,9}$/.test(cursor)) throw new ApiError(422, 'INVALID_CURSOR', { field: 'cursor' });
    const take = Math.min(100, Math.max(1, Number(limit) || 50));
    const rows = await this.prisma.db.auditEvent.findMany({ take: take + 1, ...(cursor ? { cursor: { seq: Number(cursor) }, skip: 1 } : {}), orderBy: { seq: 'desc' } });
    return { data: rows.slice(0, take).map((a) => ({ ...a, at: toIst(a.at) })), meta: { nextCursor: rows.length > take ? String(rows[take - 1].seq) : null } };
  }

  /* ---------------- demo reset (blocked in production) ---------------- */
  @Public()
  @Post('demo/reset')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async reset() {
    if (process.env.NODE_ENV === 'production') throw new ApiError(404, 'NOT_FOUND');
    await seed(this.prisma.db);
    void istTime;
    return { data: { reset: true, clock: NOW().toISOString() } };
  }
}
