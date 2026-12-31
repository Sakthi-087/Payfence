-- This is only used in a brand-new local CI cluster; never run on hosted data.
insert into auth.users(id,email,email_confirmed_at,aud,role) values('00000000-0000-4000-8000-000000000099','budget-race@example.com',now(),'authenticated','authenticated');
insert into public.preferences(user_id,email_reminders,lead_days) values('00000000-0000-4000-8000-000000000099',true,3);
insert into public.subscriptions(id,user_id,name,amount,currency,cycle,category,next_date) values
 ('00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000099','Race A',1,'INR','monthly','Other',(now() at time zone 'utc')::date),
 ('00000000-0000-4000-8000-000000000092','00000000-0000-4000-8000-000000000099','Race B',1,'INR','monthly','Other',(now() at time zone 'utc')::date);
insert into public.reminder_outbox(id,subscription_id,user_id,renewal_date,lead_days) values
 ('00000000-0000-4000-8000-000000000093','00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000099',(now() at time zone 'utc')::date,3),
 ('00000000-0000-4000-8000-000000000094','00000000-0000-4000-8000-000000000092','00000000-0000-4000-8000-000000000099',(now() at time zone 'utc')::date,3);
update public.renewal_delivery_budget set budget_day=(clock_timestamp() at time zone 'utc')::date,reserved=99 where singleton;
