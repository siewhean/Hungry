-- Speed round 3 on the live database: stall search uses its indexes. Undo:
-- supabase/rollbacks/20261217090000_speed_round3_stall_search.down.sql.
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '10s';
\ir 20261217090000_speed_round3_stall_search.sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261217090000', 'speed_round3_stall_search') on conflict do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261217090000') is distinct from 'speed_round3_stall_search' then
    raise exception 'migration version 20261217090000 is already used by another migration';
  end if;
end $$;
commit;
\ir speed_round3_stall_search.sql
\echo 'ROUND 3 APPLIED'
