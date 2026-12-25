# QuestMart

A game discovery storefront with official-store purchase links and a separate player marketplace for pre-owned physical games. Built with Next.js 15, React 19, Tailwind CSS, PostgreSQL and cookie-based JWT sessions.

## Current milestone

The storefront includes a cinematic hero with a real Three.js controller scene, cursor parallax, layered 3D game cards, moving highlights, scroll reveals and responsive game previews. Its large Steam catalog supports search, genre filtering, 25-result pagination and INR reference prices. New-game purchases open Steam; QuestMart does not charge or fulfill those orders. Twelve locally served editorial picks remain as featured artwork and a clearly labeled outage fallback. The catalog uses a server-side adapter for Steam's public storefront results, which can change; errors never masquerade as an empty full catalog.

The optional 3D module loads separately once the page has finished loading and the main thread is idle, while the hero shows its backdrop photo. Shaders compile in the background (`compileAsync`) before the first frame, and scene textures reuse the optimized `/_next/image` copies the page already downloaded instead of fetching the full-size JPEGs again. Its render loop stops off-screen, in hidden tabs, when paused, or while a game preview is open. Pixel density and frame rates are capped, and GPU resources are disposed on navigation. The motion toggle remembers the player's preference. System reduced-motion and data-saving settings use static controller artwork; WebGL failures retain the same fallback. Mouse tracking uses one delegated, animation-frame-batched listener for the card collection, with touch and keyboard controls remaining usable.

Authenticated sellers can upload photos, create/edit/remove listings and manage their inventory. Marketplace search, platform filters, price sorting, listing details and order views use PostgreSQL. Direct new-game inventory and supplier automation are deferred; no reseller integration is connected.

A dark/light theme switch sits in the header. Dark stays the default; the choice is saved in `localStorage` (`questmart:theme:v1`) and applied by a small inline script before first paint, so the page never flashes the other theme. Switching spreads the new theme out from the button as a circle (View Transitions API) while the icon morphs between moon and sun; browsers without View Transitions, the motion toggle and reduced-motion get an instant switch. The light palette is generated at build time by `postcss/light-theme.cjs`: every rule that sets a colour gets a light copy (OKLCH lightness remapped, hue kept, shadows softened) scoped to `<html data-scheme="light">` at the same specificity, so the dark CSS is unchanged and stays the single source of truth. Photo and 3D areas (the world-journey hero, marketplace hero, card artwork, game previews, the portal, order/checkout/admin cover art) are marked `data-scheme="dark"` and keep their dark styling in light mode. Interface micro-animations (theme icon, gliding nav dot, toasts) use Motion (`motion`, lazy-loaded `domAnimation` features) and respect the motion toggle.

Site-wide motion lives in `app/animations.css` and `app/components/PageMotion.jsx` (no extra dependency, about 1 KB of JavaScript). Mark any element `data-appear` and it fades up as it scrolls into view: elements already on screen play their entrance from CSS alone, while ones below the fold are held back and released by a single shared `IntersectionObserver`, staggered per row. Game cards, marketplace cards, seller collection cards, the how-it-works steps, the sell-page steps and the footer use it. `<main>` also fades briefly on route changes, the header shows a scroll-progress line and gains depth after scrolling (CSS scroll-driven animations; browsers without support simply skip them), buttons give press feedback, store links nudge their arrow on hover, and saving a game pops the heart. Every one of these is disabled by the motion toggle (`html[data-motion="off"]`) and by `prefers-reduced-motion`.

Signature motion, built around the arrow in the logo, lives in `app/quest-motion.css`, `lib/quest-motion.mjs` (framework-free, no dependency) and `app/components/QuestMotion.jsx`. On the home page: an opening where the arrow cuts the screen in two (once per browser session, set before first paint by an inline script and finished by CSS alone); platform symbols that press like controller buttons; headlines wiped on diagonally; a vault whose three cases start as one deck and spin apart with the scroll; catalog cards that stand up, slide to their new place or are dealt from the control you used when the genre, search or page changes; a gliding genre pill; saved games whose cover flies to the saved button; a sell banner that keeps passing covers on; and an arrow that walks the three steps. Marketplace cards share the stand-up entrance. Scroll-linked parts use CSS view timelines and simply show the finished state in browsers without them. All of it is off with the motion toggle and `prefers-reduced-motion` (including Windows with *Show animations* turned off).

