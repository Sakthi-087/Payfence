// Fictional test metadata only. Never point the drill at a real export.
export const fixtureRef='abcdefghijklmnopqrst';
export const fixtureCommit='a'.repeat(40);
export const fixtureFingerprint='B'.repeat(64);
export function fixtureInventory(){
 return {
  format:'payfence-recovery-inventory-v2',captured_at:new Date().toISOString(),
  checks:Object.fromEntries('rls_enabled owner_policies_present private_tables_restricted anonymous_owner_tables_restricted private_rpcs_restricted quota_constraints_present quota_trigger_enabled protected_columns cascade_constraints_present quota_data_valid subscription_owners_valid preference_owners_valid outbox_owners_valid budget_valid'.split(' ').map(k=>[k,true])),
  migrations:['20261229074034','20261229074316','20261230024836','20261230030025','20261230174742'],
  counts:{auth_users:2,auth_identities:2,subscriptions:3,preferences:2,outbox:2,heartbeat_rows:1,pending:1,sending:0,sent:1,failed:0,uncertain:0,cancelled:0,email_opt_ins:1,budget_day_epoch:20817,budget_reserved:1}
 };
}
