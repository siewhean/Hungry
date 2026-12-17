-- Speed round 11 on the live database: the request counter no longer makes one caller's requests
-- wait for each other. One short transaction (no catalog locks, publishing unaffected). It stops,
-- changing nothing, if the live counting statement differs from what the change expects.
-- Undo: STEP=undo11 (supabase/rollbacks/20261218090000_speed_round11_rate_counter_no_wait.down.sql).
\timing on
\echo '== Counter check timings before (since the last stats reset)'
select calls, round(mean_exec_time::numeric, 1) as avg_ms, round(max_exec_time::numeric) as worst_ms
from extensions.pg_stat_statements where query like 'select "app_private"."check_request_rate"()%';
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '10s';
set local statement_timeout = '2min';
\i 20261218090000_speed_round11_rate_counter_no_wait.sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261218090000', 'speed_round11_rate_counter_no_wait')
on conflict (version) do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261218090000') is distinct from 'speed_round11_rate_counter_no_wait' then
    raise exception 'migration version 20261218090000 is already used by another change';
  end if;
end $$;
commit;
\i speed_round11_rate_counter_no_wait.sql
\echo 'ROUND 11 APPLIED'
