# Village markets · गावचा बाजार

A bilingual village market dashboard and portal for Maharashtra (BRD A-09b). Farmers check APMC prices and list harvests, buyers send private quotes, the Gram Panchayat runs reports and exports, and admins manage feeds, roles and the audit trail. Marathi first, with English one tap away.

| Layer | Technology |
| --- | --- |
| Web | Next.js 16 (App Router) hosting the approved "Village markets" design |
| API | NestJS 12, OpenAPI/Swagger, zod validation, cookie sessions with CSRF, idempotency keys, If-Match versions |
| Database | Prisma 7 with SQLite for local use (one file, no install). Postgres is a provider swap (see below) |

## The design

`apps/web/src/market/portal.js` and `apps/web/src/app/globals.css` are the approved design's own markup, copy, styles and interactions. Keep them that way: change where the data comes from, not how the screens look. Every record on screen is read from `GET /api/v1/portal/state` and `GET /api/v1/portal/prices`, and every action posts to the API.

## Demo data

30 real villages in 22 districts, 27 real APMC markets and 23 crops, in `apps/api/src/common/catalogue.ts`; activity is generated in `apps/api/src/common/seed.ts` and is identical after every reset. **Rates are simulated** around levels reported for early December 2026. People, buyers, quantities, offers and registration counts are fictional. The demo clock is fixed at 15 Dec 2026, 10:00 IST.

## Handoff

`CLAUDE.md` holds the current state, the owner's design rules, known traps and next tasks. Claude Code reads it automatically when opened in this folder.

## Run it

Needs Node.js 22.12 or newer (tested on Node 26, macOS, Chrome).

```sh
npm run setup     # installs both apps, creates apps/api/dev.db, applies migrations, seeds demo data
npm run dev       # API on http://127.0.0.1:4000, web on http://localhost:3000
```

Open **http://localhost:3000**. API docs (Swagger) are at **http://127.0.0.1:4000/api/docs**.

Production-style run:

```sh
npm run build
npm start
npm run smoke     # in another terminal: runs the BRD demo script (T01–T10) against the API, then resets
```

Other commands: `npm run db:reset` wipes and reseeds the database. The **Reset demo** button in the top bar does the same from the browser.

## Demo logins

Go to **Sign in**, pick an identity, type `123456` and tick the terms box.

| Code | Who | Role | Try this |
| --- | --- | --- | --- |
| F01 | Sunita Pawar | Farmer, Pimpali | List 12 q red onion. Balance goes 18 → 30 q against 42 q. Then Offers → Compare → Record sale 5 q = ₹11,500 |
| B01 | Shree Ganesh Traders | Buyer | Buy → the new onion lot → Send quote ₹2,300/q, 12 q, farm pickup, 16:00 against R01 |
| B02 | Baramati Fresh Co. | Buyer | Cannot see B01's quote. R02 stays 18 q |
| O01 | Rahul Kadam | GP operator, Pimpali | GP desk: KPIs, CSV/JSON export, approve buyer, hide flagged lot, assist a farmer |
| A01 | Meera Joshi | Project admin | Admin: delay/restore feeds, import a bad row (quarantined), replay (no duplicate), grant roles, audit |

The BRD §22 starting board: Pimpali onion 18 q supply vs 42 q demand, tomato 20/20, maize 30/22. Dorlewadi onion 25/20, tomato 14/18, maize 16/25.

## Business rules implemented on the server

- **Prices (PR-01–03):** matched on crop, grade and day; incompatible rows drop out of comparison with a reason; feed freshness and last-checked time shown separately from the trade date.
- **Balance (BA-01):** sums open, visible, unexpired lots and requests only. Drafts, withdrawn, hidden and expired entries never count.
- **Listings (LS-01–03):** q or kg in Latin or Devanagari digits, stored as integer hundredths of a kg; 500 q limit; no phone numbers in notes; withdraw with reason; If-Match versioning.
- **Quotes (OF-01):** only for your own request with the same GP, crop and day; within both open quantities and expiries; one open quote per buyer and lot, revisions supersede.
- **Compare (OF-02):** equal quantities, ranking only when every cost is entered; BRD numbers ₹25,800 / ₹26,520 / ₹27,600, pickup leads by ₹1,080.
- **Sales (DB-04):** one transaction with optimistic locks on lot and request, closes the used quote, invalidates quotes that no longer fit, audit event; replay with the same key returns the same receipt; a second sale on the quote is refused.
- **GP (GP-01–03):** village-scoped; coverage shows "unavailable" when there is no denominator; exports neutralise spreadsheet formulas and log actor, filters and row count; a second operator must approve an application.
- **Admin (PR-02):** checksum replay protection, quarantined rows, revisions retained on publish, role grants with reasons, revoking a grant ends that user's sessions.
- **Security:** HttpOnly SameSite session cookie, CSRF token on every write, OTP stored only as a hash, attempt limit, API binds to 127.0.0.1, the API refuses to start with `NODE_ENV=production` (demo data guard).

## Offline

The **Online/Offline** button simulates a lost connection. Listing produce while offline saves a private pending draft on this device that does not touch the village totals. Go back online and use **Account → Review & sync** to publish it once.

## Project layout

```
apps/api      NestJS API
  prisma/     schema.prisma, migrations, seed.ts
  src/common  auth guard, idempotency, balance, units/money, seed fixtures
  src/modules public (prices, summary), auth, portal (web read models), trade (listings, requests, offers, compare, sales), staff (GP, admin)
apps/web      Next.js app
  src/app     page, layout and the design's stylesheet
  src/market  portal.js (screens), motion.js (3D tilt), shell.ts (page frame), api.js (API client)
scripts/smoke.mjs  end-to-end BRD demo check
```

The web app proxies `/api/*` to the API (see `apps/web/next.config.ts`, `API_URL` to change the target), so the browser talks to one origin.

## Switching to PostgreSQL

1. In `apps/api/prisma/schema.prisma` set `provider = "postgresql"`.
2. `npm --prefix apps/api i @prisma/adapter-pg pg` and in `apps/api/src/common/prisma.service.ts` swap `PrismaBetterSqlite3` for `PrismaPg({ connectionString: url })`.
3. Set `DATABASE_URL=postgresql://…` in `apps/api/.env`, delete `prisma/migrations`, run `npx prisma migrate dev --name init` and `npx prisma db seed` inside `apps/api`.

## Not in this build

Real SMS OTP, photo upload and scanning, Redis/BullMQ jobs, S3 storage, a real APMC feed, and hosting are outside the demo stage (BRD §21–23).
