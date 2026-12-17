-- Undo round 12 (removes the first-letter read, its four indexes and its rate rule).
\set ON_ERROR_STOP on
begin;
\i 20261218100000_first_letter_search.down.sql
delete from supabase_migrations.schema_migrations where version = '20261218100000';
commit;
notify pgrst, 'reload schema';
\echo 'ROUND 12 UNDONE'
