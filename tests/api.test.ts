import assert from 'node:assert/strict'
import { test, after, beforeEach } from 'node:test'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import express from 'express'
import { Store } from '../server/db'
import { api } from '../server/api'
import { TODAY, EOD, NOW, gross, quantity } from '../shared'
const db = new Store(':memory:')
const server = express().use('/api/v1', api(db)).listen(0, '127.0.0.1')
await once(server, 'listening')
const address = server.address()
const origin = 'http://127.0.0.1:' + (typeof address === 'object' && address?.port) + '/api/v1'
after(() => {
  server.close()
  db.db.close()
})
beforeEach(() => db.transaction(() => db.reset()))
function client() {
  let cookie = '',
    csrf = ''
  async function call(
    path: string,
    body?: any,
    status = body ? 201 : 200,
    key: string = randomUUID(),
    version?: number,
  ) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
      cookie,
      'X-CSRF-Token': csrf,
    }
    if (version) headers['If-Match'] = '"' + version + '"'
    const r = await fetch(origin + path, {
      headers,
      method: version ? 'PATCH' : body ? 'POST' : 'GET',
      body: JSON.stringify(body),
    })
    const txt = await r.text()
    assert.equal(r.status, status, path + ' ' + txt.slice(0, 250))
    cookie = r.headers.get('set-cookie')?.split(';')[0] || cookie
    if (r.headers.has('Content-Disposition')) return txt
    const json = txt ? JSON.parse(txt) : {}
    csrf = json.data?.csrf || csrf
    return json.data ?? json.error
  }
  async function login(account: string) {
    const { challengeId } = await call('/auth/challenges', { account })
    await call('/auth/verify', { challengeId, code: '१२३४५६', accepted: true }, 200)
    return call
  }
  return { call, login }
}
const anon = client().call
const base = { village: 'PIM', product: 'ON', day: TODAY, quantity: '12', unit: 'q', expiresAt: EOD }
const quote = {
  listingId: 'L09',
  requestId: 'R01',
  rateInrPerQ: '2300',
  pickup: 'farm_pickup',
  quantity: '12',
  unit: 'q',
  expiresAt: TODAY + 'T16:00:00+05:30',
}
const sale = { offerId: 'O01', quantity: '5', unit: 'q', rateInrPerQ: '2300', soldAt: NOW }
const summary = (v = 'PIM', p = 'ON') =>
  anon('/summary?village=' + v + '&product=' + p + '&date=' + TODAY)
