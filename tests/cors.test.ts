import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { once } from 'node:events'
import express from 'express'
import { setup } from '../server/app'
import { parseOrigins } from '../server/cors'

const front = 'https://front.example'
const server = setup(express(), ':memory:', [front]).listen(0, '127.0.0.1')
await once(server, 'listening')
const address = server.address()
const base = 'http://127.0.0.1:' + (typeof address === 'object' && address?.port) + '/api/v1'
after(() => server.close())

const post = (path: string, body: object, origin = front, headers: Record<string, string> = {}) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, ...headers },
    body: JSON.stringify(body),
  })

test('parses exact origins and drops invalid ones', () => {
  assert.deepEqual(parseOrigins(' https://a.example/ ,http://localhost:5173,ftp://x,nonsense,'), [
    'https://a.example',
    'http://localhost:5173',
  ])
  assert.deepEqual(parseOrigins(undefined), [])
})

test('answers preflight only for allowed origins', async () => {
  const ok = await fetch(base + '/listings', {
    method: 'OPTIONS',
    headers: { Origin: front, 'Access-Control-Request-Method': 'POST' },
  })
  assert.equal(ok.status, 204)
  assert.equal(ok.headers.get('access-control-allow-origin'), front)
  assert.equal(ok.headers.get('access-control-allow-credentials'), 'true')
  assert.match(ok.headers.get('access-control-allow-headers')!, /X-CSRF-Token/)
  assert.match(ok.headers.get('access-control-allow-methods')!, /PATCH/)
  const other = await fetch(base + '/listings', {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
  })
  assert.equal(other.headers.get('access-control-allow-origin'), null)
})

test('adds CORS headers to allowed reads and varies on Origin', async () => {
  const ok = await fetch(base + '/catalog', { headers: { Origin: front } })
  assert.equal(ok.status, 200)
  assert.equal(ok.headers.get('access-control-allow-origin'), front)
  assert.match(ok.headers.get('vary')!, /Origin/)
  const other = await fetch(base + '/catalog', { headers: { Origin: 'https://evil.example' } })
  assert.equal(other.headers.get('access-control-allow-origin'), null)
  assert.match(other.headers.get('vary')!, /Origin/)
})

test('signs in from an allowed origin with a cross-site cookie', async () => {
  const challenge = await post('/auth/challenges', { account: 'F01' })
  assert.equal(challenge.status, 201)
  const { challengeId } = ((await challenge.json()) as any).data
  const verify = await post('/auth/verify', { challengeId, code: '123456', accepted: true })
  assert.equal(verify.status, 200)
  const [cookie] = verify.headers.getSetCookie()
  assert.match(cookie, /^shivar_sid=/)
  assert.match(cookie, /SameSite=None/)
  assert.match(cookie, /Secure/)
  assert.match(cookie, /HttpOnly/)
  const { csrf } = ((await verify.json()) as any).data
  const logout = await post('/auth/logout', {}, front, {
    Cookie: cookie.split(';')[0],
    'X-CSRF-Token': csrf,
  })
  assert.equal(logout.status, 204)
  assert.match(logout.headers.getSetCookie()[0], /SameSite=None/)
})

test('rejects writes from other origins', async () => {
  const res = await post('/auth/challenges', { account: 'F01' }, 'https://evil.example')
  assert.equal(res.status, 403)
})
