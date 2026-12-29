# PayFence
A privacy-conscious recurring expense and renewal intelligence web app.

## Locked architecture (ADR-001)
React, Vite, TypeScript, Tailwind CSS, shadcn-style components backed by Radix, Lucide, Recharts, TanStack Query and Zod. Hono runs on Cloudflare Workers with static assets, Cron and Queues. Supabase manages PostgreSQL and identity; Brevo sends account and renewal email. Razorpay is reserved for membership billing after merchant approval; it is **not integrated** in this build. No custom password database, AI services, raw statement retention, payment blocking or bank connection. The prior SQLite prototype remains in Git history (commit 88ad5e1); the original Codex branch is unchanged.

## Local development
Install Node.js 24 LTS, then:
```bash
npm ci
npm run dev
```
Open the Vite URL (normally http://localhost:5173).

### Windows setup troubleshooting

If Workerd reports that `@cloudflare/workerd-windows-64` is missing, check that Node is x64 (`node -p process.arch`). Run `npm ci --include=optional` to install native binaries and approved, pinned postinstall scripts. If the binary is still absent, run `npm install --no-save --include=optional @cloudflare/workerd-windows-64@1.20261217.1` on x64 Windows. This exact version matches the lockfile. Verify with `npm exec -- workerd --version`, then run `npm run dev`. Do not disable npm's global security settings or delete the lockfile.

To preview the UI without Workerd or Supabase, run `npm run dev:sample`. This Vite-only mode exposes no real accounts or payment data and intentionally disables all API routes except the public sample configuration.

 Without credentials, click **Explore sample dashboard**; sample records are fictional and held in memory. No personal data is needed. Run `npm run check` for the typecheck, production build and unit/API tests. Install a browser with `npx playwright install chromium`, then `npm run e2e`.

## Configure a private staging project
1. Create a **new** Supabase project; apply `supabase/migrations/202612290001_payfence.sql` via the SQL editor or migrations CLI, and verify the two-account RLS isolation smoke test below. The migration is for a fresh database, not an existing schema.
2. Copy `.dev.vars.example` to `.dev.vars`. Enter the Supabase URL, publishable key and server-only secret/service-role key. Set APP_ORIGIN to the exact dev origin with no trailing slash (default docs use http://localhost:5173). Never put credentials in Vite public variables, client code, Git or logs.
3. In Supabase Auth, require confirmed email, minimum 12-character passwords, configure allowed redirect URLs, set site URL, and set custom SMTP using Brevo credentials. In both confirmation and recovery email templates use a token-hash URL. Confirmation: `{{ .SiteURL }}/api/auth/confirm?token_hash={{ .TokenHash }}&type=email`. Recovery: `{{ .SiteURL }}/api/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`. Keep the staging and production sites separate. Verify real sender domain SPF/DKIM/DMARC and link delivery.
4. Enable Supabase Auth CAPTCHA protection with Cloudflare Turnstile. Set TURNSTILE_SITE_KEY in the Worker. Keep the Turnstile secret in Supabase Auth settings, not the client. Configure Auth rate limits and allowed redirect URLs.
5. Verify signup, confirmation, login, refresh after expiry, logout, password recovery, and account deletion with disposable test accounts; never use real financial data during staging.
6. To test RLS, create accounts A and B; create a subscription as A, then use B's authenticated API client to select, mutate and delete it by known UUID. All attempts must return zero rows or an authorization error. Also test that an authenticated client cannot access reminder_outbox or execute privileged RPCs. Anonymous requests must not read any customer data.

## Deployment checklist
- Create separate Worker environments/projects or use separate accounts for staging and production. Use a distinct queue namespace for each; the supplied config names the production queues.
- Create Cloudflare Queues `payfence-renewals` and `payfence-renewals-dead` with `npx wrangler queues create <name>` after choosing the account. The cron runs every 15 minutes. Create a dead-letter queue review/alert before launch.
- Set Worker secrets with `npx wrangler secret put <NAME>`: SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY, APP_ORIGIN (HTTPS production origin), BREVO_API_KEY, BREVO_SENDER_EMAIL, TURNSTILE_SITE_KEY. A public site key and origin are not confidential but can be supplied as secrets consistently.
- Run `npm run check` and `npm run e2e`, then `npm run deploy`. Configure a verified custom domain, TLS, WAF/rate limiting and spend controls. The workflow performs CI checks; it does not auto-deploy or use production secrets.
- Confirm a test email reminder when enabled. Cron enqueues due rows once per subscription/date/lead time; consumer claims only pending rows and rechecks opt-in. Duplicate queue deliveries are ignored. Successful API acceptance is not proof of inbox delivery. Known provider errors and uncertain sends are recorded in reminder_outbox; reconcile provider delivery and alert operators before production. Ambiguous sends are intentionally not resent automatically. Brevo delivery webhooks are not yet implemented.
- Establish encrypted backups/restore drills, minimal data retention, privacy and terms, reporting/monitoring, abuse controls, audit logs, and external security review before public launch. Direct Supabase access is constrained by RLS; application limits do not replace database-level abuse controls.

## Mobile and home-screen installation
The mobile interface uses fixed bottom navigation, responsive subscription cards, touch-sized controls and safe-area-aware dialogs. On supported browsers over HTTPS (or localhost), PayFence exposes a web app manifest and app icons for home-screen installation. Use the browser’s install/Add to Home Screen menu; availability depends on the browser and device. The app is intentionally online-only: there is no service worker, offline account cache, or local storage of subscriptions. Native apps, push notifications, and store publishing are not included. The standard browser suite uses the Worker; for an explicitly UI-only local test, set `PAYFENCE_E2E_SAMPLE=1` before running `npm run e2e`. Validate installation and keyboard/safe-area behavior on actual Android and iOS devices before launch.

## Product scope
Real auth and persistent CRUD become operational with configured Supabase. Data is segregated by currency; monthly spend is an estimate. Manual and CSV tracking, local transaction pattern detection (three or more regularly spaced charges, consistent amounts), preview and user confirmation, renewal review, calendar export, CSV export, opt-in email preferences, account removal. Detection is conservative and does not establish whether a subscription is still active, unnecessary, fraudulent or actually cancelled. Raw CSV input remains in the browser; only confirmed records are uploaded. Reminder dates are UTC dates.

Not yet implemented: Gmail OAuth (restricted-scope approval required), billing/entitlements (Razorpay account approval), verified marketing consent workflows, remote provider cancellation, usage telemetry, email delivery webhooks, full production security review. No live service was deployed/configured by this PR.
