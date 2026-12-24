-- Apply: the same as the trial, kept. The old category of each dish is backed up first.
\set ON_ERROR_STOP on
begin;
\ir cat_body.sql
commit;
\echo 'CATEGORY APPLIED'
