# PayFence launch readiness

**30 December 2026 — private staging verified, public release locked.** This is an evidence log, not launch approval. See [production operations](production-operations.md), [legal review](legal-review.md), and [disaster recovery](disaster-recovery.md) for the outstanding procedures.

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
- The repository's canonical-production configuration interlock requires explicit activation, a dedicated matching ref distinct from staging, separate modern keys and a real-format Turnstile key; it is not a public-launch authorization. No production environment or routes have been provisioned.

The newer account-email confirmation interstitial is a **repository change awaiting hosted verification**. Previewing a one-time link no longer consumes it, and confirmation requires a matching email submitted on the canonical origin. The next guarded staging release must retest the live signup/recovery link flow; the previous staging result cannot verify code that has not yet been deployed.

## Production gates still open

| Gate | Evidence outstanding |
|---|---|
| Domain | Last known registry status was serverHold. No reactivation reply found in the 30 December mailbox check; current registry status could not be independently retrieved. Confirm reactivation and DNS control before changing nameservers. |
| Separate environment | Create an isolated, approved production project, queues, Worker and credentials; never reuse the inactive legacy PayFence database or the staging project. The connected Free organization already has both active slots occupied (PayFence staging and Carebank). See [production setup](production-setup.md); no project paused or paid plan started. Confirm plan/cost and slot first. Keep public URLs and previews disabled during preparation. |
| Email | Verify the canonical domain and sender authentication, use separate production credentials for Auth SMTP and renewal delivery, and test actual inbox signup/recovery and consent-gated renewal delivery. Keep delivery paused until verified. |
| Privacy and legal | Approve operator identity, support/privacy contact, effective date, retention and applicable launch-country requirements. Draft policies are not effective. |
| Operations | The synthetic PostgreSQL restore and concurrent budget claim CI passed; the budget migration and v2 recovery inventory also passed the hosted staging SQL checks. The latest Worker version and budget operator CLI still need a fresh hosted release verification. A provider-specific restore against an isolated Supabase environment, alert and DLQ checks, rate limits, spend controls and recovery procedures are still needed. A synthetic drill does not establish production RTO/RPO. |
| Final release | Fresh regression and hosted checks, verified mobile installation, rollback checkpoint and explicit review before the public route is enabled. |

Do not enable the public production route while any gate remains open. Nothing in this document authorizes spending money, sharing credentials or launching publicly.
