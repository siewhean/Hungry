-- Speed round 9 on the live database: old catalog releases are removed every 10 minutes (was hourly),
-- and dish search checks each distinct dish name once, from the per-name list that round 8 added.
-- The same transaction runs twelve dish searches and eight stall searches (and the second page of
-- some) before and after the change, checks the per-name list against the dish cards of the active
-- release, and stops, changing nothing, if anything differs. No table is changed, so publishing is
-- not held up; the whole run takes about a minute.
-- Undo: STEP=undo9 (supabase/rollbacks/20261217096000_speed_round9_dish_search_names.down.sql).
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '30s';
set local statement_timeout = '15min';
select set_config('request.jwt.claims', '{"role":"anon"}', true);
create temp table r9_cases(n int, fn text, args text, page2 boolean, before_result jsonb, before_page2 jsonb, before_ms numeric) on commit drop;
insert into r9_cases(n, fn, args, page2) values
 (1, 'catalog_raw_dishes_page', $$p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, true),
 (2, 'catalog_raw_dishes_page', $$p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, true),
 (3, 'catalog_raw_dishes_page', $$p_query => 'laksa', p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_sort => 'relevance', p_limit => 24$$, false),
 (4, 'catalog_raw_dishes_page', $$p_query => 'mcdonalds', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, false),
 (5, 'catalog_raw_dishes_page', $$p_query => 'nasi lemak', p_lat => 1.2840, p_lng => 103.8510, p_sort => 'nearby', p_limit => 24$$, true),
 (6, 'catalog_raw_dishes_page', $$p_query => 'bubble tea', p_lat => 1.3521, p_lng => 103.9440, p_sort => 'relevance', p_limit => 24$$, false),
 (7, 'catalog_raw_dishes_page', $$p_query => 'chiken rce', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, false),
 (8, 'catalog_raw_dishes_page', $$p_query => 'fish soup', p_lat => 1.3404, p_lng => 103.7090, p_dietary_flags => array['halal'], p_sort => 'relevance', p_limit => 24$$, false),
 (9, 'catalog_raw_dishes_page', $$p_query => 'kopi', p_sort => 'quality', p_limit => 24$$, true),
 (10, 'catalog_raw_dishes_page', $$p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_max_price => 5, p_sort => 'price', p_limit => 24$$, false),
 (11, 'catalog_raw_dishes_page', $$p_lat => 1.3404, p_lng => 103.7090, p_sort => 'nearby', p_limit => 24$$, true),
 (12, 'catalog_raw_dishes_page', $$p_lat => 1.3404, p_lng => 103.7090, p_dietary_flags => array['vegetarian'], p_sort => 'quality', p_limit => 24$$, false),
 (21, 'catalog_raw_venues_page', $$p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, true),
 (22, 'catalog_raw_venues_page', $$p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, true),
 (23, 'catalog_raw_venues_page', $$p_query => 'laksa', p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_sort => 'relevance', p_limit => 24$$, false),
 (24, 'catalog_raw_venues_page', $$p_query => 'mcdonalds', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, false),
 (25, 'catalog_raw_venues_page', $$p_query => 'nasi lemak', p_lat => 1.2840, p_lng => 103.8510, p_sort => 'nearby', p_limit => 24$$, true),
 (26, 'catalog_raw_venues_page', $$p_query => 'bubble tea', p_lat => 1.3521, p_lng => 103.9440, p_sort => 'relevance', p_limit => 24$$, false),
 (27, 'catalog_raw_venues_page', $$p_query => 'chiken rce', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, false),
 (28, 'catalog_raw_venues_page', $$p_query => 'fish soup', p_lat => 1.3404, p_lng => 103.7090, p_dietary_flags => array['halal'], p_sort => 'relevance', p_limit => 24$$, false);
do $$
declare r record; v jsonb; v2 jsonb; t0 timestamptz;
begin
  for r in select * from r9_cases order by n loop
    t0 := clock_timestamp();
    execute format('select public.%I(%s)', r.fn, r.args) into v;
    update r9_cases set before_result = v, before_ms = round(extract(epoch from clock_timestamp() - t0) * 1000) where n = r.n;
    if r.page2 then
      if v->>'next_cursor' is null then raise exception 'search % has no second page to compare', r.n; end if;
      execute format('select public.%I(%s, p_cursor => %L)', r.fn, r.args, v->>'next_cursor') into v2;
      update r9_cases set before_page2 = v2 where n = r.n;
    end if;
  end loop;
end $$;
-- Dish search now reads the per-name list (round 8): it must match the dish cards of the active release.
do $$
declare v_release uuid; v_diff bigint; v_rows bigint;
begin
  select id into v_release from public.catalog_releases where status = 'active';
  select count(*) into v_diff from (
    (select n.name, n.food_type, n.venue_ids from public.catalog_dish_search_names n where n.release_id = v_release
     except
     select c.name, c.food_type, array_agg(distinct c.venue_id order by c.venue_id)
     from public.catalog_raw_dish_cards c where c.release_id = v_release group by c.name, c.food_type)
    union all
    (select c.name, c.food_type, array_agg(distinct c.venue_id order by c.venue_id)
     from public.catalog_raw_dish_cards c where c.release_id = v_release group by c.name, c.food_type
     except
     select n.name, n.food_type, n.venue_ids from public.catalog_dish_search_names n where n.release_id = v_release)
  ) d;
  if v_diff <> 0 then
    raise exception 'the per-name list differs from the dish cards of the active release in % rows; nothing was changed', v_diff;
  end if;
  select count(*) into v_rows from public.catalog_dish_search_names where release_id = v_release;
  raise notice 'per-name list: % names in the active release, same as its dish cards', v_rows;
end $$;
\ir 20261217096000_speed_round9_dish_search_names.sql
do $$
declare r record; v jsonb; v2 jsonb; t0 timestamptz; ms numeric;
begin
  for r in select * from r9_cases order by n loop
    t0 := clock_timestamp();
    execute format('select public.%I(%s)', r.fn, r.args) into v;
    ms := round(extract(epoch from clock_timestamp() - t0) * 1000);
    if v is distinct from r.before_result then
      raise exception '% case % gives a different answer after round 9; nothing was changed', r.fn, r.n;
    end if;
    if r.page2 then
      execute format('select public.%I(%s, p_cursor => %L)', r.fn, r.args, v->>'next_cursor') into v2;
      if v2 is distinct from r.before_page2 then
        raise exception '% case % gives a different second page after round 9; nothing was changed', r.fn, r.n;
      end if;
    end if;
    raise notice '% case %: same answer (% items, match count %, second page %), % ms before, % ms after',
      case when r.fn = 'catalog_raw_dishes_page' then 'dish search' else 'stall search' end, r.n,
      jsonb_array_length(v->'items'), v->'match_count', case when r.page2 then 'same' else 'not checked' end, r.before_ms, ms;
  end loop;
end $$;
insert into supabase_migrations.schema_migrations (version, name)
values ('20261217096000', 'speed_round9_dish_search_names') on conflict do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261217096000') is distinct from 'speed_round9_dish_search_names' then
    raise exception 'migration version 20261217096000 is already used by another migration';
  end if;
end $$;
commit;
do $$
declare v_schedule text;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    select schedule into v_schedule from cron.job where jobname = 'catalog-prune-old-releases';
    raise notice 'old release removal runs on schedule %', v_schedule;
  end if;
end $$;
\ir speed_round9_dish_search_names.sql
\echo 'ROUND 9 APPLIED'
