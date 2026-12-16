-- Undo speed round 6: stall search reads the dish cards again and the slim table is removed.
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '30s';
\ir 20261217093000_speed_round6_stall_search_terms.down.sql
delete from supabase_migrations.schema_migrations where version = '20261217093000' and name = 'speed_round6_stall_search_terms';
commit;
\echo 'ROUND 6 UNDONE'
