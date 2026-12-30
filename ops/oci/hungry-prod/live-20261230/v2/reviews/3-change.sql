-- smoke: supabase/smoke/review_feed_sort_and_following.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; owner (sh) approved skipping it on 2026-12-28. Run up, down and up again on a separate test copy, with the smoke file and five made up people.
-- The Reviews page and a dish's reviews, sorted and filtered on the server, so "Most liked",
-- "Nearest", "Following", a food or an area look through every review and not only the ones the
-- phone has loaded.
--
-- 1. get_review_feed_sorted(...): one page of reviews. Scope "everyone" or "following" (people the
--    signed-in caller follows, approved follows only; a guest gets an empty page). Sort "newest",
--    "liked", "nearest", "highest" or "lowest". Filters: a food (the dish's food type or its
--    name), a place name, one dish, one star rating, with a photo, with words or a photo, and
--    within a distance. Pages by offset, up to 1,000 reviews: likes move between two reads, so a
--    cursor on them would skip or repeat rows too, and the app drops repeats by id.
-- 2. get_dish_rating_bars(dish): how many ratings of each star a dish has, 5 numbers from 1 star
--    to 5, counted the way the dish's own average is (each diner's newest rating once).
-- 3. An index for "Most liked".
-- 4. Rate rules for both.
--
-- Both functions are SECURITY INVOKER: row-level security (moderation hiding, blocks, deactivated
-- accounts) decides what the caller sees, exactly as in get_review_feed_page. VOLATILE on purpose,
-- so the per-route request limiter can count them. The distance is worked out from plain numbers,
-- so nothing here depends on where PostGIS is installed.
--
-- Speed for a signed-in person with 20,000 reviews on a test copy: "newest", "liked" and
-- Following under 0.3 seconds, a food 1.3, and "nearest", "highest" and "liked" with a photo about
-- 4, because the rules on who may see a review run on each one looked at. Fine for a few thousand;
-- give the slow ones a stored distance or an index before the app has more.
--
-- The app works without this migration: it sorts and filters the reviews it has loaded, as before,
-- and Following asks for the newest reviews of the people you follow.
--
-- LIVE VERSION: one join differs from the repository's file, see get_review_feed_sorted.
-- Rollback: supabase/rollbacks/20261229090000_review_feed_sort_and_following.down.sql.

create index if not exists idx_reviews_helpful_created
  on public.reviews (helpful_count desc, created_at desc, id desc);

create or replace function public.get_review_feed_sorted(
  p_scope text default 'everyone',
  p_sort text default 'newest',
  p_food text default null,
  p_place text default null,
  p_dish_id text default null,
  p_stars integer default null,
  p_with_photos boolean default false,
  p_written_only boolean default false,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_within_meters integer default null,
  p_limit integer default 30,
  p_offset integer default 0
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public, pg_temp
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 1000);
  v_viewer uuid := auth.uid();
  v_food text := lower(left(nullif(btrim(p_food), ''), 80));
  v_place text := lower(left(nullif(btrim(p_place), ''), 120));
  v_has_point boolean := p_latitude is not null and p_longitude is not null;
  v_venue_ids text[];
  v_followed uuid[];
  v_order text;
  v_result jsonb;
