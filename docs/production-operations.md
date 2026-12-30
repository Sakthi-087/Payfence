# PayFence production launch and operations

**Status: pre-launch, closed by default.** This document is a runbook, not evidence that any production service has been provisioned. The staging Worker remains private behind Cloudflare Access. Do not use staging credentials for a public release.

## Release gate

- Normal `npm run deploy` deliberately exits without invoking deployment tools. Do not bypass it with an ad-hoc Wrangler deployment.
- `npm run check:production` builds the production Worker locally, confirms its public URLs/routes remain disabled, confirms only the expected queue and asset bindings, scrubs generated copies of local secrets and performs a Wrangler dry run. It does not authenticate to Cloudflare, provision resources or deploy.
- `npm run check:staging` verifies the isolated staging artifact. Continue to use the guarded existing staging release procedure; no production secret or new live email delivery is needed.
- A separate reviewed release procedure will be required to enable the verified production custom domain. Do not point production to the staging database.

## Before unlocking production

| Requirement | Required evidence |
|---|---|
| Domain and sender | NIXI removes the hold; domain control verified; HTTPS and correct DNS; Brevo verifies sender domain (DKIM/DMARC and provider-required DNS). |
| Isolation | Separate production Supabase project, Worker, queue, DLQ, secrets and Auth redirect URLs; no public preview URLs. |
| Security | Confirmed e-mail, real Turnstile, rate limits at Auth and edge, no anonymous or cross-account access; DB advisories and direct API abuse/record-limit review. |
| Mobile | CI/browser regression pass, Android and iOS installation and safe-area/keyboard checks. |
| Actual delivery | Disposable inbox signup and password recovery, real hosted Cron and Queue delivery, consent checks, DLQ and ambiguous-response review; sandbox acceptance is not delivery. |
| Operations | Alert rules tested, accountable operator, incident response, backups restored in isolation, spend limits and account recovery. |
| Privacy | Final privacy notice, terms, retention/deletion and support contact; review legal requirements before publication. |
| Rollback | Prior safe Worker version identified and restoration/reconciliation rehearsal documented. |

## Monitoring without customer records

- Public `GET /api/health` is an **edge liveness** signal. It performs no provider calls and returns only `{"status":"ok"}` with no caching. It does not prove Supabase, Auth, Queues or Brevo work. Protect staging health with the existing Access policy; do not create a bypass.
- For the public production host only, configure an external HTTPS uptime check after launch approval (initially every 5 minutes, alert after 3 consecutive failures). Confirm response body and HTTP 200. Check Cloudflare Worker error rate and Supabase health separately.
- Workers configuration keeps custom logs enabled, disables invocation logs, strips query strings and disables tracing. Cloudflare's automatic invocation logs otherwise include request metadata and URLs. Verify these settings on the deployed dashboard; other platform logs and third-party systems require their own privacy review. Never log passwords, token hashes, authorization headers, full URLs, email addresses, subscription data, IDs or provider bodies.
- Fixed log event names provide operational signals:
  - `payfence_api_error`: unexpected API error.
  - `payfence_logout_revocation_unconfirmed`: local cookies cleared, but provider session revocation could not be verified.
  - `payfence_renewal_disabled`: expected in email-disabled staging, unexpected in an enabled production reminder pipeline.
  - `payfence_renewal_scheduled`: Cron executed; count is published messages, not unique new renewals.
  - `payfence_renewal_schedule_failed`: investigate immediately.
  - `payfence_renewal_queue`: acknowledged, retried and invalid counts; retried messages may enter DLQ after configured retries.
  - `payfence_renewal_review`: failed or uncertain provider outcome; never blindly resend.
- After production provisioning, set alerts for schedule failure/missing successful schedule for 45 minutes, nonempty DLQ, repeated queue retries, sustained API 5xx and database outages. Test each alert with synthetic data. Alert wiring and retention are not configured by this repository.
- In the correct project's SQL editor, run [renewal-health.sql](renewal-health.sql) (SELECT only). It reports queue state counts and stale jobs, no customer records. Investigate any overdue pending job (>30 min), stale sending (>20 min), failed/uncertain rows, and DLQ messages. Historical failed/uncertain counts may persist after review; track investigated counts and alert on increases. Accepted does not mean delivered.
- Do not change an ambiguous `sending` or `uncertain` row back to pending. Reconcile with provider acceptance/delivery evidence and preserve deduplication before any approved corrective action.

