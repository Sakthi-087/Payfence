-- Read-only recovery inventory. Run in the verified source or isolated restored
-- project's SQL editor while writes/delivery are frozen. Export ONLY the JSON
-- value from the inventory column to inventory.json on an encrypted local disk.
-- No identities, customer records, provider IDs or secrets are returned.
with
relations as (
  select c.oid,c.relname,c.relrowsecurity
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'
    and c.relname in ('subscriptions','preferences','reminder_outbox','renewal_scheduler_health','renewal_delivery_budget')
),
private_tables as (
  select oid from relations where relname in ('reminder_outbox','renewal_scheduler_health','renewal_delivery_budget')
),
private_rpcs as (
  select pg_catalog.to_regprocedure(signature)::oid as oid
  from (values ('public.enqueue_renewals()'),('public.claim_renewal(uuid)'),
    ('public.record_renewal_schedule(timestamp with time zone,text,integer)'),
    ('public.renewal_operations_snapshot()')) as f(signature)
),
checks as (
  select
    (select count(*)=5 and bool_and(relrowsecurity) from relations) as rls_enabled,
    (select count(*)=2 from pg_catalog.pg_policies where schemaname='public'
       and ((tablename='subscriptions' and policyname='subscriptions_owner')
         or (tablename='preferences' and policyname='preferences_owner'))
       and cmd='ALL' and roles=array['authenticated']::name[]
       and qual is not null and with_check is not null) as owner_policies_present,
    (select count(*)=3 and bool_and(not has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      and not has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      and not has_any_column_privilege('anon',oid,'SELECT,INSERT,UPDATE')
      and not has_any_column_privilege('authenticated',oid,'SELECT,INSERT,UPDATE')) from private_tables) as private_tables_restricted,
    (select count(*)=2 and bool_and(not has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      and not has_any_column_privilege('anon',oid,'SELECT,INSERT,UPDATE')) from relations where relname in ('subscriptions','preferences')) as anonymous_owner_tables_restricted,
    (select count(*)=4 and bool_and(oid is not null and
      not has_function_privilege('anon',oid,'EXECUTE') and not has_function_privilege('authenticated',oid,'EXECUTE')
      and has_function_privilege('service_role',oid,'EXECUTE')) from private_rpcs) as private_rpcs_restricted,
    (select count(*)=2 from pg_catalog.pg_constraint
       where conrelid='public.subscriptions'::regclass and convalidated
         and conname in ('subscriptions_quota_slot_range','subscriptions_owner_slot_key')) as quota_constraints_present,
    exists(select 1 from pg_catalog.pg_trigger where tgrelid='public.subscriptions'::regclass
       and tgname='assign_subscription_quota_slot' and tgenabled in ('O','A') and not tgisinternal) as quota_trigger_enabled,
    (select count(*)=4 and bool_and(not has_column_privilege('authenticated','public.subscriptions',a.attname,'INSERT,UPDATE'))
       from pg_catalog.pg_attribute a where a.attrelid='public.subscriptions'::regclass and a.attname in ('id','user_id','created_at','quota_slot')) as protected_columns,
    (select count(*)=4 from pg_catalog.pg_constraint where contype='f' and convalidated and confdeltype='c'
       and ((conrelid='public.subscriptions'::regclass and confrelid='auth.users'::regclass)
         or (conrelid='public.preferences'::regclass and confrelid='auth.users'::regclass)
         or (conrelid='public.reminder_outbox'::regclass and confrelid in ('auth.users'::regclass,'public.subscriptions'::regclass)))) as cascade_constraints_present,
    not exists(select 1 from public.subscriptions group by user_id having count(*)>1000) as quota_data_valid,
    not exists(select 1 from public.subscriptions s left join auth.users u on u.id=s.user_id where u.id is null) as subscription_owners_valid,
    not exists(select 1 from public.preferences p left join auth.users u on u.id=p.user_id where u.id is null) as preference_owners_valid,
    not exists(select 1 from public.reminder_outbox o left join public.subscriptions s on s.id=o.subscription_id
      left join auth.users u on u.id=o.user_id where s.id is null or u.id is null or s.user_id<>o.user_id) as outbox_owners_valid,
    (select count(*)=1 and bool_and(singleton and reserved between 0 and 100 and budget_day>=date '1970-01-01') from public.renewal_delivery_budget)
      and exists(select 1 from pg_catalog.pg_constraint where conrelid='public.renewal_delivery_budget'::regclass and conname='renewal_delivery_budget_reserved_check' and convalidated)
      and not has_table_privilege('service_role','public.renewal_delivery_budget','INSERT,UPDATE,DELETE,TRUNCATE')
      and not has_any_column_privilege('service_role','public.renewal_delivery_budget','INSERT,UPDATE') as budget_valid
)
select jsonb_build_object(
  'format','payfence-recovery-inventory-v2',
  'captured_at',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'checks',to_jsonb(checks),
  'migrations',coalesce((select jsonb_agg(version order by version) from supabase_migrations.schema_migrations),'[]'::jsonb),
  'counts',jsonb_build_object(
    'auth_users',(select count(*) from auth.users),
    'auth_identities',(select count(*) from auth.identities),
    'subscriptions',(select count(*) from public.subscriptions),
    'preferences',(select count(*) from public.preferences),
    'outbox',(select count(*) from public.reminder_outbox),
    'heartbeat_rows',(select count(*) from public.renewal_scheduler_health),
    'pending',(select count(*) from public.reminder_outbox where state='pending'),
    'sending',(select count(*) from public.reminder_outbox where state='sending'),
    'sent',(select count(*) from public.reminder_outbox where state='sent'),
    'failed',(select count(*) from public.reminder_outbox where state='failed'),
    'uncertain',(select count(*) from public.reminder_outbox where state='uncertain'),
    'cancelled',(select count(*) from public.reminder_outbox where state='cancelled'),
    'email_opt_ins',(select count(*) from public.preferences where email_reminders),
    'budget_day_epoch',(select budget_day-date '1970-01-01' from public.renewal_delivery_budget where singleton),
    'budget_reserved',(select reserved from public.renewal_delivery_budget where singleton)
  )
) as inventory from checks;
