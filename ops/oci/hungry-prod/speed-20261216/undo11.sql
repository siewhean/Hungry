-- Undo speed round 11 (request counter back to the per-caller row upsert).
\set ON_ERROR_STOP on
begin;
\i 20261218090000_speed_round11_rate_counter_no_wait.down.sql
commit;
select strpos(pg_get_functiondef('app_private.check_request_rate()'::regprocedure), 'request_rate_events') = 0 as counter_restored;
\echo 'ROUND 11 UNDONE'
