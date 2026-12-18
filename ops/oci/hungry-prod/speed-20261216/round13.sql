-- Round 13 on the live database: dish search lists a chain's dish once, from the outlet closest
-- to the viewer ("over" listed Putien's Buddha Jumps Over The Wall once per outlet).
-- Shows the "over" search before and after, checks the first two pages of four searches for
-- repeats, and checks that a stall's own menu is unchanged; if anything fails nothing is changed.
-- Only the dish search function changes; no table is rewritten, so publishing is not held up.
-- Undo: STEP=undo13.
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '30s';
set local statement_timeout = '10min';
select set_config('request.jwt.claims', '{"role":"anon"}', true);
create temp table r13_over(phase text, pos int, stall text, dish text, km numeric) on commit drop;
create temp table r13_menu(r jsonb) on commit drop;
insert into r13_over
select 'before', p.ord, e->>'venue_name', e->>'name', round((e->>'distance_meters')::numeric / 1000, 1)
from jsonb_array_elements(public.catalog_raw_dishes_page(p_query => 'over', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') with ordinality p(e, ord);
insert into r13_menu
select public.catalog_raw_dishes_page(p_venue_id => (
  select c.venue_id from public.catalog_raw_dish_cards c
  where c.release_id = (select id from public.catalog_releases where status = 'active') and c.venue_name ilike 'putien%'
  group by c.venue_id order by count(*) desc, c.venue_id limit 1), p_sort => 'quality', p_limit => 50);
\ir 20261218120000_dish_search_one_per_brand.sql
insert into r13_over
select 'after', p.ord, e->>'venue_name', e->>'name', round((e->>'distance_meters')::numeric / 1000, 1)
from jsonb_array_elements(public.catalog_raw_dishes_page(p_query => 'over', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') with ordinality p(e, ord);
do $$
begin
  if (select r from r13_menu) is distinct from public.catalog_raw_dishes_page(p_venue_id => (
      select c.venue_id from public.catalog_raw_dish_cards c
      where c.release_id = (select id from public.catalog_releases where status = 'active') and c.venue_name ilike 'putien%'
      group by c.venue_id order by count(*) desc, c.venue_id limit 1), p_sort => 'quality', p_limit => 50) then
    raise exception 'a stall''s own menu changed; nothing was changed';
  end if;
  raise notice 'a stall''s own menu is unchanged';
end $$;
select phase, count(*) as dishes_on_page_1,
  count(distinct lower(stall) || '|' || lower(dish)) as different_stall_and_dish
from r13_over group by phase order by phase desc;
select pos, stall, dish, km from r13_over where phase = 'after' order by pos limit 8;
\ir dish_search_one_per_brand.sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261218120000', 'dish_search_one_per_brand') on conflict do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261218120000') is distinct from 'dish_search_one_per_brand' then
    raise exception 'migration version 20261218120000 is already used by another migration';
  end if;
end $$;
commit;
\echo 'ROUND 13 APPLIED'
