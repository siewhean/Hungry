-- Smoke for 20261223091000_stall_search_round16: only matching pairs are scored, and a two-word stall
-- search gives the same number of stalls in either word order, all from the active copy. Read-only.
\set ON_ERROR_STOP on
begin read only;
set local request.jwt.claims = '{"role":"anon"}';
do $$
declare v_a jsonb; v_b jsonb;
begin
  if strpos(pg_get_functiondef('public.catalog_raw_venues_page'::regproc), 'stall_scores as materialized') = 0 then
    raise exception 'stall search still scores every name';
  end if;
  v_a := public.catalog_raw_venues_page(p_query => 'chicken rice', p_sort => 'price', p_limit => 24);
  v_b := public.catalog_raw_venues_page(p_query => 'rice chicken', p_sort => 'price', p_limit => 24);
  if v_a->'match_count' is distinct from v_b->'match_count' then
    raise exception 'word order changes the number of stalls: % and %', v_a->'match_count', v_b->'match_count';
  end if;
  if exists (select 1 from jsonb_array_elements(v_a->'items') i where i->>'release_id' <> v_a->>'release_id') then
    raise exception 'a stall from another catalog copy was returned';
  end if;
end $$;
rollback;
\echo 'STALL SEARCH ROUND 16 SMOKE OK'
