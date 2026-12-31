-- down-loses-data: app_private.catalog_suggest_entries is a derived index rebuilt from public.catalog_raw_dish_cards and public.catalog_raw_venue_cards; dropping it loses zero authoritative data.
-- Rollback for 20261226050000_catalog_search_and_suggest_speed.sql

drop trigger if exists trg_catalog_suggest_on_activate on public.catalog_releases;
drop function if exists app_private.trg_catalog_suggest_on_activate();
drop function if exists app_private.populate_catalog_suggest_entries(uuid);
drop table if exists app_private.catalog_suggest_entries;

drop function if exists app_private.catalog_fts_query(integer[], text[], integer);
drop index if exists public.idx_catalog_dish_search_names_rel_tsv;
drop index if exists public.idx_catalog_raw_venue_cards_rel_tsv;

CREATE OR REPLACE FUNCTION public.catalog_suggest(p_prefix text DEFAULT NULL::text, p_limit integer DEFAULT 8)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_release uuid;
  v_limit integer := least(greatest(coalesce(p_limit, 8), 1), 8);
  v_prefix text := left(nullif(trim(coalesce(p_prefix, '')), ''), 64);
  v_escaped text;
  v_items jsonb;
begin
  perform public.catalog_raw_require_authenticated();
  v_release := public.catalog_raw_release_for_read(null);

  if v_prefix is null or char_length(v_prefix) < 2 then
    -- The popular food types were counted when the release was published.
    select (select coalesce(jsonb_agg(e.value order by e.ord), '[]'::jsonb) from jsonb_array_elements(h.popular_food_types) with ordinality e(value, ord) where e.ord <= v_limit)
    into v_items
    from public.catalog_release_highlights h where h.release_id = v_release;
    if v_items is not null then return v_items; end if;
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'food_type', 'label', t.food_type) order by t.weight desc, t.food_type), '[]'::jsonb)
    into v_items
    from (
      select c.food_type, count(*) as weight
      from public.catalog_raw_dish_cards c
      where c.release_id = v_release and c.food_type is not null
      group by c.food_type
      order by count(*) desc, c.food_type
      limit v_limit
    ) t;
    return v_items;
  end if;

  -- Typed text is matched literally, never as a LIKE pattern.
  v_escaped := replace(replace(replace(v_prefix, '\', '\\'), '%', '\%'), '_', '\_');

  with matches as (
    -- The distinct food types of the release (round 10), one index step each, then the matching ones
    -- counted from the same index: the counts are those of a group by over the release's cards.
    select 'food_type'::text as kind, ft.food_type as label,
      (select count(*) from public.catalog_raw_dish_cards c
        where c.release_id = v_release and c.food_type is not null and c.food_type = ft.food_type) as weight,
      0 as kind_rank, null::text as ref, null::text as sub
    from (
      with recursive types as (
        (select c.food_type from public.catalog_raw_dish_cards c
          where c.release_id = v_release and c.food_type is not null
          order by c.food_type limit 1)
        union all
        select (select c.food_type from public.catalog_raw_dish_cards c
                 where c.release_id = v_release and c.food_type is not null and c.food_type > t.food_type
                 order by c.food_type limit 1)
        from types t where t.food_type is not null
      )
      select types.food_type from types where types.food_type is not null
    ) ft
    where ft.food_type ilike v_escaped || '%' or ft.food_type ilike '% ' || v_escaped || '%'
    union all
    -- Places are buildings with several stalls (malls, hawker centres, food courts); the id
    -- lets the app scope results to that building (20261021190000).
    select 'place', max(c.building_name), count(*), 1, c.building_id, null::text
    from public.catalog_raw_venue_cards c
    where c.release_id = v_release and c.building_name is not null
      and (c.building_name ilike v_escaped || '%' or c.building_name ilike '% ' || v_escaped || '%')
    group by c.building_id
    having count(*) >= 3
    union all
    -- A name used by one stall opens that stall; a chain's name searches all of its outlets.
    select 'stall', c.name, count(*), 2, case when count(*) = 1 then min(c.id) end, case when count(*) = 1 then max(c.building_name) end
    from public.catalog_raw_venue_cards c
    where c.release_id = v_release
      and (c.name ilike v_escaped || '%' or c.name ilike '% ' || v_escaped || '%')
    group by c.name
  ), ranked as (
    select kind, label, kind_rank, weight, ref, sub, (label ilike v_escaped || '%') as starts_with
    from matches
    order by (label ilike v_escaped || '%') desc, kind_rank, weight desc, label
    limit v_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'label', label) || case when ref is null then '{}'::jsonb else jsonb_build_object('id', ref) end
      || case when sub is null then '{}'::jsonb else jsonb_build_object('subtitle', sub) end
    order by starts_with desc, kind_rank, weight desc, label), '[]'::jsonb)
  into v_items
  from ranked;

  -- Nothing starts with the text: offer the closest food types (and the canonical names of the
  -- aliases) so a typo still gets a "Did you mean". Two letters swapped ("laska" for "laksa") is
  -- an exact hit; otherwise trigram similarity of at least 0.2 or a match on the whole text.
  if jsonb_array_length(v_items) = 0 then
    with swaps as (
      select substr(lower(v_prefix), 1, i - 1) || substr(lower(v_prefix), i + 1, 1) || substr(lower(v_prefix), i, 1) || substr(lower(v_prefix), i + 2) as swapped
      from generate_series(1, char_length(v_prefix) - 1) as i
    ), cand as (
      select c.food_type as label, count(*) as weight
      from public.catalog_raw_dish_cards c
      where c.release_id = v_release and c.food_type is not null
      group by c.food_type
      union all
      select initcap(a.canonical), 0
      from public.catalog_food_aliases a
    ), scored as (
      select cand.label, max(cand.weight) as weight,
        max(case when lower(cand.label) in (select swapped from swaps) then 1.0 else similarity(cand.label, v_prefix) end) as score
      from cand
      group by cand.label
    ), best as (
      select s.label, s.weight, s.score from scored s where s.score >= 0.2
      order by s.score desc, s.weight desc, s.label
      limit v_limit
    )
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'food_type', 'label', b.label) order by b.score desc, b.weight desc, b.label), '[]'::jsonb)
    into v_items
    from best b;
  end if;
  return v_items;
