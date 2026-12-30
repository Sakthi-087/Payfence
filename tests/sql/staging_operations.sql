-- Run ONLY on an empty, isolated staging project before the first hosted
-- heartbeat is recorded. All fixtures roll back; no queue or email calls.
do $test$
declare
  a uuid := gen_random_uuid(); item uuid; snap record;
  t timestamptz := now()-interval '60 minutes';
begin
  begin
    if exists(select 1 from auth.users) or exists(select 1 from public.subscriptions)
      or exists(select 1 from public.preferences) or exists(select 1 from public.reminder_outbox)
      or exists(select 1 from public.renewal_scheduler_health) then
      raise exception 'Staging is not empty or heartbeat already exists; abort';
    end if;
    insert into auth.users(id,email,aud,role,created_at,updated_at)
      values (a,'payfence-ops-'||a||'@example.com','authenticated','authenticated',now(),now());
    insert into public.subscriptions(user_id,name,amount,currency,cycle,category,next_date)
      values(a,'Synthetic operational fixture',1,'INR','monthly','Other','2099-01-15') returning id into item;

    set local role service_role;
    select * into snap from public.renewal_operations_snapshot();
    if snap.scheduler_state is not null or snap.scheduler_age_seconds is not null
       or snap.scheduler_published is not null or snap.pending<>0 then
      raise exception 'Missing heartbeat not distinguishable';
    end if;
    if not public.record_renewal_schedule(t,'failed',null) then raise exception 'First heartbeat rejected'; end if;
    select * into snap from public.renewal_operations_snapshot();
    if snap.scheduler_state<>'failed' or snap.scheduler_age_seconds<3600 then
      raise exception 'Failure or stale heartbeat not surfaced';
    end if;
    if public.record_renewal_schedule(t-interval '15 minutes','success',0) then
      raise exception 'Older successful invocation replaced newer failure';
    end if;
    if not public.record_renewal_schedule(t,'success',12) then raise exception 'Successful retry not recorded'; end if;
    if public.record_renewal_schedule(t,'failed',null) then raise exception 'Failed duplicate replaced success'; end if;
    select * into snap from public.renewal_operations_snapshot();
    if snap.scheduler_state<>'success' or snap.scheduler_published<>12 then raise exception 'Success count missing'; end if;
    if not public.record_renewal_schedule(now(),'paused',null) then raise exception 'Pause state missing'; end if;
    begin
      perform public.record_renewal_schedule(now()+interval '5 minutes','success',1);
      raise exception 'Future timestamp accepted';
    exception when invalid_parameter_value then null;
    end;
    begin
      perform public.record_renewal_schedule(now()+interval '10 seconds','success',null);
      raise exception 'Invalid count accepted';
    exception when check_violation then null;
    end;
    begin
      perform public.record_renewal_schedule(now()+interval '10 seconds','disabled',1);
      raise exception 'Disabled invocation accepted published count';
    exception when check_violation then null;
    end;
    insert into public.reminder_outbox(subscription_id,user_id,renewal_date,lead_days,state,created_at,updated_at)
    values
      (item,a,'2099-01-01',3,'pending',now()-interval '31 minutes',now()),
      (item,a,'2099-01-02',3,'pending',now(),now()),
      (item,a,'2099-01-03',3,'sending',now(),now()-interval '21 minutes'),
      (item,a,'2099-01-04',3,'sending',now(),now()),
      (item,a,'2099-01-05',3,'failed',now(),now()),
      (item,a,'2099-01-06',3,'uncertain',now(),now()),
      (item,a,'2099-01-07',3,'sent',now(),now()),
      (item,a,'2099-01-08',3,'sent',now()-interval '25 hours',now()-interval '25 hours'),
      (item,a,'2099-01-09',3,'cancelled',now(),now());
    select * into snap from public.renewal_operations_snapshot();
    if snap.scheduler_state<>'paused' or snap.scheduler_published is not null or snap.scheduler_age_seconds>60
      or snap.pending<>2 or snap.overdue_pending<>1 or snap.sending<>2 or snap.stale_sending<>1
      or snap.failed<>1 or snap.uncertain<>1 or snap.accepted_last_24h<>1 then
      raise exception 'Incorrect aggregate snapshot';
    end if;
    reset role;
    set local role authenticated;
    begin
      perform public.renewal_operations_snapshot();
      raise exception 'Authenticated role can read operations snapshot';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.record_renewal_schedule(now(),'success',0);
      raise exception 'Authenticated role can counterfeit heartbeat';
    exception when insufficient_privilege then null;
    end;
    begin
      perform count(*) from public.renewal_scheduler_health;
      raise exception 'Authenticated role can read telemetry table';
    exception when insufficient_privilege then null;
    end;
    reset role;
    set local role anon;
    begin
      perform public.renewal_operations_snapshot();
      raise exception 'Anonymous role can read operations snapshot';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.record_renewal_schedule(now(),'success',0);
      raise exception 'Anonymous role can counterfeit heartbeat';
    exception when insufficient_privilege then null;
    end;
    begin
      perform count(*) from public.renewal_scheduler_health;
      raise exception 'Anonymous role can read telemetry table';
    exception when insufficient_privilege then null;
    end;
    reset role;
    raise exception using errcode='PF778',message='Rollback successful operational fixtures';
  exception when sqlstate 'PF778' then null;
  end;
end $test$;
select 'PASS: missing/stale/paused and failed heartbeat, monotonic update, count validation, backlog aggregates, privileged-only access; rolled back' as result;