The home page also has a 3D journey (`lib/quest-scene.mjs`, three.js, no new dependency). The hero's cover lifts off as a real game case, the vault pins while its cases open and release their discs, and one disc flies on: it rides the header's progress line, dives past the sell banner, rolls along the three steps and parks beside the footer logo. On phones each case takes the spotlight in turn. `lib/quest-path.mjs` holds the timing and curves (no DOM, unit-tested) and `lib/quest-stage.mjs` decides when it may run: never with motion off, reduced motion, data saving, under 3 GB of reported memory, or a screen too short to pin the vault. It loads as a separate chunk after the page, prepares in small steps, takes over only while the vault is off screen, draws only when something moves, lowers its resolution if frames are slow, and hands back to the CSS effects above if the device cannot keep up.

The light theme has its own hand-designed layer in `app/light-theme.css` (every selector scoped to `html[data-scheme="light"]`, dark theme untouched): a drifting pastel aurora backdrop, twinkling sparkles, a flowing gradient header line, gradient headings, animated gradient buttons, glass cards with a gradient edge, a full-colour sell banner and a gradient footer edge. It is built to stay cheap: compositor-driven transforms and opacity for the page layers, no `backdrop-filter` on cards, card edge and sheen animate only while hovered on desktop, and phones (no hover) get a static gradient edge that pulses in opacity, a smaller aurora footprint and no extra blur. `prefers-reduced-data`, the motion toggle and `prefers-reduced-motion` switch the effects off. `PageMotion` also feeds a pointer spotlight to cards (`--mx`/`--my`, fine pointers only).

The player exchange and seller studio share the storefront’s spatial styling, pointer highlights and motion preference. The marketplace includes quick-look dialogs and platform shortcuts. The studio includes a live listing preview, completeness checklist, status filters and collection pagination; inventory counts describe the current page. Game previews keep the close control and purchase actions outside their scrollable content. Phone and tablet layouts retain touch targets, readable forms, keyboard access and reduced-motion support.

Razorpay test checkout is implemented and requires server-only test credentials. Live keys are rejected. Buyers enter delivery details, open Razorpay Checkout, and confirm an order only after the server verifies a captured payment. No real money or shipment is involved.

The former MongoDB integration has been replaced. This creates a fresh database; old MongoDB users/data have not been imported.

## Two views: Browse and Walk in

The header has two buttons. **Browse** is the site described above and stays the default. **Walk in** (`/walk`) is a world you walk around in, an island on the TS Labs lake: every game hangs on one great curved wall, with a place to sell and a player market on either side.

- **Places.** The buttons along the screen carry you to the games, the sell screen, the player market or the TS Labs gate, and the arrow on each one points to where it is. Walking there works too: the light on the floor in front of a pavilion switches it on.
- **Looking around.** Drag with the mouse, use the left and right arrow keys or Q/E, or hold the arrows at the sides of the screen. R turns around. A click on the ground captures the mouse (Esc frees it).
- **Moving.** WASD walks, Shift runs, Space flies. The wheel or Z/X moves the wall, a click takes a game off it, / searches. Phones get a joystick and two buttons that move the wall.
- **Selling.** The listing form opens on the sell screen itself, and the copy takes shape beside it as you type. It is the form of `/sell` (`SellerEditor` and `useListingForm`), with the same rules and the same API. Editing and removing listings stays on `/sell`.
- **Shelves.** The desk under the wall switches between genres, the player market and search. Buying still opens Steam in a new tab, and player copies open their listing in a window over the world. A catalog error says so and offers a retry.
- **Staying inside.** The site’s own pages (listing, checkout, orders, profile, sell, password and email links) open in a window over the world, and `/walk?page=<address>` holds the open one, so a reload brings it back. “‹ Back”, Esc or the browser’s Back button closes it. Only **Browse**, **TS Labs** and the admin pages leave it. The old address `/hifi` forwards to `/walk` (`next.config.mjs`). The rules for each kind of link are in `lib/hall/stay.mjs`; `app/walk/PageWindow.jsx` is the window and `app/components/HallWindow.jsx` the part that runs inside it.
- **From TS Labs.** Its QuestMart gate opens `/walk?from=tslabs` and ends on the same picture the world opens with, `public/hall/arrival.webp`. If the view from the arrival point changes, run `npm run hall:picture` with the site running, deploy, then run `npm run previews -- questmart` in TS Labs.
- **Code.** `lib/hall` holds the world (three.js, loaded only on this page), `lib/hall/plan.mjs` its tested map, `app/walk` the page around it. `/api/games/art` looks up the larger Steam pictures for the wall and for the home page’s game list, which keeps the small ones when the browser is saving data. Without WebGL the page offers to browse instead; reduced motion and the motion toggle calm the movement, and picture quality drops by itself on slow devices. Phones draw at up to two pixels per screen point and never drop below 1.3, so covers stay readable.

