# PayFence production launch and operations

**Status: pre-launch, closed by default.** This document is a runbook, not evidence that any production service has been provisioned. The staging Worker remains private behind Cloudflare Access. Do not use staging credentials for a public release.

## Release gate

- Normal `npm run deploy` deliberately exits without invoking deployment tools. Do not bypass it with an ad-hoc Wrangler deployment.
- `npm run check:production` builds the production Worker locally, confirms its public URLs/routes remain disabled, confirms only the expected queue and asset bindings, scrubs generated copies of local secrets and performs a Wrangler dry run. It does not authenticate to Cloudflare, provision resources or deploy.
- `npm run check:staging` verifies the isolated staging artifact. Continue to use the guarded existing staging release procedure; no production secret or new live email delivery is needed.
- See [production setup](production-setup.md) for slot/plan constraints and the canonical-production runtime interlock. A separate reviewed release procedure will be required to enable the verified production custom domain. Do not point production to the staging database.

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
  - `payfence_renewal_paused` and `payfence_renewal_queue_paused`: intentional delivery brake; valid deferred notifications are acknowledged without claiming the durable jobs.
  - `payfence_renewal_heartbeat_failed`: a hosted invocation could not persist its private operational state; investigate independently of enqueue success.
  - `payfence_renewal_scheduled`: Cron executed; count is published messages, not unique new renewals.
  - `payfence_renewal_schedule_failed`: investigate immediately.
  - `payfence_renewal_queue`: acknowledged, retried and invalid counts; retried messages may enter DLQ after configured retries.
  - `payfence_renewal_review`: failed or uncertain provider outcome; never blindly resend.
- After production provisioning, set alerts for schedule failure/missing successful schedule for 45 minutes, nonempty DLQ, repeated queue retries, sustained API 5xx and database outages. Test each alert with synthetic data. The private operator check also warns at 80 daily delivery reservations and at the 100-reservation ceiling once the new budget migration is installed. See [cost and alert controls](cost-and-alerts.md). Alert wiring, notification recipients and retention are not configured by this repository. The operator snapshot and exit codes are available for a future independently scheduled monitor; do not expose the service key or a public readiness route to a monitoring service.
- In the correct project's SQL editor, run [renewal-health.sql](renewal-health.sql) (SELECT only). It returns exactly one aggregate row with latest scheduled invocation state, age in seconds, number of published notifications, and queue-state counts; no customer records. NULL heartbeat means it has not yet been recorded, not success. Hosted invocation times, not completion times, determine freshness; older invocations cannot replace newer ones. Investigate any overdue pending job (>30 min), stale sending (>20 min), failed/uncertain rows, and DLQ messages. Historical failed/uncertain counts may persist after review; track investigated counts and alert on increases. Accepted does not mean delivered.
- Do not change an ambiguous `sending` or `uncertain` row back to pending. Reconcile with provider acceptance/delivery evidence and preserve deduplication before any approved corrective action.

## Emergency delivery pause and recovery

The Worker treats the **presence** of `RENEWAL_DELIVERY_PAUSED` (even an empty or mistyped value) as a pause. This intentionally stops new queue publications, prevents claiming/sending queued reminders and refuses new email opt-ins while allowing opt-out. Valid queued notifications are acknowledged while their pending database outbox rows remain intact; malformed payloads still retry toward DLQ. No pending or uncertain row is deleted or reset by the pause. Previously running invocations may finish under the old configuration; this is not immediate cancellation of an in-flight provider request.

For the **existing private staging Worker only**, after deploying this code, an authorized operator can use the following explicit guarded scope to rehearse the control:

```bash
npx wrangler secret put RENEWAL_DELIVERY_PAUSED --name payfence-staging --config wrangler.staging.jsonc
```

Enter `YES`, leave Access enabled, and use the read-only staging operator command with `--expect-paused` after the next scheduled invocation. Do not add email credentials to staging for this exercise. Before any future production use, test the equivalent production-only configuration and verify the correct active Worker version and queue consumers. Check current in-flight work and provider evidence, not only the config flag.

Resume only after confirming the cause is contained, checking queue/DLQ and the private snapshot, and reviewing obsolete, failed, uncertain or stale sending rows. Delete **only** the pause binding from the intended Worker (`npx wrangler secret delete RENEWAL_DELIVERY_PAUSED --name payfence-staging --config wrangler.staging.jsonc` for the staging rehearsal); verify the active version and Access. The next enabled schedule republishes eligible pending jobs, while claim-time consent/date checks and terminal state deduplication prevent automatic resend of ambiguous outcomes. Old pending jobs may be cancelled at claim if no longer eligible. A paused backlog still produces an operations warning; do not clear it merely to silence an alert. This control pauses email only, not account writes. A separate reviewed write-freeze procedure is required for database recovery.

## Authentication and abuse-control verification

- Ensure APP_ORIGIN is the exact canonical HTTPS origin (no trailing slash, path, query or fragment), SUPABASE_URL is the exact HTTPS provider origin, and the publishable/server-only keys are distinct and correctly scoped. HTTP application origins are supported only for loopback development.
- Validate provider rate limits and Cloudflare edge rate limiting with bounded synthetic requests in staging; distinguish upstream 429/503 from expired sessions (401). Do not expose the staging Worker to the public or disable Turnstile for these checks. Confirm provider password policies and secure password-change/reauthentication settings, email confirmation, link expiry, and allowed redirect URLs.
- Verify sign-out clears browser cookies following a successful response, including when the provider becomes unavailable. If local sign-out cannot be confirmed, retry before leaving a shared device. Confirm rotation and revocation with disposable accounts. Supabase sign-out revokes refresh sessions but cannot instantly invalidate every copied access JWT. Review access JWT expiry and strict session-id verification for sensitive operations. Same-tab refresh is coordinated with logout and open same-origin tabs receive a non-identifying session change signal. Email confirmation and recovery links are non-consuming GET pages; same-origin POST and an exact matching account email are required before issuing cookies. Verify actual inbox/link delivery, native browser submission and cross-device/session behavior before launch; old access JWTs may remain valid until expiry.
- RLS prevents cross-account access. The quota migration now enforces the 1,000-record account limit transactionally and restricts writes to business columns, including direct database writes. The Worker refuses incomplete lists and maps quota conflicts to HTTP 409. Repeat the extended direct PostgREST race test in staging and verify database/edge resource limits before launch.
- Review provider policies and aggregate activity signals without logging request bodies, token values, IDs or user content. External email, production credentials and database settings remain untouched by these local checks.

## Backup / restore plan

Use the [disaster recovery runbook](disaster-recovery.md), the read-only [recovery inventory](recovery-inventory.sql), and the local signed/encrypted backup tooling. The encrypted round trip and CI synthetic PostgreSQL restore have separate coverage. Neither replaces a provider-specific recovery rehearsal. A separate, timed provider restore drill and backup scheduling must still be completed before launch.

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
