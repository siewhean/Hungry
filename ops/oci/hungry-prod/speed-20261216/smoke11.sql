-- Re-run only the round 11 check (read-only: everything in it is rolled back).
\set ON_ERROR_STOP on
select version, name from supabase_migrations.schema_migrations where version = '20261218090000';
select count(*) as counted_requests_last_minute from app_private.request_rate_events where at >= now() - interval '1 minute';
\i speed_round11_rate_counter_no_wait.sql
\echo 'ROUND 11 CHECK OK'
