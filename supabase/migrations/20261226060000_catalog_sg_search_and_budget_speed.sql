-- smoke: supabase/smoke/catalog_sg_search_and_budget_speed.sql
-- Phase 3 (/goal speed pass): Sub-350ms SG-wide text search, Budget <=$8 browse, and Top Picks.
--   Zero new tables or indexes (zero extra disk used on 4 GB catalog_raw_dish_cards).
--   1. catalog_raw_dishes_page:
--      - Path 1 (nearby browse / Budget <=$8): start KNN v_venue_k at 25 (25->75->225->900)
--        and push v.min_price <= p_max_price into near_venues.
--      - Path 2 (SG-wide text search): drive catalog_raw_dish_cards via existing
--        release_name_trgm_idx + btree food_type + venue_name_ids instead of fetching 100k+
--        unrelated dishes from 800+ venues matching one popular dish.
--   2. get_top_picks_nearby_v1:
--      - Move whole_hold check after distance ordering / inside the early-stopped LIMIT loop.
--      - Give dietary branch (Branch 2) the same distance-ordered LATERAL + LIMIT (v_limit * 2)
--        early stop as Branch 1 (fixes 10s cold Orchard halal scan across 1,907 venues).
-- Rollback: supabase/rollbacks/20261226060000_catalog_sg_search_and_budget_speed.down.sql

CREATE OR REPLACE FUNCTION public.catalog_raw_dishes_page(p_query text DEFAULT NULL::text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_radius_meters integer DEFAULT NULL::integer, p_cuisine_tags text[] DEFAULT '{}'::text[], p_dietary_flags text[] DEFAULT '{}'::text[], p_max_price numeric DEFAULT NULL::numeric, p_open_only boolean DEFAULT false, p_sort text DEFAULT 'quality'::text, p_cursor text DEFAULT NULL::text, p_release_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 24, p_venue_id text DEFAULT NULL::text, p_building_types text[] DEFAULT '{}'::text[], p_food_keywords text[] DEFAULT '{}'::text[], p_building_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
 SET plan_cache_mode TO 'force_custom_plan'
 SET jit TO 'off'
AS $function$
declare
  v_release uuid; v_cursor jsonb; v_fingerprint text; v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 50);
  v_items jsonb; v_next text; v_count integer; v_match_count integer;
  v_raw_query text := left(nullif(trim(coalesce(p_query, '')), ''), 80);
  v_unit text := app_private.catalog_search_unit(substring(v_raw_query from app_private.catalog_search_unit_pattern()));
  v_query text := case when v_unit is null then v_raw_query
    else nullif(trim(regexp_replace(v_raw_query, app_private.catalog_search_unit_pattern(), ' ', 'i')), '') end;
  v_like text;
  v_point geography;
  v_halal_filter boolean := 'halal' = any(coalesce(p_dietary_flags, '{}'));
  v_dietary_non_halal text[] := array_remove(coalesce(p_dietary_flags, '{}'), 'halal');
  v_halal_unknown integer;
  v_food_patterns text[];
  v_totals jsonb;
  v_slots integer[]; v_variants text[]; v_weights double precision[]; v_n integer := 0;
  v_tok1 text; v_tok2 text; v_tok3 text; v_tok4 text;
  v_pat1 text[]; v_pat2 text[]; v_pat3 text[]; v_pat4 text[];
  v_tsq tsquery := null;
  v_try_fts boolean := false;
  v_venue_k integer := 25;
  v_venue_got integer := 0;
  v_use_venue_knn boolean := false;
  v_scoped_venue_ids text[] := null;
  v_sg_fast boolean := false;
  v_hit_food_types text[] := null;
  v_venue_name_ids text[] := null;
