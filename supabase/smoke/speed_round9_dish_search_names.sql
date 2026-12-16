-- Smoke for 20261217096000_speed_round9_dish_search_names: dish search reads the per-name list and
-- answers, and old releases are removed every 10 minutes.
\set ON_ERROR_STOP on
do $$
declare v_conf text[];
begin
  if strpos(pg_get_functiondef('public.catalog_raw_dishes_page'::regproc), 'name_pairs as materialized') = 0 then
    raise exception 'round 9 change missing from catalog_raw_dishes_page';
  end if;
  select proconfig into v_conf from pg_proc where oid = 'public.catalog_raw_dishes_page'::regproc;
  if not ('jit=off' = any(v_conf)) then raise exception 'dish search still uses just-in-time compilation'; end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'catalog-prune-old-releases' and schedule = '*/10 * * * *') then
      raise exception 'old release removal is not every 10 minutes';
    end if;
  end if;
end $$;
select status, count(*) as releases from public.catalog_releases group by status order by status;
begin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
\timing on
select jsonb_array_length(public.catalog_raw_dishes_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') as dish_items;
select jsonb_array_length(public.catalog_raw_dishes_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') as dish_items_again;
select jsonb_array_length(public.catalog_raw_dishes_page(p_lat => 1.3404, p_lng => 103.7090, p_sort => 'nearby', p_limit => 24)->'items') as nearby_items;
\timing off
rollback;
\echo 'SPEED ROUND 9 SMOKE OK'
