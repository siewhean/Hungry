-- Trial: moves the dishes, shows what moved, then undoes it all.
\set ON_ERROR_STOP on
begin;
\ir cat_body.sql
rollback;
\echo 'CATEGORY TRIAL DONE: everything above was undone'
