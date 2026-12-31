-- Apply to a new staging project, then verify RLS with independent accounts.
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  normalized_name text generated always as (lower(btrim(name))) stored,
  amount numeric(12,2) not null check (amount>0 and amount<=100000000),
  currency text not null check (currency in ('INR','USD','EUR','GBP','AUD','CAD','SGD','AED','JPY')),
  cycle text not null check (cycle in ('weekly','monthly','quarterly','yearly')),
  category text not null check (category in ('Software','Entertainment','Utilities','Health','Education','Other')),
  next_date date not null check (next_date between '1900-01-01' and '2199-12-31'),
  status text not null default 'active' check (status in ('active','paused','cancelled')),
  review boolean not null default false,
  notes text not null default '' check (length(notes)<=500),
  created_at timestamptz not null default now(),
  check (currency<>'JPY' or amount=trunc(amount)),
  unique(user_id,normalized_name,amount,currency,cycle,next_date)
);
create index subscription_renewal_idx on public.subscriptions(next_date) where status='active';
create index subscription_owner_idx on public.subscriptions(user_id);
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated;
grant select,insert,update,delete on public.subscriptions to authenticated;
create policy subscriptions_owner on public.subscriptions for all to authenticated
 using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);

create table public.preferences (
 user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 email_reminders boolean not null default false,
 lead_days integer not null default 3 check(lead_days in (1,3,7))
);
alter table public.preferences enable row level security;
revoke all on public.preferences from anon, authenticated;
grant select,insert,update,delete on public.preferences to authenticated;
create policy preferences_owner on public.preferences for all to authenticated
 using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);

-- Only privileged scheduled workers may touch the notification outbox.
create table public.reminder_outbox(
 id uuid primary key default gen_random_uuid(),
 subscription_id uuid not null references public.subscriptions(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 renewal_date date not null, lead_days int not null,
 state text not null default 'pending' check(state in('pending','sending','sent','uncertain','failed','cancelled')),
 provider_id text, attempts int not null default 0, created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(subscription_id,renewal_date,lead_days)
);
alter table public.reminder_outbox enable row level security;
revoke all on public.reminder_outbox from anon, authenticated;
grant select,insert,update,delete on public.reminder_outbox to service_role;

create function public.enqueue_renewals() returns table(id uuid) language plpgsql security definer set search_path='' as $$
begin
 insert into public.reminder_outbox(subscription_id,user_id,renewal_date,lead_days)
 select s.id,s.user_id,s.next_date,p.lead_days from public.subscriptions s
 join public.preferences p on p.user_id=s.user_id join auth.users u on u.id=s.user_id
 where s.status='active' and p.email_reminders and u.email_confirmed_at is not null and u.email is not null
 and s.next_date between (now() at time zone 'utc')::date and (now() at time zone 'utc')::date+p.lead_days
 on conflict do nothing;
 -- Never automatically resend ambiguous deliveries. Surface these in operations.
 update public.reminder_outbox o set state='uncertain',updated_at=now()
 where o.state='sending' and o.updated_at<now()-interval '20 minutes';
 return query select o.id from public.reminder_outbox o where o.state='pending' order by o.created_at limit 500;
end $$;
revoke all on function public.enqueue_renewals() from public,anon,authenticated;
grant execute on function public.enqueue_renewals() to service_role;

create function public.claim_renewal(p_id uuid) returns table(id uuid,email text,merchant text,amount numeric,currency text,renewal_date date) language plpgsql security definer set search_path='' as $$
begin
 -- Revalidate consent and subscription because queue messages may be delayed.
 update public.reminder_outbox o set state='cancelled',updated_at=now() where o.id=p_id and o.state='pending'
 and not exists(select 1 from public.subscriptions s join public.preferences p on p.user_id=s.user_id join auth.users u on u.id=s.user_id where s.id=o.subscription_id and s.user_id=o.user_id and s.status='active' and s.next_date=o.renewal_date and s.next_date>=(now() at time zone 'utc')::date and p.email_reminders and p.lead_days=o.lead_days and u.email_confirmed_at is not null);
 return query with claimed as (
 update public.reminder_outbox o set state='sending',attempts=o.attempts+1,updated_at=now()
 where o.id=p_id and o.state='pending' returning o.*
 ) select c.id,u.email::text,s.name,s.amount,s.currency,c.renewal_date from claimed c join public.subscriptions s on s.id=c.subscription_id join auth.users u on u.id=c.user_id;
end $$;
revoke all on function public.claim_renewal(uuid) from public,anon,authenticated;
grant execute on function public.claim_renewal(uuid) to service_role;
