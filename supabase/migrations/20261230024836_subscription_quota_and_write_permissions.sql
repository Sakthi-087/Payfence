-- Enforce the existing account limit in PostgreSQL, including direct API writes.
-- No data is discarded: refuse a legacy account above the limit before backfill.
lock table public.subscriptions in access exclusive mode;
do $$
begin
  if exists (
    select 1 from public.subscriptions group by user_id having count(*) > 1000
  ) then
    raise exception 'Existing account exceeds subscription quota; review before migration';
  end if;
end $$;

alter table public.subscriptions add column quota_slot smallint;
with slots as (
  select id, row_number() over (partition by user_id order by created_at, id) as slot
  from public.subscriptions
)
update public.subscriptions s set quota_slot = slots.slot::smallint
from slots where s.id = slots.id;

-- These constraints, not the trigger alone, make the limit invariant under
-- all transaction isolation levels and even privileged concurrent writes.
alter table public.subscriptions
  alter column quota_slot set not null,
  add constraint subscriptions_quota_slot_range check (quota_slot between 1 and 1000),
  add constraint subscriptions_owner_slot_key unique (user_id, quota_slot);

create function public.assign_subscription_quota_slot()
returns trigger
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  -- The BEFORE trigger executes before RLS checks the new row.
  if current_user = 'authenticated' and
     (auth.uid() is null or new.user_id is distinct from auth.uid()) then
    raise insufficient_privilege using message = 'Invalid subscription owner';
  end if;

  -- Serialize allocations per account; collisions merely serialize unrelated
  -- users. The unique constraint remains the hard safety net.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.user_id::text, 120846::bigint)
  );

  -- Keep ON CONFLICT DO NOTHING imports idempotent even when already at quota.
  select s.quota_slot into new.quota_slot from public.subscriptions s
  where s.user_id = new.user_id
    and s.normalized_name = pg_catalog.lower(pg_catalog.btrim(new.name))
    and s.amount = new.amount and s.currency = new.currency
    and s.cycle = new.cycle and s.next_date = new.next_date;
  if found then
    return new;
  end if;

  select g.slot into new.quota_slot
  from pg_catalog.generate_series(1, 1000) as g(slot)
  where not exists (
    select 1 from public.subscriptions s
    where s.user_id = new.user_id and s.quota_slot = g.slot
  )
  order by g.slot limit 1;
  if not found then
    raise exception using errcode = 'PF429', message = 'Subscription limit reached.';
  end if;
  return new;
end;
$$;
revoke all on function public.assign_subscription_quota_slot() from public, anon, authenticated, service_role;
create trigger assign_subscription_quota_slot
before insert on public.subscriptions
for each row execute function public.assign_subscription_quota_slot();

-- Only business fields can be supplied or changed by authenticated clients.
-- Ownership, identifiers, timestamps and slot allocation stay database-managed.
revoke insert, update on public.subscriptions from authenticated;
grant insert (name, amount, currency, cycle, category, next_date, status, review, notes),
      update (name, amount, currency, cycle, category, next_date, status, review, notes)
on public.subscriptions to authenticated;
