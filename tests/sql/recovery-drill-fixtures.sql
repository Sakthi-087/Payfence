-- Disposable synthetic rows only, including all app-owned tables and identities.
insert into auth.users(id,email,email_confirmed_at,aud,role,created_at,updated_at) values
 ('00000000-0000-4000-8000-000000000001','backup-a@example.com',now(),'authenticated','authenticated',now(),now()),
 ('00000000-0000-4000-8000-000000000002','backup-b@example.com',now(),'authenticated','authenticated',now(),now());
insert into auth.identities(id,user_id,provider) values
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','email'),
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000002','email');
insert into public.subscriptions(id,user_id,name,amount,currency,cycle,category,next_date,status,review,notes) values
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','Fictional music',99.25,'INR','monthly','Entertainment',(now() at time zone 'utc')::date,'active',true,'Synthetic note'),
 ('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000002','Fictional software',5,'USD','yearly','Software',(now() at time zone 'utc')::date,'paused',false,'');
insert into public.preferences(user_id,email_reminders,lead_days) values
 ('00000000-0000-4000-8000-000000000001',true,3),('00000000-0000-4000-8000-000000000002',false,7);
insert into public.reminder_outbox(id,subscription_id,user_id,renewal_date,lead_days,state,provider_id,attempts) values
 ('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001',(now() at time zone 'utc')::date,3,'sent','synthetic-accepted',1),
 ('00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001',(now() at time zone 'utc')::date-1,3,'uncertain',null,1),
 ('00000000-0000-4000-8000-000000000033','00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000002',(now() at time zone 'utc')::date,7,'pending',null,0);
select public.record_renewal_schedule(now(),'success',1);

-- Simulate the reservation for the fictional prior provider attempt.
update public.renewal_delivery_budget set reserved=1 where singleton;