begin
  if coalesce(p_scope, '') not in ('everyone', 'following') then
    raise exception 'Unknown scope.' using errcode = '22023';
  end if;
  if coalesce(p_sort, '') not in ('newest', 'liked', 'nearest', 'highest', 'lowest') then
    raise exception 'Unknown sort.' using errcode = '22023';
  end if;
  if (p_sort = 'nearest' or p_within_meters is not null) and not v_has_point then
    raise exception 'A position is needed for this.' using errcode = '22023';
  end if;
  if p_stars is not null and p_stars not between 1 and 5 then
    raise exception 'Stars go from 1 to 5.' using errcode = '22023';
  end if;
  if v_has_point and (abs(p_latitude) > 90 or abs(p_longitude) > 180) then
    raise exception 'That position is not on the map.' using errcode = '22023';
  end if;

  -- The stalls of the place first: comparing a review's stall is safe to do before the rules on
  -- who may see it, so only that place's reviews are looked at.
  if v_place is not null then
    v_venue_ids := array(
      select v.id from public.venues v
      join public.buildings b on b.id = v.building_id
      where lower(b.name) = v_place
    );
  end if;

  -- The people followed first too, for the same reason: a guest or someone who follows nobody gets
  -- an empty list, so nothing is looked at.
  if p_scope = 'following' then
    v_followed := array(
      select f.followee_id from public.follows f
      where f.follower_id = v_viewer and f.status = 'approved'
    );
  end if;

  -- Built as text so each sort is a plain ORDER BY an index can serve; every value is a parameter,
  -- and the order is one of the five written here.
  v_order := case p_sort
    when 'liked' then 'r.helpful_count desc, r.created_at desc, r.id desc'
    when 'nearest' then 'place.meters asc nulls last, r.created_at desc, r.id desc'
    when 'highest' then 'r.rating desc nulls last, r.created_at desc, r.id desc'
    when 'lowest' then 'r.rating asc nulls last, r.created_at desc, r.id desc'
    else 'r.created_at desc, r.id desc'
  end;

  execute format($query$
  with page as materialized (
    select r.*, row_number() over (order by %1$s) as place_in_list
    from public.reviews r
    left join public.dishes d on d.id = r.dish_id
    left join public.venues v on v.id = coalesce(r.venue_id, d.venue_id)
    left join public.buildings b on b.id = coalesce(v.building_id, d.building_id)
    left join lateral (
      select 2 * 6371000 * asin(least(1, sqrt(
        power(sin(radians(p.lat - $8) / 2), 2)
        + cos(radians($8)) * cos(radians(p.lat)) * power(sin(radians(p.lng - $9) / 2), 2)
      ))) as meters
      -- A stall's own point only when both halves are there, else its building's.
      from (
        select
          case when v.latitude is not null and v.longitude is not null then v.latitude else b.latitude end as lat,
          case when v.latitude is not null and v.longitude is not null then v.longitude else b.longitude end as lng
      ) p
    ) place on $8 is not null
    where ($2 is null or r.user_id = any ($2))
      and ($3 is null or r.dish_id = $3)
      and ($4 is null or lower(d.food_type) = $4 or lower(d.name) = $4)
      and ($5 is null or r.venue_id = any ($5) or (r.venue_id is null and d.venue_id = any ($5)))
      and ($6 is null or round(r.rating) = $6)
      and (not $7 or exists (select 1 from public.review_photos rp where rp.review_id = r.id))
      and (not $13
           or btrim(r.text) <> ''
           or exists (select 1 from public.review_photos rp where rp.review_id = r.id))
      and ($10 is null or place.meters <= $10)
    order by %1$s
    limit $11 offset $12
  ),
  own as (
    select o.review_id, o.state
    from app_private.viewer_review_moderation_states(
      (select array_agg(p.id) from page p where p.user_id = $1)
    ) o
  ),
  voted as (
    select app_private.viewer_helpful_review_ids((select array_agg(p.id) from page p)) as ids
  )
  -- Each entry has the same fields as in app_private.review_feed_page.
  select jsonb_build_object(
    'entries', coalesce(jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'user_id', p.user_id,
        'dish_id', p.dish_id,
        'venue_id', coalesce(p.venue_id, d.venue_id),
        'author_name', coalesce(pp.display_name, p.author_name),
        'author_avatar_url', pp.avatar_url,
        'rating', p.rating,
        'created_at', p.created_at,
        'text', p.text,
        'tags', to_jsonb(p.tags),
        'would_recommend', p.would_recommend,
        'merchant_reply_text', p.merchant_reply_text,
        'merchant_replied_at', p.merchant_replied_at,
        'helpful_count', p.helpful_count,
        'edited_at', p.edited_at,
        'dish_name', coalesce(d.name, ''),
        'venue_name', coalesce(v.name, ''),
        'photos', coalesce(ph.photos, '[]'::jsonb),
        'viewer_found_helpful', p.id = any (coalesce((select vt.ids from voted vt), '{}'::uuid[])),
        'moderation_state', o.state
      )
      order by p.place_in_list
    ), '[]'::jsonb),
    'raw_count', (select count(*) from page),
    'has_more', (select count(*) from page) >= $11 and $12 + $11 <= 1000,
    'next_cursor', null
  )
  from page p
  -- LIVE VERSION: the dish is read the way live's own review feed reads it today.
  join public.dishes d on d.id = p.dish_id
  left join public.venues v on v.id = coalesce(p.venue_id, d.venue_id)
  left join public.public_profiles pp on pp.id = p.user_id
  left join lateral (
    select jsonb_agg(
             jsonb_build_object(
               'storage_bucket', rp.storage_bucket,
               'storage_path', rp.storage_path,
               'thumb_path', rp.thumb_path,
               'url', rp.url
             )
             order by rp.sort_order
           ) as photos
    from public.review_photos rp
    where rp.review_id = p.id
  ) ph on true
  left join own o on o.review_id = p.id
  where not public.catalog_entity_has_whole_hold_r32('dish', p.dish_id)
  $query$, v_order)
  into v_result
  using v_viewer, v_followed, p_dish_id, v_food, v_venue_ids, p_stars, coalesce(p_with_photos, false),
    p_latitude, p_longitude, p_within_meters, v_limit, v_offset, coalesce(p_written_only, false);

  return v_result;
end;
$$;

revoke all on function public.get_review_feed_sorted(
  text, text, text, text, text, integer, boolean, boolean, double precision, double precision,
  integer, integer, integer
) from public;
grant execute on function public.get_review_feed_sorted(
  text, text, text, text, text, integer, boolean, boolean, double precision, double precision,
  integer, integer, integer
) to anon, authenticated, service_role;

create or replace function public.get_dish_rating_bars(p_dish_id text)
returns integer[]
language sql
volatile
security invoker
set search_path = public, pg_temp
as $$
  with newest as (
    select distinct on (coalesce(r.user_id::text, r.id::text)) round(r.rating)::integer as stars
    from public.reviews r
    where r.dish_id = p_dish_id
      and r.rating >= 1
      and not public.catalog_entity_has_whole_hold_r32('dish', r.dish_id)
    order by coalesce(r.user_id::text, r.id::text), r.created_at desc, r.id desc
  )
  select array_agg(coalesce(c.total, 0) order by s.stars)
  from generate_series(1, 5) as s(stars)
  left join (select n.stars, count(*)::integer as total from newest n group by n.stars) c
    using (stars);
$$;

revoke all on function public.get_dish_rating_bars(text) from public;
grant execute on function public.get_dish_rating_bars(text) to anon, authenticated, service_role;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note) values
  ('rpc/get_review_feed_sorted', 60, 120, 'Reviews tab by sort, food, place or people you follow'),
  ('rpc/get_dish_rating_bars', 60, 120, 'star bars on a dish''s reviews')
on conflict (route) do nothing;

notify pgrst, 'reload schema';

-- Recorded in the same transaction.
insert into supabase_migrations.schema_migrations (version, name) values ('20261229090000', 'review_feed_sort_and_following') on conflict do nothing;
