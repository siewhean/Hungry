-- smoke: supabase/smoke/taste_recommendations_rank_first.sql
-- Taste picks: rank first, then run the visibility checks from the best dish down until enough pass.
--
-- get_taste_recommendations took over 70 s on live (the app gives up at 8 s): row security on
-- public.dishes runs dish_is_consumer_publishable_r32, several lookups, on every dish on sale before
-- the distance limit applies.
--
-- Now app_private.rank_taste_recommendation_dishes ranks the matching dishes without row security
-- and returns ids and scores only. The public function stays SECURITY INVOKER and reads each ranked
-- dish and stall again as the caller, so the row security policies still decide what is shown, and
-- it stops at p_limit. Hidden dishes are skipped, so it returns as many rows as before.
-- Same signature, columns, grants, rate limit, score formula and order (score, then dish id).
-- Rollback: supabase/rollbacks/20261224020000_taste_recommendations_rank_first.down.sql

-- SECURITY DEFINER only to skip row security while ranking. It reads nothing personal (the caller's
-- favourite tags are arguments), is not served by the API, and must never decide what a diner sees.
create function app_private.rank_taste_recommendation_dishes(
  p_user_vector double precision[],
  p_dietary_flags text[],
  p_query text,
  p_lat double precision,
  p_lng double precision,
  p_radius_meters integer,
  p_exclude_dish_ids text[],
  p_liked_tags text[],
  p_liked_affinity double precision[]
)
returns table (dish_id text, match_score double precision)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, extensions, pg_temp
set plan_cache_mode = 'force_custom_plan' -- the best plan depends on which filters are present
as $$
#variable_conflict use_column
declare
  v_has_point constant boolean := p_lat is not null and p_lng is not null;
  v_point constant geography := case
    when p_lat is not null and p_lng is not null then st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography
  end;
  v_radius constant integer := nullif(p_radius_meters, 0);
  v_score_radius constant integer := greatest(coalesce(p_radius_meters, 2500), 1);
  v_has_likes constant boolean := cardinality(p_liked_tags) > 0;
  -- The caller's side of the taste score, once per call instead of once per dish.
  v_weights constant double precision[] := array(
    select 1.0 + abs(t.uv - 5.0) from unnest(p_user_vector) with ordinality as t(uv, i) order by t.i
  );
  v_weight_sum constant double precision := (
    select nullif(sum(1.0 + abs(t.uv - 5.0)), 0.0) from unnest(p_user_vector) as t(uv)
  );
begin
  return query
  with near as materialized (
    -- The score measures distance to the building, so once per building instead of once per dish.
    select b.id as building_id, st_distance(b.location, v_point) as meters
    from public.buildings b
    where v_radius is null
      or not v_has_point
      or st_dwithin(b.location, v_point, v_radius)
  ),
  matched as (
    select
      d.id,
      d.taste_tags,
      coalesce(
        (
          coalesce(v_weights[1] * greatest(0.0, 1.0 - abs(p_user_vector[1] - dtv.sweet::double precision) / 5.0), 0)
          + coalesce(v_weights[2] * greatest(0.0, 1.0 - abs(p_user_vector[2] - dtv.spicy::double precision) / 5.0), 0)
          + coalesce(v_weights[3] * greatest(0.0, 1.0 - abs(p_user_vector[3] - dtv.sour::double precision) / 5.0), 0)
          + coalesce(v_weights[4] * greatest(0.0, 1.0 - abs(p_user_vector[4] - dtv.salty::double precision) / 5.0), 0)
          + coalesce(v_weights[5] * greatest(0.0, 1.0 - abs(p_user_vector[5] - dtv.rich::double precision) / 5.0), 0)
          + coalesce(v_weights[6] * greatest(0.0, 1.0 - abs(p_user_vector[6] - dtv.aromatic::double precision) / 5.0), 0)
        ) / v_weight_sum,
        0.5::double precision
      ) as vector_score,
      least(greatest(dtv.confidence::double precision, 0), 1) as confidence,
      case
        when v_has_point then greatest(0, 1 - (near.meters / v_score_radius))
        else greatest(0, 1 - (d.distance_meters::double precision / v_score_radius))
      end as distance_score,
      least(greatest(d.rating_avg::double precision / 5, 0), 1) as rating_score,
      public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) is not null as has_image
    from near
    join public.dishes d on d.building_id = near.building_id
    join public.dish_taste_vectors dtv on dtv.dish_id = d.id
    where dtv.source <> 'default'
      and d.archived_at is null
      and not d.merchant_draft
      and not (d.id = any(p_exclude_dish_ids))
      and (v_radius is null or v_has_point or d.distance_meters <= v_radius)
      and (
        cardinality(p_dietary_flags) = 0
        or not exists (
          select 1
          from unnest(p_dietary_flags) as requested(flag)
          where not exists (
            select 1
            from public.dish_dietary_flags ddf
            join public.dietary_flags df on df.id = ddf.dietary_flag_id
            where ddf.dish_id = d.id
              and df.slug::text = requested.flag
          )
        )
      )
      and (
        p_query is null
        or concat_ws(
          ' ',
          d.name,
          (select v.name from public.venues v where v.id = d.venue_id),
          array_to_string(d.taste_tags, ' ')
        ) ilike '%' || p_query || '%'
      )
  ),
  tasted as (
    select
      m.*,
      case
        when v_has_likes then
          0.80 * m.vector_score +
          0.20 * least(
            1,
            coalesce(
              (
                select sum(liked.affinity)
                from unnest(p_liked_tags, p_liked_affinity) as liked(tag, affinity)
                where liked.tag in (select lower(trim(t)) from unnest(m.taste_tags) as t)
              ),
              0
            )
          )
        else m.vector_score
      end as taste_score
    from matched m
  )
  select
    t.id,
    (
      0.55 * (
        0.5 + (t.taste_score - 0.5) * case
          when t.confidence >= 0.7 then power(t.confidence, 0.7)
          else least(0.30::double precision, t.confidence * 0.9)
        end
      )
      + 0.15 * t.distance_score
      + 0.20 * t.rating_score
      + 0.10 * case when t.has_image then 1.0 else 0.3 end
    ) as score
  from tasted t
  order by score desc, t.id;
