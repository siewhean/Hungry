-- Round 12 on the live database: search results from the first letter (a new read,
-- public.catalog_first_letter_search; the dish and stall searches and catalog_suggest are not
-- changed). Step 1 builds its four indexes CONCURRENTLY, so searches and publishing keep running
-- (a few minutes). Step 2 adds the function and its rate rule in one short transaction, records
-- the migration, then runs the read-only smoke.
-- Undo: STEP=undo12 (supabase/rollbacks/20261218100000_first_letter_search.down.sql).
\set ON_ERROR_STOP on
\timing on
set statement_timeout = 0;
set lock_timeout = 0;
\echo '== 1. Four indexes on the first one and two letters of card names, built without blocking'
-- A build that stopped half way leaves an index that is not ready: remove it and build again.
select 'drop index concurrently public.' || c.relname
from pg_index i join pg_class c on c.oid = i.indexrelid
where c.relname in ('catalog_raw_dish_cards_first_letter_idx', 'catalog_raw_dish_cards_first_two_letters_idx',
                    'catalog_raw_venue_cards_first_letter_idx', 'catalog_raw_venue_cards_first_two_letters_idx')
  and not i.indisvalid
\gexec
create index concurrently if not exists catalog_raw_dish_cards_first_letter_idx on public.catalog_raw_dish_cards (release_id, left(lower(name), 1), coalesce(quality_score, -1::double precision) desc, review_count desc, id);
create index concurrently if not exists catalog_raw_dish_cards_first_two_letters_idx on public.catalog_raw_dish_cards (release_id, left(lower(name), 2), coalesce(quality_score, -1::double precision) desc, review_count desc, id);
create index concurrently if not exists catalog_raw_venue_cards_first_letter_idx on public.catalog_raw_venue_cards (release_id, left(lower(name), 1), coalesce(quality_score, -1::double precision) desc, quality_review_count desc, id);
create index concurrently if not exists catalog_raw_venue_cards_first_two_letters_idx on public.catalog_raw_venue_cards (release_id, left(lower(name), 2), coalesce(quality_score, -1::double precision) desc, quality_review_count desc, id);
select c.relname as index_name, i.indisvalid as ready, pg_size_pretty(pg_relation_size(c.oid)) as size
from pg_index i join pg_class c on c.oid = i.indexrelid
where c.relname like 'catalog_raw_%_first_%letter%_idx' order by 1;
reset statement_timeout;
reset lock_timeout;
analyze public.catalog_raw_dish_cards;
analyze public.catalog_raw_venue_cards;

\echo '== 2. The first-letter read and its rate rule'
begin;
set local lock_timeout = '30s';
set local statement_timeout = '5min';
\i 20261218100000_first_letter_search.sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261218100000', 'first_letter_search')
on conflict (version) do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261218100000') is distinct from 'first_letter_search' then
    raise exception 'migration version 20261218100000 is already used by another change';
  end if;
end $$;
commit;
notify pgrst, 'reload schema';
\i first_letter_search.sql
\echo 'ROUND 12 APPLIED'
