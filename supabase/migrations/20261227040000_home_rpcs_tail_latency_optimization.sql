-- smoke: supabase/smoke/home_rpcs_tail_latency_optimization.sql
-- Forward migration (Phase C-Fix3 / Gate #10): Optimize tail latency of
--   public.get_top_picks_nearby_v1 (same 9-arg signature, 50 return columns, and
--     20261227030000 supper-hours priority)
--   public.get_featured_stalls_nearby_v1 (same 7-arg signature and 37 return columns
--     as 20261226040000)
-- Root causes proven by EXPLAIN (ANALYZE, BUFFERS) on hungry-prod-db:
--   1. Top 3 v_dietary_count=0 materialized 1,400+ venues in dense hubs (Orchard) and ran
--      UNION ALL without inner LIMIT v_per_stall per branch.
--   2. Top 3 v_dietary_count>0 executed dish_is_consumer_publishable_r32() BEFORE
--      dish_dietary_flags (3,868 calls for 41 vegetarian dishes at Orchard -> ~690-745ms).
--      Adding an OFFSET 0 barrier pushes dietary filtering ahead of publishability.
--   3. Featured ran dish_is_consumer_publishable_r32() and catalog_display_image_url()
--      (twice!) before dish_dietary_flags, and scanned dishes JOIN dish_images even when
--      public.dish_images has 0 eligible rows.
-- Pure CREATE OR REPLACE FUNCTION (no DDL/table locks, no BEGIN/COMMIT).

CREATE OR REPLACE FUNCTION public.get_top_picks_nearby_v1(
  p_lat double precision,
  p_lng double precision,
  p_radius_meters integer DEFAULT 1000,
  p_meal_slot text DEFAULT 'lunch'::text,
  p_dietary_flags text[] DEFAULT '{}'::text[],
  p_max_price numeric DEFAULT NULL::numeric,
  p_exclude_dish_ids text[] DEFAULT '{}'::text[],
  p_per_stall_limit integer DEFAULT 3,
  p_limit integer DEFAULT 36
)
 RETURNS TABLE(
   dish_id text, dish_name text, venue_id text, venue_name text, venue_logo_url text,
   building_id text, building_name text, planning_area text, operating_hours text, is_open boolean,
   venue_latitude double precision, venue_longitude double precision, coordinate_source text,
   distance_meters integer, price numeric, price_range text, rating numeric, review_count integer,
   image_url text, food_type text, food_category text, course text,
   meal_slots text[], is_standalone_meal boolean, is_sharing_bundle boolean,
   meal_classification_source text, meal_classification_confidence numeric,
   availability_flags text[], dietary_flags text[],
   taste_vector jsonb, taste_confidence numeric, taste_source text, media_rights_status text,
   product_type text, course_type text, serving_type text, preparation_state text,
   classification_version text, review_status text,
   ingredients text[], allergens text[], possible_cross_contact text[],
   cooking_method text, portion_type text,
   dietary_evidence_level text, dietary_evidence_source text, dietary_verified_at timestamptz,
   certification_status text, certification_scope text, certification_expiry_date date,
   dietary_claims jsonb
 )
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
      select v_raw.venue_id, v_raw.distance_meters, v_raw.supper_open_priority
      from (
        (
          select
            k.id as venue_id,
            st_distance(k.location, v_point)::integer as distance_meters,
            case
              when v_slot <> 'supper' then 0
              when k.operating_hours ~* '(24\s*h|24\s*hour|24/7|open\s*24|00:00|23:30|23:45|23:59|11:(?:30|45|59)[^0-9a-zA-Z]{0,2}pm|\m12(?::\d\d)?[^0-9a-zA-Z]{0,2}am\M|\m[1-5](?::\d\d)?[^0-9a-zA-Z]{0,2}am\M|0[1-5]:\d\d)' then 0
              when nullif(trim(k.operating_hours), '') is not null then 1
              else 2
            end as supper_open_priority
          from public.venues k
          join public.buildings b on b.id = k.building_id
          where k.location is not null
            and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
            and st_dwithin(k.location, v_point, v_retrieval_radius)
            and not b.is_closed_today
            and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
          order by k.location <-> v_point
          limit case when v_slot = 'supper' then 2000 else 260 end
        )
        union all
        select
          k.id as venue_id,
          st_distance(b.location, v_point)::integer as distance_meters,
          case
            when v_slot <> 'supper' then 0
            when k.operating_hours ~* '(24\s*h|24\s*hour|24/7|open\s*24|00:00|23:30|23:45|23:59|11:(?:30|45|59)[^0-9a-zA-Z]{0,2}pm|\m12(?::\d\d)?[^0-9a-zA-Z]{0,2}am\M|\m[1-5](?::\d\d)?[^0-9a-zA-Z]{0,2}am\M|0[1-5]:\d\d)' then 0
            when nullif(trim(k.operating_hours), '') is not null then 1
            else 2
          end as supper_open_priority
        from public.venues k
        join public.buildings b on b.id = k.building_id
        where k.location is null
          and b.location is not null
          and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
          and st_dwithin(b.location, v_point, v_retrieval_radius)
          and not b.is_closed_today
          and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
      ) v_raw
      order by v_raw.supper_open_priority asc, v_raw.distance_meters asc, v_raw.venue_id asc
    ),
    picked_raw as materialized (
      select pick.dish_id, nv.distance_meters, nv.supper_open_priority
      from eligible_venues nv
      cross join lateral (
        select cand.dish_id
        from (
          (
            select d.id as dish_id, d.must_order, d.is_featured, d.rating_avg, d.review_count
            from public.dishes d
            where d.venue_id = nv.venue_id
              and d.archived_at is null
              and not d.merchant_draft
              and d.price > 0
              and d.is_standalone_meal = true
              and not coalesce(d.is_sharing_bundle, false)
              and coalesce(d.review_status, '') <> 'rejected'
              and coalesce(d.product_type, 'prepared_food') not in ('beverage','grocery','merchandise','ingredient','add_on')
              and coalesce(d.course_type, 'main') = 'main'
              and coalesce(d.serving_type, 'individual') not in ('sharing','family','catering')
              and coalesce(d.preparation_state, 'ready_to_eat') not in ('frozen','raw','requires_preparation')
              and v_slot = any(coalesce(d.meal_slots, '{}'::text[]))
              and (p_max_price is null or d.price <= p_max_price)
              and not ('sold_out' = any(coalesce(d.availability_flags, '{}'::text[])))
              and not (d.id = any(v_exclude))
              and public.dish_is_consumer_publishable_r32(
                d.id, d.venue_id, d.archived_at, d.merchant_draft,
                d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
                d.canonical_dish_id, d.variant_id, d.image_sha256
              )
            order by d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id
            limit v_per_stall
          )
          union all
          (
            select d.id as dish_id, d.must_order, d.is_featured, d.rating_avg, d.review_count
            from public.dishes d
            where d.venue_id = nv.venue_id
              and d.archived_at is null
              and not d.merchant_draft
              and d.price > 0
              and d.meal_slots is null
              and d.course = 'Main'
              and coalesce(d.review_status, '') <> 'rejected'
              and coalesce(d.product_type, 'prepared_food') not in ('beverage','grocery','merchandise','ingredient','add_on')
              and coalesce(d.course_type, 'main') = 'main'
              and coalesce(d.serving_type, 'individual') not in ('sharing','family','catering')
              and coalesce(d.preparation_state, 'ready_to_eat') not in ('frozen','raw','requires_preparation')
              and (p_max_price is null or d.price <= p_max_price)
              and not ('sold_out' = any(coalesce(d.availability_flags, '{}'::text[])))
              and not (d.id = any(v_exclude))
              and public.dish_is_consumer_publishable_r32(
                d.id, d.venue_id, d.archived_at, d.merchant_draft,
                d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
                d.canonical_dish_id, d.variant_id, d.image_sha256
              )
            order by d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id
            limit v_per_stall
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
        pk.distance_meters, pk.supper_open_priority, d.price, d.price_range, d.rating_avg as rating, d.review_count,
        d.image_url as raw_image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url,
        d.food_type, d.food_category, d.course, d.meal_slots, d.is_standalone_meal, d.is_sharing_bundle,
        d.meal_classification_source, d.meal_classification_confidence,
        coalesce(d.availability_flags, '{}'::text[]) as availability_flags,
        d.product_type, d.course_type, d.serving_type, d.preparation_state,
        d.classification_version, d.review_status,
        d.ingredients, d.allergens, d.possible_cross_contact,
        d.cooking_method, d.portion_type,
        d.dietary_evidence_level, d.dietary_evidence_source, d.dietary_verified_at,
        d.certification_status, d.certification_scope, d.certification_expiry_date
      from picked_raw pk
      join public.dishes d on d.id = pk.dish_id
      join public.venues k on k.id = d.venue_id
      join public.buildings b on b.id = k.building_id
      order by pk.supper_open_priority asc, pk.distance_meters asc, d.rating_avg desc nulls last, d.review_count desc, d.id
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
      tr.media_rights_status,
      tr.product_type, tr.course_type, tr.serving_type, tr.preparation_state,
      tr.classification_version, tr.review_status,
      tr.ingredients, tr.allergens, tr.possible_cross_contact,
      tr.cooking_method, tr.portion_type,
      tr.dietary_evidence_level, tr.dietary_evidence_source, tr.dietary_verified_at,
      tr.certification_status, tr.certification_scope, tr.certification_expiry_date,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'requirement', dc.requirement,
          'status', dc.status,
          'source_type', dc.source_type,
          'source_reference', dc.source_reference,
          'scope', dc.scope,
          'verified_at', dc.verified_at,
          'expires_at', dc.expires_at,
          'reviewed_by', dc.reviewed_by
        ) order by dc.requirement)
        from public.dish_dietary_claims dc
        where dc.dish_id = tr.dish_id
      ), '[]'::jsonb) as dietary_claims
    from top_rows tr
    left join public.dish_taste_vectors dtv on dtv.dish_id = tr.dish_id
    order by tr.supper_open_priority asc, tr.distance_meters asc, tr.rating desc nulls last, tr.review_count desc, tr.dish_id;
  else
    return query
    with eligible_venues as materialized (
      select v_raw.venue_id, v_raw.distance_meters, v_raw.supper_open_priority
      from (
        select
          k.id as venue_id,
          st_distance(k.location, v_point)::integer as distance_meters,
          case
            when v_slot <> 'supper' then 0
            when k.operating_hours ~* '(24\s*h|24\s*hour|24/7|open\s*24|00:00|23:30|23:45|23:59|11:(?:30|45|59)[^0-9a-zA-Z]{0,2}pm|\m12(?::\d\d)?[^0-9a-zA-Z]{0,2}am\M|\m[1-5](?::\d\d)?[^0-9a-zA-Z]{0,2}am\M|0[1-5]:\d\d)' then 0
            when nullif(trim(k.operating_hours), '') is not null then 1
            else 2
          end as supper_open_priority
        from public.venues k
        join public.buildings b on b.id = k.building_id
        where k.location is not null
          and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
          and st_dwithin(k.location, v_point, v_retrieval_radius)
          and not b.is_closed_today
          and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
          and (
            (v_dietary_count = 1 and exists (
              select 1 from app_private.venue_dietary_candidates vdc
              where vdc.dietary_flag_id = v_dietary_ids[1] and vdc.venue_id = k.id
            ))
            or (v_dietary_count >= 2 and (
              select count(*) from app_private.venue_dietary_candidates vdc
              where vdc.venue_id = k.id and vdc.dietary_flag_id = any(v_dietary_ids)
            ) = v_dietary_count)
          )
        union all
        select
          k.id as venue_id,
          st_distance(b.location, v_point)::integer as distance_meters,
          case
            when v_slot <> 'supper' then 0
            when k.operating_hours ~* '(24\s*h|24\s*hour|24/7|open\s*24|00:00|23:30|23:45|23:59|11:(?:30|45|59)[^0-9a-zA-Z]{0,2}pm|\m12(?::\d\d)?[^0-9a-zA-Z]{0,2}am\M|\m[1-5](?::\d\d)?[^0-9a-zA-Z]{0,2}am\M|0[1-5]:\d\d)' then 0
            when nullif(trim(k.operating_hours), '') is not null then 1
            else 2
          end as supper_open_priority
        from public.venues k
        join public.buildings b on b.id = k.building_id
        where k.location is null
          and b.location is not null
          and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
          and st_dwithin(b.location, v_point, v_retrieval_radius)
          and not b.is_closed_today
          and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
          and (
            (v_dietary_count = 1 and exists (
              select 1 from app_private.venue_dietary_candidates vdc
              where vdc.dietary_flag_id = v_dietary_ids[1] and vdc.venue_id = k.id
            ))
            or (v_dietary_count >= 2 and (
              select count(*) from app_private.venue_dietary_candidates vdc
              where vdc.venue_id = k.id and vdc.dietary_flag_id = any(v_dietary_ids)
            ) = v_dietary_count)
          )
      ) v_raw
      order by v_raw.supper_open_priority asc, v_raw.distance_meters asc, v_raw.venue_id asc
    ),
    picked_raw as materialized (
      select pick.dish_id, nv.distance_meters, nv.supper_open_priority
      from eligible_venues nv
      cross join lateral (
        select cand.dish_id
        from (
          (
            select sub.dish_id, sub.must_order, sub.is_featured, sub.rating_avg, sub.review_count
            from (
              select
                d.id as dish_id, d.venue_id, d.archived_at, d.merchant_draft,
                d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
                d.canonical_dish_id, d.variant_id, d.image_sha256,
                d.must_order, d.is_featured, d.rating_avg, d.review_count
              from public.dishes d
              where d.venue_id = nv.venue_id
                and d.archived_at is null
                and not d.merchant_draft
                and d.price > 0
                and d.is_standalone_meal = true
                and not coalesce(d.is_sharing_bundle, false)
                and coalesce(d.review_status, '') <> 'rejected'
                and coalesce(d.product_type, 'prepared_food') not in ('beverage','grocery','merchandise','ingredient','add_on')
                and coalesce(d.course_type, 'main') = 'main'
                and coalesce(d.serving_type, 'individual') not in ('sharing','family','catering')
                and coalesce(d.preparation_state, 'ready_to_eat') not in ('frozen','raw','requires_preparation')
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
              order by d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id
              offset 0
            ) sub
            where public.dish_is_consumer_publishable_r32(
              sub.dish_id, sub.venue_id, sub.archived_at, sub.merchant_draft,
              sub.menu_approved_for_display, sub.menu_rights_status, sub.menu_source_url,
              sub.canonical_dish_id, sub.variant_id, sub.image_sha256
            )
            limit v_per_stall
          )
          union all
          (
            select sub.dish_id, sub.must_order, sub.is_featured, sub.rating_avg, sub.review_count
            from (
              select
                d.id as dish_id, d.venue_id, d.archived_at, d.merchant_draft,
                d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
                d.canonical_dish_id, d.variant_id, d.image_sha256,
                d.must_order, d.is_featured, d.rating_avg, d.review_count
              from public.dishes d
              where d.venue_id = nv.venue_id
                and d.archived_at is null
                and not d.merchant_draft
                and d.price > 0
                and d.meal_slots is null
                and d.course = 'Main'
                and coalesce(d.review_status, '') <> 'rejected'
                and coalesce(d.product_type, 'prepared_food') not in ('beverage','grocery','merchandise','ingredient','add_on')
                and coalesce(d.course_type, 'main') = 'main'
                and coalesce(d.serving_type, 'individual') not in ('sharing','family','catering')
                and coalesce(d.preparation_state, 'ready_to_eat') not in ('frozen','raw','requires_preparation')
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
              order by d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id
              offset 0
            ) sub
            where public.dish_is_consumer_publishable_r32(
              sub.dish_id, sub.venue_id, sub.archived_at, sub.merchant_draft,
              sub.menu_approved_for_display, sub.menu_rights_status, sub.menu_source_url,
              sub.canonical_dish_id, sub.variant_id, sub.image_sha256
            )
            limit v_per_stall
          )
        ) cand
        order by cand.must_order desc, cand.is_featured desc, cand.rating_avg desc, cand.review_count desc, cand.dish_id
        limit v_per_stall
      ) pick
      where not public.catalog_entity_has_whole_hold_r32('venue', nv.venue_id)
      limit (v_limit * 2)
    ),
    top_ids as materialized (
      select pk.dish_id, pk.distance_meters, pk.supper_open_priority
      from picked_raw pk
      join public.dishes d on d.id = pk.dish_id
      order by pk.supper_open_priority asc, pk.distance_meters asc, d.rating_avg desc nulls last, d.review_count desc, d.id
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
      d.media_rights_status,
      d.product_type, d.course_type, d.serving_type, d.preparation_state,
      d.classification_version, d.review_status,
      d.ingredients, d.allergens, d.possible_cross_contact,
      d.cooking_method, d.portion_type,
      d.dietary_evidence_level, d.dietary_evidence_source, d.dietary_verified_at,
      d.certification_status, d.certification_scope, d.certification_expiry_date,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'requirement', dc.requirement,
          'status', dc.status,
          'source_type', dc.source_type,
          'source_reference', dc.source_reference,
          'scope', dc.scope,
          'verified_at', dc.verified_at,
          'expires_at', dc.expires_at,
          'reviewed_by', dc.reviewed_by
        ) order by dc.requirement)
        from public.dish_dietary_claims dc
        where dc.dish_id = d.id
      ), '[]'::jsonb) as dietary_claims
    from top_ids ti
    join public.dishes d on d.id = ti.dish_id
    join public.venues k on k.id = d.venue_id
    join public.buildings b on b.id = k.building_id
    left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
    order by ti.supper_open_priority asc, ti.distance_meters asc, d.rating_avg desc nulls last, d.review_count desc, d.id;
  end if;