begin
  perform public.catalog_raw_require_authenticated();
  v_release := public.catalog_raw_release_for_read(p_release_id);
  v_totals := (select jsonb_build_object('venues', venue_total, 'dishes', dish_total) from public.catalog_releases where id = v_release);

  if v_query is not null and char_length(v_query) < 2 then
    return jsonb_build_object('items', '[]'::jsonb, 'next_cursor', null, 'release_id', v_release, 'match_count', 0, 'totals', v_totals);
  end if;

  if p_lat is not null and p_lng is not null then
    v_point := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  end if;

  v_like := '%' || replace(replace(replace(coalesce(v_query, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  if v_query is not null then
    select coalesce(array_agg(t.slot order by t.slot, t.variant), '{}'), coalesce(array_agg(t.variant order by t.slot, t.variant), '{}'),
      coalesce(array_agg(t.weight order by t.slot, t.variant), '{}'), coalesce(max(t.slot), 0),
      max(t.variant) filter (where t.slot = 1 and t.is_token), max(t.variant) filter (where t.slot = 2 and t.is_token),
      max(t.variant) filter (where t.slot = 3 and t.is_token), max(t.variant) filter (where t.slot = 4 and t.is_token),
      array_agg(t.pattern) filter (where t.slot = 1), array_agg(t.pattern) filter (where t.slot = 2),
      array_agg(t.pattern) filter (where t.slot = 3), array_agg(t.pattern) filter (where t.slot = 4)
    into v_slots, v_variants, v_weights, v_n, v_tok1, v_tok2, v_tok3, v_tok4, v_pat1, v_pat2, v_pat3, v_pat4
    from app_private.catalog_search_terms(v_query) t;
    if v_n = 0 then
      return jsonb_build_object('items', '[]'::jsonb, 'next_cursor', null, 'release_id', v_release, 'match_count', 0, 'totals', v_totals);
    end if;
    v_tsq := app_private.catalog_fts_query(v_slots, v_variants, v_n);
    v_try_fts := v_tsq is not null;
  end if;

  v_food_patterns := coalesce((
    select array_agg('%' || replace(replace(replace(k.keyword, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    from (
      select left(trim(raw.keyword), 40) as keyword
      from unnest(coalesce(p_food_keywords, '{}')) as raw(keyword)
      where nullif(trim(raw.keyword), '') is not null
      limit 12
    ) k
  ), '{}');

  v_fingerprint := md5(concat_ws('|', coalesce(lower(v_raw_query), ''), coalesce(p_lat::text, ''), coalesce(p_lng::text, ''), coalesce(p_radius_meters::text, ''), array_to_string(coalesce(p_cuisine_tags, '{}'), ','), array_to_string(coalesce(p_dietary_flags, '{}'), ','), array_to_string(coalesce(p_building_types, '{}'), ','), array_to_string(v_food_patterns, ','), coalesce(p_max_price::text, ''), p_open_only::text, p_sort, coalesce(p_venue_id, ''), coalesce(p_building_id, '')));
  v_cursor := case when p_cursor is null then null else public.catalog_raw_cursor_value(p_cursor) end;
  if v_cursor is not null and (v_cursor->>'release_id')::uuid <> v_release then raise exception 'catalog cursor release mismatch' using errcode = '22023'; end if;
  if v_cursor is not null and v_cursor->>'fingerprint' <> v_fingerprint then raise exception 'catalog cursor query mismatch' using errcode = '22023'; end if;

  -- Search home "Dishes to Discover" fast path (unchanged)
  if v_cursor is null and v_n = 0 and v_query is null and p_sort not in ('nearby', 'relevance', 'price')
     and p_lat is null and p_lng is null and p_radius_meters is null
     and cardinality(coalesce(p_cuisine_tags, '{}')) = 0 and cardinality(coalesce(p_dietary_flags, '{}')) = 0
     and cardinality(coalesce(p_building_types, '{}')) = 0 and cardinality(v_food_patterns) = 0
     and p_max_price is null and not coalesce(p_open_only, false) and p_venue_id is null and p_building_id is null
     and v_unit is null and v_limit = 3 and p_sort = 'quality' then
    select jsonb_build_object(
      'items', coalesce(jsonb_agg(
        (to_jsonb(f) - 'listing_location' - 'quality_score')
          || jsonb_build_object('distance_meters', null)
          || case when dtv.dish_id is not null then jsonb_build_object(
               'taste_vector', jsonb_build_object('sweet', dtv.sweet, 'spicy', dtv.spicy, 'sour', dtv.sour, 'salty', dtv.salty, 'rich', dtv.rich, 'aromatic', dtv.aromatic),
               'taste_confidence', case when coalesce(dtv.source, 'default') = 'default' then 0 else coalesce(dtv.confidence, 0) end,
               'taste_source', coalesce(dtv.source, 'default')
             ) else '{}'::jsonb end
        order by coalesce(f.quality_score, -1) desc, f.review_count desc, f.id), '[]'::jsonb),
      'next_cursor', null, 'release_id', v_release,
      'match_count', least(coalesce((v_totals->>'dishes')::integer, 0), 100), 'totals', v_totals)
    into v_items
    from (
      select c.*
      from public.catalog_release_highlights h
      join public.catalog_raw_dish_cards c
        on c.release_id = v_release and c.id in (select jsonb_array_elements_text(h.featured_dishes))
      where h.release_id = v_release
      order by coalesce(c.quality_score, -1) desc, c.review_count desc, c.id
      limit v_limit
    ) f
    left join public.dish_taste_vectors dtv on dtv.dish_id = f.id;
    if jsonb_array_length(v_items->'items') > 0 then return v_items; end if;
  end if;

  -- Path 1: Venue-first GiST KNN for Home nearby browse (replaces OFFSET 1499 on 4 GB table)
  v_use_venue_knn := (
    v_n = 0 and v_query is null and p_sort = 'nearby' and v_point is not null
    and p_venue_id is null and p_building_id is null and v_unit is null and not v_halal_filter
  );

  if v_use_venue_knn then
    <<venue_knn_loop>>
    loop
      with near_venues as materialized (
        select v.id as venue_id
        from public.catalog_raw_venue_cards v
        where v.release_id = v_release
          and (p_radius_meters is null or st_dwithin(v.listing_location, v_point, p_radius_meters))
          and (cardinality(coalesce(p_building_types, '{}')) = 0 or v.building_type = any(p_building_types))
          and (not p_open_only or v.is_open)
          and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or v.cuisine_tags && p_cuisine_tags)
          and (cardinality(v_dietary_non_halal) = 0 or v.dietary_flags @> v_dietary_non_halal)
          and (p_max_price is null or v.min_price <= p_max_price)
          and v.menu_count > 0
          and (
            v_cursor is null
            or st_distance(v.listing_location, v_point)::integer >= coalesce((v_cursor->>'distance')::integer, -1)
          )
        order by v.listing_location <-> v_point
        limit v_venue_k
      ),
      candidates as materialized (
        select c.*,
          coalesce(st_distance(c.listing_location, v_point)::integer, 2147483647) as computed_distance,
          coalesce(c.price, 1000000)::double precision as price_key
        from near_venues nv
        join public.catalog_raw_dish_cards c on c.release_id = v_release and c.venue_id = nv.venue_id
        where (cardinality(coalesce(p_building_types, '{}')) = 0 or c.building_type = any(p_building_types))
          and (not p_open_only or c.is_open)
          and (p_max_price is null or c.price <= p_max_price)
          and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or c.cuisine_tags && p_cuisine_tags)
          and c.dietary_flags @> v_dietary_non_halal
          and (not (coalesce(p_dietary_flags, '{}') && array['vegetarian', 'vegan']::text[])
               or cardinality(v_food_patterns) > 0
               or c.food_category is distinct from 'Drinks')
          and (cardinality(v_food_patterns) = 0 or c.food_type ilike any(v_food_patterns) or c.food_category ilike any(v_food_patterns) or c.name ilike any(v_food_patterns))
          and (p_radius_meters is null or st_dwithin(c.listing_location, v_point, p_radius_meters))
      ),
      dish_keys as materialized (
        select c.id,
          coalesce(nullif(btrim(regexp_replace(lower(coalesce(c.venue_name, '')), '[[:space:][:punct:]™®©]+', ' ', 'g')), ''), c.venue_id) as k_stall,
          coalesce(nullif(lower(regexp_replace(c.name, '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.id) as k_dish
        from candidates c
      ),
      kept_ids as materialized (
        select distinct on (k.k_stall, k.k_dish) c.id
        from candidates c
        join dish_keys k on k.id = c.id
        order by k.k_stall, k.k_dish, c.computed_distance, c.id
      ),
      one_per_brand as materialized (
        select c.* from candidates c where c.id in (select id from kept_ids)
      ),
      page as materialized (
        select * from one_per_brand c
        where v_cursor is null
          or c.computed_distance > coalesce((v_cursor->>'distance')::integer, -1)
          or (c.computed_distance = (v_cursor->>'distance')::integer and c.id > v_cursor->>'id')
        order by c.computed_distance asc, c.id asc
        limit v_limit + 1
      ),
      visible as (select * from page limit v_limit),
      tail as (select * from page offset v_limit limit 1),
      cursor_row as (
        select * from visible where exists (select 1 from tail)
        order by computed_distance desc, id desc limit 1
      )
      select
        (select count(*)::integer from near_venues),
        coalesce((
          select jsonb_agg(
            (to_jsonb(vis) - 'listing_location' - 'computed_distance' - 'price_key' - 'quality_score')
              || jsonb_build_object('distance_meters', nullif(vis.computed_distance, 2147483647))
              || case when dtv.dish_id is not null then jsonb_build_object(
                   'taste_vector', jsonb_build_object('sweet', dtv.sweet, 'spicy', dtv.spicy, 'sour', dtv.sour, 'salty', dtv.salty, 'rich', dtv.rich, 'aromatic', dtv.aromatic),
                   'taste_confidence', case when coalesce(dtv.source, 'default') = 'default' then 0 else coalesce(dtv.confidence, 0) end,
                   'taste_source', coalesce(dtv.source, 'default')
                 ) else '{}'::jsonb end
            order by vis.computed_distance asc, vis.id asc
          )
          from visible vis
          left join public.dish_taste_vectors dtv on dtv.dish_id = vis.id
        ), '[]'::jsonb),
        (select public.catalog_raw_cursor(jsonb_build_object('release_id', v_release, 'fingerprint', v_fingerprint, 'id', id, 'distance', computed_distance, 'review_count', review_count, 'score', computed_distance)) from cursor_row),
        (select count(*)::integer from (select 1 from one_per_brand limit 100) capped)
      into v_venue_got, v_items, v_next, v_match_count;

      exit venue_knn_loop when coalesce(v_match_count, 0) >= 100 or v_venue_got < v_venue_k or v_venue_k >= 900;
      v_venue_k := case when v_venue_k = 25 then 75 when v_venue_k = 75 then 225 else 900 end;
    end loop venue_knn_loop;

    return jsonb_build_object('items', v_items, 'next_cursor', v_next, 'release_id', v_release, 'match_count', v_match_count, 'totals', v_totals, 'halal_unconfirmed_count', null);
  end if;

  -- Path 2: FTS-first text search (with spatial venue-first narrowing + trigram fallback for typos)
  <<search_mode>>
  loop
    v_scoped_venue_ids := null;
    v_sg_fast := false;
    v_hit_food_types := '{}'::text[];
    v_venue_name_ids := '{}'::text[];
    if p_venue_id is null and p_building_id is null and v_unit is null then
      if v_n > 0 and v_try_fts and (v_point is null or p_radius_meters is null) then
        v_sg_fast := true;
        select coalesce(array_agg(distinct n.food_type), '{}'::text[])
        into v_hit_food_types
        from public.catalog_dish_search_names n
        where n.release_id = v_release
          and n.food_type is not null
          and (
            (v_n < 1 or n.food_type ilike any(v_pat1))
            and (v_n < 2 or n.food_type ilike any(v_pat2))
          );
        select coalesce(array_agg(v.id), '{}'::text[])
        into v_venue_name_ids
        from public.catalog_raw_venue_cards v
        where v.release_id = v_release
          and to_tsvector('simple', coalesce(v.name, '') || ' ' || coalesce(v.building_name, '')) @@ v_tsq;
        if cardinality(v_venue_name_ids) > 250 then
          v_venue_name_ids := (select array_agg(x) from (select unnest(v_venue_name_ids) as x limit 250) lim);
        end if;
      elsif v_n > 0 and v_try_fts then
        select coalesce(array_agg(sv.venue_id), '{}'::text[])
        into v_scoped_venue_ids
        from (
          select distinct u.venue_id
          from public.catalog_dish_search_names n
          cross join lateral unnest(n.venue_ids) as u(venue_id)
          where n.release_id = v_release
            and to_tsvector('simple', coalesce(n.name, '') || ' ' || coalesce(n.food_type, '')) @@ v_tsq
          union
          select v.id as venue_id
          from public.catalog_raw_venue_cards v
          where v.release_id = v_release
            and to_tsvector('simple', coalesce(v.name, '') || ' ' || coalesce(v.building_name, '')) @@ v_tsq
        ) sv
        where (
          (v_point is null or p_radius_meters is null)
          or sv.venue_id in (
            select v.id
            from public.catalog_raw_venue_cards v
            where v.release_id = v_release
              and st_dwithin(v.listing_location, v_point, p_radius_meters)
              and (cardinality(coalesce(p_building_types, '{}')) = 0 or v.building_type = any(p_building_types))
              and (not p_open_only or v.is_open)
              and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or v.cuisine_tags && p_cuisine_tags)
              and (cardinality(v_dietary_non_halal) = 0 or v.dietary_flags @> v_dietary_non_halal)
              and v.menu_count > 0
          )
        );
        if cardinality(v_scoped_venue_ids) = 0 then
          v_items := '[]'::jsonb;
          v_count := 0;
          v_next := null;
          v_match_count := 0;
          v_halal_unknown := 0;
          exit search_mode when v_cursor is not null;
          v_try_fts := false;
          continue search_mode;
        end if;
      elsif v_n = 0 and v_point is not null and p_radius_meters is not null then
        select coalesce(array_agg(v.id), '{}'::text[])
        into v_scoped_venue_ids
        from public.catalog_raw_venue_cards v
        where v.release_id = v_release
          and st_dwithin(v.listing_location, v_point, p_radius_meters)
          and (cardinality(coalesce(p_building_types, '{}')) = 0 or v.building_type = any(p_building_types))
          and (not p_open_only or v.is_open)
          and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or v.cuisine_tags && p_cuisine_tags)
          and (cardinality(v_dietary_non_halal) = 0 or v.dietary_flags @> v_dietary_non_halal)
          and (p_max_price is null or v.min_price <= p_max_price)
          and v.menu_count > 0;
        if cardinality(v_scoped_venue_ids) = 0 then
          v_items := '[]'::jsonb;
          v_count := 0;
          v_next := null;
          v_match_count := 0;
          v_halal_unknown := 0;
          exit search_mode;
        end if;
      end if;
    end if;

    with fts_name_pairs as materialized (
      select n.name, n.food_type, n.venue_ids, s.scores,
        s.scores[1] > 0 and (select 0.4 * max(w) < 0.6 * min(w) from unnest(v_weights) as w) as final_score
      from public.catalog_dish_search_names n
      cross join lateral (
        select app_private.catalog_text_match(v_slots, v_variants, v_weights, v_n, n.name, n.food_type, null, null) as scores
        offset 0
      ) s
      where v_n > 0 and n.release_id = v_release
        and (
          (v_try_fts and to_tsvector('simple', coalesce(n.name, '') || ' ' || coalesce(n.food_type, '')) @@ v_tsq)
          or (not v_try_fts
            and (v_n < 1 or n.name ilike any(v_pat1) or n.food_type ilike any(v_pat1) or v_tok1 <% n.name or v_tok1 <% n.food_type)
            and (v_n < 2 or n.name ilike any(v_pat2) or n.food_type ilike any(v_pat2) or v_tok2 <% n.name or v_tok2 <% n.food_type)
            and (v_n < 3 or n.name ilike any(v_pat3) or n.food_type ilike any(v_pat3) or v_tok3 <% n.name or v_tok3 <% n.food_type)
            and (v_n < 4 or n.name ilike any(v_pat4) or n.food_type ilike any(v_pat4) or v_tok4 <% n.name or v_tok4 <% n.food_type))
        )
    ),
    name_hit_venues as materialized (
      select distinct u.venue_id
      from fts_name_pairs p
      cross join lateral unnest(p.venue_ids) as u(venue_id)
      where p.scores[1] > 0
    ),
    venue_text_hits as materialized (
      select v.id as venue_id
      from public.catalog_raw_venue_cards v
      where v_n > 0 and v_try_fts
        and v.release_id = v_release
        and to_tsvector('simple', coalesce(v.name, '') || ' ' || coalesce(v.building_name, '')) @@ v_tsq
    ),
    nearby_allowed_venues as (
      select v.id as venue_id
      from public.catalog_raw_venue_cards v
      where v_point is not null and p_radius_meters is not null
        and v.release_id = v_release
        and st_dwithin(v.listing_location, v_point, p_radius_meters)
        and (v_n = 0 or not v_try_fts
          or v.id in (select venue_id from name_hit_venues)
          or v.id in (select venue_id from venue_text_hits))
    ),
    raw_candidates as materialized (
      select c.*,
        case d.dietary_status->'flags'->>'halal'
          when 'yes' then true
          when 'no' then false
          else c.dietary_flags @> array['halal']::text[]
        end is true as search_halal_confirmed,
        (c.dietary_flags @> array['halal']::text[] or d.dietary_status->'flags'->>'halal' in ('yes', 'no')) is not true as search_halal_unknown,
        coalesce(st_distance(c.listing_location, v_point)::integer, 2147483647) as computed_distance,
        coalesce(c.price, 1000000)::double precision as price_key,
        round((case when v_query is null then 0::double precision
          else m.scores[2]
            + case when lower(c.name) = lower(v_query) then 0.1 when c.name ilike v_like then 0.05 else 0 end
            + coalesce(0.15 * exp(-st_distance(c.listing_location, v_point) / 3000.0), 0)
            + 0.04 * least(ln(1 + greatest(c.review_count, 0)::double precision) / ln(51::double precision), 1)
            + 0.03 * least(greatest(c.rating, 0)::double precision, 5) / 5
            + case when c.verification_status in ('verified', 'approved') then 0.02 else 0 end
            + case when c.image_url is not null then 0.01 else 0 end end)::numeric, 6)::double precision as relevance
      from (
        select c0.*
        from unnest(v_scoped_venue_ids) as sv(venue_id)
        join public.catalog_raw_dish_cards c0
          on c0.release_id = v_release and c0.venue_id = sv.venue_id
        where not v_sg_fast and v_scoped_venue_ids is not null
        union all
        select * from (
          select distinct on (sgu.id) sgu.*
          from (
            select c0.*
            from public.catalog_raw_dish_cards c0
            where v_sg_fast and c0.release_id = v_release
              and c0.name ilike any(v_pat1)
              and (v_n < 2 or c0.name ilike any(v_pat2) or c0.food_type ilike any(v_pat2))
            union all
            select c0.*
            from public.catalog_raw_dish_cards c0
            where v_sg_fast and cardinality(v_hit_food_types) > 0
              and c0.release_id = v_release
              and c0.food_type = any(v_hit_food_types)
            union all
            select c0.*
            from unnest(v_venue_name_ids) as sv(venue_id)
            join public.catalog_raw_dish_cards c0
              on c0.release_id = v_release and c0.venue_id = sv.venue_id
            where v_sg_fast and cardinality(v_venue_name_ids) > 0
          ) sgu
          order by sgu.id
        ) sg_dedup
        union all
        select c0.*
        from public.catalog_raw_dish_cards c0
        where not v_sg_fast and v_scoped_venue_ids is null and c0.release_id = v_release
      ) c
      left join name_hit_venues nh on nh.venue_id = c.venue_id
      left join fts_name_pairs hs on hs.final_score and hs.name = c.name and hs.food_type is not distinct from c.food_type
      left join public.dishes d on v_halal_filter and d.id = c.id
      cross join lateral (
        select case when v_n = 0 then array[0, 0]::double precision[]
          when hs.name is not null then hs.scores
          else app_private.catalog_text_match(v_slots, v_variants, v_weights, v_n, c.name, c.food_type, c.venue_name, c.building_name) end as scores
        offset 0
      ) m
      where (p_venue_id is null or c.venue_id = p_venue_id)
        and (p_building_id is null or c.building_id = p_building_id)
        and (
          v_point is null or p_radius_meters is null or p_venue_id is not null or p_building_id is not null
          or v_scoped_venue_ids is not null
          or c.venue_id in (select venue_id from nearby_allowed_venues)
        )
        and (v_unit is null or c.venue_id in (
          select unit_stall.id from public.catalog_raw_venue_cards unit_stall
          where unit_stall.release_id = v_release
            and app_private.catalog_search_unit(unit_stall.unit_number) = v_unit
        ))
        and (cardinality(coalesce(p_building_types, '{}')) = 0 or c.building_type = any(p_building_types))
        and (p_open_only = false or c.is_open)
        and (p_max_price is null or c.price <= p_max_price)
        and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or c.cuisine_tags && p_cuisine_tags)
        and c.dietary_flags @> v_dietary_non_halal
        and (not (coalesce(p_dietary_flags, '{}') && array['vegetarian', 'vegan']::text[])
             or v_query is not null or cardinality(v_food_patterns) > 0
             or c.food_category is distinct from 'Drinks')
        and (cardinality(v_food_patterns) = 0 or c.food_type ilike any(v_food_patterns) or c.food_category ilike any(v_food_patterns) or c.name ilike any(v_food_patterns))
        and (v_n = 0 or (
          (
            v_try_fts and (
              v_sg_fast
              or hs.name is not null
              or (nh.venue_id is not null and exists (
                select 1 from fts_name_pairs fp
                where fp.scores[1] > 0 and fp.name = c.name and fp.food_type is not distinct from c.food_type
              ))
              or (nh.venue_id is null and c.venue_id in (select venue_id from venue_text_hits))
            )
          )
          or (
            not v_try_fts
            and (v_n < 1 or c.name ilike any(v_pat1) or c.food_type ilike any(v_pat1) or c.venue_name ilike any(v_pat1) or c.building_name ilike any(v_pat1)
              or v_tok1 <% c.name or v_tok1 <% c.food_type or v_tok1 <% c.venue_name or v_tok1 <% c.building_name)
            and (v_n < 2 or c.name ilike any(v_pat2) or c.food_type ilike any(v_pat2) or c.venue_name ilike any(v_pat2) or c.building_name ilike any(v_pat2)
              or v_tok2 <% c.name or v_tok2 <% c.food_type or v_tok2 <% c.venue_name or v_tok2 <% c.building_name)
            and (v_n < 3 or c.name ilike any(v_pat3) or c.food_type ilike any(v_pat3) or c.venue_name ilike any(v_pat3) or c.building_name ilike any(v_pat3)
              or v_tok3 <% c.name or v_tok3 <% c.food_type or v_tok3 <% c.venue_name or v_tok3 <% c.building_name)
            and (v_n < 4 or c.name ilike any(v_pat4) or c.food_type ilike any(v_pat4) or c.venue_name ilike any(v_pat4) or c.building_name ilike any(v_pat4)
              or v_tok4 <% c.name or v_tok4 <% c.food_type or v_tok4 <% c.venue_name or v_tok4 <% c.building_name)
          )
        ))
        and (v_n = 0 or m.scores[1] > 0 or (m.scores[2] > 0 and nh.venue_id is null))
    ),
    candidates as materialized (
      select * from raw_candidates c
      order by
        case when v_halal_filter then (not c.search_halal_confirmed) end asc,
        case when p_sort = 'nearby' then c.computed_distance end asc,
        case when p_sort = 'relevance' then c.relevance end desc,
        case when p_sort = 'price' then c.price_key end asc,
        case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(c.quality_score, -1) end desc,
        case when p_sort not in ('nearby', 'relevance', 'price') then c.review_count end desc,
        c.id asc
      limit case when p_radius_meters is null and v_n > 0 then 800 end
    ),
    dish_keys as materialized (
      select c.id,
        case when p_venue_id is not null then c.id
          else coalesce(nullif(btrim(regexp_replace(lower(coalesce(c.venue_name, '')), '[[:space:][:punct:]™®©]+', ' ', 'g')), ''), c.venue_id) end as k_stall,
        coalesce(nullif(lower(regexp_replace(c.name, '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.id) as k_dish
      from candidates c
    ),
    stall_names as materialized (
      select distinct k.k_dish, k.k_stall from dish_keys k
    ),
    brand_of as materialized (
      select distinct on (s.k_dish, s.k_stall) s.k_dish, s.k_stall, coalesce(p.k_stall, s.k_stall) as k_brand
      from stall_names s
      left join lateral (
        select array_to_string(x.w[1:i], ' ') as pre, i
        from (select string_to_array(s.k_stall, ' ') as w) x, generate_series(1, cardinality(x.w) - 1) as i
      ) pr on true
      left join stall_names p on p.k_dish = s.k_dish and p.k_stall = pr.pre and length(pr.pre) >= 6
      order by s.k_dish, s.k_stall, (p.k_stall is null), pr.i
    ),
    kept_ids as materialized (
      select distinct on (b.k_brand, k.k_dish) c.id
      from candidates c
      join dish_keys k on k.id = c.id
      join brand_of b on b.k_dish = k.k_dish and b.k_stall = k.k_stall
      order by b.k_brand, k.k_dish, (v_halal_filter and not c.search_halal_confirmed), c.computed_distance, c.id
    ),
    one_per_brand as materialized (
      select c.* from candidates c where c.id in (select id from kept_ids)
    ),
    page as materialized (
      select * from one_per_brand c
      where (not v_halal_filter or c.search_halal_confirmed) and (v_cursor is null
        or (p_sort = 'nearby' and (c.computed_distance > coalesce((v_cursor->>'distance')::integer, -1) or (c.computed_distance = (v_cursor->>'distance')::integer and c.id > v_cursor->>'id')))
        or (p_sort = 'relevance' and (c.relevance < (v_cursor->>'score')::double precision or (c.relevance = (v_cursor->>'score')::double precision and c.id > v_cursor->>'id')))
        or (p_sort = 'price' and (c.price_key > (v_cursor->>'score')::double precision or (c.price_key = (v_cursor->>'score')::double precision and c.id > v_cursor->>'id')))
        or (p_sort not in ('nearby', 'relevance', 'price') and (
          coalesce(c.quality_score, -1) < (v_cursor->>'score')::double precision
          or (coalesce(c.quality_score, -1) = (v_cursor->>'score')::double precision and (
            c.review_count < coalesce((v_cursor->>'review_count')::integer, 0)
            or (c.review_count = coalesce((v_cursor->>'review_count')::integer, 0) and c.id > v_cursor->>'id')
          ))
        )))
      order by
        case when p_sort = 'nearby' then c.computed_distance end asc,
        case when p_sort = 'relevance' then c.relevance end desc,
        case when p_sort = 'price' then c.price_key end asc,
        case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(c.quality_score, -1) end desc,
        case when p_sort not in ('nearby', 'relevance', 'price') then c.review_count end desc,
        c.id asc
      limit v_limit + 1
    ),
    visible as (select * from page limit v_limit),
    tail as (select * from page offset v_limit limit 1),
    cursor_row as (
      select * from visible where exists (select 1 from tail)
      order by
        case when p_sort = 'nearby' then computed_distance end desc,
        case when p_sort = 'relevance' then relevance end asc,
        case when p_sort = 'price' then price_key end desc,
        case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(quality_score, -1) end asc,
        case when p_sort not in ('nearby', 'relevance', 'price') then review_count end asc,
        id desc
      limit 1
    )
    select
      coalesce(jsonb_agg(
        (to_jsonb(vis) - 'listing_location' - 'computed_distance' - 'relevance' - 'price_key' - 'quality_score' - 'search_halal_confirmed' - 'search_halal_unknown')
          || jsonb_build_object('distance_meters', nullif(vis.computed_distance, 2147483647))
          || case when dtv.dish_id is not null then jsonb_build_object(
               'taste_vector', jsonb_build_object('sweet', dtv.sweet, 'spicy', dtv.spicy, 'sour', dtv.sour, 'salty', dtv.salty, 'rich', dtv.rich, 'aromatic', dtv.aromatic),
               'taste_confidence', case when coalesce(dtv.source, 'default') = 'default' then 0 else coalesce(dtv.confidence, 0) end,
               'taste_source', coalesce(dtv.source, 'default')
             ) else '{}'::jsonb end
        order by
          case when p_sort = 'nearby' then vis.computed_distance end asc,
          case when p_sort = 'relevance' then vis.relevance end desc,
          case when p_sort = 'price' then vis.price_key end asc,
          case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(vis.quality_score, -1) end desc,
          case when p_sort not in ('nearby', 'relevance', 'price') then vis.review_count end desc,
          vis.id asc
      ), '[]'::jsonb),
      count(*)::integer,
      (select public.catalog_raw_cursor(jsonb_build_object('release_id', v_release, 'fingerprint', v_fingerprint, 'id', id, 'distance', computed_distance, 'review_count', review_count, 'score', case when p_sort = 'nearby' then computed_distance else case when p_sort = 'relevance' then relevance else case when p_sort = 'price' then price_key else coalesce(quality_score, -1) end end end)) from cursor_row),
      (select count(*)::integer from (select 1 from one_per_brand where not v_halal_filter or search_halal_confirmed limit 100) capped),
      (select count(*)::integer from one_per_brand where v_halal_filter and search_halal_unknown)
    into v_items, v_count, v_next, v_match_count, v_halal_unknown
    from visible vis
    left join public.dish_taste_vectors dtv on dtv.dish_id = vis.id;

    -- Fall back from FTS to trigram only if FTS yielded fewer than v_limit hits (typos like "laska")
    exit search_mode when not v_try_fts or v_n = 0 or coalesce(v_count, 0) >= v_limit or v_cursor is not null;
    v_try_fts := false;
  end loop search_mode;

  return jsonb_build_object(
    'items', v_items, 'next_cursor', v_next, 'release_id', v_release,
    'match_count', v_match_count, 'totals', v_totals,
    'halal_unconfirmed_count', case when v_halal_filter then v_halal_unknown end
  );
end;
$function$
;

revoke all on function public.catalog_raw_dishes_page(
  text, double precision, double precision, integer, text[], text[], numeric, boolean, text, text, uuid, integer, text, text[], text[], text
) from public;
grant execute on function public.catalog_raw_dishes_page(
  text, double precision, double precision, integer, text[], text[], numeric, boolean, text, text, uuid, integer, text, text[], text[], text
) to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_top_picks_nearby_v1(p_lat double precision, p_lng double precision, p_radius_meters integer DEFAULT 1000, p_meal_slot text DEFAULT 'lunch'::text, p_dietary_flags text[] DEFAULT '{}'::text[], p_max_price numeric DEFAULT NULL::numeric, p_exclude_dish_ids text[] DEFAULT '{}'::text[], p_per_stall_limit integer DEFAULT 3, p_limit integer DEFAULT 36)
 RETURNS TABLE(dish_id text, dish_name text, venue_id text, venue_name text, venue_logo_url text, building_id text, building_name text, planning_area text, operating_hours text, is_open boolean, venue_latitude double precision, venue_longitude double precision, coordinate_source text, distance_meters integer, price numeric, price_range text, rating numeric, review_count integer, image_url text, food_type text, food_category text, course text, meal_slots text[], is_standalone_meal boolean, is_sharing_bundle boolean, meal_classification_source text, meal_classification_confidence numeric, availability_flags text[], dietary_flags text[], taste_vector jsonb, taste_confidence numeric, taste_source text, media_rights_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  v_point geography;
  v_retrieval_radius double precision := least(greatest(coalesce(p_radius_meters, 1000), 100), 1250);
  v_slot text := case
    when p_meal_slot in ('breakfast', 'lunch', 'dinner', 'supper') then p_meal_slot
    else 'lunch'
  end;
  v_per_stall integer := least(greatest(coalesce(p_per_stall_limit, 3), 1), 5);
  v_limit integer := least(greatest(coalesce(p_limit, 36), 1), 60);
  v_dietary text[] := coalesce(p_dietary_flags, '{}'::text[]);
  v_dietary_ids uuid[] := '{}'::uuid[];
  v_dietary_count integer := 0;
  v_exclude text[] := coalesce(p_exclude_dish_ids, '{}'::text[]);
begin
  if p_lat is null or p_lng is null then
    return;
  end if;

  if cardinality(v_dietary) > 0 then
    select coalesce(array_agg(df.id), '{}'::uuid[])
    into v_dietary_ids
    from public.dietary_flags df
    where df.slug::text = any(v_dietary);

    v_dietary_count := cardinality(v_dietary_ids);
    if v_dietary_count < cardinality(v_dietary) then
      return;
    end if;
  end if;

  v_point := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;

  if v_dietary_count = 0 then
    return query
    with eligible_venues as materialized (
      select v_raw.venue_id, v_raw.distance_meters
      from (
        select k.id as venue_id, st_distance(k.location, v_point)::integer as distance_meters
        from public.venues k
        join public.buildings b on b.id = k.building_id
        where k.location is not null
          and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
          and st_dwithin(k.location, v_point, v_retrieval_radius)
          and not b.is_closed_today
          and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
        union all
        select k.id as venue_id, st_distance(b.location, v_point)::integer as distance_meters
        from public.venues k
        join public.buildings b on b.id = k.building_id
        where k.location is null
          and b.location is not null
          and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
          and st_dwithin(b.location, v_point, v_retrieval_radius)
          and not b.is_closed_today
          and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
      ) v_raw
      order by v_raw.distance_meters asc, v_raw.venue_id asc
    ),
    picked_raw as materialized (
      select pick.dish_id, nv.distance_meters
      from eligible_venues nv
      cross join lateral (
        select cand.dish_id
        from (
          select d.id as dish_id, d.must_order, d.is_featured, d.rating_avg, d.review_count
          from public.dishes d
          where d.venue_id = nv.venue_id
            and d.archived_at is null
            and not d.merchant_draft
            and d.price > 0
            and d.is_standalone_meal = true
            and not coalesce(d.is_sharing_bundle, false)
            and v_slot = any(coalesce(d.meal_slots, '{}'::text[]))
            and (p_max_price is null or d.price <= p_max_price)
            and not ('sold_out' = any(coalesce(d.availability_flags, '{}'::text[])))
            and not (d.id = any(v_exclude))
            and public.dish_is_consumer_publishable_r32(
              d.id, d.venue_id, d.archived_at, d.merchant_draft,
              d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
              d.canonical_dish_id, d.variant_id, d.image_sha256
            )
          union all
          select d.id as dish_id, d.must_order, d.is_featured, d.rating_avg, d.review_count
          from public.dishes d
          where d.venue_id = nv.venue_id
            and d.archived_at is null
            and not d.merchant_draft
            and d.price > 0
            and d.meal_slots is null
            and d.course = 'Main'
            and (p_max_price is null or d.price <= p_max_price)
            and not ('sold_out' = any(coalesce(d.availability_flags, '{}'::text[])))
            and not (d.id = any(v_exclude))
            and public.dish_is_consumer_publishable_r32(
              d.id, d.venue_id, d.archived_at, d.merchant_draft,
              d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
              d.canonical_dish_id, d.variant_id, d.image_sha256
            )
        ) cand
        order by cand.must_order desc, cand.is_featured desc, cand.rating_avg desc, cand.review_count desc, cand.dish_id
        limit v_per_stall
      ) pick
      where not public.catalog_entity_has_whole_hold_r32('venue', nv.venue_id)
      limit (v_limit * 2)
    ),
    top_rows as materialized (
      select
        d.id as dish_id, d.name as dish_name, k.id as venue_id, k.name as venue_name,
        nullif(trim(k.logo_url), '') as venue_logo_url, k.building_id, b.name as building_name,
        coalesce(k.planning_area, b.planning_area) as planning_area,
        nullif(trim(k.operating_hours), '') as operating_hours, k.is_open,
        coalesce(k.latitude, b.latitude) as venue_latitude,
        coalesce(k.longitude, b.longitude) as venue_longitude,
        case when k.location is not null then 'venue' else 'building' end as coordinate_source,
        pk.distance_meters, d.price, d.price_range, d.rating_avg as rating, d.review_count,
        d.image_url as raw_image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url,
        d.food_type, d.food_category, d.course, d.meal_slots, d.is_standalone_meal, d.is_sharing_bundle,
        d.meal_classification_source, d.meal_classification_confidence,
        coalesce(d.availability_flags, '{}'::text[]) as availability_flags
      from picked_raw pk
      join public.dishes d on d.id = pk.dish_id
      join public.venues k on k.id = d.venue_id
      join public.buildings b on b.id = k.building_id
      order by pk.distance_meters asc, d.rating_avg desc nulls last, d.review_count desc, d.id
      limit v_limit
    )
    select
      tr.dish_id, tr.dish_name, tr.venue_id, tr.venue_name, tr.venue_logo_url,
      tr.building_id, tr.building_name, tr.planning_area, tr.operating_hours, tr.is_open,
      tr.venue_latitude, tr.venue_longitude, tr.coordinate_source, tr.distance_meters,
      tr.price, tr.price_range, tr.rating, tr.review_count,
      coalesce(
        (
          select public.catalog_display_image_url(
            di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
          )
          from public.dish_images di
          where di.dish_id = tr.dish_id
            and public.catalog_display_image_url(
              di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
            ) is not null
          order by di.sort_order, di.id
          limit 1
        ),
        public.catalog_display_image_url(
          tr.raw_image_url, tr.media_approved_for_display, tr.media_rights_status, tr.media_source_url
        )
      ) as image_url,
      tr.food_type, tr.food_category, tr.course, tr.meal_slots, tr.is_standalone_meal, tr.is_sharing_bundle,
      tr.meal_classification_source, tr.meal_classification_confidence, tr.availability_flags,
      coalesce((
        select array_agg(df.slug::text order by df.slug::text)
        from public.dish_dietary_flags ddf
        join public.dietary_flags df on df.id = ddf.dietary_flag_id
        where ddf.dish_id = tr.dish_id
      ), '{}'::text[]) as dietary_flags,
      case when dtv.dish_id is not null then jsonb_build_object(
        'sweet', dtv.sweet, 'spicy', dtv.spicy, 'sour', dtv.sour,
        'salty', dtv.salty, 'rich', dtv.rich, 'aromatic', dtv.aromatic
      ) else null::jsonb end as taste_vector,
      case when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then 0::numeric
        else coalesce(dtv.confidence, 0)::numeric end as taste_confidence,
      coalesce(dtv.source, 'default') as taste_source,
      tr.media_rights_status
    from top_rows tr
    left join public.dish_taste_vectors dtv on dtv.dish_id = tr.dish_id
    order by tr.distance_meters asc, tr.rating desc nulls last, tr.review_count desc, tr.dish_id;
  else
    return query
    with eligible_venues as materialized (
      select v_raw.venue_id, v_raw.distance_meters
      from (
        select k.id as venue_id, st_distance(k.location, v_point)::integer as distance_meters
        from public.venues k
        join public.buildings b on b.id = k.building_id
        where k.location is not null
          and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
          and st_dwithin(k.location, v_point, v_retrieval_radius)
          and not b.is_closed_today
          and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
        union all
        select k.id as venue_id, st_distance(b.location, v_point)::integer as distance_meters
        from public.venues k
        join public.buildings b on b.id = k.building_id
        where k.location is null
          and b.location is not null
          and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
          and st_dwithin(b.location, v_point, v_retrieval_radius)
          and not b.is_closed_today
          and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
      ) v_raw
      order by v_raw.distance_meters asc, v_raw.venue_id asc
    ),
    picked_raw as materialized (
      select pick.dish_id, nv.distance_meters
      from eligible_venues nv
      cross join lateral (
        select cand.dish_id
        from (
          select d.id as dish_id, d.must_order, d.is_featured, d.rating_avg, d.review_count
          from public.dishes d
          where d.venue_id = nv.venue_id
            and d.archived_at is null
            and not d.merchant_draft
            and d.price > 0
            and d.is_standalone_meal = true
            and not coalesce(d.is_sharing_bundle, false)
            and v_slot = any(coalesce(d.meal_slots, '{}'::text[]))
            and (p_max_price is null or d.price <= p_max_price)
            and not ('sold_out' = any(coalesce(d.availability_flags, '{}'::text[])))
            and not (d.id = any(v_exclude))
            and (
              (v_dietary_count = 1 and exists (
                select 1 from public.dish_dietary_flags ddf
                where ddf.dish_id = d.id and ddf.dietary_flag_id = v_dietary_ids[1]
              ))
              or (v_dietary_count >= 2 and (
                select count(*) from public.dish_dietary_flags ddf
                where ddf.dish_id = d.id and ddf.dietary_flag_id = any(v_dietary_ids)
              ) = v_dietary_count)
            )
            and public.dish_is_consumer_publishable_r32(
              d.id, d.venue_id, d.archived_at, d.merchant_draft,
              d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
              d.canonical_dish_id, d.variant_id, d.image_sha256
            )
          union all
          select d.id as dish_id, d.must_order, d.is_featured, d.rating_avg, d.review_count
          from public.dishes d
          where d.venue_id = nv.venue_id
            and d.archived_at is null
            and not d.merchant_draft
            and d.price > 0
            and d.meal_slots is null
            and d.course = 'Main'
            and (p_max_price is null or d.price <= p_max_price)
            and not ('sold_out' = any(coalesce(d.availability_flags, '{}'::text[])))
            and not (d.id = any(v_exclude))
            and (
              (v_dietary_count = 1 and exists (
                select 1 from public.dish_dietary_flags ddf
                where ddf.dish_id = d.id and ddf.dietary_flag_id = v_dietary_ids[1]
              ))
              or (v_dietary_count >= 2 and (
                select count(*) from public.dish_dietary_flags ddf
                where ddf.dish_id = d.id and ddf.dietary_flag_id = any(v_dietary_ids)
              ) = v_dietary_count)
            )
            and public.dish_is_consumer_publishable_r32(
              d.id, d.venue_id, d.archived_at, d.merchant_draft,
              d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
              d.canonical_dish_id, d.variant_id, d.image_sha256
            )
        ) cand
        order by cand.must_order desc, cand.is_featured desc, cand.rating_avg desc, cand.review_count desc, cand.dish_id
        limit v_per_stall
      ) pick
      where not public.catalog_entity_has_whole_hold_r32('venue', nv.venue_id)
      limit (v_limit * 2)
    ),
    top_ids as materialized (
      select pk.dish_id, pk.distance_meters
      from picked_raw pk
      join public.dishes d on d.id = pk.dish_id
      order by pk.distance_meters asc, d.rating_avg desc nulls last, d.review_count desc, d.id
      limit v_limit
    )
    select
      d.id as dish_id, d.name as dish_name, k.id as venue_id, k.name as venue_name,
      nullif(trim(k.logo_url), '') as venue_logo_url, k.building_id, b.name as building_name,
      coalesce(k.planning_area, b.planning_area) as planning_area,
      nullif(trim(k.operating_hours), '') as operating_hours, k.is_open,
      coalesce(k.latitude, b.latitude) as venue_latitude,
      coalesce(k.longitude, b.longitude) as venue_longitude,
      case when k.location is not null then 'venue' else 'building' end as coordinate_source,
      ti.distance_meters, d.price, d.price_range, d.rating_avg as rating, d.review_count,
      coalesce(
        (
          select public.catalog_display_image_url(
            di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
          )
          from public.dish_images di
          where di.dish_id = d.id
            and public.catalog_display_image_url(
              di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
            ) is not null
          order by di.sort_order, di.id
          limit 1
        ),
        public.catalog_display_image_url(
          d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
        )
      ) as image_url,
      d.food_type, d.food_category, d.course, d.meal_slots, d.is_standalone_meal, d.is_sharing_bundle,
      d.meal_classification_source, d.meal_classification_confidence,
      coalesce(d.availability_flags, '{}'::text[]) as availability_flags,
      coalesce((
        select array_agg(df.slug::text order by df.slug::text)
        from public.dish_dietary_flags ddf
        join public.dietary_flags df on df.id = ddf.dietary_flag_id
        where ddf.dish_id = d.id
      ), '{}'::text[]) as dietary_flags,
      case when dtv.dish_id is not null then jsonb_build_object(
        'sweet', dtv.sweet, 'spicy', dtv.spicy, 'sour', dtv.sour,
        'salty', dtv.salty, 'rich', dtv.rich, 'aromatic', dtv.aromatic
      ) else null::jsonb end as taste_vector,
      case when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then 0::numeric
        else coalesce(dtv.confidence, 0)::numeric end as taste_confidence,
      coalesce(dtv.source, 'default') as taste_source,
      d.media_rights_status
    from top_ids ti
    join public.dishes d on d.id = ti.dish_id
    join public.venues k on k.id = d.venue_id
    join public.buildings b on b.id = k.building_id
    left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
    order by ti.distance_meters asc, d.rating_avg desc nulls last, d.review_count desc, d.id;
  end if;
end;
$function$
;

revoke all on function public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) from public;
grant execute on function public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) to anon, authenticated, service_role;
