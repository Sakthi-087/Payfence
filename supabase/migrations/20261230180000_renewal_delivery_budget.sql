-- Pilot cost control. Apply only while live renewal delivery has never started
-- and the outbox is empty, so no prior attempt can be omitted from the budget.
lock table public.reminder_outbox in access exclusive mode;
do $$ begin
 if exists(select 1 from public.reminder_outbox) then
  raise exception 'Delivery budget requires empty outbox and a reviewed pre-launch migration';
 end if;
end $$;
create table public.renewal_delivery_budget (
 singleton boolean primary key default true check(singleton),
 budget_day date not null,
 reserved integer not null check(reserved between 0 and 100)
);
insert into public.renewal_delivery_budget(singleton,budget_day,reserved)
 values(true,(clock_timestamp() at time zone 'utc')::date,0);
alter table public.renewal_delivery_budget enable row level security;
revoke all on public.renewal_delivery_budget from public,anon,authenticated,service_role;
grant select on public.renewal_delivery_budget to service_role;

-- A reservation and change to sending commit atomically. Locking the one
-- budget row serializes concurrent claims even across queue consumers. Never
-- refund failed/uncertain/deleted-account attempts: provider calls may occur.
create or replace function public.claim_renewal(p_id uuid)
returns table(id uuid,email text,merchant text,amount numeric,currency text,renewal_date date)
language plpgsql security definer set search_path='' as $$
declare today date; bucket date; used integer; affected integer;
begin
 select b.budget_day,b.reserved into strict bucket,used from public.renewal_delivery_budget b where b.singleton for update;
 today := (pg_catalog.clock_timestamp() at time zone 'utc')::date;
 -- Cancel obsolete messages even when the daily capacity is exhausted.
 update public.reminder_outbox o set state='cancelled',updated_at=now()
 where o.id=p_id and o.state='pending' and not exists(
  select 1 from public.subscriptions s join public.preferences p on p.user_id=s.user_id
  join auth.users u on u.id=s.user_id where s.id=o.subscription_id and s.user_id=o.user_id
  and s.status='active' and s.next_date=o.renewal_date and s.next_date>=today
  and p.email_reminders and p.lead_days=o.lead_days and u.email_confirmed_at is not null and u.email is not null);
 -- A clock moving backward must not grant a fresh budget.
 if bucket>today then return; end if;
 if bucket<today then
  update public.renewal_delivery_budget set budget_day=today,reserved=0 where singleton;
  used:=0;
 end if;
 if used>=100 then return; end if;
 return query with claimed as (
  update public.reminder_outbox o set state='sending',attempts=o.attempts+1,updated_at=now()
  where o.id=p_id and o.state='pending' and exists(
    select 1 from public.subscriptions s join public.preferences p on p.user_id=s.user_id
    join auth.users u on u.id=s.user_id where s.id=o.subscription_id and s.user_id=o.user_id
    and s.status='active' and s.next_date=o.renewal_date and s.next_date>=today
    and p.email_reminders and p.lead_days=o.lead_days and u.email_confirmed_at is not null and u.email is not null)
  returning o.*
 ) select c.id,u.email::text,s.name,s.amount,s.currency,c.renewal_date from claimed c
 join public.subscriptions s on s.id=c.subscription_id join auth.users u on u.id=c.user_id;
 get diagnostics affected = row_count;
 if affected=1 then update public.renewal_delivery_budget set reserved=reserved+1 where singleton; end if;
end $$;
revoke all on function public.claim_renewal(uuid) from public,anon,authenticated;
grant execute on function public.claim_renewal(uuid) to service_role;

-- Continue collecting eligible jobs and surfacing ambiguous sends; stop queue
-- publication when no capacity remains, instead of publishing the same backlog
-- every 15 minutes. The claim lock remains the authoritative ceiling.
create or replace function public.enqueue_renewals() returns table(id uuid)
language plpgsql security definer set search_path='' as $$
declare today date := (pg_catalog.clock_timestamp() at time zone 'utc')::date; capacity integer;
begin
 insert into public.reminder_outbox(subscription_id,user_id,renewal_date,lead_days)
 select s.id,s.user_id,s.next_date,p.lead_days from public.subscriptions s
 join public.preferences p on p.user_id=s.user_id join auth.users u on u.id=s.user_id
 where s.status='active' and p.email_reminders and u.email_confirmed_at is not null and u.email is not null
 and s.next_date between today and today+p.lead_days
 and not exists(select 1 from public.reminder_outbox o where o.subscription_id=s.id and o.renewal_date=s.next_date and o.lead_days=p.lead_days)
 order by s.next_date,s.id limit 500 on conflict do nothing;
 update public.reminder_outbox o set state='uncertain',updated_at=now()
 where o.state='sending' and o.updated_at<now()-interval '20 minutes';
 -- Remove obsolete pending jobs even if no capacity is available; never
 -- reset terminal states or claim/send a notification by scheduling alone.
 update public.reminder_outbox o set state='cancelled',updated_at=now()
 where o.state='pending' and not exists(
  select 1 from public.subscriptions s join public.preferences p on p.user_id=s.user_id
  join auth.users u on u.id=s.user_id where s.id=o.subscription_id and s.user_id=o.user_id
  and s.status='active' and s.next_date=o.renewal_date and s.next_date>=today
  and p.email_reminders and p.lead_days=o.lead_days and u.email_confirmed_at is not null and u.email is not null);
 select case when b.budget_day>today then 0 when b.budget_day=today then 100-b.reserved else 100 end
 into strict capacity from public.renewal_delivery_budget b where b.singleton;
 return query select o.id from public.reminder_outbox o where o.state='pending' order by o.renewal_date,o.created_at,o.id limit least(capacity,25);
end $$;
revoke all on function public.enqueue_renewals() from public,anon,authenticated;
grant execute on function public.enqueue_renewals() to service_role;

-- Existing private aggregate RPC, extended without exposing any identifiers.
drop function public.renewal_operations_snapshot();
create function public.renewal_operations_snapshot()
returns table(scheduler_state text,scheduler_age_seconds bigint,scheduler_published integer,
 pending bigint,overdue_pending bigint,sending bigint,stale_sending bigint,failed bigint,uncertain bigint,accepted_last_24h bigint,
 budget_limit integer,budget_reserved integer)
language sql stable security invoker set search_path='' as $$
 select h.state,case when h.scheduled_at is not null then greatest(0,floor(extract(epoch from(now()-h.scheduled_at))))::bigint end,
 h.published,c.pending,c.overdue_pending,c.sending,c.stale_sending,c.failed,c.uncertain,c.accepted_last_24h,100,
 case when b.budget_day>(now() at time zone 'utc')::date then 100 when b.budget_day=(now() at time zone 'utc')::date then b.reserved else 0 end
 from (
 select count(*) filter(where state='pending') pending,
 count(*) filter(where state='pending' and created_at<now()-interval '30 minutes') overdue_pending,
 count(*) filter(where state='sending') sending,
 count(*) filter(where state='sending' and updated_at<now()-interval '20 minutes') stale_sending,
 count(*) filter(where state='failed') failed,
 count(*) filter(where state='uncertain') uncertain,
 count(*) filter(where state='sent' and updated_at>=now()-interval '24 hours') accepted_last_24h
 from public.reminder_outbox) c
 left join public.renewal_scheduler_health h on h.singleton
 join public.renewal_delivery_budget b on b.singleton;
$$;
revoke all on function public.renewal_operations_snapshot() from public,anon,authenticated;
grant execute on function public.renewal_operations_snapshot() to service_role;
