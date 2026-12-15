export const TODAY = '2026-12-15',
  NOW = TODAY + 'T10:00:00+05:30',
  EOD = TODAY + 'T23:59:00+05:30'
export const villages = { PIM: ['Pimpali', 'पिंपळी'], DOR: ['Dorlewadi', 'डोर्लेवाडी'] }
export const products = {
  ON: ['Red onion', 'लाल कांदा'],
  TO: ['Tomato', 'टोमॅटो'],
  MZ: ['Yellow maize', 'पिवळा मका'],
  ONB: ['Red onion · B', 'लाल कांदा · B'],
}
export const markets = { BAR: ['Baramati', 'बारामती'], PUN: ['Pune', 'पुणे'] }
export const roles = {
  visitor: ['Visitor', 'पाहुणे'],
  farmer: ['Farmer', 'शेतकरी'],
  buyer: ['Verified buyer', 'मान्यताप्राप्त खरेदीदार'],
  gp: ['GP operator', 'ग्रामपंचायत कर्मचारी'],
  admin: ['Project admin', 'प्रकल्प प्रशासक'],
}
export type Role = keyof typeof roles
export type User = { id: string; role: Role; gps: string[]; name: string[]; phone: string }
export const accounts: User[] = [
  { id: 'F01', role: 'farmer', gps: ['PIM'], name: ['Sunita Pawar', 'सुनीता पवार'], phone: '•••• 0421' },
  {
    id: 'B01',
    role: 'buyer',
    gps: ['PIM', 'DOR'],
    name: ['Shree Ganesh Traders', 'श्री गणेश ट्रेडर्स'],
    phone: '•••• 1180',
  },
  {
    id: 'B02',
    role: 'buyer',
    gps: ['PIM', 'DOR'],
    name: ['Baramati Fresh Co.', 'बारामती फ्रेश कं.'],
    phone: '•••• 7712',
  },
  { id: 'O01', role: 'gp', gps: ['PIM'], name: ['Rahul Kadam', 'राहुल कदम'], phone: '•••• 3305' },
  {
    id: 'A01',
    role: 'admin',
    gps: ['PIM', 'DOR'],
    name: ['Meera Joshi', 'मीरा जोशी'],
    phone: '•••• 6620',
  },
]
export const digits = (v: string) => v.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d))).trim()
export const dateAdd = (date: string, n: number) =>
  new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10)
// Integer hundredths of a kg, or paise. Parse the input as text so excess places are rejected.
export function scaled(raw: unknown, places: number) {
  if (typeof raw !== 'string') return NaN
  const s = digits(raw)
  if (!new RegExp('^\\d{1,10}(?:\\.\\d{1,' + places + '})?$').test(s)) return NaN
  const [i, f = ''] = s.split('.')
  return Number(i + f.padEnd(places, '0'))
}
export const quantity = (raw: unknown, unit: string) =>
  unit === 'q' ? scaled(raw, 4) : unit === 'kg' ? scaled(raw, 2) : NaN
export function fixed(n: number, places = 2) {
  const s = String(Math.abs(n)).padStart(places + 1, '0')
  return (n < 0 ? '-' : '') + s.slice(0, -places) + '.' + s.slice(-places)
}
export const gross = (qty: number, rate: number) => Number((BigInt(qty) * BigInt(rate) + 5000n) / 10000n)
export type Summary = {
  village: string
  product: string
  date: string
  supplyQ: string
  demandQ: string
  gapQ: string
  soldQ: string
}
export type Price = {
  market: string
  product: string
  date: string
  min: string | null
  modal: string | null
  max: string | null
  source: string
  checkedAt: string
  status: string
}
export type Entry = {
  id: string
  village: string
  product: string
  day: string
  expiresAt: string
  openKg: string
  totalKg: string
  state: string
  version: number
  rateInrPerQ: string | null
  notes: string
}
export type Offer = Entry & { listingId: string; requestId: string; quantityKg: string; pickup: string }
export type Sale = {
  id: string
  offerId: string
  listingId: string
  requestId: string
  quantityKg: string
  grossInr: string
  rateInrPerQ: string
  state: string
  soldAt: string
}
export type ListingInput = {
  village: string
  product: string
  day: string
  expiresAt: string
  unit: string
  quantity: string
  notes: string
  rateInrPerQ: string
  consentId?: string
}
