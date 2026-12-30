# PayFence pilot cost and alert controls

Status: budget migration verified on the existing empty staging database; repository operator alert checks and production controls are not evidence of active external alerting or paid subscriptions. Keep staging protected and all hosted real email disabled. The launch remains locked.

## Application guardrails

- Migration `20261230174742_renewal_delivery_budget` adds an account-independent immutable-to-app budget counter. Install only on the intended isolated project while the outbox is empty and live delivery has never started. Review and apply it through Supabase migrations; never clear an existing outbox to pass this precondition. Do not enable live email until the migration and real staging smoke/interoperability checks pass.
- Maximum **100 renewal claim reservations per UTC day** per database. A locked singleton row is updated in the same transaction as the claim. Failed, uncertain and account-deleted attempts are never refunded. A reservation may not become an actual provider call if the Worker stops; reservations around midnight or provider-side retries are not precisely the provider's delivered-email counter. This is a conservative initial pilot limit, not a promise to cover every reminder at high demand. It does not constrain Auth SMTP, manual/campaign email, other apps, or provider-side delivery retries. Verify the actual Brevo account quota and reset schedule.
- At capacity, valid pending work stays pending and Cron stops republishing it. Obsolete/opted-out pending rows are cancelled; work is not resent if terminal. New daily capacity allows currently eligible reminders to proceed. A delayed reminder that is no longer eligible is cancelled rather than sent late. Review backlog and user-facing availability before opening a pilot exceeding capacity. No automatic paid-plan upgrades or cap changes.
- At most 25 messages published per scheduler invocation, with at most 500 new eligible outbox rows inserted per invocation. Under ordinary 15-minute scheduling that's at most 2,400 publications/day before additional/repeated invocations. Under a simple success-only case with one queue write, read and delete, that's up to 7,200 operations/day. This is **not** a hard account-level Queue cap: retries, DLQ, duplicate scheduled invocations, other queues and provider billing semantics may increase usage. The DB claim budget controls reservations, not CPU, requests or billing. See the emergency delivery pause in [production operations](production-operations.md).
- `renewal_operations_snapshot()` exposes only aggregate `budget_limit` and `budget_reserved` along with existing counts. `npm run ops:staging` checks the new metrics when present: 80–99 reservations = warning, 100 = exhaustion. The command continues supporting the old staging schema and explicitly notes missing budget metrics. It is an operator check, not an independent scheduled notification. Recovery inventory v2 preserves the budget bucket and reservations. A restored old snapshot must not reset current-day usage; reconcile independently before resuming.

## Configure before public launch (operator review required)

| Provider | Initial protection | Evidence required |
|---|---|---|
| Cloudflare | Keep current plan. Monitor Worker requests/CPU/errors and the account-wide queue operation budget; check both production queues and dead-letter queue. Review native usage/billing notifications and set appropriate CPU and edge rate limits only on supported plan. | Screenshot/record the actual plan, included usage, thresholds, recipients, tested notification and measured synthetic workload. No automatic upgrade. |
| Supabase | Separate production project; no public reuse of staging. Review compute, database size, MAU, egress, backup and organization-wide quotas. If paid Pro is approved, keep Spend Cap enabled and check excluded charges. | Review upcoming invoice, compute/project charges and backup plan. Never assume Spend Cap is a universal spending ceiling. |
| Brevo | Use verified dedicated sender and separately scoped Auth/reminder credentials; monitor combined daily sends and delivery/retry events. Keep renewal cap at 100 until capacity review. | Confirm provider quota, sender, separate credentials, actual delivery, notification thresholds and retry queue. No automatic upgrade. |

## Alert rules and response

| Signal | Initial threshold | Response |
|---|---|---|
| Edge uptime | Three failed 5-minute checks | Investigate DNS/TLS/Worker; no automatic DNS switch. |
| Private scheduler | Missing heartbeat or older than 45 minutes, failed/unexpected state | Check provider availability and Cron settings; pause renewal delivery if necessary. |
| Durable outbox | Pending >30 min or sending >20 min; any new failed/uncertain outcome | Inspect aggregate status and provider evidence; never automatically replay uncertain messages. |
| Renewal budget | 80 reserved; 100 reserved | Review expected demand, Auth email headroom and provider quota; defer safely at cap. |
| Queue/DLQ | Nonempty DLQ, sustained retries, rising backlog or >=80% of current account quota | Investigate consumer and billing metrics; do not blindly replay or purge. |
| Provider billing | >=80% of approved free/included usage or projected budget | Review billing dashboard and pause nonessential usage before making any paid-plan decision. |

Use native platform notifications where the actual plan supports them. An independent private scheduler and tested notification destination are still necessary for reliable missed-heartbeat alerts; a Cron Worker cannot report that it never ran. Do not put Supabase service-role keys or Access bypass credentials in a public monitoring service. Keep alerts aggregate-only: no raw request logs, account identifiers, tokens, provider bodies or merchant data. Alert threshold/session design is set in the repository; external alert wiring is not active yet.

Official plan/limits documentation (reconfirm at provisioning):
- [Brevo Free plan email limits](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan) — currently 300 daily sends; transactional overflow may be queued by the provider.
- [Cloudflare Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/) — currently 10,000 included daily operations on Free across the account; retries incur operations.
- [Supabase cost control](https://supabase.com/docs/guides/platform/cost-control) — Pro Spend Cap covers some usage categories, not compute and other explicitly purchased items.

Staging budget schema is updated; hosted Worker, domain, plan and credentials are unchanged. Paid services and public routes require separate approval.
