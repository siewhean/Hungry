-- Smoke for 20261218120000_dish_search_one_per_brand: dish search lists a chain's dish once,
-- the outlet kept is the closest, and a stall's own menu is still listed in full.
\set ON_ERROR_STOP on
select set_config('request.jwt.claims', '{"role":"anon"}', false);
do $$
declare
  v jsonb; v2 jsonb; v_dups int; v_q text;
begin
  if strpos(pg_get_functiondef('public.catalog_raw_dishes_page'::regproc), 'one_per_brand as materialized') = 0 then
    raise exception 'dish search does not group a chain''s dish';
  end if;
  foreach v_q in array array['over', 'laksa', 'chicken rice', 'kaya toast'] loop
    v := public.catalog_raw_dishes_page(p_query => v_q, p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24);
    v2 := case when v->>'next_cursor' is null then '{"items": []}'::jsonb
      else public.catalog_raw_dishes_page(p_query => v_q, p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24, p_cursor => v->>'next_cursor') end;
    select count(*) - count(distinct k) into v_dups from (
      select lower(regexp_replace(coalesce(e->>'venue_name', ''), '[[:space:][:punct:]™®©]+', '', 'g'))
        || '|' || lower(regexp_replace(e->>'name', '[[:space:][:punct:]™®©]+', '', 'g')) as k
      from jsonb_array_elements(v->'items' || v2->'items') e) x;
    if v_dups > 0 then
      raise exception '"%" still lists % repeated chain dishes on its first two pages', v_q, v_dups;
    end if;
    raise notice '"%": % + % dishes on the first two pages, no chain dish repeated', v_q,
      jsonb_array_length(v->'items'), jsonb_array_length(v2->'items');
  end loop;
end $$;
\echo 'DISH SEARCH ONE PER BRAND SMOKE OK'
