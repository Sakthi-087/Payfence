-- Private, bounded scheduler telemetry. No user records, payloads or provider IDs.
create table public.renewal_scheduler_health (
  singleton boolean primary key default true check (singleton),
  scheduled_at timestamptz not null,
  recorded_at timestamptz not null,
  state text not null check (state in ('success','disabled','paused','failed')),
  published integer,
  check ((state = 'success' and published is not null and published between 0 and 500)
      or (state <> 'success' and published is null))
);
alter table public.renewal_scheduler_health enable row level security;
revoke all on public.renewal_scheduler_health from public, anon, authenticated, service_role;
grant select, insert, update on public.renewal_scheduler_health to service_role;

-- Keep only the latest scheduled invocation, not an unbounded history.
-- Stale completions cannot disguise a newer failure. A successful retry of
-- the same scheduled invocation can supersede a failed attempt.
create function public.record_renewal_schedule(
  p_scheduled_at timestamptz, p_state text, p_published integer
) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare affected integer;
begin
  if p_scheduled_at is null or not pg_catalog.isfinite(p_scheduled_at)
      or p_scheduled_at > pg_catalog.clock_timestamp() + interval '1 minute' then
    raise exception 'Invalid scheduler timestamp' using errcode = '22023';
  end if;
  insert into public.renewal_scheduler_health(singleton,scheduled_at,recorded_at,state,published)
  values (true,p_scheduled_at,pg_catalog.clock_timestamp(),p_state,p_published)
  on conflict (singleton) do update set
    scheduled_at=excluded.scheduled_at, recorded_at=excluded.recorded_at,
    state=excluded.state, published=excluded.published
  where excluded.scheduled_at > renewal_scheduler_health.scheduled_at
     or (excluded.scheduled_at = renewal_scheduler_health.scheduled_at
         and renewal_scheduler_health.state='failed' and excluded.state='success');
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;
revoke all on function public.record_renewal_schedule(timestamptz,text,integer) from public,anon,authenticated;
grant execute on function public.record_renewal_schedule(timestamptz,text,integer) to service_role;

-- Aggregate-only, private read. Age is measured by the database clock against
-- the invocation time, not a delayed completion or operator's machine clock.
create function public.renewal_operations_snapshot()
returns table (
  scheduler_state text, scheduler_age_seconds bigint, scheduler_published integer,
  pending bigint, overdue_pending bigint, sending bigint, stale_sending bigint,
  failed bigint, uncertain bigint, accepted_last_24h bigint
)
language sql stable security invoker set search_path = ''
as $$
  select h.state, case when h.scheduled_at is not null then greatest(0, floor(extract(epoch from (now()-h.scheduled_at))))::bigint end,
    h.published, counts.pending, counts.overdue_pending, counts.sending, counts.stale_sending,
    counts.failed, counts.uncertain, counts.accepted_last_24h
  from (
    select
      count(*) filter (where state='pending') as pending,
      count(*) filter (where state='pending' and created_at<now()-interval '30 minutes') as overdue_pending,
      count(*) filter (where state='sending') as sending,
      count(*) filter (where state='sending' and updated_at<now()-interval '20 minutes') as stale_sending,
      count(*) filter (where state='failed') as failed,
      count(*) filter (where state='uncertain') as uncertain,
      count(*) filter (where state='sent' and updated_at>=now()-interval '24 hours') as accepted_last_24h
    from public.reminder_outbox
  ) counts left join public.renewal_scheduler_health h on h.singleton;
$$;
revoke all on function public.renewal_operations_snapshot() from public,anon,authenticated;
grant execute on function public.renewal_operations_snapshot() to service_role;
