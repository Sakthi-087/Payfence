-- Run ONLY against a dedicated, empty staging project as the SQL editor role.
-- No email or login credentials; fixtures roll back even after success.
do $test$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  n int; d date := '2099-01-15'; item uuid;
begin
  begin
    if exists(select 1 from auth.users) or exists(select 1 from public.subscriptions)
      or exists(select 1 from public.preferences) or exists(select 1 from public.reminder_outbox) then
      raise exception 'Staging is not empty; test aborted';
    end if;
    insert into auth.users(id,email,email_confirmed_at,aud,role,created_at,updated_at)
      values (a,'payfence-quota-'||a||'@example.com',now(),'authenticated','authenticated',now(),now()),
             (b,'payfence-quota-'||b||'@example.com',now(),'authenticated','authenticated',now(),now());
    set local role authenticated;
    perform set_config('request.jwt.claim.sub',a::text,true);
    perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);

    insert into public.subscriptions(name,amount,currency,cycle,category,next_date)
      select 'Quota fixture '||i,1,'INR','monthly','Other',d from generate_series(1,999) i;
    -- A failing multi-row insert must not partially fill the last free slot.
    begin
      insert into public.subscriptions(name,amount,currency,cycle,category,next_date)
        values ('Overflow A',1,'INR','monthly','Other',d),('Overflow B',1,'INR','monthly','Other',d);
      raise exception 'Over-quota bulk insert succeeded';
    exception when sqlstate 'PF429' then null;
    end;
    if (select count(*) from public.subscriptions)<>999 then raise exception 'Bulk write was not atomic'; end if;
    insert into public.subscriptions(name,amount,currency,cycle,category,next_date)
      values ('Final slot',1,'INR','monthly','Other',d) returning id into item;
    if (select count(distinct quota_slot) from public.subscriptions)<>1000 then raise exception 'Incorrect slot assignment'; end if;
    begin
      insert into public.subscriptions(name,amount,currency,cycle,category,next_date)
        values ('Over quota',1,'INR','monthly','Other',d);
      raise exception 'Over-quota direct insert succeeded';
    exception when sqlstate 'PF429' then null;
    end;
    insert into public.subscriptions(name,amount,currency,cycle,category,next_date)
      values ('  QUOTA fixture 1  ',1,'INR','monthly','Other',d)
      on conflict (user_id,normalized_name,amount,currency,cycle,next_date) do nothing;
    get diagnostics n = row_count;
    if n<>0 then raise exception 'Duplicate import inserted at quota'; end if;

    begin
      update public.subscriptions set quota_slot=1001 where id=item;
      raise exception 'Can update a managed quota slot';
    exception when insufficient_privilege then null;
    end;
    begin
      update public.subscriptions set user_id=b where id=item;
      raise exception 'Can update owner';
    exception when insufficient_privilege then null;
    end;
    begin
      update public.subscriptions set created_at=now() where id=item;
      raise exception 'Can update managed timestamp';
    exception when insufficient_privilege then null;
    end;
    begin
      update public.subscriptions set id=gen_random_uuid() where id=item;
      raise exception 'Can update managed id';
    exception when insufficient_privilege then null;
    end;
    begin
      insert into public.subscriptions(quota_slot,name,amount,currency,cycle,category,next_date)
        values (1001,'Managed slot',1,'INR','monthly','Other',d);
      raise exception 'Can supply a managed quota slot';
    exception when insufficient_privilege then null;
    end;
    begin
      insert into public.subscriptions(user_id,name,amount,currency,cycle,category,next_date)
        values (b,'Wrong owner',1,'INR','monthly','Other',d);
      raise exception 'Can supply another owner';
    exception when insufficient_privilege then null;
    end;
    update public.subscriptions set amount=2 where id=item;
    get diagnostics n = row_count;
    if n<>1 then raise exception 'Normal edit failed'; end if;
    delete from public.subscriptions where id=item;
    insert into public.subscriptions(name,amount,currency,cycle,category,next_date)
      values ('Reused slot',1,'INR','monthly','Other',d);
    if (select count(*) from public.subscriptions)<>1000 then raise exception 'Slot did not recycle'; end if;

    perform set_config('request.jwt.claim.sub',b::text,true);
    perform set_config('request.jwt.claims',json_build_object('sub',b,'role','authenticated')::text,true);
    if exists(select 1 from public.subscriptions) then raise exception 'Owner data leaked'; end if;
    insert into public.subscriptions(name,amount,currency,cycle,category,next_date)
      values ('Independent account',1,'INR','monthly','Other',d);
    if (select count(*) from public.subscriptions)<>1 then raise exception 'Quota was not per-account'; end if;
    reset role;
    -- Distinct sentinel from the quota error: unexpected quota failures must fail.
    raise exception using errcode='PF777',message='Rollback successful test fixtures';
  exception when sqlstate 'PF777' then null;
  end;
end $test$;
select 'PASS: hard 1000-row quota, atomic bulk denial, full-account duplicate import, managed columns, slot reuse and owner isolation; rolled back' as result;
