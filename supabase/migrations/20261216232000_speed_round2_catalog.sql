-- smoke: supabase/smoke/speed_round2_catalog.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead, checked first in a rolled-back trial.
-- Speed audit 2026-12-16, round 2 (thread "Speed up data loading across the Hungry app").
-- The live audit found: "Nearest" dish lists took 26 s (every card of the release was measured and
-- sorted), the database keeps 5 full copies of the catalog (1.5 million dish cards, 4.2 GB, in a
-- 2 GB database container), and two large indexes were never used in 10 days.
--
-- 1. Release-scoped location index on dish and stall cards: a "nearest" lookup or a radius search
--    walks only the live release's cards instead of all stored copies.
-- 2. catalog_raw_dishes_page, "Nearest" with no typed words: first finds how far away the 1,500th
--    nearest card is (an index walk), and looks only within that distance. If that holds fewer than
--    100 matches (a sparse filter such as price), it widens to 15,000 cards, then to everything, so
--    results and counts are unchanged. Dietary and food-type filters skip the bound (they match too
--    few cards for it to help). Patched in place from the live body (as 20261215150000 did).
-- 3. Drops two indexes the live database never used (release, rating) on dish and stall cards
--    (525 MB). The quality order uses catalog_raw_*_quality_score_idx.
-- Old releases are removed by ops/oci/hungry-prod/speed-20261216/prune_releases.sql (not here:
-- deleting hundreds of thousands of rows does not belong in a migration transaction).
-- Rollback: supabase/rollbacks/20261216232000_speed_round2_catalog.down.sql.

set local lock_timeout = '10s';

-- Checked first, so a re-run (or ops/oci/hungry-prod/speed-20261216/finish.sql, which builds them
-- concurrently) takes no table lock here.
do $idx$
begin
  if to_regclass('public.catalog_raw_dish_cards_release_location_gist') is null then
    create index catalog_raw_dish_cards_release_location_gist
      on public.catalog_raw_dish_cards using gist (release_id, listing_location);
  end if;
  if to_regclass('public.catalog_raw_venue_cards_release_location_gist') is null then
    create index catalog_raw_venue_cards_release_location_gist
      on public.catalog_raw_venue_cards using gist (release_id, listing_location);
  end if;
end;
$idx$;

drop index if exists public.catalog_raw_dish_cards_release_quality_idx;
drop index if exists public.catalog_raw_venue_cards_release_quality_idx;

do $patch$
declare
  v_fn constant regprocedure := 'public.catalog_raw_dishes_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text,text[],text[],text)'::regprocedure;
  v_def text := pg_get_functiondef(v_fn);
  v_old text;
  v_new text;
begin
  if position('v_near_bound' in v_def) > 0 then
    return;
  end if;
  for v_old, v_new in
    select old_fragment, new_fragment from (values
      (1, $old$  v_like text;$old$, $new$  v_like text;
  -- "Nearest" lists look only as far as the v_near_k-th nearest card (speed audit 2026-12-16).
  v_near_bound double precision;
  v_near_k integer := 1500;$new$),
      (2, $old$  with name_hit_venues as materialized ($old$, $new$  <<near_retry>>
  loop
  v_near_bound := null;
  if v_near_k is not null and p_sort = 'nearby' and v_n = 0 and p_lat is not null and p_lng is not null
     and p_venue_id is null and p_building_id is null and not v_halal_filter
     -- Dietary and food filters match few cards, so a bound rarely holds 100 of them: skip it.
     and cardinality(coalesce(p_dietary_flags, '{}')) = 0 and cardinality(v_food_patterns) = 0 then
    select st_distance(k.listing_location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography)
    into v_near_bound
    from public.catalog_raw_dish_cards k
    where k.release_id = v_release
      and (v_cursor is null
           or st_distance(k.listing_location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography)::integer
              >= (v_cursor->>'distance')::integer)
    order by k.listing_location <-> st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography
    offset v_near_k - 1
    limit 1;
    -- A radius smaller than the bound already limits the search.
    if v_near_bound is not null and p_radius_meters is not null and v_near_bound >= p_radius_meters then
      v_near_bound := null;
    end if;
    if v_near_bound is not null then
      v_near_bound := v_near_bound + 1;
    end if;
  end if;
  with name_hit_venues as materialized ($new$),
      (3, $old$      and (p_building_id is null or c.building_id = p_building_id)$old$, $new$      and (p_building_id is null or c.building_id = p_building_id)
      and (v_near_bound is null or st_dwithin(c.listing_location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, v_near_bound))$new$),
      (4, $old$  into v_items, v_count, v_next, v_match_count, v_halal_unknown
  from visible;$old$, $new$  into v_items, v_count, v_next, v_match_count, v_halal_unknown
  from visible;
  -- 100 or more matches inside the bound: the page, its cursor and the capped count are exact.
  exit near_retry when v_near_bound is null or coalesce(v_match_count, 0) >= 100;
  v_near_k := case when v_near_k < 15000 then v_near_k * 10 end;
  end loop near_retry;$new$)
    ) fragments(position, old_fragment, new_fragment)
    order by position
  loop
    if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
      raise exception 'catalog_raw_dishes_page: speed patch fragment missing or duplicated: %', left(v_old, 80);
    end if;
    v_def := replace(v_def, v_old, v_new);
  end loop;
  execute v_def;
end;
$patch$;

notify pgrst, 'reload schema';
