-- Smoke for 20261217090000_speed_round3_stall_search: the setting is on and stall search answers.
\set ON_ERROR_STOP on
do $$
begin
  if not exists (
    select 1 from pg_proc p
    where p.oid = 'public.catalog_raw_venues_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text[],text[],text)'::regprocedure
      and 'enable_seqscan=off' = any(p.proconfig) and 'jit=off' = any(p.proconfig)
  ) then
    raise exception 'stall search setting missing';
  end if;
end $$;
begin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
\timing on
select jsonb_array_length(public.catalog_raw_venues_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') as stall_items;
\timing off
rollback;
\echo 'SPEED ROUND 3 SMOKE OK'
