-- Rollback for 20261224020000_taste_recommendations_rank_first.sql
-- Puts back the get_taste_recommendations body from 20261218190000, then drops the ranking helper.
-- The anon grant on catalog_entity_has_whole_hold_r32 stays: 20261216180000 already gives it.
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
security invoker
set search_path = public, extensions
as $$
  with params as (
    select
      coalesce(p_user_vector, array[5, 5, 5, 5, 5, 5]::double precision[]) as user_arr,
      coalesce(p_dietary_flags, '{}'::text[]) as dietary_flags,
      nullif(trim(coalesce(p_query, '')), '') as query,
      p_lat as lat,
      p_lng as lng,
      nullif(p_radius_meters, 0) as radius_filter_meters,
      greatest(coalesce(p_radius_meters, 2500), 1) as score_radius_meters,
      coalesce(p_exclude_dish_ids, '{}'::text[]) as exclude_dish_ids,
      greatest(coalesce(p_limit, 20), 1) as result_limit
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
      v.name as venue_name,
      v.unit_number,
      v.floor,
      d.food_type,
      d.price,
      d.price_range,
      d.review_count,
      d.blurhash,
      public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as display_image_url,
      coalesce(v.latitude, b.latitude) as pin_latitude,
      coalesce(v.longitude, b.longitude) as pin_longitude,
      case
        when params.lat is not null and params.lng is not null then
          st_distance(
            coalesce(v.location, b.location),
            st_setsrid(st_makepoint(params.lng, params.lat), 4326)::geography
          )::integer
        else d.distance_meters
      end as distance_from_user,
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
        when params.lat is not null and params.lng is not null then
          greatest(
            0,
            1 - (
              st_distance(
                b.location,
                st_setsrid(st_makepoint(params.lng, params.lat), 4326)::geography
              ) / params.score_radius_meters
            )
          )
        else greatest(0, 1 - (d.distance_meters::double precision / params.score_radius_meters))
      end as distance_score,
      least(greatest(d.rating_avg::double precision / 5, 0), 1) as rating_score
    from dishes d
    join dish_taste_vectors dtv on dtv.dish_id = d.id
    join venues v on v.id = d.venue_id
    join buildings b on b.id = d.building_id
    cross join params
    where coalesce(dtv.source, 'default') <> 'default'
      and d.archived_at is null
      and not d.merchant_draft
      and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = d.venue_id)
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
      and (
        params.query is null
        or concat_ws(' ', d.name, v.name, array_to_string(d.taste_tags, ' ')) ilike '%' || params.query || '%'
      )
      and (
        params.radius_filter_meters is null
        or (
          params.lat is not null
          and params.lng is not null
          and st_dwithin(
            b.location,
            st_setsrid(st_makepoint(params.lng, params.lat), 4326)::geography,
            params.radius_filter_meters
          )
        )
        or (
          (params.lat is null or params.lng is null)
          and d.distance_meters <= params.radius_filter_meters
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

drop function app_private.rank_taste_recommendation_dishes(double precision[], text[], text, double precision, double precision, integer, text[], text[], double precision[], bigint);

notify pgrst, 'reload schema';
