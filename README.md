# Shivar market — backend

Express + SQLite (node:sqlite) API for the village market demo, served at `/api/v1`.

```bash
npm install
npm start        # http://127.0.0.1:4173/api/v1  (PORT, SHIVAR_DB to override)
npm test         # API tests against an in-memory database
npm run check    # TypeScript check
```

Demo sign-in identities only: the server refuses to start with `NODE_ENV=production`.
The frontend lives in a separate repository.
