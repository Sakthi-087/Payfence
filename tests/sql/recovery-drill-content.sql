-- Exact row comparison for the synthetic drill. Never output real records.
select jsonb_build_object(
 'users',(select jsonb_agg(to_jsonb(t) order by id) from auth.users t),
 'identities',(select jsonb_agg(to_jsonb(t) order by id) from auth.identities t),
 'subscriptions',(select jsonb_agg(to_jsonb(t) order by id) from public.subscriptions t),
 'preferences',(select jsonb_agg(to_jsonb(t) order by user_id) from public.preferences t),
 'outbox',(select jsonb_agg(to_jsonb(t) order by id) from public.reminder_outbox t),
 'heartbeat',(select jsonb_agg(to_jsonb(t) order by singleton) from public.renewal_scheduler_health t),
 'budget',(select jsonb_agg(to_jsonb(t) order by singleton) from public.renewal_delivery_budget t),
 'migrations',(select jsonb_agg(version order by version) from supabase_migrations.schema_migrations)
);
