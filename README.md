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

## Frontend on another origin

Set `SHIVAR_ALLOWED_ORIGINS` to a comma-separated list of exact frontend origins, such as
`https://shivar-web.vercel.app,http://localhost:5173`. Those origins get CORS headers with
credentials, and the session cookie becomes `SameSite=None; Secure`. The frontend must call the
API's full URL with `credentials: 'include'`. Browsers that block third-party cookies, such as
Safari, will not keep the session; serving the API under the frontend's own domain avoids that.

## Vercel

`index.ts` is the Vercel entry point (Express framework, see `vercel.json`). The SQLite database
lives in `/tmp`: it is reseeded on every cold start and is not shared between instances.