## Local setup

Requirements: Node.js 22 and PostgreSQL 17 binaries on PATH (or `POSTGRES_BIN`). On this Windows machine the helper also checks `C:\Program Files\PostgreSQL\17\bin`.

```sh
npm ci
```

Copy `.env.example` to `.env.local` if the latter does not exist. Generate a signing key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and put it in `JWT_SECRET`. Do not overwrite an existing local configuration or commit credentials.

```sh
npm run db:local:setup
npm run db:migrate
npm run db:check
npm run check:env
npm run dev
```

Open http://localhost:3000. The database helper creates a separate cluster under `.local/postgres`, binds only to `127.0.0.1:55432`, creates `questmart_demo`, and writes `DATABASE_URL` to `.env.local`. It does not modify installed PostgreSQL services. Generated credentials and data stay in ignored `.local/`; an occupied port or unknown cluster causes a safe failure. The helper does not install PostgreSQL.

```sh
npm run db:local:status
npm run db:local:start
npm run db:local:stop
```

Stopping preserves data. After reboot, start the database before the app. The local cluster owner is for development only; use a dedicated application role for a hosted database.

## Configuration

### Account email

QuestMart uses Nodemailer over TLS with a dedicated Brevo SMTP key. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` and the trusted `APP_ORIGIN` in server-only environment variables. Use separate provider credentials for each live application. Never commit credentials or print email links/tokens in logs. Apps sharing a Brevo account still share its quota and reputation. For production deliverability, send from an owned domain authenticated in Brevo; a Gmail sender cannot be domain-authenticated and may be rewritten by the provider or filtered as spam. Inbox placement is never guaranteed.

Migration `005_account_email.sql` adds verification state and hashed, expiring, single-use account tokens. Existing accounts retain access without being falsely marked email-verified. New signups require email verification before sign-in. Verification links last 24 hours; resending does not invalidate earlier unexpired verification links. Successful verification consumes all verification links for the account and sends welcome mail once. Reset links last 30 minutes and a new reset request replaces prior reset links. Resetting a password revokes all existing sessions. Recovery requests give the same response for unknown accounts; IP and recipient limits plus a resend cooldown protect the sender.

The `/forgot-password`, `/resend-verification`, `/verify-email` and `/reset-password` pages share the gaming theme. Links carry tokens in URL fragments, removed after the page reads them, and require a POST confirmation; a mail scanner opening a link cannot consume it. HTML messages include plain-text alternatives. Welcome mail is sent after verification. Delivery failures keep the created account available for a later verification resend; welcome delivery failure does not undo successful verification.

For local HTTP/SMTP acceptance, start `node scripts/email-smtp-capture.mjs`, then run the dev server on port 3011 with `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1587`, dummy `SMTP_USER`/`SMTP_PASS`, `EMAIL_FROM=QuestMart <test@example.test>` and `APP_ORIGIN=http://localhost:3011`. Run `scripts/smoke-email.mjs` with the same `SMTP_HOST`. The sink stores messages only in ignored `.local/`; the smoke test deletes its generated account and clears captured messages. Production always requires TLS; the plaintext sink is accepted only for loopback development.

