-- Smoke for 20261224130000_discovery_feed_candidate_scaling.sql
\set ON_ERROR_STOP on
do $$
declare
  v_def text := pg_get_functiondef(
    'public.get_discovery_feed_by_location(text,double precision,double precision,integer,integer,text)'::regprocedure
  );
begin
  assert strpos(v_def, 'v_candidate_limit integer := least(greatest(v_limit * 3, 30), 150);') > 0,
    'get_discovery_feed_by_location must scale v_candidate_limit with p_limit (30..150)';
end $$;
