-- Speed round 8 on the live database: stall search checks and scores each distinct dish name once,
-- from a per-release list of distinct dish names and food types with the stalls that sell them. The
-- same transaction runs eight stall searches (and the second page of three of them) before and after
-- the change, checks the new list against the slim search rows of every release, and stops, changing
-- nothing, if anything differs. Filling the list reads every dish card once (about a minute);
-- publishing and card changes wait meanwhile.
-- Undo: supabase/rollbacks/20261217095000_speed_round8_stall_search_names.down.sql.
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '30s';
set local statement_timeout = '15min';
-- Take the locks the change needs first, so a running publish stops this at once instead of after the checks.
lock table public.catalog_releases, public.catalog_raw_dish_cards in share row exclusive mode;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
create temp table r8_cases(n int, args text, page2 boolean, before_result jsonb, before_page2 jsonb, before_ms numeric) on commit drop;
insert into r8_cases(n, args, page2) values
 (1, $$p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, true),
 (2, $$p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, true),
 (3, $$p_query => 'laksa', p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_sort => 'relevance', p_limit => 24$$, false),
 (4, $$p_query => 'mcdonalds', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, false),
 (5, $$p_query => 'nasi lemak', p_lat => 1.2840, p_lng => 103.8510, p_sort => 'nearby', p_limit => 24$$, true),
 (6, $$p_query => 'bubble tea', p_lat => 1.3521, p_lng => 103.9440, p_sort => 'relevance', p_limit => 24$$, false),
 (7, $$p_query => 'chiken rce', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, false),
 (8, $$p_query => 'fish soup', p_lat => 1.3404, p_lng => 103.7090, p_dietary_flags => array['halal'], p_sort => 'relevance', p_limit => 24$$, false);
do $$
declare r record; v jsonb; v2 jsonb; t0 timestamptz;
begin
  for r in select * from r8_cases order by n loop
    t0 := clock_timestamp();
    execute format('select public.catalog_raw_venues_page(%s)', r.args) into v;
    update r8_cases set before_result = v, before_ms = round(extract(epoch from clock_timestamp() - t0) * 1000) where n = r.n;
    if r.page2 then
      if v->>'next_cursor' is null then raise exception 'stall search % has no second page to compare', r.n; end if;
      execute format('select public.catalog_raw_venues_page(%s, p_cursor => %L)', r.args, v->>'next_cursor') into v2;
      update r8_cases set before_page2 = v2 where n = r.n;
    end if;
  end loop;
end $$;
\ir 20261217095000_speed_round8_stall_search_names.sql
-- The new list must agree with the slim search rows (round 6) for every stored release.
do $$
declare v_diff bigint; v_rows bigint;
begin
  select count(*) into v_diff from (
    (select n.release_id, n.name, n.food_type, n.venue_ids from public.catalog_dish_search_names n
     except
     select t.release_id, t.name, t.food_type, array_agg(distinct t.venue_id order by t.venue_id)
     from public.catalog_dish_search_terms t group by t.release_id, t.name, t.food_type)
    union all
    (select t.release_id, t.name, t.food_type, array_agg(distinct t.venue_id order by t.venue_id)
     from public.catalog_dish_search_terms t group by t.release_id, t.name, t.food_type
     except
     select n.release_id, n.name, n.food_type, n.venue_ids from public.catalog_dish_search_names n)
  ) d;
  if v_diff <> 0 then
    raise exception 'the new dish name list differs from the slim search rows in % rows; nothing was changed', v_diff;
  end if;
  select count(*) into v_rows from public.catalog_dish_search_names;
  raise notice 'dish name list: % rows, same as the slim search rows', v_rows;
end $$;
do $$
declare r record; v jsonb; v2 jsonb; t0 timestamptz; ms numeric;
begin
  for r in select * from r8_cases order by n loop
    t0 := clock_timestamp();
    execute format('select public.catalog_raw_venues_page(%s)', r.args) into v;
    ms := round(extract(epoch from clock_timestamp() - t0) * 1000);
    if v is distinct from r.before_result then
      raise exception 'stall search % gives a different answer after round 8; nothing was changed', r.n;
    end if;
    if r.page2 then
      execute format('select public.catalog_raw_venues_page(%s, p_cursor => %L)', r.args, v->>'next_cursor') into v2;
      if v2 is distinct from r.before_page2 then
        raise exception 'stall search % gives a different second page after round 8; nothing was changed', r.n;
      end if;
    end if;
    raise notice 'stall search % same answer (% stalls, match count %, second page %), % ms before, % ms after',
      r.n, jsonb_array_length(v->'items'), v->'match_count', case when r.page2 then 'same' else 'not checked' end, r.before_ms, ms;
  end loop;
end $$;
insert into supabase_migrations.schema_migrations (version, name)
values ('20261217095000', 'speed_round8_stall_search_names') on conflict do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261217095000') is distinct from 'speed_round8_stall_search_names' then
    raise exception 'migration version 20261217095000 is already used by another migration';
  end if;
end $$;
commit;
\ir speed_round8_stall_search_names.sql
\echo 'ROUND 8 APPLIED'