| Variable | Use |
| --- | --- |
| `DATABASE_URL` | Server-only PostgreSQL connection URL; generated by local setup |
| `JWT_SECRET` | Server-only random secret, at least 32 characters |
| `NEXT_PUBLIC_ROWG_KEY` | Optional RAWG catalog key; this existing public integration is visible to browsers |
| `APP_ORIGIN` | Optional canonical origin when a trusted reverse proxy supplies an internal request URL |
| `TEST_DATABASE_URL` | Explicit opt-in for PostgreSQL integration tests |
| `POSTGRES_BIN` | Optional PostgreSQL 17 binary directory for the local helper |

Do not use `NEXT_PUBLIC_` for database credentials or signing secrets. `.env.prod` is an old ignored file and is not used by this app; configure deployment settings in the host instead.

## Authentication

The browser restores identity through `GET /api/auth/me`, not localStorage. Usernames use 3–30 letters/numbers/underscores/hyphens and are stored lowercase; passwords require 8 characters and a maximum of 72 UTF-8 bytes. Cookies are HttpOnly, SameSite=Lax and Secure in production. Signing key rotation invalidates existing sessions. Mutation routes check origin; SQL queries use parameters.

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/auth/signup` | POST | Validate and create an account |
| `/api/auth/signin` | POST | Set a verified session cookie |
| `/api/auth/me` | GET | Return the authenticated account |
| `/api/auth/signout` | POST | Clear the browser session cookie |

## Database design

`db/migrations/001_initial.sql` defines:

- `users`: UUID identities and unique normalized usernames/emails.
- `listings`: seller-owned physical copies, condition, photos, INR price in integer paise and availability.
- `orders`: buyer/seller relationships, immutable item/price snapshot, separate order/payment statuses, test-only payment mode and one active order per copy.
- `game_prices`: optional reference-price cache, independent of seller prices.

Migrations run atomically under a PostgreSQL advisory lock and record checksums. Never edit an applied migration: add a new numbered SQL file. Order constraints are a foundation, not a checkout implementation. The upcoming order API must authorize users, reserve inventory in a transaction and verify payment-provider events.

## Administration

The protected `/admin` control room includes live totals and a 14-day activity chart, searchable/paginated player and listing management, order inspection, a before/after audit history, current-page CSV exports, and password management. CSV cells are escaped to prevent spreadsheet formula execution.

Migration `003_admin.sql` adds database-backed roles, account suspension, session versions, listing moderation and `admin_audit`. Migration `004_audit_permissions.sql` removes inherited CRUD grants from the runtime role on the audit table, retaining only SELECT and INSERT. Signup always creates an ordinary user; a username of `admin` confers no permissions. Every admin API request checks the current database identity. Password, role and suspension changes invalidate old sessions. A setup password must be replaced before privileged access is unlocked.

To bootstrap an existing, explicitly authorized account, run this operator-only command with the intended database configured. It requires both the exact username and expected email and records the elevation in the audit history:

```sh
node scripts/grant-admin.mjs <username> <expected-email>
```

For the deployed runtime role, grant `SELECT, INSERT` on `admin_audit` only; do not grant `UPDATE` or `DELETE`. Other runtime table grants remain unchanged. Apply and test the migration on preview before production. The application does not run this bootstrap command automatically.

Admins can suspend/reactivate accounts, promote/demote other administrators after password reauthentication, and hide/restore listings without deleting order history. Self-lockout is blocked. Hidden listings and suspended sellers are excluded from public browsing and detail routes. Seller edits do not clear moderation holds.

Order controls deliberately cannot mark payments paid or refunded. Unpaid, pending orders without provider reservations can be cancelled; paid, confirmed orders can be marked completed. Existing order snapshots are preserved. New-game Steam purchases happen externally and are not counted as QuestMart orders.

## Verification

```sh
npm run lint
npm test
npm run build
```

`npm test` runs the Node unit tests followed by the React UI regression tests in jsdom. PostgreSQL integration suites are skipped unless `TEST_DATABASE_URL` is explicitly set; they use unique schemas inside rolled-back transactions. `npm run test:ui` runs only the component tests. For local database integration checks without printing credentials:

```sh
node --input-type=module -e "import nextEnv from '@next/env'; import { spawnSync } from 'node:child_process'; nextEnv.loadEnvConfig(process.cwd()); process.exit(spawnSync(process.execPath, ['--test'], { stdio: 'inherit', env: { ...process.env, TEST_DATABASE_URL: process.env.DATABASE_URL } }).status ?? 1)"
```

Integration tests create an isolated schema inside a rolled-back transaction. With the local app running, `npm run test:auth:smoke` checks signup, duplicate accounts, failed login, verified sessions, tampered cookies, cross-origin rejection and logout. It removes only its generated test account. The smoke test is restricted to localhost; set `SMOKE_BASE_URL` for another local port.

GitHub Actions provisions PostgreSQL 17, migrates, lints, tests and builds on pushes and pull requests.

## Hosted deployment

The existing Vercel project is [quest-mart](https://vercel.com/tus-githubs-projects/quest-mart), connected to this repository's `main` branch. Its production address is [quest-mart.vercel.app](https://quest-mart.vercel.app). The project uses the repository root, Node.js 22 and Singapore functions.

PostgreSQL 17 is hosted in [Neon project questmart](https://console.neon.tech/app/projects/dry-dream-46133473), in Singapore. The `production` and `preview` branches are separate databases. Vercel's corresponding environments each have their own pooled `DATABASE_URL` and `JWT_SECRET`; both have `NEXT_PUBLIC_ROWG_KEY`. Database connections verify TLS certificates and use the `questmart_app` role. The migration owner credential is not supplied to the deployed application. Vercel's connection-pool helper releases idle connections before functions suspend.

The initial migration has been applied to both hosted branches. For future schema changes, add a numbered SQL migration, test it against preview first, then apply it to production with an owner **direct** connection. Set `DATABASE_URL` for that migration process only and run `npm run db:migrate`; never replace the Vercel runtime URL with the owner credential or run migrations on every request. Production deploys follow pushes to `main`; other branches use preview credentials. Local `.env.local` remains configured for the local database. No hosted credentials are committed.

Release log (2026-12-17): pull requests #6 (theme switch and speed work), #7 (site-wide animations) and #8 (aurora light theme, phone animations, 7 unreferenced files removed from `public/`, non-breaking `npm audit fix`) are merged and live. Work reaches `main` only through a feature branch and pull request. `npm audit` still reports 17 advisories (11 moderate, 6 high, none critical) whose fixes are breaking upgrades of `next` and `@vercel/blob`; they need a separate, tested change. The technical handover in `.local/documentation` predates the theme and animation work and has not been regenerated.

## Remaining four-day work

1. Hosting, PostgreSQL, authentication, catalog availability and the responsive redesign are configured.
2. Seller listings, owned-photo uploads through Vercel Blob, listing details, inventory search and seller studio are implemented.
3. Day 3: payment-provider test checkout, verified payment events, transactional reservation and buyer/seller order views.
4. Day 4: full two-account workflow, mobile/error QA, release, sample data and presentation materials.

Payment-provider integration and webhook/reconciliation tests, account recovery, seller fulfillment, and final release hardening remain. Admin moderation is implemented. This release does not accept payments.

Run `node scripts/smoke-marketplace.mjs` against the local app on port 3010 to verify real uploads and listing permissions. It creates and removes only its own test accounts, listing and uploaded image. Supply BLOB_READ_WRITE_TOKEN locally for this check. Authentication, listing creation and uploads use PostgreSQL-backed rate limits.

Featured editorial artwork is served locally. The larger catalog uses a cached server adapter for Steam's public storefront, with an explicitly labeled editorial fallback on upstream failure. Discovery references are separate from real seller inventory; no sample listings are presented as actual stock. Artwork remains owned by the respective publishers; each game links to its original Steam store page.


## Razorpay test checkout setup

Set `RAZORPAY_KEY_ID` (must start with `rzp_test_`), `RAZORPAY_KEY_SECRET`, and a separate `RAZORPAY_WEBHOOK_SECRET` in ignored `.env.local` or the intended Vercel environment. Never paste secrets into chat or use `NEXT_PUBLIC_` names. Enable automatic payment capture in the Razorpay test dashboard.

Configure a test-mode webhook at `https://<your-host>/api/payments/razorpay/webhook` for `payment.captured` and `order.paid`, with the matching webhook secret. Local webhook delivery requires a reachable HTTPS endpoint. The route authenticates the raw body and fetches the payment with this deployment's test credentials before updating inventory.

