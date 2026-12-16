# Village markets: handoff

Read this first when you continue this project in a new session or from another account. `README.md` has the business rules and full run instructions. Last updated 16 December 2026.

## Standing rule: keep this file and GitHub up to date

The owner asked for this on 16 December 2026. After every change to the project:

1. Add a line to the change log at the end of this file, and correct any section the change makes out of date.
2. Commit, then push to the `village-markets-platform` branch. Do not push to `main`.
3. Never commit `.env`, keys or database files. The repository is public.

## What this is

A bilingual (Marathi first, English) village market portal for Maharashtra, built for a government demo against BRD A-09b. All ten BRD screens work on a real backend. It is a demo, not a production system.

- `apps/web`: Next.js 16, port 3000. One page. React only hosts the frame; the screens are drawn by plain JavaScript.
  - `src/market/portal.js`: every screen, all copy, all actions, and the "server data" section
  - `src/market/api.js`: API client and error messages. `motion.js`: card tilt. `shell.ts`: page frame
  - `src/app/globals.css`: the design's stylesheet, with later adjustments at the end of the file
- `apps/api`: NestJS 12, Prisma 7, SQLite, port 4000. Swagger at `/api/docs`
  - `src/modules/portal.controller.ts`: the two reads the web app uses (`/portal/prices`, `/portal/state`), scoped by role
  - `src/common/catalogue.ts`: villages, markets, crops, base rates, farming notes, buyers
  - `src/common/seed.ts`: generates lots, requests, quotes, sales and audit events. Same result on every reset

## Run it

```sh
npm run setup   # first time only: installs, creates apps/api/.env from .env.example, migrates, seeds
npm run dev     # web http://localhost:3000, API http://127.0.0.1:4000
npm run test:api # permissions, bad input, ownership and race checks. Also RESETS the demo data
npm run smoke   # BRD checks against the running API. It RESETS the demo data and signs everyone out
```

Needs Node 22.12 or newer. `npm run db:reset`, or **Reset demo** in the app, restores the demo data.

Logins, all with code 123456: F01 farmer, B01 and B02 buyers, O01 and O02 Gram Panchayat operators, A01 admin.

## Android app (`apps/mobile`)

A standalone Capacitor 9 app, id `in.smarthinking.villagemarkets`. The owner wants an APK file he can share that works with no computer, Wi-Fi or server, so it carries the same screens plus the demo data.

- `apps/web/src/market/local.js` answers the same routes as the API with the same rules, and keeps the data on the phone. **When a rule changes in `apps/api`, change it there too.** It is used only when the web app is built with `NEXT_PUBLIC_STANDALONE=1`.
- `apps/mobile/scripts/snapshot.mjs` seeds a temporary database and exports it as the app's starting data, so web and app always start the same.
- Each phone has its own copy. Phones do not share lots or quotes; that needs the hosted backend.

Build: `cd apps/mobile && npm install && npm run apk`. Needs JDK 21 and the Android SDK (platform 37). Output: `android/app/build/outputs/apk/debug/app-debug.apk`. Never commit APKs or keystores. `npm run web` builds only the screens, into `www/`.

## Design rules set by the owner

1. `docs/design/original-design.html` is the approved UI and behaviour. Do not redesign, restyle or rewrite screens unless asked. An earlier rebuild that changed the look was rejected.
2. Buttons: 12px radius, modern light glass (even tint, thin bright rim). No glossy gradients, dark outlines or pill shapes.
3. Card buttons: one row of equal-width buttons at the bottom of the card, above a thin divider. Never stacked.
4. Sign-in profiles: the hovered card zooms in. No spinning or tilting.
5. The white glow that follows the cursor stays small and soft (150px).
6. Forms: same label style, same 50px control height, aligned rows, themed file and time fields.
7. Dropdowns keep their arrow on hover and focus.
8. Dialogs must not let the page show through.
9. Check every change in dark and light, Marathi and English, and at phone width.

## Things that will catch you out

- In CSS write `-webkit-backdrop-filter` before `backdrop-filter`. The build keeps only the last of the pair, and the wrong order silently removes all glass blur.
- Visitors must never receive private records. The public balance card hides average asking and sale prices when there are too few records.
- Buyers never receive the farmer behind a lot, or another buyer's quotes.
- The demo clock is fixed at 15 Dec 2026, 10:00 IST, in both `portal.js` (`NOW`, `TODAY`) and `apps/api/.env` (`DEMO_NOW`).
- BRD figures must hold after a reset: Pimpali red onion is 18 q supply and 42 q demand today. `npm run smoke` checks this.
- Running the API against a copy of the database on another port avoids resetting data someone is using.
- The API keeps idle connections open for 75 s (`apps/api/src/main.ts`). Node's 5 s default caused occasional failed requests through the web proxy.

## Still simulated

- Login codes (always 123456, no SMS)
- APMC prices (sample rates, some set near reported December 2026 levels, the rest estimated)
- Photos (preview only, never uploaded)
- Alerts to farmers and buyers (none are sent)
- Offline mode (a switch, not real offline support)
- People, buyers, quantities and registration counts are fictional

## Next tasks

Nothing here has been started.

- Have someone local confirm these villages and their crops, which were not verified online: Baripada, Narayangaon, Narsobawadi, Shirpur Jain, Dhapewada, Dabhadi, Adyal, Mendha (Lekha), Khandale
- BRD flows with no screen yet: farmer sign-up, buyer application form, farmer request to correct a sale, report filters and file download, revoking a role, editing the crop and market mapping, links that keep the chosen filters
- Real services: SMS provider, APMC feed, photo storage and scanning, notifications
- Launch: hosting, PostgreSQL, backups, stronger staff login, security, load and accessibility testing

## Change log

Newest first.

- 16 Dec 2026: the Android app became standalone: demo data and rules run on the phone. Fonts are now bundled instead of loaded from Google. APK still not built, waiting for approval to install the Android tools.
- 16 Dec 2026: added the Capacitor Android project with app icon, splash and server address screen. The APK itself is not built yet: the Mac had no JDK or Android SDK.
- 16 Dec 2026: full system test (API, all roles on screen, negative, monkey, server down). Fixed: server errors on invalid dates, expiry times, unknown feeds and audit cursors; no 500 q limit on buyer requests or lot edits; blank reason accepted for a role grant; occasional failed request after an idle pause. Added `scripts/api-test.mjs`.
- 16 Dec 2026: added the standing rule above and this change log.
- 16 Dec 2026: card buttons moved into one row at the bottom of each card. Disconnect feed became a small power button.
- 16 Dec 2026: buttons restyled as modern light glass with a 12px radius. Glass blur restored across the app.
- 16 Dec 2026: forms aligned, cursor glow reduced, profile cards zoom on hover, dropdown arrows fixed.
- 16 Dec 2026: Village balance card shows lots, requests, sales, a 7-day chart, price check and other crops.
- 16 Dec 2026: demo data expanded to 30 villages, 27 markets and 23 crops.
- 16 Dec 2026: approved design restored on the real backend.
