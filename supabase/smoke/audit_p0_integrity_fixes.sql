-- Smoke verification for 20261214090000_audit_p0_integrity_fixes.sql
do $$
begin
  assert exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'notification_receipts' and column_name = 'token_updated_at'
  ), 'notification_receipts.token_updated_at missing';

  assert exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'delete_review'
  ), 'public.delete_review RPC missing';

  assert exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'get_discovery_feed_by_location' and p.provolatile = 'v'
  ), 'get_discovery_feed_by_location must be VOLATILE';
end $$;
