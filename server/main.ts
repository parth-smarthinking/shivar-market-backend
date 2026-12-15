import express from 'express'
import { setup } from './app.ts'
if (process.env.NODE_ENV === 'production') throw Error('Demo identities cannot run in production.')
const app = setup(express(), process.env.SHIVAR_DB || 'data/shivar.sqlite')
const port = Number(process.env.PORT || 4173)
app.listen(port, '127.0.0.1', () => console.log('Shivar API http://127.0.0.1:' + port + '/api/v1'))
