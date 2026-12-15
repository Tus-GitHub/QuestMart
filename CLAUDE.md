# Working rules for QuestMart

QuestMart is a game discovery storefront plus a player marketplace for pre-owned physical games.
Live site: https://quest-mart.vercel.app. Local app: `C:\my\projects\QuestMart\questmart`.

## Existing project memory (read before starting any task)

This project has no separate memory log. Its memory is:

- `README.md` — current milestone, setup, configuration, auth, database, admin, verification,
  hosted deployment, remaining work, Razorpay test checkout, seller game selection, mobile app.
- `.local/documentation/QuestMart Project Documentation.docx` — technical handover: stack, code
  structure, features, API inventory, database tables, checkout lifecycle, deployment, status.
- `.local/documentation/QuestMart Project Summary.pdf` — summary of the same.

Read the README, and the relevant section of the documentation, at the start of every new chat and
before adding a feature. When a change alters behaviour, setup or status, update the matching
README section so the memory stays accurate. Do not create separate HISTORY/MEMORY files unless
the user asks.

## Stack (do not change without asking)

- Next.js 15 (App Router) + React 19, JavaScript/JSX (not TypeScript), Node 22.
- PostgreSQL 17 (Neon in production) through `pg` with parameterized SQL. No ORM.
- Cookie-based JWT sessions (`jsonwebtoken`), `bcryptjs` password hashing.
- Tailwind 4 plus custom CSS, optional Three.js scenes, Vercel hosting, Vercel Blob for seller images.
- Nodemailer over SMTP for account email.

## Rules

- **Preserve the current UI and 3D behaviour.** Do not redesign screens unless asked. Keep the
  motion toggle, reduced-motion and data-saving fallbacks, and the rule that the 3D module loads
  separately and stops rendering off-screen.
- **Payments are test-only.** Razorpay uses server-only test credentials; live keys are rejected.
  Never enable real money or shipment. Orders confirm only after the server verifies a captured payment.
- **New-game purchases go to Steam.** QuestMart does not charge or fulfil them. Catalog errors must
  never look like an empty catalog.
- **Secrets.** Never read, print, copy or commit `.env*` files, the admin login in the
  documentation, tokens or email links. Do not overwrite an existing `.env.local`. Leave
  integration keys for the user to configure.
- **Database.** Use migrations (`npm run db:migrate`), then `npm run db:check`. Do not edit an
  applied migration; add a new one. The local cluster lives in ignored `.local/postgres`
  (port 55432) and is for development only.
- **Auth and admin.** Every protected route checks the session server-side. Never trust
  client-supplied user, role or price values. Admin changes keep their audit history, and
  self-lockout stays blocked.
- **No unnecessary dependencies.** Justify every added package.
- **Git.** Do not commit or push unless the user asks.

## Before saying a task is done

Run the relevant checks (`npm run check:env`, tests, lint, build as appropriate), report what ran
and what did not, then update the README if behaviour or status changed.