Buyer flow: open another seller's listing, continue to checkout, enter delivery details, and choose **Pay with Razorpay - TEST**. Successful captured payment changes the order to confirmed/paid and the listing to sold. Both parties can inspect the order under `/orders`. Buyers can resume pending payments there. If the browser closes or confirmation is interrupted, the signed webhook or **Check payment status** reconciles the payment. Delivery fees are not charged and test orders do not arrange shipment.

A provider-backed reservation does not automatically expire: a Razorpay order could still be paid after the local timer. Dismissal and failed attempts retain the same provider order for retry. Releasing abandoned provider reservations requires a future provider-aware cancellation/reconciliation workflow; do not manually re-list them while payment remains possible. Provider creation occurs while the listing lock is held; if the network or database fails before commit, the unexposed provider order cannot be used by Checkout. Subsequent retries may create another unexposed provider order.

Verification includes `tests/checkout.integration.test.mjs` (isolated PostgreSQL schema, rolled back) and `tests/payments.test.mjs`. These use a fake provider for deterministic settlement checks, not a real Razorpay-hosted transaction. Complete a hosted test purchase and webhook delivery after configuring credentials before treating the integration as accepted.

Checkout tracks SDK loading, reservation, the provider window, verification, retry, and paid states separately. Duplicate submissions and stale provider callbacks cannot interrupt verification or overwrite a paid result. Dismissal preserves the reservation and permits retry or payment reconciliation.

