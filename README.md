# PayFence
A privacy-conscious recurring expense and renewal intelligence web app.

## Locked architecture (ADR-001)
React, Vite, TypeScript, Tailwind CSS, shadcn-style components backed by Radix, Lucide, TanStack Query and Zod. Hono runs on Cloudflare Workers with static assets, Cron and Queues. Supabase manages PostgreSQL and identity; Brevo sends account and renewal email. Razorpay is reserved for membership billing after merchant approval; it is **not integrated** in this build. No custom password database, AI services, raw statement retention, payment blocking or bank connection. The prior SQLite prototype remains in Git history (commit 88ad5e1); the original Codex branch is unchanged.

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
1. Create a **new** Supabase project; apply the migrations in `supabase/migrations/` in filename order (or use the migrations CLI for a fresh linked database). These migrations are for a fresh database, not an existing schema. The dedicated Mumbai staging project already has all four migrations applied; do not reapply them. The filenames match the hosted staging migration history.
2. Copy `.dev.vars.example` to `.dev.vars`. Enter the Supabase URL, publishable key and server-only secret/service-role key. Set APP_ORIGIN to the exact dev origin with no trailing slash (default docs use http://localhost:5173). Never put credentials in Vite public variables, client code, Git or logs.
3. In Supabase Auth, require confirmed email, minimum 12-character passwords, configure allowed redirect URLs, set site URL, and set custom SMTP using Brevo credentials. In both confirmation and recovery email templates use a token-hash URL. Confirmation: `{{ .SiteURL }}/api/auth/confirm?token_hash={{ .TokenHash }}&type=email`. Recovery: `{{ .SiteURL }}/api/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`. Opening either link shows a confirmation form but cannot consume the token or set a session. The user must enter the intended account email and submit on the exact app origin; a mismatched address requires a fresh link. Keep the staging and production sites separate. Verify real sender domain SPF/DKIM/DMARC and link delivery.
4. Enable Supabase Auth CAPTCHA protection with Cloudflare Turnstile. Set TURNSTILE_SITE_KEY in the Worker. Keep the Turnstile secret in Supabase Auth settings, not the client. Configure Auth rate limits and allowed redirect URLs. The Worker rejects missing challenge tokens on signup, password login, recovery-email requests and password-confirmed account deletion when the site key is configured. Supabase Auth must still be configured to verify the token using the corresponding secret; a Worker site key alone is not a security control. The mobile UI uses a compact widget and discards tokens after form switches, expiry, retries and submission. Browser tests simulate challenge success, expiry and failure without calling Cloudflare or sending real emails. Verify actual challenges and rejection of invalid/replayed tokens in private staging before launch.
5. Verify signup, confirmation, login, refresh after expiry, logout, password recovery, and account deletion with disposable test accounts; never use real financial data during staging.
6. To test RLS, create accounts A and B; create a subscription as A, then use B's authenticated API client to select, mutate and delete it by known UUID. All attempts must return zero rows or an authorization error. Also test that an authenticated client cannot access reminder_outbox or execute privileged RPCs. Anonymous requests must not read any customer data.

## Automated live staging verification

Use a **new, empty, dedicated Supabase staging project**. This live check deliberately refuses existing authentication users or a non-empty subscription, preferences or reminder-outbox table. It creates two disposable accounts using admin-generated signup links (no email is sent), exercises the built Worker against the live database, checks token confirmation, refresh, recovery, sign-out, CRUD, import deduplication, owner isolation both through the Worker and direct PostgREST, and denial of privileged reminder operations. It attempts to delete only the two accounts it created and checks for cascading deletion, even after a test failure. It never calls Brevo, uses the production hostname, enables reminders, or disables CAPTCHA.

1. Confirm all four migrations are applied in the dedicated staging project. For a database-only check on an empty staging project, run `tests/sql/staging_isolation.sql` in the Supabase SQL editor. It uses synthetic, non-login auth fixtures and simulated PostgreSQL JWT roles to assert RLS, privileged RPC isolation, duplicate claim prevention and opt-out cancellation. Its subtransaction rolls back all synthetic rows. It does not exercise the actual Auth HTTP endpoints or send emails. Also run `tests/sql/staging_quota.sql` on the empty staging project to verify the database-enforced 1,000-record limit per account (all statuses), atomic bulk refusal, duplicate-import idempotency at capacity, managed-column write restrictions and slot reuse; it rolls back all synthetic rows. On a legacy database the quota migration aborts rather than deleting records if any account already exceeds 1,000 subscriptions. Before the first hosted scheduler heartbeat, `tests/sql/staging_operations.sql` verifies private, bounded heartbeat and backlog telemetry and rolls back all synthetic fixtures.
2. Keep keys in your **local, git-ignored** `.dev.vars` file; copy the project reference from the Supabase project settings. Do not paste any server-only key into chat, code, a GitHub issue or a browser console.
3. Set `PAYFENCE_STAGING_REF` to the dedicated project reference and `PAYFENCE_RUN_STAGING_SMOKE=YES` in that file. Remove the opt-in afterward.
4. Run `npm run test:staging` (optionally add `-- --quota-race` for an extended direct PostgREST last-slot concurrency test with 1,000 discarded fictional records). The script constructs an isolated Worker environment without external email or queue credentials and refuses a missing or mismatched staging ref. It will not automatically run in CI.
5. If cleanup fails, manually remove only the test users whose email begins with `payfence-smoke-` from the dedicated staging project after verifying that they belong to this test.

This is an integration harness, not a replacement for real inbox confirmation, password-based sign-in with Turnstile, account deletion with password confirmation, scheduler/queue delivery or Brevo end-to-end tests. The live check requires your configured staging project; the ordinary `npm run check` does not use real provider credentials.
   
## Cloudflare staging build
Run `npm run check:staging` locally (no account login, cloud resource creation or live deployment). It builds a separate `payfence-staging` Worker with its own queues (`payfence-staging-renewals`, `payfence-staging-renewals-dead`), assets in `dist/staging`, and public workers.dev/preview routes disabled. Production `npm run deploy` is deliberately locked until the public launch gate is reviewed.

### Private infrastructure bootstrap (no application secrets)

On the development machine, authenticate Wrangler to the intended Cloudflare account using `npx wrangler login`. Check `npx wrangler whoami`; if multiple accounts are listed, set `CLOUDFLARE_ACCOUNT_ID` to the intended account before running the command. Then run:

```bash
npm run deploy:staging -- --confirm-private-staging
```

This builds and verifies the dedicated staging configuration, dry-runs the deployment, checks or creates only the two staging queues, and deploys only the private `payfence-staging` Worker. It removes generated local dotenv copies from the Worker build output but leaves the original `.dev.vars` untouched. It does not upload any application secrets or attach a public hostname. The remote API remains unconfigured until staging credentials are provisioned. This command is intended for the initial isolated bootstrap (or a retry of that same bootstrap), not for an existing configured or production Worker. Do not use it against an unrelated account or Worker. Review any unexpected account or resource prompts before continuing. No paid plan or resource upgrade is required for the intended free-tier test; do not accept an upgrade prompt. Run `npm run test:deploy-staging` to check the deployment guards without network access.

Before publishing a test URL, use only staging database credentials and a verified test email setup. Deploy the isolated Worker with public routes disabled; configure Cloudflare Access for the staging Worker and restrict the allowed testers before enabling its workers.dev route. Test unauthorized requests from a logged-out browser. Do not attach `payfence.in` to staging, turn on public preview URLs, or share production secrets. Set staging APP_ORIGIN and the Supabase staging redirect URLs to the exact protected HTTPS URL once configured. For official setup steps see [Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/).

### Configure staging after enabling Cloudflare Access

In the staging Worker's Security tab, protect **All traffic** with an allow policy limited to authorized Cloudflare account members, not all Workers in the account. Enable only the staging production `workers.dev` URL in Domains; keep Preview URLs disabled. Verify an unauthenticated visit prompts for Access sign-in.

Use the local `.dev.vars` containing the already-tested dedicated Supabase staging credentials:

```bash
npm run configure:staging -- --confirm-staging https://payfence-staging.YOUR-SUBDOMAIN.workers.dev STAGING_PROJECT_REF CLOUDFLARE_ACCOUNT_ID
```

The script expects the exact staging Worker hostname, dedicated project reference and chosen Cloudflare account ID. It verifies the page and API return a Cloudflare Access login challenge, checks the existing Worker and secret names, and sends only SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY and APP_ORIGIN through Wrangler's bulk secret stdin. The HTTPS staging origin replaces the local development origin in the remote secret configuration; local settings are untouched. No secret values are printed or copied to a new file. It verifies the installed secret names and rechecks Access, but does not verify an authenticated remote database session. It refuses unexpected pre-existing secrets, such as Brevo, and does not update DNS, routes or deployment triggers. Do not rerun the private infrastructure bootstrap after enabling the staging URL.

Sign in through Cloudflare Access on the staging URL and open `/api/config`; expect `configured: true` and `turnstileSiteKey: null`. Test with fictional subscriptions only. In the dedicated Supabase staging Auth URL configuration, set the Site URL to the protected HTTPS stage origin and allow only the exact staging origin and localhost development origin as needed. Configure and verify real email delivery and CAPTCHA later; they are not part of this bootstrap. Do not use customer accounts or real financial data until the production launch checks are complete.

### Release updates to the existing protected staging Worker

After the initial staging setup, use the version-only release command instead of the private bootstrap command:

```bash
npm run release:staging -- --confirm-staging-release https://payfence-staging.YOUR-SUBDOMAIN.workers.dev STAGING_PROJECT_REF CLOUDFLARE_ACCOUNT_ID
```

It verifies the existing Access challenge and four required staging secret names (and accepts optional Turnstile and emergency pause bindings), validates the local staging configuration, builds and dry-runs the isolated Worker, uploads a uniquely tagged version and deploys that exact version. It does not run trigger deployment, upload secret values or change DNS, queues, custom domains or Access policy. It rechecks Access and secret names after deployment. The configured Worker URL remains protected; if post-deployment verification fails, inspect its dashboard and disable the URL if Access cannot be confirmed. Repeat the hosted smoke test after each release. Do not rerun the infrastructure bootstrap on this already configured Worker.

### Consolidated release after Turnstile is enabled

For an already configured, empty, Access-protected staging project with a real Turnstile key and hosted email delivery disabled:

```bash
npm run release:verified-staging -- --confirm-verified-staging-release https://payfence-staging.YOUR-SUBDOMAIN.workers.dev STAGING_PROJECT_REF CLOUDFLARE_ACCOUNT_ID
```

This is an interactive local release, not an automatic GitHub deployment. It checks the empty dedicated project and Access, preserves the existing Worker configuration, deploys the code, compares the deployed HTML asset fingerprints to the local staging build, and verifies the live account-export API and stale-account protection using two isolated synthetic signup-link sessions. It also verifies repeated non-consuming signup/recovery link previews, mismatched recovery email rejection, password update and logout. It removes only its own disposable test accounts and then runs the human Turnstile sign-in and deletion test. No real email is sent. If deployment succeeded and a later test was interrupted, append `--verify-only` to recheck the deployed version against the existing local staging build without uploading again. Never rerun while test fixtures remain; inspect only the named synthetic test accounts. Run the read-only operations check after the cron has had time to record its first heartbeat. Public launch stays locked.

### Enable real Turnstile in private staging

Keep Cloudflare Access enabled for all traffic and the database empty. Complete the base hosted smoke test **before** enabling CAPTCHA. Deploy the updated application with `release:staging` first, which now preserves the four required secrets and the optional `TURNSTILE_SITE_KEY` and `RENEWAL_DELIVERY_PAUSED` when present. It still refuses unexpected secrets, including Brevo.

1. In [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/), create a free Managed widget named PayFence Staging, Rest of World, allowing only the exact staging workers.dev hostname (no protocol, wildcard or custom production domain). No pre-clearance is needed. Keep this widget separate from production.
2. Put the widget's **public site key** into the existing Worker with the logged-in Wrangler CLI:

   ```bash
   npx wrangler secret put TURNSTILE_SITE_KEY --name payfence-staging --config wrangler.staging.jsonc
   ```

   Paste only the public site key at the CLI prompt. Never place the secret key in the Worker, source, client, chat or logs. Setting the public site key alone does not verify challenge tokens.
3. For only the dedicated Supabase staging project, open Auth settings > Bot and Abuse Protection > Enable CAPTCHA protection, select Cloudflare Turnstile, enter the widget's **secret key** directly in Supabase, and save. Keep email reminders deferred. The two settings must be configured together before testing. Do not change another Supabase project.
4. Run the new interactive test:

   ```bash
   npm run test:turnstile-staging -- --confirm-turnstile-staging https://payfence-staging.YOUR-SUBDOMAIN.workers.dev STAGING_PROJECT_REF
   ```

   The harness refuses a nonempty project, a public Worker, missing or published dummy site keys, an older build, or configured email delivery. It checks that Supabase specifically rejects missing and invalid CAPTCHA on password login with otherwise valid credentials, and verifies the Worker also rejects them without issuing session cookies. It creates one disposable confirmed account without an email invitation. Choose a one-time test password at the hidden local prompt. Follow the CLI instructions to manually sign in and add one fictional subscription, then delete the account using a fresh real challenge, in your regular browser. No bot-solver or browser automation is used, because Cloudflare documents that [real challenges can reject automated browsers](https://developers.cloudflare.com/turnstile/troubleshooting/testing/). The CLI verifies the persisted fixture and deletion and attempts cleanup of only its own account even on failure. If interrupted, inspect only the specifically identified `payfence-captcha-` synthetic account in the dedicated staging project. Do not run ordinary hosted smoke tests on the CAPTCHA-enabled project; they intentionally rely on the previous deferred-CAPTCHA configuration. Real signup and recovery inbox delivery remain separate launch checks.

If the paired settings need to be reverted for staging only, first disable CAPTCHA in the dedicated staging Supabase project, then remove only the staging Worker's `TURNSTILE_SITE_KEY` using the explicit Worker/config command (`npx wrangler secret delete TURNSTILE_SITE_KEY --name payfence-staging --config wrangler.staging.jsonc`). Verify Access remains enabled. Never apply this rollback to a public production app.

### Hosted staging browser and API smoke test

Run only on the isolated, empty staging project after the Access-protected URL and four staging secrets are configured. This is separate from the local live database `test:staging` harness.

```bash
npm run test:hosted-staging -- --confirm-hosted-staging https://payfence-staging.YOUR-SUBDOMAIN.workers.dev STAGING_PROJECT_REF
```

Install the official [cloudflared client](https://developers.cloudflare.com/tunnel/downloads/) once (Windows: `winget install --id Cloudflare.cloudflared --exact`; reopen CMD if needed). The script uses [Cloudflare's documented interactive Access CLI authentication](https://developers.cloudflare.com/cloudflare-one/access-controls/authenticate-agents/) to authorize the exact staging hostname through your regular default browser, avoiding identity-provider restrictions on automation-controlled login browsers. It waits up to four minutes for you to finish signing in. The CLI can retain its application session locally for the configured Access session duration. The test captures the app-scoped token in memory, validates it against the protected API without following redirects, and adds a secure HttpOnly Access cookie scoped to the exact staging HTTPS host in a fresh temporary Edge context. No token values, browser storage state, screenshots or diagnostics containing credentials are printed or exported by the test; the browser closes on completion. On other operating systems install Playwright Chromium if necessary; an existing compatible browser can be selected with `PAYFENCE_CHROMIUM_PATH`. This uses your existing Access policy—no new service token, DNS change or Access exception is needed.

The responsive checks wait for authenticated Settings controls to mount. At 320px Settings, or on any overflow failure, the harness prints a `LAYOUT` line with viewport dimensions, loaded same-origin bundle filenames, account-address wrapping styles and numeric geometry for overflowing elements. This helps diagnose browser differences or stale assets without revealing email addresses, passwords, tokens, page text or full URLs. Local test-only changes can be pulled and run against the existing Worker without redeploying it.

The test refuses a public URL or a nonempty database/Auth project. It checks the deployed API, confirms two disposable users through admin-generated token links without any email, tests secure cookies, mobile UI CRUD and viewport behavior, cross-account reads/updates/deletes, preferences isolation, real password sign-in, renewal review, synthetic CSV import, recovery and account removal. It attempts to clean up only users created during that run and verifies the project returns to empty. Never use this with production or customer data; if interrupted, review only synthetic users with the `payfence-hosted-` prefix in the dedicated staging project before retrying. It does not test real inbox deliverability, Turnstile, physical mobile hardware or Brevo queue deliveries.

## Backup and disaster recovery

See [cost and alert controls](docs/cost-and-alerts.md) for the new pilot daily renewal budget and provider monitoring requirements. See the [disaster recovery runbook](docs/disaster-recovery.md). The read-only [recovery inventory SQL](docs/recovery-inventory.sql) checks the installed schema, private privileges and aggregate records. Local `backup:seal` and `backup:verify` commands protect the official Supabase logical export files with OpenSSL CMS encryption and an independently trusted signed manifest. `npm run test:backup-drill` runs a disposable synthetic encryption/integrity round trip (requires OpenSSL 3; no provider calls). The tools do not dump a database, execute SQL, restore a project or automatically schedule backups. A separate isolated provider backup/restore rehearsal and reconciliation review remain mandatory before production.

## Private staging operations check

After the updated staging Worker has been deployed and a scheduled invocation has completed (the trigger is every 15 minutes), run:

```bash
npm run ops:staging -- --confirm-staging-ops https://payfence-staging.YOUR-SUBDOMAIN.workers.dev STAGING_PROJECT_REF
```

This read-only check requires the existing Cloudflare Access login and ignored local staging credentials. It validates protected edge liveness, disabled hosted email, a fresh database scheduler heartbeat, and aggregate pending, stale, failed and uncertain jobs. It prints no customer records or credentials, creates no fixtures, refuses public/production targets, and returns nonzero on missing, stale or unexpected telemetry. Use `--expect-paused` only during an intentional staging pause. The public health endpoint is liveness only. Queue/DLQ and actual email delivery are separately monitored; no external alert service is provisioned. See [production operations](docs/production-operations.md).

## Renewal notification staging checks

Keep the deployed staging Worker's email secrets **unset**. These checks run the exact locally built staging Worker against the dedicated empty staging database, with an in-memory queue (not the deployed Cloudflare Queues). The protected hosted API is checked first to ensure email delivery remains disabled. Use only disposable synthetic data.

```cmd
npm run test:renewals-staging -- --confirm-renewal-staging https://payfence-staging.YOUR-SUBDOMAIN.workers.dev STAGING_PROJECT_REF
```

The default mode simulates Brevo and ignores any local Brevo credentials. It checks the scheduled handler, due/paused/future filtering, enqueue deduplication, queue processing, duplicate messages, pause and opt-out revalidation, recorded provider acceptance, known failure, ambiguous failure (no automatic resend) and fixture cleanup. No Brevo API request is made.

For real Brevo **sandbox** API acceptance only, put a dedicated Brevo API key and verified sender address in the ignored local `.dev.vars` file (never paste a key into chat or upload it to staging). Then add `--brevo-sandbox` to the same command. The local Worker includes Brevo's documented JSON `headers: {"X-Sib-Sandbox":"drop"}`; a separate request guard blocks missing drop headers, unrecognized destinations and any non-synthetic recipient. No email is delivered and no provider email log is created. The test records acceptance in the disposable outbox and deletes the fixture. Real Brevo sender/domain authentication, Supabase custom SMTP, inbox delivery, actual hosted queue delivery, monitoring and production configuration still require separate validation.

## Deployment checklist
**Pre-launch only.** See [production operations](docs/production-operations.md) for the release gate, privacy-preserving monitoring, read-only renewal health query and backup/restore drill. The public health endpoint checks Worker liveness only.
- Create separate Worker environments/projects or use separate accounts for staging and production. Use a distinct queue namespace for each; the supplied config names the production queues.
- Create Cloudflare Queues `payfence-renewals` and `payfence-renewals-dead` with `npx wrangler queues create <name>` after choosing the account. The cron runs every 15 minutes. Create a dead-letter queue review/alert before launch.
- Set Worker secrets with `npx wrangler secret put <NAME>`: SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY, APP_ORIGIN (HTTPS production origin), BREVO_API_KEY, BREVO_SENDER_EMAIL, TURNSTILE_SITE_KEY. A public site key and origin are not confidential but can be supplied as secrets consistently.
- Run `npm run check`, `npm run e2e` and `npm run check:production` (local-only dry run). Production deployment stays locked pending the [production operations and launch checklist](docs/production-operations.md). See the [current launch status and last verified release](docs/launch-status.md) and the [gated production setup](docs/production-setup.md). Configure a verified custom domain, TLS, WAF/rate limiting and spend controls only through the later reviewed launch procedure. The workflow performs CI checks; it does not auto-deploy or use production secrets.
- The public configuration reports whether the reminder pipeline's required bindings and credential fields are present (not whether provider delivery was verified). Settings disables new reminder opt-ins when delivery is unavailable while allowing existing consent to be revoked. Confirm a test email reminder when enabled. Cron enqueues due rows once per subscription/date/lead time; consumer claims only pending rows and rechecks opt-in. Duplicate queue deliveries are ignored. Successful API acceptance is not proof of inbox delivery. Known provider errors and uncertain sends are recorded in reminder_outbox; reconcile provider delivery and alert operators before production. Ambiguous sends are intentionally not resent automatically. Brevo delivery webhooks are not yet implemented.
- Establish encrypted backups/restore drills, minimal data retention, privacy and terms, reporting/monitoring, abuse controls, audit logs, and external security review before public launch. Direct Supabase access is constrained by RLS; application limits do not replace database-level abuse controls.

## Mobile and home-screen installation
The mobile interface uses fixed bottom navigation, responsive subscription cards, touch-sized controls and safe-area-aware dialogs. On supported browsers over HTTPS (or localhost), PayFence exposes a web app manifest and app icons for home-screen installation. Settings includes an explicit install button when the browser exposes a native installation prompt, plus platform-specific browser-menu instructions when it does not. Installation is never prompted automatically, and installed app mode suppresses the duplicate prompt. Availability depends on the browser and device. The dashboard, including its native spending bars, loads separately from the sign-in shell; the initial account check completes before choosing the sign-in or dashboard view. The app is intentionally online-only: there is no service worker, offline account cache, or local storage of subscriptions. Native apps, push notifications, and store publishing are not included. The standard browser suite uses the Worker; for an explicitly UI-only local test, set `PAYFENCE_E2E_SAMPLE=1` before running `npm run e2e`. Validate installation and keyboard/safe-area behavior on actual Android and iOS devices before launch.

## Product scope
Real auth and persistent CRUD become operational with configured Supabase. Data is segregated by currency; monthly spend is an estimate. Manual and CSV tracking, local transaction pattern detection (three or more regularly spaced charges, consistent amounts), preview and user confirmation, renewal review, calendar export, CSV export, opt-in email preferences, account removal. Detection is conservative and does not establish whether a subscription is still active, unnecessary, fraudulent or actually cancelled. Raw CSV input remains in the browser; only confirmed records are uploaded. Reminder dates are UTC dates.

Not yet implemented: Gmail OAuth (restricted-scope approval required), billing/entitlements (Razorpay account approval), verified marketing consent workflows, remote provider cancellation, usage telemetry, email delivery webhooks, full production security review. No live service was deployed/configured by this PR.

## Consumer experience and draft policies
The signed-out page includes a fictional product preview, direct sign-in and an account-free sample. Empty accounts have an actionable first-subscription path; failed record/preference loading is not treated as zero spending or default consent. Privacy and terms drafts are available at `/privacy.html` and `/terms.html`. They are not effective public policies; complete the [legal launch review](docs/legal-review.md) before enabling public registration.


## Mobile performance and accessibility guardrails
The spending-by-category chart uses a native list with visible currency amounts and CSS percentage bars. No charting engine, pointer-only tooltip, or extra lazy chart chunk is required. The previous Recharts-only dependency was removed. The sign-in shell and dashboard remain separate chunks. The local/CI client size check uses gzip-compressed build outputs: 105 KiB maximum initial JS, 75 KiB dashboard JS, 180 KiB all client JS (including extra chunks), and 12 KiB all client CSS. These are regression ceilings, not guarantees of mobile network performance.

Workspace navigation includes a keyboard skip link, page-heading focus and modal focus restoration. In-flight writes prevent dismissing the relevant modal or changing its submitted fields; CSV mode/file changes cannot apply a superseded asynchronous preview. Real device keyboard, assistive technology, zoom and low-bandwidth testing remain launch checks.

## Authentication and provider reliability
The account Worker requires canonical HTTPS provider/application origins (loopback HTTP is allowed only for local application development); it rejects alternate API hostnames and mismatched mutation origins. SDK requests stay on the configured Supabase origin, refuse redirects and use per-request timeouts. Browser API requests also refuse redirects. Rate limits and provider outages are distinct from invalid credentials: a temporary failure does not clear refresh cookies or turn a user's session into a signed-out state. Sign-out hides account data immediately and waits for an in-flight same-tab refresh. Local cookies are cleared even if provider revocation cannot be confirmed; interrupted sign-out has a retry screen. Supabase-issued access JWTs can remain valid until expiry, so local logout is not instantaneous revocation of all copied tokens.

The Worker rejects incomplete subscription lists, validates persisted records and checks scheduled/claimed renewal payloads before queue or email operations. The dashboard rejects malformed subscription and consent responses instead of inventing empty records or defaults. The existing 1,000-record application limit is not a transactional database quota. A direct-API/concurrent-write cap, provider-side Auth security settings, live staging validation, rate-limit verification, and independent security review remain launch requirements. See [production operations](docs/production-operations.md).


### Reserve private production resources (no app deployment)

After the production database exists and the Cloudflare account/plan is reviewed, use the local authenticated Wrangler session:

```sh
npm run reserve:production -- --check CLOUDFLARE_ACCOUNT_ID
npm run reserve:production -- --confirm-private-production-reservation CLOUDFLARE_ACCOUNT_ID
```

The first command is read-only. Only use the second when the check reports all three names available. It creates a new undeployed Worker record (`payfence`) with both URL settings disabled and two paused unbound queues. It refuses existing names, ambiguous inventories, unrelated accounts and unexpected resulting states. Existing staging is not modified. If the operation partially succeeds, run `--check` to inspect the exact state. Only if it verifies the existing tagged, undeployed Worker and every present production queue as paused and unbound, run `npm run reserve:production -- --resume-private-production-reservation CLOUDFLARE_ACCOUNT_ID`. This creates only missing queues; it never updates or deletes an existing resource. The queue creation response is independently verified by GET (using a list lookup if the response omits the ID). If state or identity remains unverified, inspect the dashboard and stop. Transient reads retry at most twice; writes never retry automatically. It captures the documented Wrangler auth token privately in memory (no token or raw provider response is printed or persisted); no Supabase or Brevo credentials are needed. No application code, asset, secret, route, schedule, consumer, message or billing change is requested. See [production setup](docs/production-setup.md). Production deployment remains locked.
