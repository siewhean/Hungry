-- Re-run only the round 12 check (read-only: everything in it is rolled back).
\set ON_ERROR_STOP on
select version, name from supabase_migrations.schema_migrations where version = '20261218100000';
\i first_letter_search.sql
\echo 'ROUND 12 CHECK OK'
