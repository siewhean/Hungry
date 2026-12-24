-- no-rehearsal: staging lacks about 53 changes that live has, so the rehearsal cannot pass; owner (sh) approved on 2026-12-24 skipping it for this one change, tested on two full-size copies
-- smoke: supabase/smoke/taste_recommendations_rank_first.sql
-- Taste picks: rank first, then run the visibility checks from the best dish down until enough pass.
--
-- get_taste_recommendations took over 70 s on live (the app gives up at 8 s): row security on
-- public.dishes runs dish_is_consumer_publishable_r32, several lookups, on every dish on sale before
-- the distance limit applies.
--
-- Now app_private.rank_taste_recommendation_dishes ranks the matching dishes without row security
-- and returns the best ids and scores only. The public function stays SECURITY INVOKER and reads the
-- ranked dishes again as the caller, so the row security policies still decide what is shown. It
-- asks for a few more than p_limit, and for ten times more while hidden dishes leave it short, so it
-- returns as many rows as before.
-- Same signature, columns, grants, rate limit, score formula and order (score, then dish id).
-- Rollback: supabase/rollbacks/20261224020000_taste_recommendations_rank_first.down.sql

-- The stall policy calls this check, and live lost the anon grant that 20261216180000 gave: every
-- read of a stall by someone who is not signed in failed, these picks included. The rollback keeps it.
grant execute on function public.catalog_entity_has_whole_hold_r32(text, text) to anon;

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
  p_liked_affinity double precision[],
  p_keep bigint
)
returns table (dish_id text, match_score double precision)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, extensions, pg_temp
set plan_cache_mode = 'force_custom_plan' -- the best plan depends on which filters are present
set jit = off -- compiling the plan took longer than running it
set work_mem = '32MB' -- a city centre search sorts and joins about 35 MB, on disk with the default 4 MB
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
  -- What an approved photo adds to the score, and what a dish without one gets.
  v_photo constant double precision := 0.10 * 1.0;
  v_no_photo constant double precision := 0.10 * 0.3;
  v_building_ids text[];
  v_building_meters double precision[];
begin
  -- The score measures distance to the building, so once per building instead of once per dish.
  -- Read first, so the planner knows how many buildings there are and joins accordingly.
  select array_agg(b.id), array_agg(st_distance(b.location, v_point))
  into v_building_ids, v_building_meters
  from public.buildings b
  where v_radius is null
    or not v_has_point
    or st_dwithin(b.location, v_point, v_radius);

  return query
  with near as (
    select t.building_id, t.meters from unnest(v_building_ids, v_building_meters) as t(building_id, meters)
  ),
  matched as (
    select
      d.id,
      d.name,
      d.venue_id,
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
      least(greatest(d.rating_avg::double precision / 5, 0), 1) as rating_score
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
    -- "offset 0" keeps the typed words below from being looked for in every dish in Singapore.
    offset 0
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
    where p_query is null
      or concat_ws(
        ' ',
        m.name,
        (select v.name from public.venues v where v.id = m.venue_id),
        array_to_string(m.taste_tags, ' ')
      ) ilike '%' || p_query || '%'
  ),
  scored as materialized (
    select
      t.id,
      0.55 * (
        0.5 + (t.taste_score - 0.5) * case
          when t.confidence >= 0.7 then power(t.confidence, 0.7)
          else least(0.30::double precision, t.confidence * 0.9)
        end
      )
      + 0.15 * t.distance_score
      + 0.20 * t.rating_score as score_without_photo
    from tasted t
  ),
  -- Checking a photo's rights is the slowest part per dish, so only for dishes that a photo could
  -- still lift into the best p_keep.
  cutoff as (
    select s.score_without_photo + v_no_photo - v_photo - 1e-9 as score
    from scored s
    order by s.score_without_photo desc
    offset p_keep - 1
    limit 1
  )
  select
    s.id,
    s.score_without_photo + case
      when public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) is not null then v_photo
      else v_no_photo
    end as score
  from scored s
  -- "offset 0" keeps this a lookup per remaining dish instead of a second read of every dish.
  cross join lateral (
    select i.image_url, i.media_approved_for_display, i.media_rights_status, i.media_source_url
    from public.dishes i
    where i.id = s.id
    offset 0
  ) d
  where s.score_without_photo >= coalesce((select c.score from cutoff c), '-infinity'::double precision)
  order by score desc, s.id
  limit p_keep;
end;
$$;

revoke all on function app_private.rank_taste_recommendation_dishes(double precision[], text[], text, double precision, double precision, integer, text[], text[], double precision[], bigint) from public;
grant execute on function app_private.rank_taste_recommendation_dishes(double precision[], text[], text, double precision, double precision, integer, text[], text[], double precision[], bigint) to anon, authenticated;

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
language plpgsql
volatile
security invoker
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_limit constant bigint := greatest(coalesce(p_limit, 20), 1);
  v_keep bigint := 2 * v_limit + 20;
  v_ranked bigint;
  v_dish_ids text[];
  v_scores double precision[];
  v_liked_tags text[];
  v_liked_affinity double precision[];
begin
  select
    coalesce(array_agg(a.tag order by a.tag), '{}'::text[]),
    coalesce(array_agg(a.affinity order by a.tag), '{}'::double precision[])
  into v_liked_tags, v_liked_affinity
  from (
    select c.tag, c.tag_count / max(c.tag_count) over () as affinity
    from (
      select lower(trim(tag)) as tag, count(*)::double precision as tag_count
      from user_favourite_dishes f
      join dishes d on d.id = f.dish_id
      cross join lateral unnest(d.taste_tags) as tag
      where f.user_id = auth.uid()
        and trim(tag) <> ''
      group by lower(trim(tag))
    ) c
  ) a;

  loop
    with ranked as materialized (
      select r.dish_id, r.match_score, r.position
      from app_private.rank_taste_recommendation_dishes(
        coalesce(p_user_vector, array[5, 5, 5, 5, 5, 5]::double precision[]),
        coalesce(p_dietary_flags, '{}'::text[]),
        nullif(trim(coalesce(p_query, '')), ''),
        p_lat,
        p_lng,
        p_radius_meters,
        coalesce(p_exclude_dish_ids, '{}'::text[]),
        v_liked_tags,
        v_liked_affinity,
        v_keep
      ) with ordinality as r(dish_id, match_score, position)
    ),
    -- Read as the caller: row security on dishes and venues decides here.
    shown as (
      select r.dish_id, r.match_score, r.position
      from ranked r
      where exists (
        select 1
        from dishes d
        join venues v on v.id = d.venue_id
        where d.id = r.dish_id
          -- A merchant's own row security also shows them their hidden dishes; taste picks never do.
          and d.archived_at is null
          and not d.merchant_draft
          and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
          and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = d.venue_id)
      )
      order by r.position
      limit v_limit
    )
    select
      (select count(*) from ranked),
      array_agg(s.dish_id order by s.position),
      array_agg(s.match_score order by s.position)
    into v_ranked, v_dish_ids, v_scores
    from shown s;

    exit when cardinality(v_dish_ids) >= v_limit or v_ranked < v_keep;
    v_keep := v_keep * 10;
  end loop;

  return query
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
  from unnest(v_dish_ids, v_scores) with ordinality as ranked(dish_id, match_score, position)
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
  ) as card
  order by ranked.position;
end;
$$;

notify pgrst, 'reload schema';