Migration `007_order_state_consistency.sql` enforces order/payment combinations and checks listing availability against its active order at transaction commit. Existing inconsistent records stop the migration for review; it does not infer payments or release reservations. Apply through the normal migration workflow, testing preview before production. Regression coverage includes commit-time checks in `tests/order-state.integration.test.mjs` and component tests under `ui-tests/` for scene retries, payment callback races, and image fallback recovery.


## Seller game selection

The seller editor searches the existing Steam library as the title is typed. New listings require selecting a result; the server verifies a signed selection and stores the official title plus `steam_app_id`. Changing the input clears the selection. Each physical copy remains a separate listing, even when it shares a library game ID. Migration `006_listing_game.sql` must be applied before deploying this change.

Existing listings retain their titles and may be edited without reselection; changing their title requires a library selection. Existing spelling variants are not automatically merged. Games absent from the Steam catalog cannot currently be added as new listings; a broader console catalog or reviewed additions workflow is needed for those titles. Upstream outages show a labeled, limited editorial fallback instead of accepting arbitrary names.


Seller titles are now displayed in a read-only field, separate from the search input. Publishing validates selection, price, description, and photos and displays errors instead of silently disabling submission. The server derives the library cover from the selected catalog ID and stores it first in the listing gallery. Zero seller uploads are allowed; up to four owned uploads follow the fixed cover. Existing listings adopt this cover order when saved. Unlinked legacy listings must select a library title before saving.


## Home-screen app and mobile review

QuestMart includes `/manifest.webmanifest`, 192/512px app icons, a maskable icon, an Apple touch icon, standalone launch mode, and an Add to home screen control in the footer. iPhone users receive Share > Add to Home Screen instructions; supported Android browsers use their install prompt. Installation requires HTTPS outside localhost. This is a home-screen web app, not an App Store/Play Store package.

The service worker caches only `/offline.html`. It never caches API responses, account pages, listings, or payments. Browsing and submitting changes still require connectivity. A new worker follows normal browser update lifecycle rather than forcing a reload during checkout.

Local mobile review: `scripts/audit-mobile.mjs` checks 13 routes at 320, 360, 375, 390, 430, 768, 844 landscape, and 1440px. It uses mocked account/listing data for layout coverage, not end-to-end commerce verification. `scripts/check-mobile-dialogs.mjs` checks menus and auth dialogs; `scripts/check-mobile-admin.mjs` uses a temporary local-only administrator and removes it afterward. `scripts/check-install.mjs` checks manifest, icons and offline navigation. These scripts require Playwright (or set PLAYWRIGHT_MODULE to its module URL), Edge, and a local production server on port 3020. Reports/screenshots go to ignored `.local/mobile-audit/`. Physical iOS/Android installation and on-screen-keyboard behavior still require real-device acceptance.
