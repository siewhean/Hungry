-- Smoke check for 20261127010000_optimize_discovery_feed_150k_r39.sql
do $$
declare
  v_col_count integer;
begin
  select count(*) into v_col_count
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'get_discovery_feed_by_location';

  if v_col_count <> 1 then
    raise exception 'Expected single public.get_discovery_feed_by_location overload, found %', v_col_count;
  end if;
end
$$;

select venue_id, top_dish_id, top_dish_price_basis, rank_score
from public.get_discovery_feed_by_location(null, 1.3048, 103.8318, 3000, 5, null);
