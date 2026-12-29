-- Read-only aggregate snapshot. Run only in the intended project's SQL editor.
-- No email addresses, account IDs, subscription details, or provider IDs.
select
 count(*) filter (where state='pending') as pending,
 count(*) filter (where state='pending' and created_at<now()-interval '30 minutes') as overdue_pending,
 count(*) filter (where state='sending') as sending,
 count(*) filter (where state='sending' and updated_at<now()-interval '20 minutes') as stale_sending,
 count(*) filter (where state='failed') as failed,
 count(*) filter (where state='uncertain') as uncertain,
 count(*) filter (where state='sent' and updated_at>=now()-interval '24 hours') as accepted_last_24h
from public.reminder_outbox;
