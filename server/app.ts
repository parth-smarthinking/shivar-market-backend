import type { Express } from 'express'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { Store } from './db.ts'
import { api } from './api.ts'
import { cors, parseOrigins } from './cors.ts'

export function setup(
  app: Express,
  path: string,
  origins = parseOrigins(process.env.SHIVAR_ALLOWED_ORIGINS),
) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  app.disable('x-powered-by')
  app.set('etag', false)
  // Behind Vercel's proxy, trust X-Forwarded-Proto so session cookies are marked Secure.
  if (process.env.VERCEL) app.set('trust proxy', true)
  app.use('/api/v1', cors(origins), api(new Store(path), origins))
  return app
}
