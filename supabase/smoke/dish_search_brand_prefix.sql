-- Smoke for 20261218130000_dish_search_brand_prefix: on the first two pages of each search, no
-- dish is listed twice by outlets of one chain, also when one outlet adds a place to the stall name.
\set ON_ERROR_STOP on
select set_config('request.jwt.claims', '{"role":"anon"}', false);
do $$
declare v jsonb; v2 jsonb; v_dups int; v_q text;
begin
  if strpos(pg_get_functiondef('public.catalog_raw_dishes_page'::regproc), 'brand_of as materialized') = 0 then
    raise exception 'dish search does not group outlets by chain name';
  end if;
  foreach v_q in array array['over', 'buddha jumps', 'laksa', 'chicken rice', 'kaya toast'] loop
    v := public.catalog_raw_dishes_page(p_query => v_q, p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24);
    v2 := case when v->>'next_cursor' is null then '{"items": []}'::jsonb
      else public.catalog_raw_dishes_page(p_query => v_q, p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24, p_cursor => v->>'next_cursor') end;
    with items as (
      select btrim(regexp_replace(lower(coalesce(e->>'venue_name', '')), '[[:space:][:punct:]™®©]+', ' ', 'g')) as s,
        lower(regexp_replace(e->>'name', '[[:space:][:punct:]™®©]+', '', 'g')) as d, ord
      from jsonb_array_elements(v->'items' || v2->'items') with ordinality as t(e, ord)
    )
    select count(*) into v_dups from items a join items b on a.d = b.d and a.ord < b.ord
      and (a.s = b.s or (length(a.s) >= 6 and b.s like a.s || ' %') or (length(b.s) >= 6 and a.s like b.s || ' %'));
    if v_dups > 0 then
      raise exception '"%" still lists % chain dishes twice on its first two pages', v_q, v_dups;
    end if;
    raise notice '"%": % + % dishes on the first two pages, no chain dish listed twice', v_q,
      jsonb_array_length(v->'items'), jsonb_array_length(v2->'items');
  end loop;
end $$;
\echo 'DISH SEARCH BRAND PREFIX SMOKE OK'
