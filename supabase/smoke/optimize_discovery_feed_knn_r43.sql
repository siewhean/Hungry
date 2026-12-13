-- Read-only smoke verification for R43 custom-plan forcing and KNN stability.
begin read only;
set local statement_timeout = '10s';

do $$
declare
  v_cand regprocedure := 'public.catalog_discovery_candidate_venues_r42(text,geography,double precision,integer,text)';
  v_feed regprocedure := 'public.get_discovery_feed_by_location(text,double precision,double precision,integer,integer,text)';
  v_cand_cfg text[];
  v_feed_cfg text[];
begin
  select proconfig into strict v_cand_cfg from pg_proc where oid = v_cand;
  select proconfig into strict v_feed_cfg from pg_proc where oid = v_feed;

  if not ('plan_cache_mode=force_custom_plan' = any(coalesce(v_cand_cfg, '{}'::text[])))
     or not ('plan_cache_mode=force_custom_plan' = any(coalesce(v_feed_cfg, '{}'::text[]))) then
    raise exception 'R43 force_custom_plan setting missing';
  end if;
end;
$$;

set local role authenticated;
select venue_id, top_dish_id, top_dish_price_basis, rank_score
from public.get_discovery_feed_by_location(null, 1.282, 103.846, 30000, 10, null);
reset role;
rollback;
