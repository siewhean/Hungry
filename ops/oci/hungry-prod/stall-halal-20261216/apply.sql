-- Applies 20261216110000_stall_header_dietary_tags on the live database, records it, then checks it.
-- Copy this file, the migration and its smoke file into one folder first. Undo: the matching
-- supabase/rollbacks/20261216110000_stall_header_dietary_tags.down.sql.
\set ON_ERROR_STOP on
begin;
\ir 20261216110000_stall_header_dietary_tags.sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261216110000', 'stall_header_dietary_tags') on conflict do nothing;
commit;
\ir stall_header_dietary_tags.sql
\echo 'STALL HALAL APPLIED'
