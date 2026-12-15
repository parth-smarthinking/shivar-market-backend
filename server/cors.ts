import type { Request, Response, NextFunction } from 'express'

// Comma-separated exact origins, e.g. "https://shivar.example.com,http://localhost:5173".
export function parseOrigins(value = '') {
  return value
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)
    .flatMap((o) => {
      try {
        const url = new URL(o)
        return ['http:', 'https:'].includes(url.protocol) ? [url.origin] : []
      } catch {
        return []
      }
    })
}

// Lets the listed frontends call the API with the session cookie. Other origins get no CORS headers.
export function cors(origins: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    res.vary('Origin')
    const origin = req.headers.origin
    if (!origin || !origins.includes(origin)) return next()
    res.set({
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Expose-Headers': 'ETag, Content-Disposition, Retry-After',
    })
    if (req.method !== 'OPTIONS') return next()
    res.set({
      'Access-Control-Allow-Methods': 'GET, POST, PATCH',
      'Access-Control-Allow-Headers':
        'Content-Type, Idempotency-Key, If-Match, X-Active-Account, X-Background, X-CSRF-Token, X-Shivar-Demo',
      'Access-Control-Max-Age': '600',
    })
    res.sendStatus(204)
  }
}
