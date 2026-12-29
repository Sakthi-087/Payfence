-- Support cascades and account deletion without a full scan of reminders.
create index reminder_outbox_user_id_idx on public.reminder_outbox(user_id);
