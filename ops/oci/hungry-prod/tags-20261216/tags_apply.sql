-- Apply: the same changes as the trial, kept. Backups go to app_private.*_backup_20261216 first.
-- Undo with tags_rollback.sql. The app shows the new tags after the next catalog publish.
\set ON_ERROR_STOP on
\timing on
begin;
\ir tags_body.sql
commit;
\echo 'APPLIED'
