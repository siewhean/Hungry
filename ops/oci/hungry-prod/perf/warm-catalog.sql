-- Keeps the catalog search data in the VM database's memory (read-only: one transaction that
-- rolls back). Run by perf/warm-catalog.sh from the VM's crontab: within a minute of every publish
-- (a new release starts cold), and every 5 minutes otherwise.
-- Why: on 2026-12-08 the first "ch" suggestion after a quiet spell took 2.5 s (pages read from
-- disk) and 84 ms once warm. Running the same reads a diner runs keeps the index and card pages
-- those reads touch in shared buffers, and keeps them recently used so the host does not swap
-- them out. This warms the database's page cache, which every connection shares; it is not the
-- per-connection keep-warm that was ruled out for Home in 2026-11 (PostgREST's pool now keeps
-- its connections, docker-compose.yml PGRST_DB_POOL_MAX_IDLETIME).
-- Called directly, not through the API, so it never counts against a diner's request caps.

\set ON_ERROR_STOP on

begin;
-- A new release starts cold, so the first warm-up after a publish reads from disk: allow it time.
set local statement_timeout = '3min';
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

  -- One- and two-letter searches (catalog_first_letter_search, 2026-12-18), when the read exists.
  if to_regprocedure('public.catalog_first_letter_search(text,double precision[],text[],double precision,double precision,integer,integer,uuid)') is not null then
    foreach v_term in array (
      select array_agg(distinct t) from (
        select chr(c) as t from generate_series(ascii('a'), ascii('z')) c
        union select left(x, 2) from unnest(v_terms) x
      ) letters
    ) loop
      perform public.catalog_first_letter_search(v_term, p_lat => 1.3404, p_lng => 103.7090);
      v_reads := v_reads + 1;
    end loop;
  end if;

  raise notice 'warm-catalog: % reads in % ms', v_reads,
    round(extract(epoch from clock_timestamp() - v_started) * 1000);
end;
$$;

rollback;
