-- Trial of speed round 2: applies both migrations and their smoke checks, then undoes everything.
\set ON_ERROR_STOP on
begin;
\ir 20261216231000_catalog_release_retention.sql
\ir 20261216232000_speed_round2_catalog.sql
\ir catalog_release_retention.sql
rollback;
\echo 'ROUND 2 TRIAL DONE: everything above was undone'