end;
$$;

revoke all on function app_private.rank_taste_recommendation_dishes(double precision[], text[], text, double precision, double precision, integer, text[], text[], double precision[]) from public;
grant execute on function app_private.rank_taste_recommendation_dishes(double precision[], text[], text, double precision, double precision, integer, text[], text[], double precision[]) to anon, authenticated;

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
  with liked_tag_counts as (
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
  )
  select
    ranked.dish_id,
    ranked.match_score,
    greatest(0, least(100, round(ranked.match_score * 100)::integer)) as match_percent,
    card.match_reason,
    false as is_serendipitous,
    card.venue_id,
    card.building_id,
    card.venue_name,
    card.unit_number,
    card.floor,
    card.name,
    card.display_image_url,
    card.blurhash,
    card.distance_from_user,
    card.rating_avg,
    card.review_count,
    card.price,
    card.price_range,
    card.food_type,
    card.taste_tags,
    card.taste_vector,
    card.dietary_flags,
    card.pin_latitude,
    card.pin_longitude
  from app_private.rank_taste_recommendation_dishes(
    coalesce(p_user_vector, array[5, 5, 5, 5, 5, 5]::double precision[]),
    coalesce(p_dietary_flags, '{}'::text[]),
    nullif(trim(coalesce(p_query, '')), ''),
    p_lat,
    p_lng,
    p_radius_meters,
    coalesce(p_exclude_dish_ids, '{}'::text[]),
    coalesce((select array_agg(ta.tag order by ta.tag) from tag_affinity ta), '{}'::text[]),
    coalesce((select array_agg(ta.affinity order by ta.tag) from tag_affinity ta), '{}'::double precision[])
  ) with ordinality as ranked(dish_id, match_score, position)
  -- Read as the caller, one ranked dish at a time: row security on dishes and venues applies here.
  -- "offset 0" keeps this a per-row lookup, so the limit below stops the checks early.
  cross join lateral (
    select
      d.venue_id,
      d.building_id,
      v.name as venue_name,
      v.unit_number,
      v.floor,
      d.name,
      public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as display_image_url,
      d.blurhash,
      case
        when p_lat is not null and p_lng is not null then
          st_distance(
            coalesce(v.location, b.location),
            st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography
          )::integer
        else d.distance_meters
      end as distance_from_user,
      d.rating_avg,
      d.review_count,
      d.price,
      d.price_range,
      d.food_type,
      d.taste_tags,
      jsonb_build_object(
        'sweet', dtv.sweet,
        'spicy', dtv.spicy,
        'sour', dtv.sour,
        'salty', dtv.salty,
        'rich', dtv.rich,
        'aromatic', dtv.aromatic
      ) as taste_vector,
      case greatest(dtv.sweet, dtv.spicy, dtv.sour, dtv.salty, dtv.rich, dtv.aromatic)
        when dtv.spicy then 'Spicy profile match'
        when dtv.rich then 'Rich profile match'
        when dtv.aromatic then 'Aromatic profile match'
        when dtv.salty then 'Savory profile match'
        when dtv.sour then 'Tangy profile match'
        else 'Taste profile match'
      end as match_reason,
      coalesce((
        select array_agg(df.slug::text order by df.slug::text)
        from dish_dietary_flags ddf
        join dietary_flags df on df.id = ddf.dietary_flag_id
        where ddf.dish_id = d.id
      ), '{}'::text[]) as dietary_flags,
      coalesce(v.latitude, b.latitude) as pin_latitude,
      coalesce(v.longitude, b.longitude) as pin_longitude
    from dishes d
    join venues v on v.id = d.venue_id
    join buildings b on b.id = d.building_id
    join dish_taste_vectors dtv on dtv.dish_id = d.id
    where d.id = ranked.dish_id
      -- A merchant's own row security also shows them their hidden dishes; taste picks never do.
      and d.archived_at is null
      and not d.merchant_draft
      and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = d.venue_id)
    offset 0
  ) as card
  order by ranked.position
  limit greatest(coalesce(p_limit, 20), 1);
$$;

notify pgrst, 'reload schema';
