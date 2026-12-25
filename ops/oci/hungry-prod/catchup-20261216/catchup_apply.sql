\set ON_ERROR_STOP 1
\timing on
begin;
\ir catchup_body.sql
commit;
