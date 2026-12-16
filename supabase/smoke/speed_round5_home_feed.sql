-- Smoke for 20261217092000_speed_round5_home_feed: the change is in and the Home feed answers.
\set ON_ERROR_STOP on
do $$
begin
  if strpos(pg_get_functiondef('public.get_discovery_feed_by_location(text,double precision,double precision,integer,integer,text)'::regprocedure), 'checked for publication in that order') = 0 then
    raise exception 'round 5 change missing from get_discovery_feed_by_location';
  end if;
end $$;
begin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
\timing on
select count(*) as feed_items from public.get_discovery_feed_by_location(p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 3000, p_limit => 10);
\timing off
rollback;
\echo 'SPEED ROUND 5 SMOKE OK'
