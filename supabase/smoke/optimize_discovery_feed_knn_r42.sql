-- Read-only against staging. Fixture assertions live in the isolated race harness.
begin read only;
set local statement_timeout = '10s';

do $$
declare
  v_rpc regprocedure := 'public.get_discovery_feed_by_location(text,double precision,double precision,integer,integer,text)';
  v_names text[];
  v_types regtype[];
begin
  select p.proargnames[7:24], p.proallargtypes[7:24]::regtype[]
  into strict v_names, v_types
  from pg_proc p
  where p.oid = v_rpc and not p.prosecdef and p.provolatile = 's';

  if v_names is distinct from array[
    'venue_id','venue_name','venue_logo_url','building_id','building_name','planning_area',
    'is_open','operating_hours','distance_meters','top_dish_id','top_dish_name','top_dish_image',
    'top_dish_rating','top_dish_review_count','top_dish_price','top_dish_price_basis','cuisine_tags','rank_score'
  ] or v_types is distinct from array[
    'text','text','text','text','text','text','boolean','text','integer','text','text','text',
    'numeric','integer','numeric','text','text[]','double precision'
  ]::regtype[] then
    raise exception 'Discovery RPC result columns changed';
  end if;

  if not has_function_privilege('anon', v_rpc, 'EXECUTE')
    or not has_function_privilege('authenticated', v_rpc, 'EXECUTE')
    or not exists (select 1 from pg_index where indexrelid = to_regclass('public.idx_venues_location_gist_r39') and indisvalid) then
    raise exception 'Discovery permissions or KNN index missing';
  end if;
end;
$$;

set local role anon;
select venue_id, top_dish_id, top_dish_price_basis, rank_score
from public.get_discovery_feed_by_location(null, 1.3048, 103.8318, 3000, 5, null);
reset role;

set local role authenticated;
select venue_id, top_dish_id, top_dish_price_basis, rank_score
from public.get_discovery_feed_by_location(null, 1.3048, 103.8318, 3000, 5, null);
rollback;
