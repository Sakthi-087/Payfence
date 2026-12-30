# PayFence launch readiness

**31 December 2026 — private staging verified, production resources reserved, public release locked.** This is an evidence log, not launch approval. See [production operations](production-operations.md), [legal review](legal-review.md), and [disaster recovery](disaster-recovery.md) for the outstanding procedures.

## Last verified hosted release

- Worker: `payfence-staging`, version `0c7d8732-b7e6-49be-b694-17ef32b8835e` at 100% of its **private staging** traffic, using repository revision `3c9782fd08906e60102a96e4dec57cf0e3df9f28`.
- Access stayed enabled, live email delivery disabled, real Turnstile enabled, and the hosted HTML asset fingerprints matched the local build.
- Hosted synthetic tests confirmed correct owner-only JSON export, stale-account request rejection, isolated preferences, secure cookies, logout and cascade deletion. The subsequent human challenge confirmed sign-in and password-confirmed account deletion.
- Earlier local/hosted synthetic tests verified CRUD, imports, RLS, session lifecycle, renewal scheduling/claim behavior and Brevo sandbox acceptance. Sandbox acceptance is not actual inbox delivery.
- The private database inventory matched all four migrations and all 13 structural checks. After the release/Turnstile tests, synthetic accounts and dependent rows were removed. The scheduled Worker recorded a fresh `disabled` heartbeat, as expected with email delivery turned off, and zero pending, sending, failed or uncertain reminders.
- Windows/Linux automated browser checks passed on the verified release. Real Android/iOS home-screen installation and keyboard checks are still needed.

## Current database checkpoint (30 December 2026)

- The tested budget migration was applied to **only** the existing empty staging project; the provider recorded `20261230174742_renewal_delivery_budget`. The rollback-only hosted budget SQL test passed (daily cap, cancellation/deferral, rollover, permissions and no refunded reservations). All five migration files now match the exact recorded staging history, including the previously missing outbox index.
- Fresh v2 recovery inventory: all 14 checks true, zero users, subscriptions, preferences, outbox and daily reservations; one scheduler heartbeat. The scheduler was `disabled`, expected with hosted email off. Security advisors returned only intentional informational no-policy findings on private RLS tables; performance advisors returned no findings. No user data or credentials were copied.
- The repository's canonical-production configuration interlock requires explicit activation, a dedicated matching ref distinct from staging, separate modern keys and a real-format Turnstile key; it is not a public-launch authorization. The isolated production Supabase database is provisioned and the empty production Worker/queues are reserved; no production application version, public routes or secrets have been configured.

The newer account-email confirmation interstitial is a **repository change awaiting hosted verification**. Previewing a one-time link no longer consumes it, and confirmation requires a matching email submitted on the canonical origin. The guarded staging release script now checks repeated non-consuming signup/recovery previews, mismatched recovery email rejection, synthetic password update and logout, alongside the existing privacy and real human Turnstile tests. It remains awaiting a hosted run; the previous staging result cannot verify code that has not yet been deployed.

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
| Operations | The synthetic PostgreSQL restore and concurrent budget claim CI passed; the budget migration and v2 recovery inventory also passed the hosted staging SQL checks. The latest Worker version and budget operator CLI still need a fresh hosted release verification. A provider-specific restore against an isolated Supabase environment, alert and DLQ checks, rate limits, spend controls and recovery procedures are still needed. A synthetic drill does not establish production RTO/RPO. |
| Final release | Fresh regression and hosted checks, verified mobile installation, rollback checkpoint and explicit review before the public route is enabled. |

Do not enable the public production route while any gate remains open. Nothing in this document authorizes spending money, sharing credentials or launching publicly.
