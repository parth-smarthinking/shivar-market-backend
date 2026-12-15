import express from 'express'
import { mkdirSync } from 'node:fs'
import { Store } from './db.ts'
import { api } from './api.ts'
if (process.env.NODE_ENV === 'production') throw Error('Demo identities cannot run in production.')
const app = express()
app.disable('x-powered-by')
app.set('etag', false)
mkdirSync('data', { recursive: true })
const db = new Store(process.env.SHIVAR_DB || 'data/shivar.sqlite')
app.use('/api/v1', api(db))
const port = Number(process.env.PORT || 4173)
app.listen(port, '127.0.0.1', () => console.log('Shivar API http://127.0.0.1:' + port + '/api/v1'))
