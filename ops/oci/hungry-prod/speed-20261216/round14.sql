-- Round 14 on the live database: dish search also groups a chain's outlets that add a place to the
-- stall name ("East Treasure Chinese Restaurant Hdb Hub" counts as "East Treasure Chinese Restaurant").
-- Shows the "over" search before and after, checks the first two pages of five searches, and checks
-- that a stall's own menu is unchanged; if anything fails nothing is changed. Only the dish search
-- function changes, so publishing is not held up. Undo: STEP=undo14 (back to round 13).
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '30s';
set local statement_timeout = '10min';
select set_config('request.jwt.claims', '{"role":"anon"}', true);
create temp table r14_over(phase text, pos int, stall text, dish text, km numeric) on commit drop;
create temp table r14_menu(r jsonb) on commit drop;
insert into r14_over
select 'before', p.ord, e->>'venue_name', e->>'name', round((e->>'distance_meters')::numeric / 1000, 1)
from jsonb_array_elements(public.catalog_raw_dishes_page(p_query => 'over', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') with ordinality p(e, ord);
insert into r14_menu
select public.catalog_raw_dishes_page(p_venue_id => (
  select c.venue_id from public.catalog_raw_dish_cards c
  where c.release_id = (select id from public.catalog_releases where status = 'active') and c.venue_name ilike 'east treasure%'
  group by c.venue_id order by count(*) desc, c.venue_id limit 1), p_sort => 'quality', p_limit => 50);
\ir 20261218130000_dish_search_brand_prefix.sql
insert into r14_over
select 'after', p.ord, e->>'venue_name', e->>'name', round((e->>'distance_meters')::numeric / 1000, 1)
from jsonb_array_elements(public.catalog_raw_dishes_page(p_query => 'over', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') with ordinality p(e, ord);
do $$
begin
  if (select r from r14_menu) is distinct from public.catalog_raw_dishes_page(p_venue_id => (
      select c.venue_id from public.catalog_raw_dish_cards c
      where c.release_id = (select id from public.catalog_releases where status = 'active') and c.venue_name ilike 'east treasure%'
      group by c.venue_id order by count(*) desc, c.venue_id limit 1), p_sort => 'quality', p_limit => 50) then
    raise exception 'a stall''s own menu changed; nothing was changed';
  end if;
  raise notice 'a stall''s own menu is unchanged';
end $$;
select phase, string_agg(stall || ': ' || dish, ' / ' order by pos) filter (where stall ilike 'east treasure%') as east_treasure_rows
from r14_over group by phase order by phase desc;
select pos, stall, dish, km from r14_over where phase = 'after' order by pos limit 8;
\ir dish_search_brand_prefix.sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261218130000', 'dish_search_brand_prefix') on conflict do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261218130000') is distinct from 'dish_search_brand_prefix' then
    raise exception 'migration version 20261218130000 is already used by another migration';
  end if;
end $$;
commit;
\echo 'ROUND 14 APPLIED'
