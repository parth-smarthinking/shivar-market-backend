# Shivar · शिवार

A village market dashboard and portal for Pimpali and Dorlewadi (BRD A-09b). Farmers check APMC prices and list harvests, buyers send private quotes, the Gram Panchayat runs reports and exports, and admins manage feeds, roles and the audit trail. Marathi first, with English one tap away.

This is the production-style version of the single-file demo. It follows the BRD stack:

| Layer | Technology |
| --- | --- |
| Web | Next.js 16 (App Router), React 19, TypeScript, CSS variables, three.js via React Three Fiber |
| API | NestJS 12, OpenAPI/Swagger, zod validation, cookie sessions with CSRF, idempotency keys, If-Match versions |
| Database | Prisma 7 with SQLite for local use (one file, no install). Postgres is a provider swap (see below) |

All data is fictional. The demo clock is fixed at **15 Dec 2026, 10:00 IST** so the BRD numbers always reproduce.

![Markets in Marathi](docs/screenshots/markets-marathi.png)

## Run it

Needs Node.js 22.12 or newer (tested on Node 26, macOS, Chrome).

```sh
cd ~/Documents/shivar-platform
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

Other commands: `npm run db:reset` wipes and reseeds the database. The **Reset demo** button in the sidebar does the same from the browser.

## Demo logins

Go to **Sign in**, pick an identity, press **Fill demo code** (or type `123456`), tick the terms box.

| Code | Who | Role | Try this |
| --- | --- | --- | --- |
| F01 | Sunita Pawar | Farmer, Pimpali | List 12 q red onion → L09. Balance goes 18 → 30 q against 42 q. Then Offers → Compare → Record sale 5 q = ₹11,500 |
| B01 | Shree Ganesh Traders | Buyer | Buy → L09 → Send quote ₹2,300/q, 12 q, farm pickup, 16:00 against R01 |
| B02 | Baramati Fresh Co. | Buyer | Cannot see B01's quote. R02 stays 18 q |
| O01 | Rahul Kadam | GP operator, Pimpali | GP desk: KPIs, CSV/JSON export, approve buyer, hide flagged lot, reverse a sale, assist a farmer |
| A01 | Meera Joshi | Project admin | Admin: delay/restore feeds, import sample file (1 row quarantined), replay (no duplicate), publish, grant/revoke roles, audit |

The BRD §22 starting board: Pimpali onion 18 q supply vs 42 q demand, tomato 20/20, maize 30/22. Dorlewadi onion 25/20, tomato 14/18, maize 16/25.

## What's interactive and 3D

- **Living field (Markets):** a low-poly 3D shivar with 500 crop stalks swaying in the wind, the selected crop (onion, tomato or maize) floating above it, and a camera that follows your pointer. At night it turns into moonlight and fireflies.
- **3D balance scale (Balance):** a wooden scale with demand sacks (blue) and supply sacks (green, 5 q each). The beam tilts on a spring toward the heavier side. Publish a lot and click "Watch the sacks drop": new sacks fall from the sky and bounce. Drag to rotate.
- **Tilt sticker cards:** every card leans toward your pointer with a moving glare.
- **Flip price cards:** click a market card to flip it and see the source, trade date, last-checked time and 7/30-day band.
- **Flip identity cards** on sign-in, popping OTP boxes, rolling counters, self-drawing trend lines.
- **Celebrations:** a spinning 3D gold ₹ coin and a grain burst when a sale is recorded; a grain burst when a lot is published.
- Kept from the demo: neo-brutal sticker look, price ticker, spinning DEMO badge, rotating sun, persisted dark/light theme, fireflies, Marathi with Devanagari digits.

Everything respects `prefers-reduced-motion` and falls back to a 2D SVG scale when WebGL is not available.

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

Use the **Online/Offline** button in the top bar. Public prices and balances come from the saved copy with a warning. Listing produce while offline saves a private pending draft that doesn't touch the totals. Under **Account**, choose Personal device to keep drafts for 48 h (shared devices keep them in memory only), then reconnect and **Sync and publish** (same retry key, so no duplicates) or **Discard**.

## Project layout

```
apps/api      NestJS API
  prisma/     schema.prisma, migrations, seed.ts
  src/common  auth guard, idempotency, balance, units/money, seed fixtures
  src/modules public (prices, summary), auth, trade (listings, requests, offers, compare, sales), staff (GP, admin)
apps/web      Next.js app
  src/app     one folder per screen: markets, balance, sign-in, sell, my-lots, buy, offers, gp, admin, account
  src/components  Shell, ui (tilt cards, modal, counters), TrendChart, three/FieldScene, three/Scale3D, Fx
  src/lib     API client, app store, Marathi dictionary, formatting
scripts/smoke.mjs  end-to-end BRD demo check
```

The web app proxies `/api/*` to the API (see `apps/web/next.config.ts`, `API_URL` to change the target), so the browser talks to one origin.

## Switching to PostgreSQL

1. In `apps/api/prisma/schema.prisma` set `provider = "postgresql"`.
2. `npm --prefix apps/api i @prisma/adapter-pg pg` and in `apps/api/src/common/prisma.service.ts` swap `PrismaBetterSqlite3` for `PrismaPg({ connectionString: url })`.
3. Set `DATABASE_URL=postgresql://…` in `apps/api/.env`, delete `prisma/migrations`, run `npx prisma migrate dev --name init` and `npx prisma db seed` inside `apps/api`.

## Not in this build

Real SMS OTP, photo upload and scanning, Redis/BullMQ jobs, S3 storage, a real APMC feed, and hosting are outside the demo stage (BRD §21–23). The earlier Vite/Express version is untouched at `~/Documents/agreculte_dashboard`.
