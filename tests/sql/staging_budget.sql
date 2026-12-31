-- Only disposable empty staging or the isolated CI cluster. All effects roll back.
begin;
do $$
declare a uuid:=gen_random_uuid(); s1 uuid:=gen_random_uuid(); s2 uuid:=gen_random_uuid(); s3 uuid:=gen_random_uuid();
 j1 uuid:=gen_random_uuid(); j2 uuid:=gen_random_uuid(); j3 uuid:=gen_random_uuid(); d date:=(clock_timestamp() at time zone 'utc')::date;
 snap record;
begin
 if exists(select 1 from auth.users) or exists(select 1 from public.subscriptions) or exists(select 1 from public.preferences)
  or exists(select 1 from public.reminder_outbox) then raise exception 'Budget test requires empty fixture database'; end if;
 update public.renewal_delivery_budget set budget_day=d,reserved=99 where singleton;
 insert into auth.users(id,email,email_confirmed_at,aud,role,created_at,updated_at) values(a,'payfence-budget-'||a||'@example.com',now(),'authenticated','authenticated',now(),now());
 insert into public.preferences(user_id,email_reminders,lead_days) values(a,true,3);
 insert into public.subscriptions(id,user_id,name,amount,currency,cycle,category,next_date,status) values
  (s1,a,'Budget fixture A',1,'INR','monthly','Other',d,'active'),
  (s2,a,'Budget fixture B',1,'INR','monthly','Other',d,'active'),
  (s3,a,'Budget fixture paused',1,'INR','monthly','Other',d,'paused');
 insert into public.reminder_outbox(id,subscription_id,user_id,renewal_date,lead_days) values(j1,s1,a,d,3),(j2,s2,a,d,3),(j3,s3,a,d,3);
 set local role service_role;
 if (select count(*) from public.claim_renewal(j1))<>1 then raise exception 'Final capacity not claimed'; end if;
 if exists(select 1 from public.claim_renewal(j1)) or exists(select 1 from public.claim_renewal(j2)) then raise exception 'Duplicate or over-cap claim succeeded'; end if;
 if exists(select 1 from public.claim_renewal(j3)) then raise exception 'Paused fixture was claimed'; end if;
 if not exists(select 1 from public.reminder_outbox where id=j2 and state='pending' and attempts=0) or not exists(select 1 from public.reminder_outbox where id=j3 and state='cancelled') then raise exception 'Deferred/cancelled states incorrect'; end if;
 if exists(select 1 from public.enqueue_renewals()) then raise exception 'Exhausted budget published messages'; end if;
 select * into snap from public.renewal_operations_snapshot();
 if snap.budget_limit<>100 or snap.budget_reserved<>100 then raise exception 'Budget exhaustion not reported'; end if;
 begin
  update public.renewal_delivery_budget set reserved=0;
  raise exception 'Service role bypassed budget';
 exception when insufficient_privilege then null; end;
 reset role;
 set local role authenticated;
 begin
  perform reserved from public.renewal_delivery_budget;
  raise exception 'Authenticated budget read allowed';
 exception when insufficient_privilege then null; end;
 reset role;
 set local role anon;
 begin
  perform reserved from public.renewal_delivery_budget;
  raise exception 'Anonymous budget read allowed';
 exception when insufficient_privilege then null; end;
 reset role;
 update public.renewal_delivery_budget set budget_day=d+1,reserved=0;
 set local role service_role;
 if exists(select 1 from public.claim_renewal(j2)) then raise exception 'Future bucket granted new capacity'; end if;
 reset role;
 update public.renewal_delivery_budget set budget_day=d-1,reserved=100;
 set local role service_role;
 if (select count(*) from public.claim_renewal(j2))<>1 then raise exception 'New day capacity unavailable'; end if;
 select * into snap from public.renewal_operations_snapshot();
 if snap.budget_reserved<>1 then raise exception 'New day count incorrect'; end if;
 reset role;
 insert into public.subscriptions(user_id,name,amount,currency,cycle,category,next_date)
 select a,'Budget publication fixture '||i,1,'INR','monthly','Other',d from generate_series(1,30) i;
 set local role service_role;
 if (select count(*) from public.enqueue_renewals())<>25 then raise exception 'Queue publication ceiling not enforced'; end if;
 if (select count(*) from public.reminder_outbox where state='pending')<>30 then raise exception 'Pending jobs not retained'; end if;
 if (select reserved from public.renewal_delivery_budget where singleton)<>1 then raise exception 'Scheduling consumed delivery capacity'; end if;
 reset role;
 delete from auth.users where id=a;
 if (select reserved from public.renewal_delivery_budget where singleton)<>1 then raise exception 'Deletion refunded a reservation'; end if;
end $$;
rollback;
select 'PASS: daily cap, duplicate denial, deferral, cancellation, rollover, clock rollback, restricted access and non-refundable reservations' as result;
