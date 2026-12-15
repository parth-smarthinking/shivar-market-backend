import { contract } from './contract.ts'
import express, { type Request, type Response } from 'express'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  accounts,
  dateAdd,
  digits,
  fixed,
  markets,
  NOW,
  products,
  TODAY,
  villages,
  type User,
} from '../shared.ts'
import { Store, hash, type Row } from './db.ts'
import { check, currentPrice, day, market, Problem, scope, summary, type Context } from './domain.ts'
import { trade } from './trade.ts'
import { staff } from './staff.ts'

const cookie = 'shivar_sid'
function profile(db: Store, id: string) {
  const account = accounts.find((a) => a.id === id)
  const gps = db.all('SELECT village FROM grants WHERE user=? AND active=1', id).map((g) => g.village)
  check(account && gps.length, 'FORBIDDEN', undefined, 403)
  return { ...account, gps }
}
const jsonBody = z.record(z.string(), z.unknown())
export function api(db: Store, origins: string[] = []) {
  const router = express.Router()
  router.get('/openapi.json', (_, res) => res.json(contract))
  router.use(express.json({ limit: '512kb' }))
  router.use((req: Request, res: Response) => {
    const requestId = randomUUID(),
      meta = { requestId, asOf: NOW, nextCursor: null as null | string }
    const { method: m, path } = req,
      q = req.query as Row
    const token = hash(req.headers.cookie?.match(/(?:^|; )shivar_sid=([^;]+)/)?.[1] || '')
    const session = db.one('SELECT * FROM sessions WHERE token=? AND expires>?', token, Date.now())
    const write = m !== 'GET'
    // Browsers send cookies to a cross-site API only with SameSite=None, which requires Secure.
    const cookieOptions = {
      httpOnly: true,
      path: '/',
      ...(origins.length
        ? { sameSite: 'none' as const, secure: true }
        : { sameSite: 'strict' as const, secure: req.secure }),
    }
    const audit = (action: string, target: string, gp = '', reason = '') =>
      db.run(
        'INSERT INTO audit(actor,action,target,village,reason,at,requestId) VALUES(?,?,?,?,?,?,?)',
        session?.user || 'visitor',
        action,
        target,
        gp,
        reason,
        NOW,
        requestId,
      )
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
    const send = (data: any, status = 200) => {
      if (data?.version) res.set('ETag', '"' + data.version + '"')
      if (Array.isArray(data) && !['/prices', '/summary'].includes(path)) {
        const limit = Number(q.limit ?? 20),
          offset = Number(q.cursor ?? 0)
        check(
          Number.isInteger(limit) &&
            limit > 0 &&
            limit <= 100 &&
            Number.isSafeInteger(offset) &&
            offset >= 0,
          'INVALID_PAGE',
        )
        if (offset + limit < data.length) meta.nextCursor = String(offset + limit)
        data = data.slice(offset, offset + limit)
      }
      return res.status(status).json({ data, meta })
    }
    try {
      const validation = jsonBody.safeParse(req.body ?? {})
      check(
        validation.success && Object.values(q).every((v) => typeof v === 'string'),
        'BAD_REQUEST',
        undefined,
        400,
      )
      const b: Row = validation.data
      if (write) {
        check(['POST', 'PATCH'].includes(m) && req.is('application/json'), 'BAD_REQUEST', undefined, 400)
        check(
          !req.headers.origin ||
            origins.includes(req.headers.origin) ||
            new URL(req.headers.origin).host === req.headers.host,
          'FORBIDDEN',
          undefined,
          403,
        )
      }
      if (m === 'GET') {
        if (path === '/auth/session')
          return send(session ? { user: profile(db, session.user), csrf: session.csrf } : null)
        if (path === '/health/ready') return send({ ready: !!db.one('SELECT 1') })
        if (path === '/catalog')
          return send({ villages, products, markets, units: ['kg', 'q'], revision: 1, demo: true })
        if (path === '/summary') {
          check(q.product, 'INVALID_PRODUCT')
          return send(summary(db, q.village, q.product, q.date ?? TODAY))
        }
        if (path === '/prices') {
          scope(q.village ?? 'PIM', q.product)
          check(q.product, 'INVALID_PRODUCT')
          const d = day(q.date ?? TODAY),
            n = Number(q.history ?? 1)
          check([1, 7, 30].includes(n), 'INVALID_HISTORY')
          const sources = q.market ? [market(q.market)] : Object.keys(markets)
          return send(
            Array.from({ length: n }, (_, i) => dateAdd(d, i - n + 1)).flatMap((date) =>
              sources.map((k) => {
                const p = currentPrice(db, k, q.product, date),
                  f = db.one('SELECT * FROM feeds WHERE market=?', k)!
                return {
                  market: k,
                  product: q.product,
                  date,
                  unit: 'INR/q',
                  min: p ? fixed(p.min) : null,
                  modal: p ? fixed(p.modal) : null,
                  max: p ? fixed(p.max) : null,
                  checkedAt: f.checkedAt,
                  source: p?.source ?? 'DEMO',
                  status: p
                    ? f.status
                    : date < dateAdd(TODAY, -6) && new Date(date).getUTCDay() === 0
                      ? 'closed'
                      : 'unavailable',
                }
              }),
            ),
          )
        }
      }
      if (m === 'POST' && path === '/auth/challenges') {
        const id = randomUUID(),
          expires = Date.now() + 180000
        db.run('DELETE FROM challenges WHERE expires<=?', Date.now())
        check(typeof b.account === 'string' && b.account.length <= 8)
        check(
          db.one('SELECT count(*) n FROM challenges WHERE user=?', b.account)!.n < 12,
          'RATE_LIMIT',
          undefined,
          429,
        )
        db.run('INSERT INTO challenges(id,user,expires) VALUES(?,?,?)', id, b.account, expires)
        return send({ challengeId: id, expiresAt: new Date(expires).toISOString() }, 201)
      }
      if (m === 'POST' && path === '/auth/verify') {
        const challenge = db.one(
          'SELECT * FROM challenges WHERE id=? AND expires>? AND attempts<5',
          b.challengeId || '',
          Date.now(),
        )
        check(challenge, 'INVALID_CODE', undefined, 401)
        db.run('UPDATE challenges SET attempts=attempts+1 WHERE id=?', challenge.id)
        check(digits(String(b.code)) === '123456' && b.accepted === true, 'INVALID_CODE', undefined, 401)
        const user = profile(db, challenge.user),
          sid = randomUUID(),
          csrf = randomUUID()
        db.transaction(() => {
          db.run('DELETE FROM challenges WHERE id=?', challenge.id)
          if (session) db.run('DELETE FROM consents WHERE actor=?', session.user)
          db.run('DELETE FROM sessions WHERE token=? OR expires<=?', token, Date.now())
          db.run('INSERT INTO sessions VALUES(?,?,?,?)', hash(sid), user.id, csrf, Date.now() + 900000)
        })
        res.cookie(cookie, sid, cookieOptions)
        return send({ user, csrf })
      }
      if (path === '/demo/reset' && m === 'POST') {
        check(req.get('X-Shivar-Demo') === 'reset' && b.confirm === true, 'FORBIDDEN', undefined, 403)
        db.transaction(() => db.reset())
        res.clearCookie(cookie, cookieOptions)
        return send({ reset: true })
      }
      check(session, 'SIGNED_OUT', undefined, 401)
      if (write) check(req.get('X-CSRF-Token') === session.csrf, 'FORBIDDEN', undefined, 403)
      const user: User = profile(db, session.user)
      if (req.get('X-Active-Account'))
        check(req.get('X-Active-Account') === user.id, 'SIGNED_OUT', undefined, 401)
      if (req.get('X-Background') !== '1')
        db.run('UPDATE sessions SET expires=? WHERE token=?', Date.now() + 900000, token)
      if (path === '/me' && m === 'GET') return send({ user, csrf: session.csrf })
      if (path === '/auth/logout' && m === 'POST') {
        db.run('DELETE FROM sessions WHERE token=?', token)
        db.run('DELETE FROM consents WHERE actor=?', user.id)
        res.clearCookie(cookie, cookieOptions)
        return res.sendStatus(204)
      }
      const version = (r: Row) =>
        check(req.get('If-Match') === '"' + r.version + '"', 'STALE', undefined, 412)
      const context: Context = { db, user, method: m, path, body: b, query: q, token, version, audit }
      const run = () =>
        /^\/(listings|requests|offers|sales|compare)(\/[^/]+)?$/.test(path)
          ? trade(context)
          : staff(context)
      const create = m === 'POST' && path !== '/compare'
      const result = write
        ? db.transaction(() => {
            if (!create) return run()
            const key = req.get('Idempotency-Key'),
              digest = hash(JSON.stringify(b))
            check(key && key.length <= 128, 'KEY_REQUIRED', undefined, 400)
            const actor = user.id + ':' + user.gps.join(',')
            const prior = db.one(
              'SELECT * FROM receipts WHERE actor=? AND route=? AND key=?',
              actor,
              path,
              key,
            )
            if (prior) {
              check(prior.hash === digest, 'KEY_CONFLICT', undefined, 409)
              return JSON.parse(prior.body)
            }
            const data = run()
            db.run(
              'INSERT INTO receipts VALUES(?,?,?,?,?)',
              actor,
              path,
              key,
              digest,
              JSON.stringify(data),
            )
            return data
          })
        : run()
      if (result.download !== undefined)
        return res
          .attachment('shivar-report.' + result.format)
          .type(result.format === 'csv' ? 'text/csv' : 'application/json')
          .send(result.download)
      return send(result, create ? 201 : 200)
    } catch (error) {
      const e =
        error instanceof Problem
          ? error
          : error instanceof TypeError
            ? new Problem(400, 'BAD_REQUEST')
            : new Problem(500, 'SERVER_ERROR')
      if (e.status === 500) console.error(requestId, error)
      if (e.status === 429) res.set('Retry-After', '180')
      if (
        write &&
        session &&
        ['admin', 'gp'].includes(accounts.find((a) => a.id === session.user)?.role || '')
      )
        audit('failed_' + e.message, path.split('/')[1])
      return res.status(e.status).json({ error: { code: e.message, field: e.field, requestId } })
    }
  })
  router.use((_err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    res.status(400).json({ error: { code: 'BAD_REQUEST', requestId: randomUUID() } })
  })
  return router
}
