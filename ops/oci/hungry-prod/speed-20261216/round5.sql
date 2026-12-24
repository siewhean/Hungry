-- Speed round 5 on the live database: the Home feed checks fewer dishes. The same transaction runs
-- eight feeds before and after the change and stops, changing nothing, if any answer differs.
-- Undo: supabase/rollbacks/20261217092000_speed_round5_home_feed.down.sql.
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '10s';
set local statement_timeout = '5min';
select set_config('request.jwt.claims', '{"role":"anon"}', true);
create temp table r5_cases(n int, args text, before_result jsonb, before_ms numeric, after_ms numeric) on commit drop;
insert into r5_cases(n, args) values
 (1, $$p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 3000, p_limit => 10$$),
 (2, $$p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 3000, p_limit => 100$$),
 (3, $$p_lat => 1.2840, p_lng => 103.8510, p_radius_meters => 3000, p_limit => 10$$),
 (4, $$p_lat => 1.3521, p_lng => 103.9440, p_radius_meters => 3000, p_limit => 50$$),
 (5, $$p_lat => 1.4360, p_lng => 103.7860, p_radius_meters => 5000, p_limit => 10$$),
 (6, $$p_lat => 1.3000, p_lng => 103.8000, p_radius_meters => 1000, p_limit => 10$$),
 (7, $$p_area_name => 'Jurong West', p_limit => 10$$),
 (8, $$p_area_name => 'Tampines', p_limit => 50$$);
do $$
declare r record; v jsonb; t0 timestamptz;
begin
  for r in select * from r5_cases order by n loop
    t0 := clock_timestamp();
    execute format('select coalesce(jsonb_agg(to_jsonb(f)), ''[]'') from public.get_discovery_feed_by_location(%s) f', r.args) into v;
    update r5_cases set before_result = v, before_ms = round(extract(epoch from clock_timestamp() - t0) * 1000) where n = r.n;
  end loop;
end $$;
\ir 20261217092000_speed_round5_home_feed.sql
do $$
declare r record; v jsonb; t0 timestamptz; ms numeric;
begin
  for r in select * from r5_cases order by n loop
    t0 := clock_timestamp();
    execute format('select coalesce(jsonb_agg(to_jsonb(f)), ''[]'') from public.get_discovery_feed_by_location(%s) f', r.args) into v;
    ms := round(extract(epoch from clock_timestamp() - t0) * 1000);
    if v is distinct from r.before_result then
      raise exception 'feed % gives a different answer after round 5; nothing was changed', r.n;
    end if;
    raise notice 'feed % same answer (% stalls), % ms before, % ms after', r.n, jsonb_array_length(v), r.before_ms, ms;
  end loop;
end $$;
insert into supabase_migrations.schema_migrations (version, name)
values ('20261217092000', 'speed_round5_home_feed') on conflict do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261217092000') is distinct from 'speed_round5_home_feed' then
    raise exception 'migration version 20261217092000 is already used by another migration';
  end if;
end $$;
commit;
\ir speed_round5_home_feed.sql
\echo 'ROUND 5 APPLIED'
