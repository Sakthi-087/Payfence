-- Verify the actual two-session race, then clean up only this private fixture.
do $$ begin
 if (select reserved from public.renewal_delivery_budget where singleton)<>100
 or (select count(*) from public.reminder_outbox where state='sending')<>1
 or (select count(*) from public.reminder_outbox where state='pending')<>1 then
  raise exception 'Concurrent claim exceeded or missed the final reservation';
 end if;
end $$;
delete from auth.users where id='00000000-0000-4000-8000-000000000099';
-- No actual provider calls occurred in this cluster. Reset local test state only.
update public.renewal_delivery_budget set reserved=0 where singleton;
