-- no-rehearsal: Owner-approved waiver (2026-12-24) for OCI self-hosted Postgres 17 prod
-- smoke: supabase/smoke/taste_recommendations_spatial_knn.sql
-- Repair get_taste_recommendations latency and anon accessibility by using an inline GiST KNN
-- CTE directly on venues.location (avoiding internal helper ACL + 41k-row Hash Join) and bounding
-- per-venue candidate dishes via idx_dishes_displayable_top_by_venue.
-- Rollback: supabase/rollbacks/20261224131000_taste_recommendations_spatial_knn.down.sql

create or replace function public.get_taste_recommendations(
  p_surface text,
  p_user_vector double precision[],
  p_dietary_flags text[] default '{}'::text[],
  p_query text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default null,
  p_exclude_dish_ids text[] default '{}'::text[],
  p_limit integer default 20
)
returns table (
  dish_id text,
  match_score double precision,
  match_percent integer,
  match_reason text,
  is_serendipitous boolean,
  venue_id text,
  building_id text,
  venue_name text,
  unit_number text,
  floor text,
  name text,
  image_url text,
  blurhash text,
  distance_meters integer,
  rating numeric,
  review_count integer,
  price numeric,
  price_range text,
  food_type text,
  taste_tags text[],
  taste_vector jsonb,
  dietary_flags text[],
  latitude double precision,
  longitude double precision
)
language sql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
  with params as (
    select
      coalesce(p_user_vector, array[5, 5, 5, 5, 5, 5]::double precision[]) as user_arr,
      coalesce(p_dietary_flags, '{}'::text[]) as dietary_flags,
      nullif(trim(coalesce(p_query, '')), '') as query,
      p_lat as lat,
      p_lng as lng,
      case
        when p_lat is not null and p_lng is not null
          then st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography
        else null::geography
      end as point,
      nullif(p_radius_meters, 0) as radius_filter_meters,
      greatest(coalesce(p_radius_meters, 2500), 1) as score_radius_meters,
      coalesce(p_exclude_dish_ids, '{}'::text[]) as exclude_dish_ids,
      greatest(coalesce(p_limit, 20), 1) as result_limit
  ),
  spatial_venues as materialized (
    select
      nv.id as venue_id,
      nv.building_id,
      nv.name as venue_name,
      nv.unit_number,
      nv.floor,
      nv.latitude as v_latitude,
      nv.longitude as v_longitude,
      nv.location as v_location,
      nv.dist_m::integer as request_distance_meters
    from params
    cross join lateral (
      select
        k.id,
        k.building_id,
        k.name,
        k.unit_number,
        k.floor,
        k.latitude,
        k.longitude,
        k.location,
        st_distance(k.location, params.point) as dist_m
      from (
        select
          v.id,
          v.building_id,
          v.name,
          v.unit_number,
          v.floor,
          v.latitude,
          v.longitude,
          v.location,
          v.operating_status
        from public.venues v
        where v.location is not null
        order by v.location <-> params.point
        limit 160
      ) k
      where coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
        and st_distance(k.location, params.point) <= coalesce(params.radius_filter_meters, params.score_radius_meters)::double precision
        and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
      order by dist_m asc, k.id
      limit 60
    ) nv
    where params.point is not null
  ),
  liked_tag_counts as (
    select lower(trim(tag)) as tag, count(*)::double precision as tag_count
    from user_favourite_dishes f
    join dishes d on d.id = f.dish_id
    cross join lateral unnest(d.taste_tags) as tag
    where f.user_id = auth.uid()
      and trim(tag) <> ''
    group by lower(trim(tag))
  ),
  tag_affinity as (
    select tag, tag_count / max(tag_count) over () as affinity
    from liked_tag_counts
  ),
  vector_candidates as (
    select
      d.id as dish_id,
      d.name,
      d.distance_meters,
      d.rating_avg,
      d.taste_tags,
      d.venue_id,
      d.building_id,
      d.venue_name,
      d.unit_number,
      d.floor,
      d.food_type,
      d.price,
      d.price_range,
      d.review_count,
      d.blurhash,
      public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as display_image_url,
      coalesce(d.v_latitude, d.b_latitude) as pin_latitude,
      coalesce(d.v_longitude, d.b_longitude) as pin_longitude,
      coalesce(
        d.request_distance_meters,
        case
          when params.point is not null then
            st_distance(coalesce(d.v_location, d.b_location), params.point)::integer
          else d.distance_meters
        end
      ) as distance_from_user,
      dtv.sweet,
      dtv.spicy,
      dtv.sour,
      dtv.salty,
      dtv.rich,
      dtv.aromatic,
      case
        when coalesce(dtv.source, 'default') = 'default' then 0::double precision
        else least(greatest(coalesce(dtv.confidence, 0)::double precision, 0), 1)
      end as confidence,
      coalesce(
        (
          select
            sum((1.0 + abs(u.uv - 5.0)) * greatest(0.0, 1.0 - abs(u.uv - u.dv) / 5.0))
            / nullif(sum(1.0 + abs(u.uv - 5.0)), 0.0)
          from unnest(
            params.user_arr,
            array[coalesce(dtv.sweet, 5.0)::double precision, coalesce(dtv.spicy, 5.0)::double precision, coalesce(dtv.sour, 5.0)::double precision, coalesce(dtv.salty, 5.0)::double precision, coalesce(dtv.rich, 5.0)::double precision, coalesce(dtv.aromatic, 5.0)::double precision]
          ) as u(uv, dv)
        ),
        0.5::double precision
      ) as vector_score,
      case
        when params.point is not null then
          greatest(
            0,
            1 - (
              coalesce(
                d.request_distance_meters::double precision,
                st_distance(coalesce(d.v_location, d.b_location), params.point)
              ) / params.score_radius_meters
            )
          )
        else greatest(0, 1 - (d.distance_meters::double precision / params.score_radius_meters))
      end as distance_score,
      least(greatest(d.rating_avg::double precision / 5, 0), 1) as rating_score
    from params
    cross join lateral (
      select
        d.id,
        d.name,
        d.distance_meters,
        d.rating_avg,
        d.taste_tags,
        d.venue_id,
        d.building_id,
        d.food_type,
        d.price,
        d.price_range,
        d.review_count,
        d.blurhash,
        d.image_url,
        d.media_approved_for_display,
        d.media_rights_status,
        d.media_source_url,
        d.menu_approved_for_display,
        d.menu_rights_status,
        d.menu_source_url,
        sv.venue_name,
        sv.unit_number,
        sv.floor,
        sv.v_latitude,
        sv.v_longitude,
        sv.v_location,
        b.latitude as b_latitude,
        b.longitude as b_longitude,
        b.location as b_location,
        sv.request_distance_meters
      from spatial_venues sv
      join buildings b on b.id = sv.building_id
      cross join lateral (
        select
          di.id,
          di.name,
          di.distance_meters,
          di.rating_avg,
          di.taste_tags,
          di.venue_id,
          di.building_id,
          di.food_type,
          di.price,
          di.price_range,
          di.review_count,
          di.blurhash,
          di.image_url,
          di.media_approved_for_display,
          di.media_rights_status,
          di.media_source_url,
          di.menu_approved_for_display,
          di.menu_rights_status,
          di.menu_source_url
        from dishes di
        where di.venue_id = sv.venue_id
          and di.archived_at is null
          and not di.merchant_draft
          and (
            params.query is null
            or concat_ws(' ', di.name, sv.venue_name, array_to_string(di.taste_tags, ' ')) ilike '%' || params.query || '%'
          )
        order by di.must_order desc, di.is_featured desc, di.rating_avg desc, di.id
        limit case when params.query is null then 6 else 15 end
      ) d
      where params.point is not null
      union all
      select
        d.id,
        d.name,
        d.distance_meters,
        d.rating_avg,
        d.taste_tags,
        d.venue_id,
        d.building_id,
        d.food_type,
        d.price,
        d.price_range,
        d.review_count,
        d.blurhash,
        d.image_url,
        d.media_approved_for_display,
        d.media_rights_status,
        d.media_source_url,
        d.menu_approved_for_display,
        d.menu_rights_status,
        d.menu_source_url,
        v.name as venue_name,
        v.unit_number,
        v.floor,
        v.latitude as v_latitude,
        v.longitude as v_longitude,
        v.location as v_location,
        b.latitude as b_latitude,
        b.longitude as b_longitude,
        b.location as b_location,
        null::integer as request_distance_meters
      from dishes d
      join venues v on v.id = d.venue_id
      join buildings b on b.id = d.building_id
      where params.point is null
        and d.archived_at is null
        and not d.merchant_draft
        and (params.radius_filter_meters is null or d.distance_meters <= params.radius_filter_meters)
        and (
          params.query is null
          or concat_ws(' ', d.name, v.name, array_to_string(d.taste_tags, ' ')) ilike '%' || params.query || '%'
        )
    ) d
    join dish_taste_vectors dtv on dtv.dish_id = d.id
    where coalesce(dtv.source, 'default') <> 'default'
      and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = d.venue_id)
      and not public.catalog_entity_has_whole_hold_r32('venue', d.venue_id)
      and not public.catalog_entity_has_whole_hold_r32('dish', d.id)
      and not (d.id = any(params.exclude_dish_ids))
      and (
        cardinality(params.dietary_flags) = 0
        or not exists (
          select 1
          from unnest(params.dietary_flags) as requested(flag)
          where not exists (
            select 1
            from dish_dietary_flags ddf
            join dietary_flags df on df.id = ddf.dietary_flag_id
            where ddf.dish_id = d.id
              and df.slug::text = requested.flag
          )
        )
      )
  ),
  tagged as (
    select
      vc.*,
      case
        when exists (select 1 from tag_affinity) then
          0.80 * vc.vector_score +
          0.20 * least(
            1,
            coalesce(
              (
                select sum(ta.affinity)
                from tag_affinity ta
                where ta.tag in (
                  select distinct lower(trim(t)) from unnest(vc.taste_tags) as t
                )
              ),
              0
            )
          )
        else vc.vector_score
      end as taste_score
    from vector_candidates vc
  ),
  scored as (
    select
      tg.dish_id,
      tg.venue_id,
      tg.building_id,
      tg.venue_name,
      tg.unit_number,
      tg.floor,
      tg.name,
      tg.display_image_url,
      tg.blurhash,
      tg.distance_from_user,
      tg.rating_avg,
      tg.review_count,
      tg.price,
      tg.price_range,
      tg.food_type,
      tg.taste_tags,
      tg.sweet,
      tg.spicy,
      tg.sour,
      tg.salty,
      tg.rich,
      tg.aromatic,
      tg.pin_latitude,
      tg.pin_longitude,
      (
        0.55 * (
          0.5 + (tg.taste_score - 0.5) * case
            when tg.confidence >= 0.7 then power(tg.confidence, 0.7)
            else least(0.30::double precision, tg.confidence * 0.9)
          end
        )
        + 0.15 * tg.distance_score
        + 0.20 * tg.rating_score
        + 0.10 * case when tg.display_image_url is not null then 1.0 else 0.3 end
      ) as match_score,
      case
        when greatest(tg.sweet, tg.spicy, tg.sour, tg.salty, tg.rich, tg.aromatic) = tg.spicy then 'Spicy profile match'
        when greatest(tg.sweet, tg.spicy, tg.sour, tg.salty, tg.rich, tg.aromatic) = tg.rich then 'Rich profile match'
        when greatest(tg.sweet, tg.spicy, tg.sour, tg.salty, tg.rich, tg.aromatic) = tg.aromatic then 'Aromatic profile match'
        when greatest(tg.sweet, tg.spicy, tg.sour, tg.salty, tg.rich, tg.aromatic) = tg.salty then 'Savory profile match'
        when greatest(tg.sweet, tg.spicy, tg.sour, tg.salty, tg.rich, tg.aromatic) = tg.sour then 'Tangy profile match'
        else 'Taste profile match'
      end as match_reason
    from tagged tg
  )
  select
    scored.dish_id,
    scored.match_score,
    greatest(0, least(100, round(scored.match_score * 100)::integer)) as match_percent,
    scored.match_reason,
    false as is_serendipitous,
    scored.venue_id,
    scored.building_id,
    scored.venue_name,
    scored.unit_number,
    scored.floor,
    scored.name,
    scored.display_image_url,
    scored.blurhash,
    scored.distance_from_user,
    scored.rating_avg,
    scored.review_count,
    scored.price,
    scored.price_range,
    scored.food_type,
    scored.taste_tags,
    jsonb_build_object(
      'sweet', scored.sweet,
      'spicy', scored.spicy,
      'sour', scored.sour,
      'salty', scored.salty,
      'rich', scored.rich,
      'aromatic', scored.aromatic
    ),
    coalesce((
      select array_agg(df.slug::text order by df.slug::text)
      from dish_dietary_flags ddf
      join dietary_flags df on df.id = ddf.dietary_flag_id
      where ddf.dish_id = scored.dish_id
    ), '{}'::text[]),
    scored.pin_latitude,
    scored.pin_longitude
  from scored
  order by scored.match_score desc, scored.dish_id
  limit (select result_limit from params);
$$;

revoke all on function public.get_taste_recommendations(text, double precision[], text[], text, double precision, double precision, integer, text[], integer) from public;
grant execute on function public.get_taste_recommendations(text, double precision[], text[], text, double precision, double precision, integer, text[], integer) to anon, authenticated;
