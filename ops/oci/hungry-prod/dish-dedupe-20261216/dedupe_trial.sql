-- Trial: runs the cleanup and shows what it would hide, then undoes everything.
begin;
\ir dedupe_body.sql
rollback;
\echo 'DEDUPE TRIAL DONE: everything above was undone'