end;
$function$;

revoke all on function public.catalog_suggest(text, integer) from public;
grant execute on function public.catalog_suggest(text, integer) to anon, authenticated, service_role;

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
  -- "Nearest" lists look only as far as the v_near_k-th nearest card (speed audit 2026-12-16).
  v_near_bound double precision;
  v_near_k integer := 1500;
  v_halal_filter boolean := 'halal' = any(coalesce(p_dietary_flags, '{}'));
  v_halal_unknown integer;
  v_food_patterns text[];
  v_totals jsonb;
  v_slots integer[]; v_variants text[]; v_weights double precision[]; v_n integer := 0;
  v_tok1 text; v_tok2 text; v_tok3 text; v_tok4 text;
  v_pat1 text[]; v_pat2 text[]; v_pat3 text[]; v_pat4 text[];
begin
  perform public.catalog_raw_require_authenticated();
  v_release := public.catalog_raw_release_for_read(p_release_id);
  v_totals := (select jsonb_build_object('venues', venue_total, 'dishes', dish_total) from public.catalog_releases where id = v_release);
  -- One character matches most of the catalog; the app asks for at least two.
  if v_query is not null and char_length(v_query) < 2 then
    return jsonb_build_object('items', '[]'::jsonb, 'next_cursor', null, 'release_id', v_release, 'match_count', 0, 'totals', v_totals);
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
    -- Nothing but punctuation or wildcards ("%%", "__"): no words to match.
    if v_n = 0 then
      return jsonb_build_object('items', '[]'::jsonb, 'next_cursor', null, 'release_id', v_release, 'match_count', 0, 'totals', v_totals);
    end if;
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

  -- The Search home "Dishes to Discover" request (the top 3 by quality, no text, filters or location) is
  -- answered from the list built when the release was published. Anything else is searched live.
  if v_cursor is null and v_n = 0 and v_query is null and p_sort not in ('nearby', 'relevance', 'price')
     and p_lat is null and p_lng is null and p_radius_meters is null
     and cardinality(coalesce(p_cuisine_tags, '{}')) = 0 and cardinality(coalesce(p_dietary_flags, '{}')) = 0
     and cardinality(coalesce(p_building_types, '{}')) = 0 and cardinality(v_food_patterns) = 0
     and p_max_price is null and not coalesce(p_open_only, false) and p_venue_id is null and p_building_id is null
     and v_unit is null and v_limit = 3 and p_sort = 'quality' then
    -- Only the ids of the top ten were stored at publish; the cards are read live, so a dish that was
    -- deleted or edited since (catalog_raw_refresh_venue) is never shown stale. The first 3 that still exist.
    select jsonb_build_object(
      'items', coalesce(jsonb_agg((to_jsonb(f) - 'listing_location' - 'quality_score') || jsonb_build_object('distance_meters', null)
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
    ) f;
    if jsonb_array_length(v_items->'items') > 0 then return v_items; end if;
  end if;

  <<near_retry>>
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
  with name_pairs as materialized (
    -- The release's distinct dish names and food types whose own words match every query word (round 9):
    -- checked and scored once per name and food type (dish fields only) instead of once per dish.
    -- When every word is found in the dish fields, a dish's score can never be raised by its stall or
    -- building name (those count 0.4 or less of a word, a dish field match at least 0.6 of it), so
    -- its dishes take this score as it is (final_score); otherwise each dish is scored on its own below.
    select n.name, n.food_type, n.venue_ids, s.scores,
      s.scores[1] > 0 and (select 0.4 * max(w) < 0.6 * min(w) from unnest(v_weights) as w) as final_score
    from public.catalog_dish_search_names n -- one row per distinct dish name and food type (round 8)
    cross join lateral (
      select app_private.catalog_text_match(v_slots, v_variants, v_weights, v_n, n.name, n.food_type, null, null) as scores
      offset 0
    ) s
    where v_n > 0 and n.release_id = v_release
      and (v_n < 1 or n.name ilike any(v_pat1) or n.food_type ilike any(v_pat1) or v_tok1 <% n.name or v_tok1 <% n.food_type)
      and (v_n < 2 or n.name ilike any(v_pat2) or n.food_type ilike any(v_pat2) or v_tok2 <% n.name or v_tok2 <% n.food_type)
      and (v_n < 3 or n.name ilike any(v_pat3) or n.food_type ilike any(v_pat3) or v_tok3 <% n.name or v_tok3 <% n.food_type)
      and (v_n < 4 or n.name ilike any(v_pat4) or n.food_type ilike any(v_pat4) or v_tok4 <% n.name or v_tok4 <% n.food_type)
  ), name_hit_venues as materialized (
    -- Stalls with a dish that matches every word by its own name or food type ([1] reads dish fields only).
    select distinct u.venue_id from name_pairs p cross join lateral unnest(p.venue_ids) as u(venue_id) where p.scores[1] > 0
  ), candidates as materialized (
    select c.*,
      case d.dietary_status->'flags'->>'halal'
        when 'yes' then true
        when 'no' then false
        else c.dietary_flags @> array['halal']::text[]
      end is true as search_halal_confirmed,
      (c.dietary_flags @> array['halal']::text[] or d.dietary_status->'flags'->>'halal' in ('yes', 'no')) is not true as search_halal_unknown,
      coalesce(st_distance(c.listing_location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography)::integer, 2147483647) as computed_distance,
      coalesce(c.price, 1000000)::double precision as price_key,
      round((case when v_query is null then 0::double precision
           -- Text match first (the mean per-word score; an exact dish name or a name that contains the
           -- whole query adds a little), plus up to 0.15 for being close (half-weight at ~2 km), plus
           -- up to 0.10 for quality: reviews (log-scaled, full at 50), rating, verification, a photo.
           else m.scores[2]
             + case when lower(c.name) = lower(v_query) then 0.1 when c.name ilike v_like then 0.05 else 0 end
             + coalesce(0.15 * exp(-st_distance(c.listing_location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography) / 3000.0), 0)
             + 0.04 * least(ln(1 + greatest(c.review_count, 0)::double precision) / ln(51::double precision), 1)
             + 0.03 * least(greatest(c.rating, 0)::double precision, 5) / 5
             + case when c.verification_status in ('verified', 'approved') then 0.02 else 0 end
             + case when c.image_url is not null then 0.01 else 0 end end)::numeric, 6)::double precision as relevance
    from public.catalog_raw_dish_cards c
    left join name_hit_venues nh on nh.venue_id = c.venue_id
    left join name_pairs hs on hs.final_score and hs.name = c.name and hs.food_type is not distinct from c.food_type
    left join public.dishes d on v_halal_filter and d.id = c.id
    cross join lateral (
      select case when v_n = 0 then array[0, 0]::double precision[]
        when hs.name is not null then hs.scores
        else app_private.catalog_text_match(v_slots, v_variants, v_weights, v_n, c.name, c.food_type, c.venue_name, c.building_name) end as scores
      offset 0 -- keeps the planner from inlining the match once per use of m.scores
    ) m
    where c.release_id = v_release
      and (p_venue_id is null or c.venue_id = p_venue_id)
      and (p_building_id is null or c.building_id = p_building_id)
      and (v_near_bound is null or st_dwithin(c.listing_location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, v_near_bound))
      and (v_unit is null or c.venue_id in (
        select unit_stall.id from public.catalog_raw_venue_cards unit_stall
        where unit_stall.release_id = v_release
          and app_private.catalog_search_unit(unit_stall.unit_number) = v_unit
      ))
      and (cardinality(coalesce(p_building_types, '{}')) = 0 or c.building_type = any(p_building_types))
      and (p_open_only = false or c.is_open)
      and (p_max_price is null or c.price <= p_max_price)
      and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or c.cuisine_tags && p_cuisine_tags)
      and c.dietary_flags @> array_remove(coalesce(p_dietary_flags, '{}'), 'halal')
      and (not (coalesce(p_dietary_flags, '{}') && array['vegetarian', 'vegan']::text[])
           or v_query is not null or cardinality(v_food_patterns) > 0
           or c.food_category is distinct from 'Drinks')
      and (cardinality(v_food_patterns) = 0 or c.food_type ilike any(v_food_patterns) or c.food_category ilike any(v_food_patterns) or c.name ilike any(v_food_patterns))
      and (p_lat is null or p_lng is null or p_radius_meters is null or st_dwithin(c.listing_location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, p_radius_meters))
      and (v_n = 0 or (
        (v_n < 1 or c.name ilike any(v_pat1) or c.food_type ilike any(v_pat1) or c.venue_name ilike any(v_pat1) or c.building_name ilike any(v_pat1)
          or v_tok1 <% c.name or v_tok1 <% c.food_type or v_tok1 <% c.venue_name or v_tok1 <% c.building_name)
        and (v_n < 2 or c.name ilike any(v_pat2) or c.food_type ilike any(v_pat2) or c.venue_name ilike any(v_pat2) or c.building_name ilike any(v_pat2)
          or v_tok2 <% c.name or v_tok2 <% c.food_type or v_tok2 <% c.venue_name or v_tok2 <% c.building_name)
        and (v_n < 3 or c.name ilike any(v_pat3) or c.food_type ilike any(v_pat3) or c.venue_name ilike any(v_pat3) or c.building_name ilike any(v_pat3)
          or v_tok3 <% c.name or v_tok3 <% c.food_type or v_tok3 <% c.venue_name or v_tok3 <% c.building_name)
        and (v_n < 4 or c.name ilike any(v_pat4) or c.food_type ilike any(v_pat4) or c.venue_name ilike any(v_pat4) or c.building_name ilike any(v_pat4)
          or v_tok4 <% c.name or v_tok4 <% c.food_type or v_tok4 <% c.venue_name or v_tok4 <% c.building_name)
        -- Matches through the stall or building only count when none of the stall's dishes match by
        -- their own name or food type ("chicken rice" lists the dish, not the stall's Pandan Cake).
        and (m.scores[1] > 0 or (m.scores[2] > 0 and nh.venue_id is null))
      ))
  ), dish_keys as materialized (
    -- Stall and dish names compared without case, spaces or punctuation (stall words kept apart).
    -- A stall's own menu is not grouped (each dish is its own key).
    select c.id,
      case when p_venue_id is not null then c.id
        else coalesce(nullif(btrim(regexp_replace(lower(coalesce(c.venue_name, '')), '[[:space:][:punct:]™®©]+', ' ', 'g')), ''), c.venue_id) end as k_stall,
      coalesce(nullif(lower(regexp_replace(c.name, '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.id) as k_dish
    from candidates c
  ), stall_names as materialized (
    select distinct k.k_dish, k.k_stall from dish_keys k
  ), brand_of as materialized (
    -- An outlet whose stall name starts with another matching stall's whole name (at least 6 letters)
    -- counts as that chain: "East Treasure Chinese Restaurant Hdb Hub" is "East Treasure Chinese Restaurant".
    select distinct on (s.k_dish, s.k_stall) s.k_dish, s.k_stall, coalesce(p.k_stall, s.k_stall) as k_brand
    from stall_names s
    left join lateral (
      select array_to_string(x.w[1:i], ' ') as pre, i
      from (select string_to_array(s.k_stall, ' ') as w) x, generate_series(1, cardinality(x.w) - 1) as i
    ) pr on true
    left join stall_names p on p.k_dish = s.k_dish and p.k_stall = pr.pre and length(pr.pre) >= 6
    order by s.k_dish, s.k_stall, (p.k_stall is null), pr.i
  ), kept_ids as materialized (
    -- One card per dish per chain: of the chain's outlets with the same dish, only the closest is
    -- listed (halal-confirmed first when filtering for halal). Chosen on the narrow keys only, so the
    -- full cards are not sorted (round 15).
    select distinct on (b.k_brand, k.k_dish) c.id
    from candidates c
    join dish_keys k on k.id = c.id
    join brand_of b on b.k_dish = k.k_dish and b.k_stall = k.k_stall
    order by b.k_brand, k.k_dish, (v_halal_filter and not c.search_halal_confirmed), c.computed_distance, c.id
  ), one_per_brand as materialized (
    select c.* from candidates c where c.id in (select id from kept_ids)
  ), page as materialized (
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
  ), visible as (select * from page limit v_limit), tail as (select * from page offset v_limit limit 1), cursor_row as (
    select * from visible
    where exists (select 1 from tail)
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
      -- The real distance from the viewer replaces the stored distance_meters column.
      (to_jsonb(visible) - 'listing_location' - 'computed_distance' - 'relevance' - 'price_key' - 'quality_score' - 'search_halal_confirmed' - 'search_halal_unknown')
        || jsonb_build_object('distance_meters', nullif(computed_distance, 2147483647))
      order by
        case when p_sort = 'nearby' then computed_distance end asc,
        case when p_sort = 'relevance' then relevance end desc,
        case when p_sort = 'price' then price_key end asc,
        case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(quality_score, -1) end desc,
        case when p_sort not in ('nearby', 'relevance', 'price') then review_count end desc,
        id asc
    ), '[]'::jsonb),
    count(*)::integer,
    (select public.catalog_raw_cursor(jsonb_build_object('release_id', v_release, 'fingerprint', v_fingerprint, 'id', id, 'distance', computed_distance, 'review_count', review_count, 'score', case when p_sort = 'nearby' then computed_distance else case when p_sort = 'relevance' then relevance else case when p_sort = 'price' then price_key else coalesce(quality_score, -1) end end end)) from cursor_row),
    -- Capped at 100 so counting stays cheap; the candidate set is already materialised.
    (select count(*)::integer from (
      select 1 from one_per_brand where not v_halal_filter or search_halal_confirmed limit 100
    ) capped),
    (select count(*)::integer from one_per_brand where v_halal_filter and search_halal_unknown)
  into v_items, v_count, v_next, v_match_count, v_halal_unknown
  from visible;
  -- 100 or more matches inside the bound: the page, its cursor and the capped count are exact.
  exit near_retry when v_near_bound is null or coalesce(v_match_count, 0) >= 100;
  v_near_k := case when v_near_k < 15000 then v_near_k * 10 end;
  end loop near_retry;
  return jsonb_build_object('items', v_items, 'next_cursor', v_next, 'release_id', v_release, 'match_count', v_match_count, 'totals', v_totals,
    'halal_unconfirmed_count', case when v_halal_filter then v_halal_unknown end);
end;
$function$;

revoke all on function public.catalog_raw_dishes_page(
  text, double precision, double precision, integer, text[], text[], numeric, boolean, text, text, uuid, integer, text, text[], text[], text
) from public;
grant execute on function public.catalog_raw_dishes_page(
  text, double precision, double precision, integer, text[], text[], numeric, boolean, text, text, uuid, integer, text, text[], text[], text
) to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.catalog_raw_venues_page(p_query text DEFAULT NULL::text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_radius_meters integer DEFAULT NULL::integer, p_cuisine_tags text[] DEFAULT '{}'::text[], p_dietary_flags text[] DEFAULT '{}'::text[], p_max_price numeric DEFAULT NULL::numeric, p_open_only boolean DEFAULT false, p_sort text DEFAULT 'quality'::text, p_cursor text DEFAULT NULL::text, p_release_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 24, p_building_types text[] DEFAULT '{}'::text[], p_food_keywords text[] DEFAULT '{}'::text[], p_building_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
 SET plan_cache_mode TO 'force_custom_plan'
 SET enable_indexonlyscan TO 'off'
 SET enable_seqscan TO 'off'
 SET jit TO 'off'
AS $function$
declare
  v_release uuid; v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 50); v_items jsonb; v_next text; v_fingerprint text; v_cursor jsonb;
  v_match_count integer;
  v_raw_query text := left(nullif(trim(coalesce(p_query, '')), ''), 80);
  v_unit text := app_private.catalog_search_unit(substring(v_raw_query from app_private.catalog_search_unit_pattern()));
  v_query text := case when v_unit is null then v_raw_query
    else nullif(trim(regexp_replace(v_raw_query, app_private.catalog_search_unit_pattern(), ' ', 'i')), '') end;
  v_like text;
  v_food_patterns text[];
  v_totals jsonb;
  v_slots integer[]; v_variants text[]; v_weights double precision[]; v_n integer := 0;
  v_tok1 text; v_tok2 text; v_tok3 text; v_tok4 text;
  v_pat1 text[]; v_pat2 text[]; v_pat3 text[]; v_pat4 text[];
begin
  perform public.catalog_raw_require_authenticated(); v_release := public.catalog_raw_release_for_read(p_release_id);
  v_totals := (select jsonb_build_object('venues', venue_total, 'dishes', dish_total) from public.catalog_releases where id = v_release);
  if v_query is not null and char_length(v_query) < 2 then
    return jsonb_build_object('items', '[]'::jsonb, 'next_cursor', null, 'release_id', v_release, 'match_count', 0, 'totals', v_totals);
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
  v_fingerprint := md5(concat_ws('|', coalesce(lower(v_raw_query), ''), coalesce(p_lat::text, ''), coalesce(p_lng::text, ''), coalesce(p_radius_meters::text, ''), array_to_string(coalesce(p_cuisine_tags, '{}'), ','), array_to_string(coalesce(p_dietary_flags, '{}'), ','), array_to_string(coalesce(p_building_types, '{}'), ','), array_to_string(v_food_patterns, ','), coalesce(p_max_price::text, ''), p_open_only::text, p_sort, coalesce(p_building_id, '')));
  v_cursor := case when p_cursor is null then null else public.catalog_raw_cursor_value(p_cursor) end;
  if v_cursor is not null and ((v_cursor->>'release_id')::uuid <> v_release or v_cursor->>'fingerprint' <> v_fingerprint) then raise exception 'catalog cursor mismatch' using errcode = '22023'; end if;
  with dish_term_hits as materialized (
    -- For each stall and query word: how well its best dish (name or food type) answers that word.
    -- Checked and scored once per distinct name and food type of the release (round 8), then the best per stall.
    with name_hits as materialized (
      select n.venue_ids,
        app_private.catalog_dish_term_scores(v_slots, v_variants, v_weights, n.name, n.food_type) as s
      from public.catalog_dish_search_names n -- one row per distinct dish name and food type (round 8)
      where v_n > 0 and n.release_id = v_release
        and (
          (v_n >= 1 and (n.name ilike any(v_pat1) or n.food_type ilike any(v_pat1) or v_tok1 <% n.name or v_tok1 <% n.food_type))
          or (v_n >= 2 and (n.name ilike any(v_pat2) or n.food_type ilike any(v_pat2) or v_tok2 <% n.name or v_tok2 <% n.food_type))
          or (v_n >= 3 and (n.name ilike any(v_pat3) or n.food_type ilike any(v_pat3) or v_tok3 <% n.name or v_tok3 <% n.food_type))
          or (v_n >= 4 and (n.name ilike any(v_pat4) or n.food_type ilike any(v_pat4) or v_tok4 <% n.name or v_tok4 <% n.food_type))
        )
    )
    select u.venue_id, array[max(h.s[1]), max(h.s[2]), max(h.s[3]), max(h.s[4])] as scores
    from name_hits h
    cross join lateral unnest(h.venue_ids) as u(venue_id)
    group by u.venue_id
  ), food_matches as materialized (
    -- Stalls that sell a dish of the requested food types (Noodles, Rice chips), near the viewer when a radius is set.
    select distinct dc.venue_id
    from public.catalog_raw_dish_cards dc
    where cardinality(v_food_patterns) > 0
      and dc.release_id = v_release
      and (dc.food_type ilike any(v_food_patterns) or dc.food_category ilike any(v_food_patterns) or dc.name ilike any(v_food_patterns))
      and (p_lat is null or p_lng is null or p_radius_meters is null or st_dwithin(dc.listing_location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, p_radius_meters))
  ), word1 as materialized (
    -- Stalls that can answer word 1: a dish of theirs matches it, or their name or building is near it.
    -- Each column is its own query so the trigram indexes on name and building_name are used.
    select dth.venue_id as id from dish_term_hits dth where v_n >= 1 and dth.scores[1] > 0
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 1 and c.release_id = v_release and c.name ilike any(v_pat1)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 1 and c.release_id = v_release and v_tok1 <% c.name
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 1 and c.release_id = v_release and c.building_name ilike any(v_pat1)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 1 and c.release_id = v_release and v_tok1 <% c.building_name
  ), word2 as materialized (
    select dth.venue_id as id from dish_term_hits dth where v_n >= 2 and dth.scores[2] > 0
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 2 and c.release_id = v_release and c.name ilike any(v_pat2)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 2 and c.release_id = v_release and v_tok2 <% c.name
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 2 and c.release_id = v_release and c.building_name ilike any(v_pat2)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 2 and c.release_id = v_release and v_tok2 <% c.building_name
  ), word3 as materialized (
    select dth.venue_id as id from dish_term_hits dth where v_n >= 3 and dth.scores[3] > 0
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 3 and c.release_id = v_release and c.name ilike any(v_pat3)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 3 and c.release_id = v_release and v_tok3 <% c.name
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 3 and c.release_id = v_release and c.building_name ilike any(v_pat3)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 3 and c.release_id = v_release and v_tok3 <% c.building_name
  ), word4 as materialized (
    select dth.venue_id as id from dish_term_hits dth where v_n >= 4 and dth.scores[4] > 0
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 4 and c.release_id = v_release and c.name ilike any(v_pat4)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 4 and c.release_id = v_release and v_tok4 <% c.name
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 4 and c.release_id = v_release and c.building_name ilike any(v_pat4)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 4 and c.release_id = v_release and v_tok4 <% c.building_name
  ), matching_ids as materialized (
    -- Every word must be answered. Only these stalls are scored below.
    select w1.id from word1 w1
    where v_n >= 1
      and (v_n < 2 or w1.id in (select id from word2))
      and (v_n < 3 or w1.id in (select id from word3))
      and (v_n < 4 or w1.id in (select id from word4))
  ), candidates as materialized (
    select c.*, coalesce(st_distance(c.listing_location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography)::integer, 2147483647) as computed_distance,
      coalesce(c.main_price, c.min_price, 1000000)::double precision as price_key,
      round((case when v_query is null then 0::double precision
           else m.score
             + case when lower(c.name) = lower(v_query) then 0.1 when c.name ilike v_like then 0.05 else 0 end
             + coalesce(0.15 * exp(-st_distance(c.listing_location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography) / 3000.0), 0)
             + 0.04 * least(ln(1 + greatest(c.quality_review_count, 0)::double precision) / ln(51::double precision), 1)
             + 0.03 * least(greatest(c.quality_rating, 0)::double precision, 5) / 5
             + case when c.verification_status in ('verified', 'approved') then 0.02 else 0 end
             + case when c.image_url is not null then 0.01 else 0 end end)::numeric, 6)::double precision
             + case when c.menu_count > 0 or lower(c.name) = lower(v_query) then 1 else 0 end as relevance
    from public.catalog_raw_venue_cards c
    left join dish_term_hits dth on dth.venue_id = c.id
    left join food_matches fm on fm.venue_id = c.id
    cross join lateral (
      select case when v_n = 0 then 0::double precision
        else app_private.catalog_venue_match(v_slots, v_variants, v_weights, v_n, c.name, c.building_name, dth.scores) end as score
      offset 0 -- keeps the planner from inlining the match once per use of m.score
    ) m
    where c.release_id = v_release and (p_open_only = false or c.is_open)
      and (p_building_id is null or c.building_id = p_building_id)
      and (v_unit is null or app_private.catalog_search_unit(c.unit_number) = v_unit)
      and (cardinality(coalesce(p_building_types, '{}')) = 0 or c.building_type = any(p_building_types))
      and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or c.cuisine_tags && p_cuisine_tags)
      and (cardinality(coalesce(p_dietary_flags, '{}')) = 0 or c.dietary_flags @> p_dietary_flags)
      and (cardinality(v_food_patterns) = 0 or fm.venue_id is not null)
      and (p_max_price is null or coalesce(c.main_price, c.min_price) <= p_max_price)
      and (p_lat is null or p_lng is null or p_radius_meters is null or st_dwithin(c.listing_location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, p_radius_meters))
      and (v_n = 0 or c.id in (select id from matching_ids))
      and (v_n = 0 or m.score > 0)
  ), page as materialized (
    select * from candidates c where v_cursor is null
      or (p_sort = 'nearby' and (c.computed_distance > (v_cursor->>'distance')::integer or (c.computed_distance = (v_cursor->>'distance')::integer and (lower(c.name) > v_cursor->>'name' or (lower(c.name) = v_cursor->>'name' and c.id > v_cursor->>'id')))))
      or (p_sort = 'relevance' and (c.relevance < (v_cursor->>'score')::double precision or (c.relevance = (v_cursor->>'score')::double precision and (lower(c.name) > v_cursor->>'name' or (lower(c.name) = v_cursor->>'name' and c.id > v_cursor->>'id')))))
      or (p_sort = 'price' and (c.price_key > (v_cursor->>'score')::double precision or (c.price_key = (v_cursor->>'score')::double precision and (lower(c.name) > v_cursor->>'name' or (lower(c.name) = v_cursor->>'name' and c.id > v_cursor->>'id')))))
      or (p_sort not in ('nearby', 'relevance', 'price') and (coalesce(c.quality_score, -1) < (v_cursor->>'score')::double precision or (coalesce(c.quality_score, -1) = (v_cursor->>'score')::double precision and (c.quality_review_count < (v_cursor->>'review_count')::integer or (c.quality_review_count = (v_cursor->>'review_count')::integer and (lower(c.name) > v_cursor->>'name' or (lower(c.name) = v_cursor->>'name' and c.id > v_cursor->>'id')))))))
    order by case when p_sort = 'nearby' then c.computed_distance end asc, case when p_sort = 'relevance' then c.relevance end desc, case when p_sort = 'price' then c.price_key end asc, case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(c.quality_score, -1) end desc, case when p_sort not in ('nearby', 'relevance', 'price') then c.quality_review_count end desc, lower(c.name) asc, c.id asc limit v_limit + 1
  ), visible as (select * from page limit v_limit), shown as (
    -- The stall's best dish for the query (at most v_limit stalls, each with a few dozen dishes).
    select vis.*, md.dish as matched_dish
    from visible vis
    left join lateral (
      select jsonb_build_object('id', dc.id, 'name', dc.name, 'price', dc.price, 'image_url', dc.image_url, 'verification_status', dc.verification_status) as dish
      from public.catalog_raw_dish_cards dc
      cross join lateral (
        select app_private.catalog_dish_term_scores(v_slots, v_variants, v_weights, dc.name, dc.food_type) as s
        offset 0
      ) t
      where v_n > 0 and dc.release_id = v_release and dc.venue_id = vis.id
        and t.s[1] + t.s[2] + t.s[3] + t.s[4] > 0
      order by t.s[1] + t.s[2] + t.s[3] + t.s[4] desc, dc.rating desc, dc.id
      limit 1
    ) md on true
  ), tail as (select * from page offset v_limit limit 1), cursor_row as (
    select * from visible
    where exists (select 1 from tail)
    order by
      case when p_sort = 'nearby' then computed_distance end desc,
      case when p_sort = 'relevance' then relevance end asc,
      case when p_sort = 'price' then price_key end desc,
      case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(quality_score, -1) end asc,
      case when p_sort not in ('nearby', 'relevance', 'price') then quality_review_count end asc,
      lower(name) desc,
      id desc
    limit 1
  )
  select
    coalesce(jsonb_agg(
      -- Venue cards have no stored distance; report the real one from the viewer.
      (to_jsonb(visible) - 'listing_location' - 'computed_distance' - 'relevance' - 'price_key' - 'quality_score')
        || jsonb_build_object('distance_meters', nullif(computed_distance, 2147483647))
      order by
        case when p_sort = 'nearby' then computed_distance end asc,
        case when p_sort = 'relevance' then relevance end desc,
        case when p_sort = 'price' then price_key end asc,
        case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(quality_score, -1) end desc,
        case when p_sort not in ('nearby', 'relevance', 'price') then quality_review_count end desc,
        lower(name) asc,
        id asc
    ), '[]'::jsonb),
    (select public.catalog_raw_cursor(jsonb_build_object('release_id', v_release, 'fingerprint', v_fingerprint, 'id', id, 'name', lower(name), 'distance', computed_distance, 'review_count', quality_review_count, 'score', case when p_sort = 'nearby' then computed_distance else case when p_sort = 'relevance' then relevance else case when p_sort = 'price' then price_key else coalesce(quality_score, -1) end end end)) from cursor_row),
    (select count(*)::integer from (select 1 from candidates limit 100) capped)
  into v_items, v_next, v_match_count
  from shown visible;
  return jsonb_build_object('items', v_items, 'next_cursor', v_next, 'release_id', v_release, 'match_count', v_match_count, 'totals', v_totals);
end;
$function$;

revoke all on function public.catalog_raw_venues_page(
  text, double precision, double precision, integer, text[], text[], numeric, boolean, text, text, uuid, integer, text[], text[], text
) from public;
grant execute on function public.catalog_raw_venues_page(
  text, double precision, double precision, integer, text[], text[], numeric, boolean, text, text, uuid, integer, text[], text[], text
) to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.catalog_first_letter_search(p_prefix text, p_user_vector double precision[] DEFAULT NULL::double precision[], p_dietary_flags text[] DEFAULT '{}'::text[], p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_dish_limit integer DEFAULT 12, p_stall_limit integer DEFAULT 3, p_release_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
 SET plan_cache_mode TO 'force_custom_plan'
 SET jit TO 'off'
AS $function$
declare
  v_release uuid;
  v_prefix text := lower(nullif(trim(coalesce(p_prefix, '')), ''));
  v_len integer;
  v_user uuid := auth.uid();
  v_flags text[] := array(select distinct lower(trim(f)) from unnest(coalesce(p_dietary_flags, '{}'::text[])) f where nullif(trim(f), '') is not null);
  v_needs text[];
  v_halal boolean;
  v_vector double precision[];
  v_dish_limit integer := least(greatest(coalesce(p_dish_limit, 12), 1), 40);
  v_stall_limit integer := least(greatest(coalesce(p_stall_limit, 3), 0), 10);
  v_treat_limit integer;
  v_pool integer;
  v_point geography;
  v_dishes jsonb;
  v_stalls jsonb;
begin
  perform public.catalog_raw_require_authenticated();
  v_release := public.catalog_raw_release_for_read(p_release_id);
  v_len := char_length(v_prefix);
  -- One or two letters only: from three letters on the app uses the full searches.
  if v_prefix is null or v_len > 2 then
    return jsonb_build_object('release_id', v_release, 'prefix', null, 'basis', 'popular',
      'dishes', '[]'::jsonb, 'stalls', '[]'::jsonb);
  end if;

  v_halal := 'halal' = any(v_flags);
  v_needs := array_remove(v_flags, 'halal');
  -- A palate counts only for a signed-in diner (guests get what is popular) and only as six axes.
  if v_user is not null and p_user_vector is not null and cardinality(p_user_vector) = 6
     and not exists (select 1 from unnest(p_user_vector) a where a is null or a = 'NaN'::double precision) then
    v_vector := array(select least(greatest(a, 0), 10) from unnest(p_user_vector) a);
  end if;
  if p_lat is not null and p_lng is not null then
    v_point := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  end if;
  v_pool := case when cardinality(v_flags) > 0 then 1000 else 400 end;
  v_treat_limit := ceil(v_dish_limit / 6.0)::integer;

  with pool as materialized (
    -- The most popular cards for the letters, in the catalogue's own quality order, walked from the
    -- index for this many letters (each branch is one index walk; the other branch reads nothing).
    select p.id, row_number() over (order by p.q desc, p.review_count desc, p.id) as pop_rank
    from (
      select c.id, coalesce(c.quality_score, -1::double precision) as q, c.review_count
      from public.catalog_raw_dish_cards c
      where v_len = 1 and c.release_id = v_release and left(lower(c.name), 1) = v_prefix
      order by coalesce(c.quality_score, -1::double precision) desc, c.review_count desc, c.id
      limit v_pool
    ) p
    union all
    select p.id, row_number() over (order by p.q desc, p.review_count desc, p.id)
    from (
      select c.id, coalesce(c.quality_score, -1::double precision) as q, c.review_count
      from public.catalog_raw_dish_cards c
      where v_len = 2 and c.release_id = v_release and left(lower(c.name), 2) = v_prefix
      order by coalesce(c.quality_score, -1::double precision) desc, c.review_count desc, c.id
      limit v_pool
    ) p
  ), cards as materialized (
    select c.*, pool.pop_rank,
      case when v_point is null then null
        else st_distance(c.listing_location, v_point)::integer end as computed_distance,
      lower(coalesce(c.food_category, '')) in ('drinks', 'beverages', 'bakery & desserts', 'desserts',
        'snacks & sides', 'snacks', 'bread', 'bread & pastries') as is_treat
    from pool
    join public.catalog_raw_dish_cards c on c.release_id = v_release and c.id = pool.id
    where c.dietary_flags @> v_needs
  ), history as (
    -- The diner's food history (signed in only): turned-down dishes go, eaten or liked ones rise.
    select a.dish_id, a.evidence::double precision as evidence, a.dismissed_until
    from public.user_dish_affinities a
    where v_user is not null and a.user_id = v_user
      and a.dish_id in (select id from cards)
  ), scored as (
    select c.*,
      (case when v_vector is null then 0.80 else 0.25 end)
        * (1 - (c.pop_rank - 1)::double precision / greatest((select count(*) from cards) - 1, 1))
      + case when v_vector is null then 0 else 0.55 * coalesce(t.fit, 0.5) end
      + case when c.computed_distance is null then 0 else 0.10 * exp(-c.computed_distance / 3000.0) end
      + 0.10 * greatest(coalesce(h.evidence / (2 + abs(h.evidence)), 0), 0)
      + case when c.image_url is not null then 0.03 else 0 end as score
    from cards c
    left join history h on h.dish_id = c.id
    left join public.dish_taste_vectors dtv on v_vector is not null and dtv.dish_id = c.id
    cross join lateral (
      -- tasteMatchPercent (src/lib/ai/tasteEngine.ts) on 0-1, pulled to 0.5 by the vector's confidence.
      select case
        when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then null
        else 0.5 + (m.fit - 0.5) * least(greatest(coalesce(dtv.confidence, 0)::double precision, 0), 1)
      end as fit
      from (
        select sum((1 + abs(u.v - 5)) * greatest(0, 1 - abs(u.v - u.dv) / 5)) / sum(1 + abs(u.v - 5)) as fit
        from unnest(v_vector, array[coalesce(dtv.sweet, 5), coalesce(dtv.spicy, 5), coalesce(dtv.sour, 5),
          coalesce(dtv.salty, 5), coalesce(dtv.rich, 5), coalesce(dtv.aromatic, 5)]::double precision[]) as u(v, dv)
        where v_vector is not null
      ) m
    ) t
    where h.dish_id is null or not (coalesce(h.dismissed_until > now(), false) or h.evidence < 0)
  ), per_stall as (
    select s.*, row_number() over (partition by s.venue_id order by s.score desc, s.pop_rank) as stall_rank
    from scored s
  ), screened as materialized (
    -- Halal is read from the dish's own status, else the card's tag (as the dish page reads it). Only
    -- the best few stalls' dishes are looked up (cards tagged halal first, as they mostly pass),
    -- which is all the list can show.
    select b.*
    from (
      select ps.* from per_stall ps
      where ps.stall_rank = 1
      order by coalesce(ps.dietary_flags, '{}'::text[]) @> array['halal']::text[] desc, ps.is_treat, ps.score desc, ps.pop_rank
      limit case when v_halal then 5 * (v_dish_limit + v_treat_limit) end
    ) b
    left join public.dishes d on v_halal and d.id = b.id
    where not v_halal or case d.dietary_status->'flags'->>'halal'
      when 'yes' then true
      when 'no' then false
      else coalesce(b.dietary_flags, '{}'::text[]) @> array['halal']::text[]
    end
  ), picked as (
    select s.*, row_number() over (partition by s.is_treat order by s.score desc, s.pop_rank) as course_rank
    from screened s
  ), listed as (
    select p.*, count(*) filter (where not p.is_treat) over () as meal_count
    from picked p
  )
  select coalesce(jsonb_agg(
      (to_jsonb(l) - 'listing_location' - 'quality_score' - 'pop_rank' - 'computed_distance' - 'is_treat'
        - 'score' - 'stall_rank' - 'course_rank' - 'meal_count')
        || jsonb_build_object('distance_meters', l.computed_distance)
      order by l.is_treat, l.score desc, l.pop_rank), '[]'::jsonb)
  into v_dishes
  from listed l
  -- Meals fill the list first; treats take the places meals leave, and a few more (one for every
  -- six places) so the app can show one now and then.
  where (not l.is_treat and l.course_rank <= v_dish_limit)
    or (l.is_treat and l.course_rank <= greatest(v_treat_limit, v_dish_limit - least(l.meal_count, v_dish_limit)));

  with stall_pool as materialized (
    select p.id, row_number() over (order by p.q desc, p.qrc desc, p.id) as pop_rank
    from (
      select c.id, coalesce(c.quality_score, -1::double precision) as q, c.quality_review_count as qrc
      from public.catalog_raw_venue_cards c
      where v_stall_limit > 0 and v_len = 1 and c.release_id = v_release and left(lower(c.name), 1) = v_prefix
      order by coalesce(c.quality_score, -1::double precision) desc, c.quality_review_count desc, c.id
      limit 100
    ) p
    union all
    select p.id, row_number() over (order by p.q desc, p.qrc desc, p.id)
    from (
      select c.id, coalesce(c.quality_score, -1::double precision) as q, c.quality_review_count as qrc
      from public.catalog_raw_venue_cards c
      where v_stall_limit > 0 and v_len = 2 and c.release_id = v_release and left(lower(c.name), 2) = v_prefix
      order by coalesce(c.quality_score, -1::double precision) desc, c.quality_review_count desc, c.id
      limit 100
    ) p
  ), stall_cards as materialized (
    select c.*, sp.pop_rank,
      case when v_point is null then null
        else st_distance(c.listing_location, v_point)::integer end as computed_distance
    from stall_pool sp
    join public.catalog_raw_venue_cards c on c.release_id = v_release and c.id = sp.id
  ), stall_scored as (
    select s.*,
      0.85 * (1 - (s.pop_rank - 1)::double precision / greatest((select count(*) from stall_cards) - 1, 1))
      + case when s.computed_distance is null then 0 else 0.15 * exp(-s.computed_distance / 3000.0) end as score
    from stall_cards s
  ), stall_named as (
    -- A chain shows once: its best (or, when close, nearest) outlet.
    select s.*, row_number() over (partition by lower(s.name) order by s.score desc, s.pop_rank) as name_rank
    from stall_scored s
  ), stall_listed as (
    select s.* from stall_named s where s.name_rank = 1
    order by s.score desc, s.pop_rank
    limit v_stall_limit
  )
  select coalesce(jsonb_agg(
      (to_jsonb(s) - 'listing_location' - 'quality_score' - 'pop_rank' - 'computed_distance' - 'score' - 'name_rank')
        || jsonb_build_object('distance_meters', s.computed_distance)
      order by s.score desc, s.pop_rank), '[]'::jsonb)
  into v_stalls
  from stall_listed s;

  return jsonb_build_object(
    'release_id', v_release,
    'prefix', v_prefix,
    'basis', case when v_vector is null then 'popular' else 'taste' end,
    'dishes', v_dishes,
    'stalls', v_stalls
  );
end;
$function$;

revoke all on function public.catalog_first_letter_search(
  text, double precision[], text[], double precision, double precision, integer, integer, uuid
) from public;
grant execute on function public.catalog_first_letter_search(
  text, double precision[], text[], double precision, double precision, integer, integer, uuid
) to anon, authenticated, service_role;
