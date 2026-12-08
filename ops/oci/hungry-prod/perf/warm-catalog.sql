-- Keeps the catalog search data in the VM database's memory (read-only: one transaction that
-- rolls back). Run every 5 minutes by perf/warm-catalog.sh from the VM's crontab.
-- Why: on 2026-12-08 the first "ch" suggestion after a quiet spell took 2.5 s (pages read from
-- disk) and 84 ms once warm. Running the same reads a diner runs keeps the index and card pages
-- those reads touch in shared buffers, and keeps them recently used so the host does not swap
-- them out. This warms the database's page cache, which every connection shares; it is not the
-- per-connection keep-warm that was ruled out for Home in 2026-11 (PostgREST's pool now keeps
-- its connections, docker-compose.yml PGRST_DB_POOL_MAX_IDLETIME).
-- Called directly, not through the API, so it never counts against a diner's request caps.

\set ON_ERROR_STOP on

begin;
set local statement_timeout = '30s';
-- Same role and claims the app's anon key carries; the catalog reads allow it.
set local request.jwt.claims = '{"role":"anon"}';
set local role anon;

do $$
declare
  -- Common searches, plus the popular food types the release was published with (below).
  v_terms text[] := array['chicken rice', 'noodle', 'laksa', 'kopi', 'teh', 'nasi lemak', 'prata',
                          'fish soup', 'mee', 'char kway teow', 'duck rice', 'yong tau foo'];
  v_term text;
  v_popular jsonb;
  v_started timestamptz := clock_timestamp();
  v_reads integer := 0;
begin
  v_popular := public.catalog_suggest(null, 8);
  v_terms := v_terms || coalesce(
    (select array_agg(lower(e.value->>'label')) from jsonb_array_elements(v_popular) e where e.value->>'label' is not null),
    '{}'::text[]);

  -- n-plus-one-ok: warming runs each diner read once on purpose; there is no batched form of a search.
  foreach v_term in array (select array_agg(distinct t) from unnest(v_terms) t) loop
    perform public.catalog_suggest(left(v_term, 2), 8);
    perform public.catalog_suggest(left(v_term, 4), 8);
    -- Jurong West (the launch zone), the same place catalog-timing.sql times from.
    perform public.catalog_raw_dishes_page(p_query => v_term, p_lat => 1.3404, p_lng => 103.7090,
                                           p_sort => 'relevance', p_limit => 24);
    perform public.catalog_raw_venues_page(p_query => v_term, p_lat => 1.3404, p_lng => 103.7090,
                                           p_sort => 'relevance', p_limit => 24);
    v_reads := v_reads + 4;
  end loop;

  raise notice 'warm-catalog: % reads in % ms', v_reads,
    round(extract(epoch from clock_timestamp() - v_started) * 1000);
end;
$$;

rollback;
