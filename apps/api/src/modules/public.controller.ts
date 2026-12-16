import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Public } from '../common/auth.js';
import { balance } from '../common/balance.js';
import { CROPS, MARKETS, NOW, TODAY, addDays, inr, notFound, parse, qStr, reqId, toIst } from '../common/core.js';
import { PrismaService } from '../common/prisma.service.js';

@ApiTags('public')
@Public()
@Controller()
export class PublicController {
  constructor(private prisma: PrismaService) {}

  @Get('health/ready')
  async ready() {
    await this.prisma.db.$queryRawUnsafe('SELECT 1');
    return { status: 'ready' };
  }

  @Get('catalog')
  @ApiOperation({ summary: 'Active GPs, linked markets, products, grades and units' })
  async catalog() {
    const db = this.prisma.db;
    const [villages, markets, products, links] = await Promise.all([
      db.village.findMany({ where: { active: true } }),
      db.market.findMany({ where: { active: true }, include: { feed: true } }),
      db.product.findMany({ where: { active: true } }),
      db.villageMarket.findMany(),
    ]);
    return {
      data: {
        villages: villages.map((v) => ({ ...v, markets: links.filter((l) => l.villageCode === v.code).map((l) => l.marketCode) })),
        markets: markets.map((m) => ({ code: m.code, nameEn: m.nameEn, nameMr: m.nameMr, feed: m.feed?.status ?? 'unavailable' })),
        products, units: ['q', 'kg'], today: TODAY(), clock: NOW().toISOString(),
      },
      meta: { requestId: reqId(), revision: 1 },
    };
  }

  @Get('prices')
  @ApiOperation({ summary: 'S01: dated market rates with provenance, freshness and a 1/7/30 day history' })
  async prices(@Query() q: Record<string, string>) {
    const { village, crop, grade, date, days } = parse(
      z.object({
        village: z.string().default('PIM'), crop: z.enum(CROPS).default('ON'),
        grade: z.enum(['A', 'B']).default('A'), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(TODAY()),
        days: z.coerce.number().refine((n) => [1, 7, 30].includes(n)).default(7),
      }),
      q,
    );
    const db = this.prisma.db;
    const product = await db.product.findFirst({ where: { crop, grade } });
    const links = await db.villageMarket.findMany({ where: { villageCode: village }, include: { market: { include: { feed: true } } } });
    if (!links.length) throw notFound();
    links.sort((a, b) => MARKETS.indexOf(a.marketCode as 'BAR') - MARKETS.indexOf(b.marketCode as 'BAR'));
    const from = addDays(date, -(days - 1));
    const obs = product
      ? await db.priceObservation.findMany({
          where: { productCode: product.code, current: true, tradeDate: { gte: from, lte: date }, marketCode: { in: links.map((l) => l.marketCode) } },
          orderBy: { tradeDate: 'asc' },
        })
      : [];
    const series = Array.from({ length: days }, (_, i) => addDays(from, i));
    const rows = links.map((l) => {
      const mine = obs.filter((o) => o.marketCode === l.marketCode);
      const today = mine.find((o) => o.tradeDate === date);
      const feed = l.market.feed;
      const ok = today && today.status === 'ok';
      return {
        market: l.marketCode, nameEn: l.market.nameEn, nameMr: l.market.nameMr, benchmark: l.isBenchmark,
        comparable: !!ok,
        reason: ok ? null : !product ? 'NO_PRODUCT' : today?.status === 'closed' ? 'MARKET_CLOSED' : mine.length ? 'NO_RATE_FOR_DAY' : 'GRADE_NOT_TRADED',
        min: inr(today?.minPaise), modal: inr(today?.modalPaise), max: inr(today?.maxPaise), unit: 'INR/q',
        source: today?.sourceRef ?? null, tradeDate: ok ? date : null,
        lastChecked: toIst(feed?.checkedAt), freshness: feed?.status ?? 'unavailable',
        history: series.map((d) => {
          const o = mine.find((x) => x.tradeDate === d);
          return { date: d, modal: inr(o?.modalPaise), status: o?.status ?? 'missing' };
        }),
      };
    });
    return { data: { village, crop, grade, product: product?.code ?? null, date, days, rows }, meta: { requestId: reqId(), asOf: toIst(NOW()) } };
  }

  @Get('ticker')
  @ApiOperation({ summary: 'Latest modal rate per crop and market with change vs previous trading day' })
  async ticker() {
    const db = this.prisma.db;
    const today = TODAY();
    const obs = await db.priceObservation.findMany({
      where: { current: true, status: 'ok', tradeDate: { gte: addDays(today, -7), lte: today }, productCode: { in: [...CROPS] } },
      orderBy: { tradeDate: 'desc' },
    });
    const out: { crop: string; market: string; modal: string | null; change: number }[] = [];
    for (const c of CROPS)
      for (const m of MARKETS) {
        const s = obs.filter((o) => o.productCode === c && o.marketCode === m);
        if (!s.length) continue;
        out.push({ crop: c, market: m, modal: inr(s[0].modalPaise), change: s[1] ? ((s[0].modalPaise! - s[1].modalPaise!) / 100) : 0 });
      }
    return { data: out };
  }

  @Get('summary')
  @ApiOperation({ summary: 'S02: listed supply, active demand and gap for one GP, product and day' })
  async summary(@Query() q: Record<string, string>) {
    const { village, product, date } = parse(
      z.object({ village: z.string().default('PIM'), product: z.string().default('ON'), date: z.string().default(TODAY()) }),
      q,
    );
    const v = await this.prisma.db.village.findUnique({ where: { code: village } });
    if (!v) throw notFound();
    const b = await balance(this.prisma.db, village, product, date);
    return {
      data: { village, product, date, supplyQ: qStr(b.supplyCkg), demandQ: qStr(b.demandCkg), gapQ: qStr(b.gapCkg), soldQ: qStr(b.soldCkg) },
      meta: { requestId: reqId(), asOf: toIst(NOW()) },
    };
  }

  @Get('summary/board')
  @ApiOperation({ summary: 'All crops for one GP and day, for the balance board table' })
  async board(@Query('village') village = 'PIM', @Query('date') date = TODAY()) {
    const rows = await Promise.all(
      CROPS.map(async (c) => {
        const b = await balance(this.prisma.db, village, c, date);
        return { product: c, supplyQ: qStr(b.supplyCkg), demandQ: qStr(b.demandCkg), gapQ: qStr(b.gapCkg), soldQ: qStr(b.soldCkg) };
      }),
    );
    return { data: { village, date, rows }, meta: { requestId: reqId(), asOf: toIst(NOW()) } };
  }
}
