-- Finishes speed round 2 when apply.sql stopped at step 4 (a lock timeout). Steps 1 to 3 (clean-up
-- job, old releases removed, vacuum) were already done. This builds the indexes CONCURRENTLY, so
-- searches and publishes keep running while it waits, then patches the Nearest bound.
\set ON_ERROR_STOP on
\timing on
\echo '== Sessions holding a lock on the catalog card tables right now (the reason for the timeout)'
select a.pid, a.usename, a.state, now() - a.xact_start as open_for, left(regexp_replace(a.query, '\s+', ' ', 'g'), 100) as query
from pg_locks l join pg_stat_activity a on a.pid = l.pid
where l.relation in ('public.catalog_raw_venue_cards'::regclass, 'public.catalog_raw_dish_cards'::regclass)
  and a.pid <> pg_backend_pid()
group by a.pid, a.usename, a.state, a.xact_start, a.query
order by a.xact_start;
set statement_timeout = 0;
set lock_timeout = 0;
\echo '== 4a. Location indexes (built without blocking anything; waits for older transactions to end)'
create index concurrently if not exists catalog_raw_dish_cards_release_location_gist
  on public.catalog_raw_dish_cards using gist (release_id, listing_location);
create index concurrently if not exists catalog_raw_venue_cards_release_location_gist
  on public.catalog_raw_venue_cards using gist (release_id, listing_location);
select c.relname as index_name, i.indisvalid as ready
from pg_index i join pg_class c on c.oid = i.indexrelid
where c.relname in ('catalog_raw_dish_cards_release_location_gist', 'catalog_raw_venue_cards_release_location_gist');
\echo '== 4b. Drop the two never-used indexes (without blocking searches)'
drop index concurrently if exists public.catalog_raw_dish_cards_release_quality_idx;
drop index concurrently if exists public.catalog_raw_venue_cards_release_quality_idx;
\echo '== 4c. Nearest bound and record the migration'
begin;
set local lock_timeout = '10s';
\ir 20261216232000_speed_round2_catalog.sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261216232000', 'speed_round2_catalog') on conflict do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261216232000') is distinct from 'speed_round2_catalog' then
    raise exception 'migration version 20261216232000 is already used by another migration';
  end if;
end $$;
commit;
\ir speed_round2_catalog.sql
select status, count(*) from public.catalog_releases group by status order by status;
select pg_size_pretty(pg_total_relation_size('public.catalog_raw_dish_cards')) as dish_cards_now;
\echo 'ROUND 2 APPLIED'
