import {
  fixed,
  gross,
  markets,
  NOW,
  products,
  quantity,
  scaled,
  TODAY,
  villages,
  type User,
} from '../shared.ts'
import { Store, type Row } from './db.ts'
export class Problem extends Error {
  constructor(
    public status: number,
    code: string,
    public field?: string,
  ) {
    super(code)
  }
}
export function check(
  value: unknown,
  error = 'INVALID_FIELD',
  field?: string,
  status = 422,
): asserts value {
  if (!value) throw new Problem(status, error, field)
}
export function found<T>(value: T | undefined): T {
  check(value, 'NOT_FOUND', undefined, 404)
  return value
}
export function day(s: string) {
  check(
    typeof s === 'string' &&
      /^\d{4}-\d\d-\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString().startsWith(s),
    'INVALID_DATE',
    'day',
  )
  return s
}
export function time(s: string) {
  check(
    typeof s === 'string' && /^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d:[0-5]\d\+05:30$/.test(s),
    'INVALID_TIME',
    'expiresAt',
  )
  day(s.slice(0, 10))
  return s
}
export function amount(b: Row) {
  const n = quantity(b.quantity, b.unit)
  check(n > 0 && n <= 100000000, 'INVALID_QUANTITY', 'quantity')
  return n
}
export function money(raw: unknown, zero = false) {
  const n = scaled(raw, 2)
  check(n >= (zero ? 0 : 1) && n <= 1000000000, 'INVALID_RATE', 'rateInrPerQ')
  return n
}
export function notes(raw: unknown, required = false) {
  check(
    typeof raw === 'string' && raw.length <= 250 && (!required || raw.trim()),
    'INVALID_TEXT',
    'notes',
  )
  check(!/[@]|https?:|www\.|(?:[0-9०-९][\s().+-]*){7}/i.test(raw), 'CONTACT_DATA', 'notes')
  return raw.trim()
}
export function scope(village: string, product?: string) {
  check(Object.hasOwn(villages, village), 'INVALID_VILLAGE', 'village')
  if (product !== undefined) check(Object.hasOwn(products, product), 'INVALID_PRODUCT', 'product')
}
export function summary(db: Store, village: string, product: string, date: string) {
  scope(village, product)
  day(date)
  const totals = db.all(
    "SELECT kind,SUM(remaining) n FROM entries WHERE village=? AND product=? AND day=? AND state='open' AND hidden=0 AND expiresAt>? GROUP BY kind",
    village,
    product,
    date,
    NOW,
  )
  const get = (kind: string) => totals.find((t) => t.kind === kind)?.n || 0
  const s = get('listings'),
    d = get('requests')
  const sold = db.one(
    'SELECT COALESCE(SUM(s.qty),0) n FROM sales s JOIN offers o ON o.id=s.offerId JOIN entries l ON l.id=o.listingId LEFT JOIN reversals r ON r.sale=s.id WHERE r.sale IS NULL AND l.village=? AND l.product=? AND substr(s.soldAt,1,10)=?',
    village,
    product,
    date,
  )!.n
  return {
    village,
    product,
    date,
    supplyQ: fixed(s, 4),
    demandQ: fixed(d, 4),
    gapQ: fixed(d - s, 4),
    soldQ: fixed(sold, 4),
  }
}
export const currentPrice = (db: Store, market: string, product: string, date: string) =>
  db.one(
    'SELECT * FROM prices WHERE market=? AND product=? AND date=? ORDER BY revision DESC LIMIT 1',
    market,
    product,
    date,
  )
export const live = (r: Row) => !r.hidden && r.state === 'open' && r.remaining > 0 && r.expiresAt > NOW
export function entry(r: Row) {
  return {
    id: r.id,
    village: r.village,
    product: r.product,
    day: r.day,
    expiresAt: r.expiresAt,
    totalKg: fixed(r.total),
    openKg: fixed(r.remaining),
    rateInrPerQ: r.rate ? fixed(r.rate) : null,
    notes: r.notes,
    version: r.version,
    state: r.hidden ? 'hidden' : r.state === 'open' && r.expiresAt <= NOW ? 'expired' : r.state,
  }
}
export const saleQuery =
  'SELECT s.*,o.listingId,o.requestId,l.village,l.product,r.sale reversed FROM sales s JOIN offers o ON o.id=s.offerId JOIN entries l ON l.id=o.listingId LEFT JOIN reversals r ON r.sale=s.id'
export function sale(r: Row) {
  return {
    id: r.id,
    listingId: r.listingId,
    requestId: r.requestId,
    offerId: r.offerId,
    quantityKg: fixed(r.qty),
    rateInrPerQ: fixed(r.rate),
    grossInr: fixed(r.gross),
    soldAt: r.soldAt,
    state: r.reversed ? 'reversed' : 'farmer_reported',
  }
}
export function invalidate(db: Store) {
  db.run(
    `UPDATE offers SET state='invalidated',version=version+1 WHERE state='quoted' AND (expiresAt<=? OR EXISTS(
 SELECT 1 FROM entries e WHERE e.id IN (offers.listingId,offers.requestId) AND
 (e.state!='open' OR e.hidden=1 OR e.remaining<offers.qty OR e.expiresAt<offers.expiresAt)))`,
    NOW,
  )
}
export function compare(db: Store, l: Row, o: Row, costs: Row) {
  const options = ['BAR', 'PUN', 'quote'].map((key) => {
    const rate = key === 'quote' ? o.rate : currentPrice(db, key, l.product, TODAY)?.modal
    const cost = costs[key] == null || costs[key] === '' ? null : money(costs[key], true)
    const total = rate ? gross(o.qty, rate) : null
    return {
      key,
      rateInrPerQ: rate ? fixed(rate) : null,
      grossInr: total === null ? null : fixed(total),
      netInr: total === null || cost === null ? null : fixed(total - cost),
    }
  })
  const sorted = options
    .filter((x) => x.netInr !== null)
    .sort((a, b) => Number(b.netInr) - Number(a.netInr))
  const ranked = sorted.length === options.filter((x) => x.grossInr !== null).length && sorted.length > 1
  const cents = (s: string) => Number(s.replace('.', ''))
  return {
    options,
    date: TODAY,
    quantityKg: fixed(o.qty),
    best: ranked ? sorted[0].key : null,
    leadInr: ranked ? fixed(cents(sorted[0].netInr!) - cents(sorted[1].netInr!)) : null,
  }
}
export type Context = {
  db: Store
  user: User
  method: string
  path: string
  body: Row
  query: Row
  token: string
  version: (r: Row) => void
  audit: (action: string, target: string, gp?: string, reason?: string) => void
}
export function requireRole(u: User, ...roles: string[]) {
  check(roles.includes(u.role), 'FORBIDDEN', undefined, 403)
}
export function member(u: User, v: string) {
  check(u.gps.includes(v), 'FORBIDDEN', undefined, 403)
}
export function market(s: string) {
  check(Object.hasOwn(markets, s), 'INVALID_MARKET')
  return s
}
