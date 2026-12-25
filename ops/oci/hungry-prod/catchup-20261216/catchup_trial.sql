\set ON_ERROR_STOP 1
\timing on
begin;
\ir catchup_body.sql
\echo '== TRIAL ONLY: undoing everything'
rollback;
