-- Run ONLY against a dedicated, empty staging project as the SQL editor database role.
-- Synthetic auth rows lack login credentials; successful test fixtures roll back.
do $test$
declare
 a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); item uuid; job uuid; job2 uuid;
 n int; d date := (now() at time zone 'utc')::date+2;
begin
 -- All synthetic fixtures are rolled back by the inner subtransaction.
 begin
  if exists(select 1 from auth.users) or exists(select 1 from public.subscriptions) or exists(select 1 from public.preferences) or exists(select 1 from public.reminder_outbox) then
    raise exception 'Staging is not empty; test aborted';
  end if;
  insert into auth.users(id,email,email_confirmed_at,aud,role,created_at,updated_at)
    values (a,'payfence-sql-a-'||a::text||'@example.com',now(),'authenticated','authenticated',now(),now()),
           (b,'payfence-sql-b-'||b::text||'@example.com',now(),'authenticated','authenticated',now(),now());
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
  insert into public.subscriptions(name,amount,currency,cycle,category,next_date) values ('SQL fixture A',199,'INR','monthly','Software',d) returning id into item;
  insert into public.preferences(email_reminders,lead_days) values(true,3);
  select count(*) into n from public.subscriptions where id=item;
  if n<>1 then raise exception 'A cannot read own row'; end if;
  update public.subscriptions set amount=299 where id=item;
  get diagnostics n = row_count;
  if n<>1 then raise exception 'A cannot edit own row'; end if;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',b,'role','authenticated')::text,true);
  select count(*) into n from public.subscriptions where id=item;
  if n<>0 then raise exception 'B can read A row'; end if;
  update public.subscriptions set amount=1 where id=item;
  get diagnostics n = row_count;
  if n<>0 then raise exception 'B can modify A row'; end if;
  delete from public.subscriptions where id=item;
  get diagnostics n = row_count;
  if n<>0 then raise exception 'B can delete A row'; end if;
  select count(*) into n from public.preferences;
  if n<>0 then raise exception 'B can read A preferences'; end if;
  begin
   insert into public.subscriptions(user_id,name,amount,currency,cycle,category,next_date) values(a,'Wrong owner',99,'INR','monthly','Software',d);
   raise exception 'B can write as A';
  exception when insufficient_privilege then null;
  end;
  begin
   perform count(*) from public.reminder_outbox;
   raise exception 'B can read outbox';
  exception when insufficient_privilege then null;
  end;
  begin
   perform public.enqueue_renewals();
   raise exception 'B can enqueue';
  exception when insufficient_privilege then null;
  end;
  begin
   perform public.claim_renewal(gen_random_uuid());
   raise exception 'B can claim reminder';
  exception when insufficient_privilege then null;
  end;
  reset role;
  set local role anon;
  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('request.jwt.claims','{"role":"anon"}',true);
  begin
   perform count(*) from public.subscriptions;
   raise exception 'Anonymous role can read subscriptions';
  exception when insufficient_privilege then null;
  end;
  reset role;
  set local role service_role;
  select count(*) into n from public.enqueue_renewals();
  if n<>1 then raise exception 'Expected one scheduled renewal, got %',n; end if;
  select id into job from public.reminder_outbox where subscription_id=item;
  if job is null then raise exception 'Missing renewal job'; end if;
  select count(*) into n from public.enqueue_renewals();
  if n<>1 then raise exception 'Enqueue not idempotent'; end if;
  select count(*) into n from public.claim_renewal(job);
  if n<>1 then raise exception 'Eligible claim should return one row'; end if;
  select count(*) into n from public.claim_renewal(job);
  if n<>0 then raise exception 'Duplicate claim allowed'; end if;
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
  insert into public.subscriptions(name,amount,currency,cycle,category,next_date) values ('SQL fixture A2',399,'INR','monthly','Software',d);
  reset role;
  set local role service_role;
  select count(*) into n from public.enqueue_renewals();
  if n<>1 then raise exception 'Second pending job expected'; end if;
  select id into job2 from public.reminder_outbox where state='pending';
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
  update public.preferences set email_reminders=false;
  reset role;
  set local role service_role;
  select count(*) into n from public.claim_renewal(job2);
  if n<>0 then raise exception 'Opt-out ignored'; end if;
  if not exists(select 1 from public.reminder_outbox where id=job2 and state='cancelled') then raise exception 'Opt-out job was not cancelled'; end if;
  reset role;
  raise exception using errcode='PF001',message='Rollback successful test fixtures';
 exception when sqlstate 'PF001' then
  null;
 end;
end $test$;
select 'PASS: ownership, cross-account read/update/delete/insert, anonymous denial, outbox denial, RPC privileges, idempotent enqueue and claim, opt-out cancellation; all fixture changes rolled back' as result;
