# PayFence v2

A privacy-conscious recurring-expense tracker and renewal review tool. Tracks manually entered or imported subscriptions; it does not control bank payments, verify merchant usage, or make fraud claims.

## Run locally (Windows, macOS, Linux)
Install Node.js 24 LTS. From this directory:
```sh
npm start
```
Open http://127.0.0.1:4000. Create an account. No dependencies, database service, API key or extra package installation required. SQLite is bundled with Node.js. Data resides in `data/payfence.sqlite` (ignored by Git).

```sh
npm test
npm run check
```

## Implemented
- Responsive overview, subscription CRUD, search and status filters.
- Validated CSV import with preview and exact-match deduplication; export; calendar reminders.
- Currency-specific monthly estimates; upcoming and overdue review queue; manual review flags; renewal advancement.
- Password hashing using scrypt, opaque hashed server sessions, HttpOnly SameSite cookies, request-origin checks, per-user database ownership, request limits and security headers.
- Account deletion with password confirmation; no analytics or bank credentials.

## Deployment
The app requires a Node.js 24 host and persistent disk (not static hosting). Set:
- `NODE_ENV=production`
- `APP_ORIGIN=https://your-domain.example` (exact public origin, no trailing slash)
- `HOST=0.0.0.0` behind a trusted HTTPS reverse proxy
- `PORT=4000` or host requirement
- `DB_PATH=/persistent/payfence.sqlite`

Keep the database directory private, restrict file permissions, encrypt the volume, provision backups and test restore. Use one application instance per SQLite volume. Restrict public signups before launch or put deployment behind an access control layer. HTTP local development is not suitable for public access.

## Before public SaaS launch
Email verification and password reset, verified outbound email reminders with idempotent delivery, account recovery and robust abuse controls, operational monitoring and encrypted backups, privacy notices and retention policy, independent security review, accessible end-to-end testing, and customer demand validation. Do not claim payment blocking without authorized payment-provider integration. Gmail OAuth and bank transaction detection require separate consent/security design and provider approvals; neither is enabled. No subscription billing or AI usage detection currently exists.

## Design decision
Minimal dependency stack prioritizes reliability and compatibility for a solo founder. SQLite is suited to one instance and a small MVP; migrate to a managed relational database if scaling demands it. Renewal dates are explicitly entered and monthly/annual date arithmetic clamps to the last day of shorter months. Monthly totals are estimates, not bank balances. The original Codex prototype remains on its separate branch.
