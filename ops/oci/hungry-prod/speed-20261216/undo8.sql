-- Undo speed round 8: stall search reads the slim search rows again (round 7) and the per-name list is removed.
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '30s';
\ir 20261217095000_speed_round8_stall_search_names.down.sql
delete from supabase_migrations.schema_migrations where version = '20261217095000' and name = 'speed_round8_stall_search_names';
commit;
\echo 'ROUND 8 UNDONE'
