-- Smoke check for 20270101014000_top_picks_verified_dietary_claims.sql
\set ON_ERROR_STOP on
do $$
declare
  rpc regprocedure := 'public.get_top_picks_nearby_v1(double precision,double precision,integer,text,text[],numeric,text[],integer,integer)'::regprocedure;
  dummy_count integer;
begin
  if not exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'idx_dish_dietary_claims_venue_req_verified'
  ) then
    raise exception 'Missing partial index idx_dish_dietary_claims_venue_req_verified';
  end if;

  if position('verified_claim_priority' in pg_get_functiondef(rpc)) = 0 then
    raise exception 'get_top_picks_nearby_v1 not updated with verified_claim_priority';
  end if;

  if not has_function_privilege('anon', rpc, 'EXECUTE')
    or not has_function_privilege('authenticated', rpc, 'EXECUTE')
    or not has_function_privilege('service_role', rpc, 'EXECUTE') then
    raise exception 'Missing get_top_picks_nearby_v1 EXECUTE grant';
  end if;

  select count(*) into dummy_count
  from public.get_top_picks_nearby_v1(
    1.3376, 103.6973, 1000, 'lunch', ARRAY['halal','beef_free']::text[], NULL, '{}', 3, 36
  );
end;
$$;