end;
$function$;

GRANT EXECUTE ON FUNCTION public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) TO anon, authenticated, service_role;

create or replace function public.get_featured_stalls_nearby_v1(
  p_lat double precision,
  p_lng double precision,
  p_radius_meters integer default 3000,
  p_dietary_flags text[] default '{}'::text[],
  p_stall_limit integer default 12,
  p_dishes_per_stall integer default 12,
  p_exclude_venue_ids text[] default '{}'::text[]
)
returns table (
  venue_id text,
  venue_name text,
  venue_logo_url text,
  venue_cover_url text,
  venue_cover_rights_status text,
  building_id text,
  building_name text,
  address text,
  unit_number text,
  floor text,
  planning_area text,
  cuisine_tags text[],
  google_rating numeric,
  google_review_count integer,
  venue_latitude double precision,
  venue_longitude double precision,
  distance_meters integer,
  operating_hours text,
  is_open boolean,
  dish_id text,
  dish_name text,
  price numeric,
  price_range text,
  rating numeric,
  review_count integer,
  must_order boolean,
  image_url text,
  media_rights_status text,
  image_quality_score smallint,
  hero_eligible boolean,
  perceptual_hash text,
  image_sha256 text,
  food_type text,
  dietary_flags text[],
  taste_vector jsonb,
  taste_confidence numeric,
  stall_photo_count integer
)
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_point geography;
  v_radius double precision := least(greatest(coalesce(p_radius_meters, 3000), 500), 25000);
  v_stall_limit integer := least(greatest(coalesce(p_stall_limit, 12), 1), 24);
  v_dishes_per_stall integer := least(greatest(coalesce(p_dishes_per_stall, 12), 5), 20);
  v_dietary text[] := coalesce(array(select distinct btrim(x) from unnest(coalesce(p_dietary_flags, '{}'::text[])) x where nullif(btrim(x), '') is not null), '{}'::text[]);
  v_exclude_ids text[] := coalesce(p_exclude_venue_ids, '{}'::text[]);
  v_dietary_ids uuid[] := '{}'::uuid[];
  v_dietary_count integer := 0;
  v_stage_b_cap integer := least(greatest(least(greatest(coalesce(p_dishes_per_stall, 12), 5), 20) + 8, 20), 32);
  v_has_dish_images boolean := false;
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

  select exists (
    select 1
    from public.dish_images di
    where di.media_approved_for_display = true
      and di.hero_eligible is distinct from false
      and di.media_rights_status in (
        'brand_official', 'operator_owned', 'merchant_owned',
        'user_submitted', 'permitted_api', 'licensed'
      )
    limit 1
  ) into v_has_dish_images;

  v_point := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;

  return query
  with seed_venues as (
    select f.venue_id, f.location as cand_location, f.approx_photo_count
    from (
      select fc.venue_id, fc.location, fc.approx_photo_count
      from app_private.featured_venue_candidates fc
      where v_dietary_count = 0
        and st_dwithin(fc.location, v_point, v_radius)
        and (cardinality(v_exclude_ids) = 0 or not (fc.venue_id = any(v_exclude_ids)))
      order by fc.location <-> v_point
      limit 160
    ) f
    union all
    select f1.venue_id, f1.location as cand_location, f1.approx_photo_count
    from (
      select fd.venue_id, fd.location, fd.approx_photo_count
      from app_private.featured_venue_dietary_candidates fd
      where v_dietary_count = 1
        and fd.dietary_slug = v_dietary[1]
        and st_dwithin(fd.location, v_point, v_radius)
        and (cardinality(v_exclude_ids) = 0 or not (fd.venue_id = any(v_exclude_ids)))
      order by fd.location <-> v_point
      limit 160
    ) f1
    union all
    select fm.venue_id, fm.cand_location, fm.approx_photo_count
    from (
      select
        fd.venue_id,
        fc.location as cand_location,
        min(fd.approx_photo_count)::integer as approx_photo_count
      from app_private.featured_venue_dietary_candidates fd
      join app_private.featured_venue_candidates fc on fc.venue_id = fd.venue_id
      where v_dietary_count >= 2
        and fd.dietary_slug = any(v_dietary)
        and st_dwithin(fd.location, v_point, v_radius)
        and (cardinality(v_exclude_ids) = 0 or not (fd.venue_id = any(v_exclude_ids)))
      group by fd.venue_id, fc.location
      having count(*) = v_dietary_count
      order by fc.location <-> v_point
      limit 200
    ) fm
  ),
  nearby_venues as materialized (
    select
      nv.id as venue_id,
      nv.name as venue_name,
      nullif(trim(nv.logo_url), '') as venue_logo_url,
      case
        when nv.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
          and public.catalog_display_image_url(
            nv.image_url, nv.media_approved_for_display, nv.media_rights_status, nv.media_source_url
          ) is not null
        then public.catalog_display_image_url(
          nv.image_url, nv.media_approved_for_display, nv.media_rights_status, nv.media_source_url
        )
        else null::text
      end as venue_cover_url,
      case
        when nv.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
        then nv.media_rights_status
        else null::text
      end as venue_cover_rights_status,
      nv.building_id,
      b.name as building_name,
      coalesce(nullif(trim(nv.address), ''), nullif(trim(b.address), '')) as address,
      coalesce(nullif(trim(nv.unit_number), ''), '') as unit_number,
      coalesce(nullif(trim(nv.floor), ''), '') as floor,
      coalesce(nv.planning_area, b.planning_area) as planning_area,
      coalesce(nv.cuisine_tags, '{}'::text[]) as cuisine_tags,
      nv.google_rating,
      nv.google_review_count,
      coalesce(nv.latitude, b.latitude) as venue_latitude,
      coalesce(nv.longitude, b.longitude) as venue_longitude,
      st_distance(coalesce(nv.location, b.location), v_point)::integer as distance_meters,
      nullif(trim(nv.operating_hours), '') as operating_hours,
      nv.is_open,
      sv.approx_photo_count
    from seed_venues sv
    join public.venues nv on nv.id = sv.venue_id
    join public.buildings b on b.id = nv.building_id
    where coalesce(nv.operating_status, 'open_permanently') = 'open_permanently'
      and not b.is_closed_today
      and st_distance(coalesce(nv.location, b.location), v_point) <= v_radius
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = nv.id)
      and not public.catalog_entity_has_whole_hold_r32('venue', nv.id)
    order by distance_meters asc, nv.id
    limit case when v_dietary_count <= 1 then 120 else 80 end
  ),
  stage_a_urls as (
    select
      nv.venue_id,
      btrim(d.image_url) as raw_url
    from nearby_venues nv
    join public.dishes d on d.venue_id = nv.venue_id
    where v_dietary_count >= 2
      and d.archived_at is null
      and not d.merchant_draft
      and d.media_approved_for_display = true
      and d.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
      and d.hero_eligible is distinct from false
      and d.image_url is not null
      and btrim(d.image_url) <> ''
      and (nv.venue_logo_url is null or btrim(d.image_url) <> nv.venue_logo_url)
      and (
        select count(*)
        from public.dish_dietary_flags ddf
        where ddf.dish_id = d.id
          and ddf.dietary_flag_id = any(v_dietary_ids)
      ) = v_dietary_count
    union all
    select
      nv.venue_id,
      btrim(di.url) as raw_url
    from nearby_venues nv
    join public.dishes d on d.venue_id = nv.venue_id
    join public.dish_images di on di.dish_id = d.id
    where v_dietary_count >= 2
      and v_has_dish_images
      and d.archived_at is null
      and not d.merchant_draft
      and di.media_approved_for_display = true
      and di.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
      and di.hero_eligible is distinct from false
      and di.url is not null
      and btrim(di.url) <> ''
      and (nv.venue_logo_url is null or btrim(di.url) <> nv.venue_logo_url)
      and (
        select count(*)
        from public.dish_dietary_flags ddf
        where ddf.dish_id = d.id
          and ddf.dietary_flag_id = any(v_dietary_ids)
      ) = v_dietary_count
  ),
  qualified_venue_counts as (
    select
      nv.venue_id,
      nv.approx_photo_count
    from nearby_venues nv
    where v_dietary_count <= 1
    union all
    select
      sau.venue_id,
      count(distinct sau.raw_url)::integer as approx_photo_count
    from stage_a_urls sau
    where v_dietary_count >= 2
    group by sau.venue_id
    having count(distinct sau.raw_url) >= 5
  ),
  candidate_venues as materialized (
    select
      nv.venue_id,
      nv.venue_name,
      nv.venue_logo_url,
      nv.venue_cover_url,
      nv.venue_cover_rights_status,
      nv.building_id,
      nv.building_name,
      nv.address,
      nv.unit_number,
      nv.floor,
      nv.planning_area,
      nv.cuisine_tags,
      nv.google_rating,
      nv.google_review_count,
      nv.venue_latitude,
      nv.venue_longitude,
      nv.distance_meters,
      nv.operating_hours,
      nv.is_open,
      qvc.approx_photo_count
    from nearby_venues nv
    join qualified_venue_counts qvc on qvc.venue_id = nv.venue_id
    order by
      qvc.approx_photo_count desc,
      (nv.venue_cover_url is not null) desc,
      coalesce(nv.google_rating, 0) desc,
      coalesce(nv.google_review_count, 0) desc,
      nv.distance_meters asc,
      nv.venue_id
    limit least(greatest(v_stall_limit + 4, 14), 28)
  ),
  stage_b_photos as (
    select
      cv.venue_id,
      cv.venue_name,
      cv.venue_logo_url,
      cv.venue_cover_url,
      cv.venue_cover_rights_status,
      cv.building_id,
      cv.building_name,
      cv.address,
      cv.unit_number,
      cv.floor,
      cv.planning_area,
      cv.cuisine_tags,
      cv.google_rating,
      cv.google_review_count,
      cv.venue_latitude,
      cv.venue_longitude,
      cv.distance_meters,
      cv.operating_hours,
      cv.is_open,
      dp.dish_id,
      dp.dish_name,
      dp.price,
      dp.price_range,
      dp.rating,
      dp.review_count,
      dp.must_order,
      dp.display_url,
      dp.rights_status,
      dp.quality_score,
      dp.hero_ok,
      dp.phash,
      dp.image_sha256,
      dp.food_type,
      2 as src_rank,
      0 as sort_order
    from candidate_venues cv
    cross join lateral (
      select
        sub.dish_id,
        sub.dish_name,
        sub.price,
        sub.price_range,
        sub.rating,
        sub.review_count,
        sub.must_order,
        img.display_url,
        sub.rights_status,
        sub.quality_score,
        sub.hero_ok,
        sub.phash,
        sub.image_sha256,
        sub.food_type
      from (
        select
          d.id as dish_id,
          d.venue_id,
          d.archived_at,
          d.merchant_draft,
          d.menu_approved_for_display,
          d.menu_rights_status,
          d.menu_source_url,
          d.canonical_dish_id,
          d.variant_id,
          d.name as dish_name,
          d.price,
          d.price_range,
          d.rating_avg as rating,
          d.review_count,
          d.must_order,
          d.image_url,
          d.media_approved_for_display,
          d.media_rights_status as rights_status,
          d.media_source_url,
          d.image_quality_score as quality_score,
          d.hero_eligible as hero_ok,
          d.perceptual_hash as phash,
          d.image_sha256 as image_sha256,
          d.food_type
        from public.dishes d
        where d.venue_id = cv.venue_id
          and d.archived_at is null
          and not d.merchant_draft
          and d.media_approved_for_display = true
          and d.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
          and d.hero_eligible is distinct from false
          and d.image_url is not null
          and (cv.venue_logo_url is null or btrim(d.image_url) <> cv.venue_logo_url)
          and (
            v_dietary_count = 0
            or (v_dietary_count = 1 and exists (
              select 1 from public.dish_dietary_flags ddf
              where ddf.dish_id = d.id and ddf.dietary_flag_id = v_dietary_ids[1]
            ))
            or (v_dietary_count >= 2 and (
              select count(*) from public.dish_dietary_flags ddf
              where ddf.dish_id = d.id and ddf.dietary_flag_id = any(v_dietary_ids)
            ) = v_dietary_count)
          )
        order by
          (d.hero_eligible is true) desc,
          (d.hero_eligible is null) desc,
          d.image_quality_score desc nulls last,
          d.must_order desc,
          d.rating_avg desc,
          d.review_count desc,
          d.id
        offset 0
      ) sub
      cross join lateral (
        select public.catalog_display_image_url(
          sub.image_url, sub.media_approved_for_display, sub.rights_status, sub.media_source_url
        ) as display_url
      ) img
      where img.display_url is not null
        and public.dish_is_consumer_publishable_r32(
          sub.dish_id, sub.venue_id, sub.archived_at, sub.merchant_draft,
          sub.menu_approved_for_display, sub.menu_rights_status, sub.menu_source_url,
          sub.canonical_dish_id, sub.variant_id, sub.image_sha256
        )
      limit v_stage_b_cap
    ) dp
    union all
    select
      cv.venue_id,
      cv.venue_name,
      cv.venue_logo_url,
      cv.venue_cover_url,
      cv.venue_cover_rights_status,
      cv.building_id,
      cv.building_name,
      cv.address,
      cv.unit_number,
      cv.floor,
      cv.planning_area,
      cv.cuisine_tags,
      cv.google_rating,
      cv.google_review_count,
      cv.venue_latitude,
      cv.venue_longitude,
      cv.distance_meters,
      cv.operating_hours,
      cv.is_open,
      dg.dish_id,
      dg.dish_name,
      dg.price,
      dg.price_range,
      dg.rating,
      dg.review_count,
      dg.must_order,
      dg.display_url,
      dg.rights_status,
      dg.quality_score,
      dg.hero_ok,
      dg.phash,
      dg.image_sha256,
      dg.food_type,
      1 as src_rank,
      dg.sort_order
    from candidate_venues cv
    cross join lateral (
      select
        sub.dish_id,
        sub.dish_name,
        sub.price,
        sub.price_range,
        sub.rating,
        sub.review_count,
        sub.must_order,
        img.display_url,
        sub.rights_status,
        sub.quality_score,
        sub.hero_ok,
        sub.phash,
        sub.image_sha256,
        sub.food_type,
        sub.sort_order
      from (
        select
          d.id as dish_id,
          d.venue_id,
          d.archived_at,
          d.merchant_draft,
          d.menu_approved_for_display,
          d.menu_rights_status,
          d.menu_source_url,
          d.canonical_dish_id,
          d.variant_id,
          d.name as dish_name,
          d.price,
          d.price_range,
          d.rating_avg as rating,
          d.review_count,
          d.must_order,
          di.url as image_url,
          di.media_approved_for_display,
          di.media_rights_status as rights_status,
          di.media_source_url,
          coalesce(di.image_quality_score, case when btrim(di.url) = btrim(d.image_url) then d.image_quality_score end) as quality_score,
          coalesce(di.hero_eligible, case when btrim(di.url) = btrim(d.image_url) then d.hero_eligible end) as hero_ok,
          coalesce(di.perceptual_hash, case when btrim(di.url) = btrim(d.image_url) then d.perceptual_hash end) as phash,
          case when btrim(di.url) = btrim(d.image_url) then d.image_sha256 end as image_sha256,
          d.food_type,
          di.sort_order
        from public.dishes d
        join public.dish_images di on di.dish_id = d.id
        where v_has_dish_images
          and d.venue_id = cv.venue_id
          and d.archived_at is null
          and not d.merchant_draft
          and di.media_approved_for_display = true
          and di.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
          and di.hero_eligible is distinct from false
          and (cv.venue_logo_url is null or btrim(di.url) <> cv.venue_logo_url)
          and (
            v_dietary_count = 0
            or (v_dietary_count = 1 and exists (
              select 1 from public.dish_dietary_flags ddf
              where ddf.dish_id = d.id and ddf.dietary_flag_id = v_dietary_ids[1]
            ))
            or (v_dietary_count >= 2 and (
              select count(*) from public.dish_dietary_flags ddf
              where ddf.dish_id = d.id and ddf.dietary_flag_id = any(v_dietary_ids)
            ) = v_dietary_count)
          )
        order by
          (di.hero_eligible is true) desc,
          (di.hero_eligible is null) desc,
          di.image_quality_score desc nulls last,
          di.sort_order asc,
          d.rating_avg desc,
          d.id
        offset 0
      ) sub
      cross join lateral (
        select public.catalog_display_image_url(
          sub.image_url, sub.media_approved_for_display, sub.rights_status, sub.media_source_url
        ) as display_url
      ) img
      where img.display_url is not null
        and public.dish_is_consumer_publishable_r32(
          sub.dish_id, sub.venue_id, sub.archived_at, sub.merchant_draft,
          sub.menu_approved_for_display, sub.menu_rights_status, sub.menu_source_url,
          sub.canonical_dish_id, sub.variant_id, sub.image_sha256
        )
      limit 32
    ) dg
  ),
  best_per_dish as (
    select
      sbp.*,
      row_number() over (
        partition by sbp.venue_id, sbp.dish_id
        order by
          (sbp.hero_ok is true) desc,
          (sbp.hero_ok is null) desc,
          sbp.quality_score desc nulls last,
          sbp.src_rank asc,
          sbp.sort_order asc
      ) as img_rn
    from stage_b_photos sbp
    where sbp.hero_ok is distinct from false
  ),
  genuine_dishes as (
    select
      bpd.venue_id,
      bpd.venue_name,
      bpd.venue_logo_url,
      bpd.venue_cover_url,
      bpd.venue_cover_rights_status,
      bpd.building_id,
      bpd.building_name,
      bpd.address,
      bpd.unit_number,
      bpd.floor,
      bpd.planning_area,
      bpd.cuisine_tags,
      bpd.google_rating,
      bpd.google_review_count,
      bpd.venue_latitude,
      bpd.venue_longitude,
      bpd.distance_meters,
      bpd.operating_hours,
      bpd.is_open,
      bpd.dish_id,
      bpd.dish_name,
      bpd.price,
      bpd.price_range,
      bpd.rating,
      bpd.review_count,
      bpd.must_order,
      bpd.display_url as image_url,
      bpd.rights_status as media_rights_status,
      bpd.quality_score as image_quality_score,
      bpd.hero_ok as hero_eligible,
      bpd.phash as perceptual_hash,
      bpd.image_sha256,
      bpd.food_type,
      coalesce(
        nullif(trim(bpd.phash), ''),
        nullif(trim(bpd.image_sha256), ''),
        bpd.display_url
      ) as dedupe_key
    from best_per_dish bpd
    where bpd.img_rn = 1
      and (bpd.venue_logo_url is null or bpd.display_url <> bpd.venue_logo_url)
  ),
  deduped as (
    select
      gd.*,
      row_number() over (
        partition by gd.venue_id, gd.dedupe_key
        order by
          (gd.hero_eligible is true) desc,
          (gd.hero_eligible is null) desc,
          gd.image_quality_score desc nulls last,
          gd.must_order desc,
          gd.rating desc,
          gd.review_count desc,
          gd.dish_id
      ) as dup_rn
    from genuine_dishes gd
  ),
  counted_stalls as (
    select
      dd.*,
      count(*) over (partition by dd.venue_id)::integer as stall_photo_count,
      row_number() over (
        partition by dd.venue_id
        order by
          (dd.hero_eligible is true) desc,
          (dd.hero_eligible is null) desc,
          dd.image_quality_score desc nulls last,
          dd.must_order desc,
          dd.rating desc,
          dd.review_count desc,
          dd.dish_id
      ) as stall_dish_rn
    from deduped dd
    where dd.dup_rn = 1
  ),
  top_stalls as (
    select
      cs.venue_id,
      row_number() over (
        order by
          cs.stall_photo_count desc,
          (cs.venue_cover_url is not null) desc,
          coalesce(cs.google_rating, 0) desc,
          coalesce(cs.google_review_count, 0) desc,
          cs.distance_meters asc,
          cs.venue_id
      ) as stall_rn
    from counted_stalls cs
    where cs.stall_dish_rn = 1
      and cs.stall_photo_count >= 5
    limit v_stall_limit
  )
  select
    cs.venue_id,
    cs.venue_name,
    cs.venue_logo_url,
    cs.venue_cover_url,
    cs.venue_cover_rights_status,
    cs.building_id,
    cs.building_name,
    cs.address,
    cs.unit_number,
    cs.floor,
    cs.planning_area,
    cs.cuisine_tags,
    cs.google_rating,
    cs.google_review_count,
    cs.venue_latitude,
    cs.venue_longitude,
    cs.distance_meters,
    cs.operating_hours,
    cs.is_open,
    cs.dish_id,
    cs.dish_name,
    cs.price,
    cs.price_range,
    cs.rating,
    cs.review_count,
    cs.must_order,
    cs.image_url,
    cs.media_rights_status,
    cs.image_quality_score,
    cs.hero_eligible,
    cs.perceptual_hash,
    cs.image_sha256,
    cs.food_type,
    coalesce(
      (
        select array_agg(df.slug::text order by df.slug::text)
        from public.dish_dietary_flags ddf
        join public.dietary_flags df on df.id = ddf.dietary_flag_id
        where ddf.dish_id = cs.dish_id
      ),
      '{}'::text[]
    ) as dietary_flags,
    case
      when dtv.dish_id is not null then jsonb_build_object(
        'sweet', dtv.sweet,
        'spicy', dtv.spicy,
        'sour', dtv.sour,
        'salty', dtv.salty,
        'rich', dtv.rich,
        'aromatic', dtv.aromatic
      )
      else null::jsonb
    end as taste_vector,
    case
      when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then 0::numeric
      else coalesce(dtv.confidence, 0)::numeric
    end as taste_confidence,
    cs.stall_photo_count
  from counted_stalls cs
  join top_stalls ts on ts.venue_id = cs.venue_id
  left join public.dish_taste_vectors dtv on dtv.dish_id = cs.dish_id
  where cs.stall_dish_rn <= v_dishes_per_stall
  order by ts.stall_rn asc, cs.stall_dish_rn asc;
end;
$$;

revoke all on function public.get_featured_stalls_nearby_v1(
  double precision, double precision, integer, text[], integer, integer, text[]
) from public;
grant execute on function public.get_featured_stalls_nearby_v1(
  double precision, double precision, integer, text[], integer, integer, text[]
) to anon, authenticated, service_role;
