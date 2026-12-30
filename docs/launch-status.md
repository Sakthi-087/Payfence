# PayFence launch readiness

**31 December 2026 — private staging verified, production resources reserved, public release locked.** This is an evidence log, not launch approval. See [production operations](production-operations.md), [legal review](legal-review.md), and [disaster recovery](disaster-recovery.md) for the outstanding procedures.

## Last verified hosted release (31 December 2026 IST)

- Operator's successful guarded release transcript reports Worker `payfence-staging`, version `1d50d60b-770d-45ff-990f-1f3b2f76863d` at 100% of **private staging** traffic, from repository revision `9bdd49a96b30ab2b8a120ff38da048d34ca37fda`. Upload and version deployment completed; Access and secret names were reverified. No trigger, route, queue or secret configuration was changed by the release.
- Protected hosted assets matched the local build. Live email reminders remained disabled and real Turnstile configured. Synthetic signup and recovery link previews (two per link) left the session signed out; matching confirmations set secure session cookies, mismatched recovery email was rejected, password update and logout passed.
- The hosted Worker verified two-account data isolation, owner-only JSON exports, stale-account request rejection, isolated preferences, secure cookies, logout and cross-owner delete rejection. Human Turnstile sign-in and password-confirmed account deletion passed. Missing and invalid CAPTCHA were rejected directly by Supabase Auth and the Worker. All disposable accounts and dependent rows were removed. No real email, payment data or production changes were used.
- Earlier local/hosted synthetic tests verified CRUD, imports, RLS, session lifecycle, renewal scheduling/claim behavior and Brevo sandbox acceptance. Sandbox acceptance is not actual inbox delivery.
- Independent read-only Supabase inventory at 2026-12-30 19:20:26 UTC: all 14 checks true, all five canonical migrations, zero Auth users/identities, subscriptions, preferences, opt-ins, outbox records and reserved deliveries. A subsequent snapshot reported scheduler state `disabled`, age 283 seconds, zero pending/overdue/sending/stale/failed/uncertain jobs or accepted messages, budget 0/100. That heartbeat predates the new deployment; recheck after the next scheduled run and verify protected edge health using `ops:staging`. Cloudflare version evidence is from the operator's transcript, not independent dashboard access.
- Windows/Linux automated browser checks passed previously. Real Android/iOS home-screen installation and keyboard checks are still needed.

## Current database checkpoint (30 December 2026)

- The tested budget migration was applied to **only** the existing empty staging project; the provider recorded `20261230174742_renewal_delivery_budget`. The rollback-only hosted budget SQL test passed (daily cap, cancellation/deferral, rollover, permissions and no refunded reservations). All five migration files now match the exact recorded staging history, including the previously missing outbox index.
- Fresh v2 recovery inventory: all 14 checks true, zero users, subscriptions, preferences, outbox and daily reservations; one scheduler heartbeat. The scheduler was `disabled`, expected with hosted email off. Security advisors returned only intentional informational no-policy findings on private RLS tables; performance advisors returned no findings. No user data or credentials were copied.
- The repository's canonical-production configuration interlock requires explicit activation, a dedicated matching ref distinct from staging, separate modern keys and a real-format Turnstile key; it is not a public-launch authorization. The isolated production Supabase database is provisioned and the empty production Worker/queues are reserved; no production application version, public routes or secrets have been configured.

The newer account-email confirmation interstitial passed the guarded staging release described above. Actual signup/recovery inbox delivery still requires authenticated SMTP and a controlled real-inbox test.

## Production database checkpoint (30 December 2026)

- The owner freed the Carebank slot and approved a new `payfence-production` project in Mumbai on the existing Free organization. Supabase reports it healthy. No paid services or public app routes were enabled.
- All five exact repository migrations are installed. Migration-tool-generated identifiers were reconciled to canonical versions in a single transaction after validating all five recorded SQL statements and confirming empty Auth/customer data and zero budget reservations. Production and staging migration histories match. Production's read-only v2 inventory has all 14 checks true and zero Auth users, identities, subscriptions, preferences, email opt-ins, outbox jobs, reserved deliveries and scheduler heartbeats. No test fixtures or real emails were created.
- Advisors reported no warning/error findings: three intentional service-only RLS/no-policy informational findings and two expected unused-index informational findings in an unused database. On 31 December the owner confirmed in the production dashboard that signup and anonymous sign-in are disabled and email confirmation is enabled. A subsequent read-only production database check confirmed healthy status and zero Auth users, identities and subscriptions. This verifies database state, not the Auth provider toggles; independently revalidate those settings before connecting a production Worker or exposing credentials.

## Cloudflare production reservation checkpoint (31 December 2026)

- Operator terminal reported successful `--resume-private-production-reservation`: tagged private `payfence` Worker verified undeployed, workers.dev and preview URLs disabled; both production renewal queues independently verified paused and unbound (zero producers and consumers). Only the missing queue was created on resume. The final inventory verified unchanged staging resource identities.
- No application deployment, route, secrets, consumers, cron triggers, queue messages or billing changes were requested. Evidence is the operator's successful CLI transcript; no independent live dashboard inspection was performed. Do not re-run creation or resume with all three resources reserved; use `--check` for fresh read-only verification when needed.

## Production gates still open

| Gate | Evidence outstanding |
|---|---|
| Domain | Last known registry status was serverHold. No reactivation reply found in the targeted 31 December mailbox check; current registry status has not been independently verified. Confirm reactivation and DNS control before changing nameservers. |
| Separate environment | Isolated production database created, verified and schema aligned. Owner confirmed public Auth registration/anonymous sign-in disabled and email confirmation enabled; independently revalidate before connecting the app. Private Cloudflare Worker and both paused, unbound queues are reserved and reverified by the operator's CLI evidence; no production application version or public routes are enabled. Separate application credentials and private release still need provisioning; never reuse the legacy or staging database. See [production setup](production-setup.md). |
| Email | Verify the canonical domain and sender authentication, use separate production credentials for Auth SMTP and renewal delivery, and test actual inbox signup/recovery and consent-gated renewal delivery. Keep delivery paused until verified. |
| Privacy and legal | Approve operator identity, support/privacy contact, effective date, retention and applicable launch-country requirements. Draft policies are not effective. |
| Operations | The synthetic PostgreSQL restore and concurrent budget claim CI passed; the budget migration and v2 recovery inventory also passed the hosted staging SQL checks. The latest Worker version passed the guarded hosted release; independent read-only budget metrics passed. The protected edge health/operator CLI and first post-release heartbeat still need confirmation. A provider-specific restore against an isolated Supabase environment, alert and DLQ checks, rate limits, spend controls and recovery procedures are still needed. A synthetic drill does not establish production RTO/RPO. |
| Final release | Fresh regression and hosted checks, verified mobile installation, rollback checkpoint and explicit review before the public route is enabled. |

Do not enable the public production route while any gate remains open. Nothing in this document authorizes spending money, sharing credentials or launching publicly.
