// Vercel entry point: Vercel detects Express and serves this exported app as a function.
// Deploying here is a deliberate public demo, so the local NODE_ENV=production guard in
// server/main.ts does not apply. Vercel's filesystem is read-only apart from /tmp, so the
// SQLite database lives there: it is reseeded on each cold start and is not shared between
// function instances.
import express from 'express'
import { setup } from './server/app.ts'

export default setup(express(), process.env.SHIVAR_DB || '/tmp/shivar.sqlite')
