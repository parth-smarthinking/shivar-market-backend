import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import { z } from 'zod';
import { CROP_ROWS, MARKET_ROWS, VILLAGE_ROWS } from './catalogue.js';
import type { Tx } from './prisma.service.js';

/* ---------- demo clock (BRD §22: 15 Dec 2026, 10:00 IST) ---------- */
export const NOW = () => new Date(process.env.DEMO_NOW ?? '2026-12-15T10:00:00+05:30');
export const istDate = (d: Date) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
export const TODAY = () => istDate(NOW());
export const addDays = (day: string, n: number) => {
  const x = new Date(day + 'T12:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
export const istTime = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`);
/** A real calendar date written YYYY-MM-DD (31 February is refused) */
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T12:00:00Z')) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s;
export const endOfDay = (day: string) => istTime(day, '23:59');
export const toIst = (d: Date | null | undefined) =>
  d ? new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 16).replace('Z', '') + '+05:30' : null;

/* ---------- errors (BRD API-02) ---------- */
export class ApiError extends HttpException {
  constructor(status: number, code: string, extra: Record<string, unknown> = {}) {
    super({ error: { code, ...extra } }, status);
  }
}
export const notFound = () => new ApiError(404, 'NOT_FOUND');
export const forbidden = (code = 'FORBIDDEN') => new ApiError(403, code);

export function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body ?? {});
  if (!r.success) {
    const issue = r.error.issues[0];
    throw new ApiError(422, 'VALIDATION', { field: issue.path.join('.'), message: issue.message });
  }
  return r.data;
}

/* ---------- units: both numeral systems, integer storage (BRD DB-03, UI-05) ---------- */
const DEV = '०१२३४५६७८९';
export const normDigits = (s: unknown) =>
  String(s ?? '')
    .replace(/[०-९]/g, (d) => String(DEV.indexOf(d)))
    .replace(/,/g, '')
    .trim();

/** Parse a decimal string into an integer scaled by 10^places, rejecting excess precision. */
export function scaled(raw: unknown, places: number, field: string): number {
  const s = normDigits(raw);
  const m = /^(\d{1,9})(?:\.(\d+))?$/.exec(s);
  if (!m) throw new ApiError(422, 'INVALID_NUMBER', { field });
  const frac = m[2] ?? '';
  if (frac.length > places) throw new ApiError(422, 'TOO_MANY_DECIMALS', { field, places });
  return Number(m[1]) * 10 ** places + Number(frac.padEnd(places, '0') || 0);
}
/** quantity in q (4 dp) or kg (2 dp) → cKg (hundredths of kg) */
export function toCkg(raw: unknown, unit: string, field = 'quantity'): number {
  let v: number;
  if (unit === 'kg') v = scaled(raw, 2, field);
  else if (unit === 'q') v = scaled(raw, 4, field); // q×10^4 == cKg
  else throw new ApiError(422, 'INVALID_UNIT', { field: 'unit' });
  if (v <= 0) throw new ApiError(422, 'QUANTITY_NOT_POSITIVE', { field });
  return v;
}
export const toPaise = (raw: unknown, field = 'rate') => {
  const v = scaled(raw, 2, field);
  if (v <= 0) throw new ApiError(422, 'RATE_NOT_POSITIVE', { field });
  return v;
};
/** gross paise = q × rate, half-up */
export const grossPaise = (ckg: number, ratePaise: number) =>
  Number((BigInt(ckg) * BigInt(ratePaise) + 5000n) / 10000n);

export const qStr = (ckg: number) => (ckg / 10000).toFixed(4);
export const kgStr = (ckg: number) => (ckg / 100).toFixed(2);
export const inr = (paise: number | null | undefined) => (paise == null ? null : (paise / 100).toFixed(2));

/* ---------- ids, hashing ---------- */
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const token = () => randomBytes(32).toString('base64url');
export const reqId = () => 'req-' + randomUUID().slice(0, 8);

export async function nextCode(tx: Tx, name: string, prefix: string) {
  const c = await tx.counter.upsert({
    where: { name },
    create: { name, value: 2 },
    update: { value: { increment: 1 } },
  });
  return prefix + String(c.value - 1).padStart(2, '0');
}

export async function audit(
  tx: Tx,
  actor: string,
  action: string,
  target: string,
  villageCode?: string | null,
  reason?: string | null,
  detail?: string | null,
) {
  await tx.auditEvent.create({ data: { actor, action, target, villageCode, reason, detail, at: NOW() } });
}

/** Contact data must not appear in public notes (BRD LS-02). */
export const hasContact = (s: string) =>
  /(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/.test(normDigits(s)) || /\S+@\S+\.\S+/.test(s);

/* ---------- demo catalogue ---------- */
export const CROPS = CROP_ROWS.map((c) => c[0]) as [string, ...string[]];
export const PRODUCTS = [...CROPS, 'ONB'] as [string, ...string[]];
export const MARKETS = MARKET_ROWS.map((m) => m[0]) as [string, ...string[]];
export const VILLAGES = VILLAGE_ROWS.map((x) => x.code) as [string, ...string[]];
/** The APMC a village normally sells at. Used as its reference market. */
export const homeMarket = (village: string) => VILLAGE_ROWS.find((x) => x.code === village)?.home ?? 'BAR';
/** The six fictional identities offered on the sign-in screen, in display order. */
export const IDENTITIES = ['F01', 'B01', 'B02', 'O01', 'O02', 'A01'] as const;
/** Plain number for audit sentences: 120000 cKg -> "12" q or "1200" kg */
export const plainQ = (ckg: number) => String(ckg / 10000);
export const plainKg = (ckg: number) => String(ckg / 100);
export const plainRs = (paise: number) => String(paise / 100);
