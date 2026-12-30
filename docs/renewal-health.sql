-- Read-only aggregate snapshot. Run only in the intended project's SQL editor.
-- The service-role-only RPC returns exactly one row; NULL scheduler fields mean
-- no hosted invocation has recorded a heartbeat. No customer records returned.
select * from public.renewal_operations_snapshot();