const setup = async () => {
  const f = await client().login('F01'),
    b = await client().login('B01')
  assert.equal((await f('/listings', base)).id, 'L09')
  assert.equal((await b('/offers', quote)).id, 'O01')
  return { f, b }
}
test('T01: market provenance, grades and missing prices', async () => {
  const rates = await anon('/prices?product=ON')
  assert.deepEqual(
    rates.map((p: any) => p.modal),
    ['2200.00', '2350.00'],
  )
  assert.equal(rates[0].source, 'BAR-1215')
  assert.equal((await anon('/prices?product=ONB'))[0].modal, null)
  assert.equal((await anon('/prices?product=ON&history=30')).length, 60)
})
test('T02/T03: exact quantities, replay and scope', async () => {
  const f = await client().login('F01')
  assert.equal((await summary()).supplyQ, '18.0000')
  assert.equal(quantity('०.०००१', 'q'), 1)
  assert.equal(gross(5000, 101), 51)
  const lot = await f('/listings', base, 201, 'test')
  assert.equal(lot.openKg, '1200.00')
  assert.deepEqual(await f('/listings', base, 201, 'test'), lot)
  await f('/listings', { ...base, quantity: '13' }, 409, 'test')
  for (const bad of [
    { quantity: '0' },
    { quantity: '1.00001' },
    { quantity: '-1' },
    { unit: 'lb' },
    { notes: '९८७६५४३२१०' },
  ])
    await f('/listings', { ...base, ...bad }, 422)
  await f('/listings', { ...base, village: 'DOR' }, 403)
  const s = await summary()
  assert.deepEqual([s.supplyQ, s.demandQ, s.gapQ], ['30.0000', '42.0000', '12.0000'])
  assert.equal((await summary('DOR')).gapQ, '-5.0000')
  assert.equal((await summary('PIM', 'ONB')).demandQ, '0.0000')
  await f('/listings/L09', { quantity: '100', unit: 'kg' }, 412, 'stale', 2)
  await f('/listings/L09', { state: 'withdrawn', reason: 'storage' }, 200, 'ok', 1)
  assert.equal((await summary()).supplyQ, '18.0000')
})
test('T04: quote privacy and net comparison', async () => {
  const { f, b } = await setup(),
    other = await client().login('B02')
  assert.equal((await summary()).demandQ, '42.0000')
  assert.equal((await other('/offers')).length, 0)
  assert.equal((await b('/listings/L09')).owner, undefined)
  await other('/offers', quote, 404)
  await f('/listings/L01', undefined, 404)
  await anon('/listings', undefined, 401)
  const costs = { BAR: '600', PUN: '1680', quote: '0' }
  const cmp = await f('/compare', { offerId: 'O01', costs }, 200)
  assert.equal(cmp.leadInr, '1080.00')
  assert.deepEqual(
    cmp.options.map((o: any) => o.netInr),
    ['25800.00', '26520.00', '27600.00'],
  )
  assert.equal((await f('/compare', { offerId: 'O01', costs: { ...costs, quote: '' } }, 200)).best, null)
  await b('/requests/R01', { quantity: '10', unit: 'q' }, 200, 'key', 1)
  assert.equal((await f('/offers'))[0].state, 'invalidated')
  await f('/sales', sale, 409)
})
test('T05: concurrent retries, one partial sale and linked reversal', async () => {
  const { f } = await setup(),
    gp = await client().login('O01')
  const [r, retry] = await Promise.all([f('/sales', sale, 201, 'sell'), f('/sales', sale, 201, 'sell')])
  assert.deepEqual(r, retry)
  assert.deepEqual([r.grossInr, r.listingOpenKg, r.requestOpenKg], ['11500.00', '700.00', '1900.00'])
  await f('/sales', sale, 409)
  const s = await summary()
  assert.deepEqual([s.supplyQ, s.demandQ, s.soldQ], ['25.0000', '37.0000', '5.0000'])
  assert.equal((await gp('/gp/reports?village=PIM')).rows[0].realisedInrPerQ, '2300.00')
  const review = await f('/reviews', { target: r.id, kind: 'correction', reason: 'duplicate paperwork' })
  await gp('/reviews/' + review.id, { decision: 'approved', reason: 'checked' }, 200, 'approve', 1)
  assert.equal((await summary()).supplyQ, '30.0000')
  await f('/sales', sale, 409)
})
test('T08: report and scoped exports agree', async () => {
  const gp = await client().login('O01'),
    filters = { village: 'PIM', product: 'ON', start: TODAY, end: TODAY, benchmark: 'PUN' }
  await gp('/gp/reports?village=DOR', undefined, 403)
  const report = await gp('/gp/reports?' + new URLSearchParams(filters))
  for (const format of ['csv', 'json']) {
    const job = await gp('/exports', { filters, format }),
      txt = await gp('/exports/' + job.id)
    if (format === 'json') assert.deepEqual(JSON.parse(txt), report)
    else assert.match(txt, /PIM,ON,2026-12-15,18.0000,42.0000,24.0000,0.0000,DEMO/)
    assert.doesNotMatch(txt, /phone|F01|B01/)
  }
  await gp('/reviews/V02', { decision: 'approved', reason: 'checked' }, 200, 'hide', 1)
  assert.equal((await summary('PIM', 'MZ')).supplyQ, '0.0000')
})
test('T09: bad rows, duplicates, approved revisions and delayed status', async () => {
  const admin = await client().login('A01')
  const row = { external: 'ON', unit: 'INR/q', date: TODAY, min: '2600', modal: '2400', max: '2500' }
  const bad = await admin('/imports', { market: 'PUN', rows: [row] })
  assert.equal(bad.rejected, 1)
  assert.equal((await admin('/imports', { market: 'PUN', rows: [row] })).replayed, true)
  await admin('/admin/feeds/PUN', { status: 'delayed' }, 200, 'pause', 1)
  const previous = (await anon('/prices?product=ON'))[1]
  assert.deepEqual([previous.date, previous.modal, previous.status], [TODAY, '2350.00', 'delayed'])
  const good = await admin('/imports', { market: 'PUN', rows: [{ ...row, min: '2200' }] })
  await admin('/imports/' + good.id + '/publish', {})
  assert.equal((await anon('/prices?product=ON'))[1].modal, '2400.00')
})
test('Revocation ends active sessions. Assisted publication requires single-use permission.', async () => {
  const gp = await client().login('O01'),
    f = await client().login('F01'),
    admin = await client().login('A01')
  await gp('/sales', sale, 403)
  await gp('/listings', base, 403)
  const proof = await gp('/consents', { owner: 'F01', village: 'PIM', code: '123456', approved: true })
  const data = { ...base, consentId: proof.id }
  await gp('/listings', data)
  await gp('/listings', data, 403)
  assert.equal((await f('/listings'))[0].id, 'L09')
  await admin('/admin/grants/F01-PIM', { active: false, reason: 'demo revoke' }, 200, 'revoke', 1)
  await f('/listings', undefined, 401)
  await admin('/offers', undefined, 403)
})
test('Farmers can refuse assistance and withdraw unused proof', async () => {
  const f = await client().login('F01'),
    gp = await client().login('O01')
  const consent = { owner: 'F01', village: 'PIM', code: '123456', approved: true }
  const proof = await gp('/consents', consent)
  await f('/consents/assistance', { allowed: false }, 200, 'opt-out', 1)
  await gp('/listings', { ...base, consentId: proof.id }, 403)
  await gp('/consents', consent, 403)
  await f('/consents/assistance', { allowed: true }, 200, 'opt-in', 2)
  await gp('/consents', consent)
})
test('A challenge can be used once and a timed-out session cannot read private records', async () => {
  const call = client().call
  const challenge = await call('/auth/challenges', { account: 'F01' })
  const body = { challengeId: challenge.challengeId, code: '123456', accepted: true }
  await call('/auth/verify', { ...body, code: '000000' }, 401)
  await call('/me', undefined, 401)
  await call('/auth/verify', body, 200)
  await call('/auth/verify', body, 401)
  db.run('UPDATE sessions SET expires=0')
  await call('/listings', undefined, 401)
})
