-- Catalog read timings on the prod VM (read-only: one transaction that rolls back, a temp table).
-- Times every read behind Search, the stall page and the dish page, as a signed-in diner, and
-- prints the first call on this connection (what a diner pays on a fresh connection) and the
-- p50 / p95 / max of the next 9 calls (warm). Run through perf/time-catalog.sh, or on the VM:
--   docker exec -i hungry-prod-db psql -U postgres -d postgres -f - < perf/catalog-timing.sql
-- Targets (thread "Make search and pages load instantly"): suggest under 100 ms, a results page
-- under 500 ms, stall header + first menu page and dish detail under 300 ms each, all warm.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local statement_timeout = '60s';

create temp table catalog_timing (ord integer not null, label text not null, run integer not null, ms numeric not null) on commit drop;
grant all on catalog_timing to authenticated;

-- The stall with the longest menu in the active release (the slowest stall page) and one of its dishes.
create temp table timing_ids on commit drop as
select v.venue_id, (select d.id from public.catalog_raw_dish_cards d
                    where d.release_id = r.id and d.venue_id = v.venue_id order by d.id limit 1) as dish_id
from (select public.catalog_raw_release_for_read(null) as id) r
cross join lateral (
  select c.venue_id from public.catalog_raw_dish_cards c
  where c.release_id = r.id group by c.venue_id order by count(*) desc limit 1
) v;
grant select on timing_ids to authenticated;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000e5a1', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000e5a1","role":"authenticated"}', true);
set local role authenticated;

do $$
declare
  v_venue text := (select venue_id from timing_ids);
  v_dish text := (select dish_id from timing_ids);
  -- Jurong West (the launch zone), so distance scoring runs like it does on a phone there.
  v_at constant text := 'p_lat => 1.3404, p_lng => 103.7090';
  v_cases text[][];
  v_i integer;
  v_run integer;
  v_started timestamptz;
begin
  v_cases := array[
    array['suggest: (no text)',            $q$select public.catalog_suggest(null, 8)$q$],
    array['suggest: ch',                   $q$select public.catalog_suggest('ch', 8)$q$],
    array['suggest: chick',                $q$select public.catalog_suggest('chick', 8)$q$],
    array['suggest: lak',                  $q$select public.catalog_suggest('lak', 8)$q$],
    array['suggest: zqx (typo fallback)',  $q$select public.catalog_suggest('zqx', 8)$q$],
    array['dishes: chicken rice',          format($q$select public.catalog_raw_dishes_page(p_query => 'chicken rice', %s, p_sort => 'relevance', p_limit => 24)$q$, v_at)],
    array['dishes: laksa',                 format($q$select public.catalog_raw_dishes_page(p_query => 'laksa', %s, p_sort => 'relevance', p_limit => 24)$q$, v_at)],
    array['dishes: noodle',                format($q$select public.catalog_raw_dishes_page(p_query => 'noodle', %s, p_sort => 'relevance', p_limit => 24)$q$, v_at)],
    array['dishes: teh',                   format($q$select public.catalog_raw_dishes_page(p_query => 'teh', %s, p_sort => 'relevance', p_limit => 24)$q$, v_at)],
    array['stalls: chicken rice',          format($q$select public.catalog_raw_venues_page(p_query => 'chicken rice', %s, p_sort => 'relevance', p_limit => 24)$q$, v_at)],
    array['stalls: kopi',                  format($q$select public.catalog_raw_venues_page(p_query => 'kopi', %s, p_sort => 'relevance', p_limit => 24)$q$, v_at)],
    array['stall page: header',            format($q$select * from public.get_stall_header(%L)$q$, v_venue)],
    array['stall page: first menu page',   format($q$select * from public.get_stall_menu_page(%L, null, 20)$q$, v_venue)],
    array['dish page: detail',             format($q$select * from public.get_dish_detail(%L)$q$, v_dish)]
  ];
  for v_i in 1 .. array_length(v_cases, 1) loop
    for v_run in 1 .. 10 loop
      v_started := clock_timestamp();
      -- n-plus-one-ok: a timing loop runs the same call repeatedly on purpose
      execute v_cases[v_i][2];
      insert into catalog_timing values (v_i, v_cases[v_i][1], v_run, extract(epoch from clock_timestamp() - v_started) * 1000);
    end loop;
  end loop;
end;
$$;

reset role;

select label,
       round(max(ms) filter (where run = 1), 1) as first_call_ms,
       round((percentile_cont(0.5) within group (order by ms) filter (where run > 1))::numeric, 1) as p50_ms,
       round((percentile_cont(0.95) within group (order by ms) filter (where run > 1))::numeric, 1) as p95_ms,
       round(max(ms) filter (where run > 1), 1) as max_ms
from catalog_timing
group by ord, label
order by ord;

-- Is the catalog in memory? A hit ratio under 99% means reads go to disk.
select relname,
       pg_size_pretty(pg_total_relation_size(relid)) as total_size,
       round(100.0 * heap_blks_hit / nullif(heap_blks_hit + heap_blks_read, 0), 1) as heap_hit_pct,
       round(100.0 * idx_blks_hit / nullif(idx_blks_hit + idx_blks_read, 0), 1) as index_hit_pct
from pg_statio_user_tables
where relname in ('catalog_raw_dish_cards', 'catalog_raw_venue_cards', 'dishes', 'venues', 'dish_search')
order by pg_total_relation_size(relid) desc;

select name, setting, unit from pg_settings
where name in ('shared_buffers', 'effective_cache_size', 'work_mem', 'jit', 'max_connections')
order by name;
select pg_size_pretty(pg_database_size(current_database())) as database_size;

rollback;
