-- Trial: makes every change, prints what changed, then undoes all of it. Nothing is kept.
\set ON_ERROR_STOP on
\timing on
begin;
\ir tags_body.sql
rollback;
\echo 'TRIAL DONE: everything above was undone'