## Authentication and abuse-control verification

- Ensure APP_ORIGIN is the exact canonical HTTPS origin (no trailing slash, path, query or fragment), SUPABASE_URL is the exact HTTPS provider origin, and the publishable/server-only keys are distinct and correctly scoped. HTTP application origins are supported only for loopback development.
- Validate provider rate limits and Cloudflare edge rate limiting with bounded synthetic requests in staging; distinguish upstream 429/503 from expired sessions (401). Do not expose the staging Worker to the public or disable Turnstile for these checks. Confirm provider password policies and secure password-change/reauthentication settings, email confirmation, link expiry, and allowed redirect URLs.
- Verify sign-out clears browser cookies following a successful response, including when the provider becomes unavailable. If local sign-out cannot be confirmed, retry before leaving a shared device. Confirm rotation and revocation with disposable accounts. Supabase sign-out revokes refresh sessions but cannot instantly invalidate every copied access JWT. Review access JWT expiry and strict session-id verification for sensitive operations. Same-tab refresh is coordinated with logout; cross-tab/device behavior and email-link login-CSRF protections require further review.
- RLS prevents cross-account access, but does not enforce the application record count. The Worker refuses incomplete lists instead of displaying incorrect totals. Before launch, enforce the subscription quota transactionally in the database, test direct PostgREST writes and concurrent imports, and verify database/edge resource quotas. No live migration is included in this checkpoint.
- Review provider policies and aggregate activity signals without logging request bodies, token values, IDs or user content. External email, production credentials and database settings remain untouched by these local checks.

## Backup / restore plan

Keep staging low-cost. For production, the minimum target is recoverable daily backups (proposed RPO <=24 hours, RTO <=4 hours, to be proven in a drill). Supabase's Free plan does not include automated daily backups; it requires separately managed manual logical exports. Prefer managed daily backups at a public launch **only with billing approval**, or a funded, encrypted, automated export plus a demonstrated restore. Do not assume repository SQL is a data backup.

1. Confirm the selected backup mechanism includes the application tables, required Auth data and schema/grants/policies. For logical exports, follow Supabase's current restore guidance for managed schemas instead of assuming an ordinary schema dump contains everything.
2. Restrict backup access, encrypt exported files, maintain a separate recovery location, and document retention (initial proposal: seven days of daily backups, subject to privacy requirements). Never commit database dumps or credentials to Git, shared chat or public buckets.
3. Restore a synthetic backup to a **separate, isolated** recovery project, with no public routes, no email secrets, no active schedulers/consumer. Confirm row counts, RLS, account authentication/recovery, preferences, and outbox state. Record elapsed time and recovery point, do not replace live data as a test.
4. Before any real recovery, freeze writes and reminder sending using the reviewed incident procedure. Reconcile account deletions, consent changes and outbox/provider state since the backup; restoring an old snapshot must not resurrect a deleted account for normal use or resend an already accepted reminder. Revalidate current tokens, redirects, secrets, and cross-account access prior to reopening. Retain only approved data.
5. Repeat after material schema changes and at least quarterly. If the restore drill fails, keep public deployment locked until corrected.

## Incident handling

When authentication, isolation or email delivery fails: contain access/delivery first, establish the affected environment, record times and aggregate signals, preserve necessary evidence securely, review provider and platform status, and roll back only the identified safe code version. Do not change DNS or production credentials indiscriminately. For a suspected data incident, follow the applicable privacy/reporting obligations and seek qualified review. Verify recovery with isolated fixtures. Document cause and remediation.

## Official references

- [Cloudflare Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
- [Cloudflare Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [Supabase production checklist](https://supabase.com/docs/guides/deployment/going-into-prod)
- [Supabase database backups](https://supabase.com/docs/guides/platform/backups)
- [Supabase database restore](https://supabase.com/docs/guides/platform/migrating-within-supabase)

- [Supabase Auth error codes](https://supabase.com/docs/guides/auth/debugging/error-codes)
- [Supabase Auth sessions](https://supabase.com/docs/guides/auth/sessions)
- [Supabase JS sign-out](https://supabase.com/docs/reference/javascript/auth-signout)
