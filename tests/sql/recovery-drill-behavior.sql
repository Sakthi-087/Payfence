-- This transaction tests restored behavior, not just matching row counts.
-- Its effects roll back. The cluster has no provider or external email access.
begin;
do $$
declare a constant uuid := '00000000-0000-4000-8000-000000000001';
 b constant uuid := '00000000-0000-4000-8000-000000000002';
 item constant uuid := '00000000-0000-4000-8000-000000000021';
 sent constant uuid := '00000000-0000-4000-8000-000000000031';
 uncertain constant uuid := '00000000-0000-4000-8000-000000000032';
 pending constant uuid := '00000000-0000-4000-8000-000000000033';
 n integer;
begin
 set local role authenticated;
 perform set_config('request.jwt.claim.sub',a::text,true);
 if (select count(*) from public.subscriptions)<>1 or not exists(select 1 from public.subscriptions where id=item) then raise exception 'Restored owner data missing or leaked'; end if;
 if (select count(*) from public.preferences)<>1 or not exists(select 1 from public.preferences where user_id=a and email_reminders) then raise exception 'Restored preferences not isolated'; end if;
 insert into public.subscriptions(name,amount,currency,cycle,category,next_date)
 values('After restore',1,'INR','monthly','Other','2099-01-01');
 if not exists(select 1 from public.subscriptions where name='After restore' and quota_slot=2) then raise exception 'Restored quota allocation failed'; end if;
 insert into public.subscriptions(name,amount,currency,cycle,category,next_date)
 values('After restore',1,'INR','monthly','Other','2099-01-01')
 on conflict (user_id,normalized_name,amount,currency,cycle,next_date) do nothing;
 get diagnostics n=row_count;
 if n<>0 then raise exception 'Restored duplicate import failed'; end if;
 perform set_config('request.jwt.claim.sub',b::text,true);
 if (select count(*) from public.subscriptions)<>1 or exists(select 1 from public.subscriptions where id=item) then raise exception 'Restored RLS read failed'; end if;
 update public.subscriptions set name='Must not change' where id=item;
 get diagnostics n=row_count; if n<>0 then raise exception 'Restored RLS update failed'; end if;
 delete from public.subscriptions where id=item;
 get diagnostics n=row_count; if n<>0 then raise exception 'Restored RLS delete failed'; end if;
 begin
  perform public.claim_renewal(sent);
  raise exception 'Restored private RPC accessible';
 exception when insufficient_privilege then null; end;
 reset role;
 set local role service_role;
 if exists(select 1 from public.claim_renewal(sent)) or exists(select 1 from public.claim_renewal(uncertain)) then raise exception 'Restored terminal renewal was reclaimed'; end if;
 if exists(select 1 from public.claim_renewal(pending)) then raise exception 'Restored opt-out was ignored'; end if;
 if not exists(select 1 from public.reminder_outbox where id=pending and state='cancelled') then raise exception 'Restored queued reminder not cancelled'; end if;
 if (select reserved from public.renewal_delivery_budget where singleton)<>1 then raise exception 'Restored terminal or opted-out claim consumed capacity'; end if;
 reset role;
 delete from auth.users where id=a;
 if exists(select 1 from public.subscriptions where user_id=a) or exists(select 1 from public.preferences where user_id=a) or exists(select 1 from public.reminder_outbox where user_id=a) or exists(select 1 from auth.identities where user_id=a) then raise exception 'Restored account cascade failed'; end if;
 if (select reserved from public.renewal_delivery_budget where singleton)<>1 then raise exception 'Restored account deletion refunded capacity'; end if;
 if not exists(select 1 from public.subscriptions where user_id=b) then raise exception 'Cascade affected other account'; end if;
end $$;
rollback;
