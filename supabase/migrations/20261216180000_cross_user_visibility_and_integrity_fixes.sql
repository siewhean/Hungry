-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/cross_user_visibility_and_integrity_fixes.sql
-- Consolidated cross-user visibility, portfolio, leaderboard, review & merchant integrity fixes.

-- 1. Restore anon execution on R32/R42 catalog helpers required by SECURITY INVOKER views/RPCs.
grant execute on function public.catalog_discovery_candidate_venues_r42(
  text,
  extensions.geography,
  double precision,
  integer,
  text
) to anon, authenticated;

grant execute on function public.catalog_entity_has_whole_hold_r32(text, text)
  to anon, authenticated;

grant execute on function public.dish_is_consumer_publishable_r32(
  text,
  text,
  timestamptz,
  boolean,
  boolean,
  text,
  text,
  text,
  text,
  text
) to anon, authenticated;

grant execute on function public.effective_availability_valid_until_r32(
  text,
  date,
  text,
  date
) to anon, authenticated;

-- 2. Allow review-media thumbnail signing and protect thumb_path from 24h orphan purge,
--    while letting authors view their own moderated review photos.
drop policy if exists "review_media_select_signed_public_reviews" on storage.objects;
create policy "review_media_select_signed_public_reviews"
on storage.objects
for select
to anon, authenticated
using (
  bucket_id = 'review-media'
  and exists (
    select 1
    from public.review_photos rp
    where rp.storage_bucket = 'review-media'
      and (rp.storage_path = objects.name or rp.thumb_path = objects.name)
      and (
        exists (
          select 1
          from public.reviews r
          where r.id = rp.review_id
            and r.user_id = auth.uid()
        )
        or (
          not exists (
            select 1
            from public.review_moderation_states rms
            where rms.review_id = rp.review_id
              and rms.state in ('hidden', 'removed')
          )
          and not exists (
            select 1
            from public.reviews r
            where r.id = rp.review_id
              and r.user_id is not null
              and app_private.account_is_deactivated(r.user_id)
          )
        )
      )
  )
);

create or replace function public.list_orphan_media_objects(
  p_bucket text,
  p_older_than interval default interval '24 hours',
  p_limit integer default 200
)
returns table (name text)
language plpgsql
stable
security definer
set search_path = public, storage, pg_temp
as $$
begin
  if p_bucket not in ('review-media', 'post-media') then
    raise exception 'unsupported bucket' using errcode = '22023';
  end if;
  if p_older_than < interval '1 hour' then
    p_older_than := interval '1 hour';
  end if;

  if p_bucket = 'review-media' then
    return query
    select o.name
    from storage.objects o
    where o.bucket_id = 'review-media'
      and o.created_at < now() - p_older_than
      and not exists (
        select 1
        from public.review_photos rp
        where (rp.storage_path = o.name or rp.thumb_path = o.name)
          and coalesce(rp.storage_bucket, 'review-media') = 'review-media'
      )
    order by o.created_at
    limit least(greatest(p_limit, 1), 500);
  else
    return query
    select o.name
    from storage.objects o
    where o.bucket_id = 'post-media'
      and o.created_at < now() - p_older_than
      and not exists (
        select 1
        from public.post_media pm
        where pm.storage_path = o.name
          and pm.storage_bucket = 'post-media'
      )
    order by o.created_at
    limit least(greatest(p_limit, 1), 500);
  end if;
end;
$$;

-- 3. Hide deactivated accounts' reviews from anon guests too.
drop policy if exists reviews_select_hide_deactivated_anon on public.reviews;
create policy reviews_select_hide_deactivated_anon
on public.reviews
as restrictive
for select
to anon
using (user_id is null or not app_private.account_is_deactivated(user_id));

-- 4. Restore sold_out exclusion and 'featured' (Stall's pick) ordering in Home Discovery.
create or replace function public.get_discovery_feed_by_location(
  p_area_name text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default 3000,
  p_limit integer default 50,
  p_building_id text default null
)
returns table (
  venue_id text,
  venue_name text,
  venue_logo_url text,
  building_id text,
  building_name text,
  planning_area text,
  is_open boolean,
  operating_hours text,
  distance_meters integer,
  top_dish_id text,
  top_dish_name text,
  top_dish_image text,
  top_dish_rating numeric,
  top_dish_review_count integer,
  top_dish_price numeric,
  top_dish_price_basis text,
  cuisine_tags text[],
  rank_score double precision
)
language plpgsql
volatile
security invoker
set search_path = public, extensions
as $$
declare
  v_lat double precision := p_lat;
  v_lng double precision := p_lng;
  v_area_key text := nullif(lower(trim(p_area_name)), '');
  v_area_lat double precision;
  v_area_lng double precision;
  v_point geography;
  v_radius double precision := greatest(coalesce(p_radius_meters, 3000), 1);
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_candidate_limit integer := least(greatest(v_limit * 3, 250), 250);
begin
  if v_area_key is not null then
    select a.center_lat, a.center_lng into v_area_lat, v_area_lng
    from public.areas a
    where a.name_normalized = v_area_key;

    if found then
      v_lat := coalesce(v_area_lat, v_lat);
      v_lng := coalesce(v_area_lng, v_lng);
    else
      v_area_key := null;
    end if;
  end if;

  if v_lat is not null and v_lng is not null then
    v_point := st_setsrid(st_makepoint(v_lng, v_lat), 4326)::geography;
  end if;

  return query
  with candidate_venues as materialized (
    select
      v.id,
      v.name,
      nullif(trim(v.logo_url), '') as venue_logo_url,
      v.building_id,
      b.name as building_name,
      coalesce(v.planning_area, b.planning_area) as planning_area,
      v.is_open,
      nullif(trim(v.operating_hours), '') as operating_hours,
      v.cuisine_tags,
      b.is_closed_today,
      pm.request_distance_meters,
      public.catalog_display_image_url(
        v.image_url, v.media_approved_for_display, v.media_rights_status, v.media_source_url
      ) as venue_image,
      public.catalog_display_image_url(
        b.image_url, b.media_approved_for_display, b.media_rights_status, b.media_source_url
      ) as building_image,
      public.catalog_menu_is_displayable(
        v.menu_approved_for_display, v.menu_rights_status, v.menu_source_url
      ) as venue_menu_approved
    from public.catalog_discovery_candidate_venues_r42(
      v_area_key, v_point, v_radius, v_candidate_limit, p_building_id
    ) pm
    join public.venues v on v.id = pm.venue_id
    join public.buildings b on b.id = v.building_id
    where coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = v.id)
      and not public.catalog_entity_has_whole_hold_r32('venue', v.id)
    order by coalesce(v.building_id = p_building_id, false) desc,
      pm.request_distance_meters asc nulls last, v.id
    limit v_candidate_limit
  ), candidates as (
    select
      cv.id as venue_id,
      cv.name as venue_name,
      cv.venue_logo_url,
      cv.building_id,
      cv.building_name,
      cv.planning_area,
      cv.is_open,
      cv.operating_hours,
      coalesce(cv.request_distance_meters, 0)::integer as distance_meters,
      top_dish.id as top_dish_id,
      top_dish.name as top_dish_name,
      coalesce(top_dish.approved_image, top_dish.primary_image, cv.venue_image, cv.building_image) as top_dish_image,
      top_dish.rating_avg as top_dish_rating,
      top_dish.review_count as top_dish_review_count,
      top_dish.price as top_dish_price,
      case top_dish.price_confidence
        when 'counter_price' then 'counter'
        when 'listed_price' then 'menu'
        when 'delivery_price' then 'delivery'
      end as top_dish_price_basis,
      coalesce(cv.cuisine_tags, '{}'::text[]) as cuisine_tags,
      (
        case when not cv.is_closed_today then 0.320 else 0 end
        + case when cv.request_distance_meters is null then 0
            else greatest(0, 0.320 - least(cv.request_distance_meters, 3000)::double precision / 10000)
          end
        + least(coalesce(top_dish.rating_avg, 0)::double precision / 5, 1) * 0.260
        + case when cv.venue_menu_approved then 0.080 else 0 end
        + least(coalesce(top_dish.eligible_dishes, 0)::double precision / 8.0, 1.0) * 0.120
      )::double precision as rank_score
    from candidate_venues cv
    left join lateral (
      select
        d.id, d.name, d.rating_avg, d.review_count, d.price, d.price_confidence,
        di.approved_image,
        public.catalog_display_image_url(
          d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
        ) as primary_image,
        count(*) over () as eligible_dishes
      from public.dishes d
      left join lateral (
        select public.catalog_display_image_url(
          di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
        ) as approved_image
        from public.dish_images di
        where di.dish_id = d.id
          and public.catalog_display_image_url(
            di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
          ) is not null
        order by di.sort_order, di.id
        limit 1
      ) di on true
      where d.venue_id = cv.id
        and d.archived_at is null
        and not d.merchant_draft
        and d.price > 0
        and public.dish_is_consumer_publishable_r32(
          d.id, d.venue_id, d.archived_at, d.merchant_draft,
          d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
          d.canonical_dish_id, d.variant_id, d.image_sha256
        )
      order by
        ('sold_out' = any(coalesce(d.availability_flags, '{}'::text[]))) asc,
        (di.approved_image is not null) desc,
        (public.catalog_display_image_url(
          d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
        ) is not null) desc,
        ('featured' = any(coalesce(d.availability_flags, '{}'::text[]))) desc,
        d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id
      limit 1
    ) top_dish on true
  )
  select
    ranked.venue_id, ranked.venue_name, ranked.venue_logo_url, ranked.building_id,
    ranked.building_name, ranked.planning_area, ranked.is_open, ranked.operating_hours,
    ranked.distance_meters, ranked.top_dish_id, ranked.top_dish_name, ranked.top_dish_image,
    ranked.top_dish_rating, ranked.top_dish_review_count, ranked.top_dish_price,
    ranked.top_dish_price_basis, ranked.cuisine_tags, ranked.rank_score
  from (
    select candidates.*, row_number() over (
      partition by coalesce(candidates.building_id = p_building_id, false)
      order by (candidates.top_dish_image is not null) desc, (candidates.top_dish_id is not null) desc,
        candidates.rank_score desc, candidates.distance_meters, candidates.venue_id
    ) as place_rank
    from candidates
  ) ranked
  order by
    (coalesce(ranked.building_id = p_building_id, false) and ranked.place_rank <= 60) desc,
    (ranked.top_dish_image is not null) desc,
    (ranked.top_dish_id is not null) desc,
    ranked.rank_score desc, ranked.distance_meters, ranked.venue_id
  limit v_limit;
end;
$$;

grant execute on function public.get_discovery_feed_by_location(
  text,
  double precision,
  double precision,
  integer,
  integer,
  text
) to anon, authenticated;

-- 5. Keep diner reviews and merchant replies visible even if the dish is later archived,
--    while still suppressing dishes under a whole-entity hold.
create or replace function app_private.review_dish_display(p_dish_id text)
returns table (name text, venue_id text, archived_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select d.name, d.venue_id, d.archived_at
  from public.dishes d
  where d.id = p_dish_id
    and not public.catalog_entity_has_whole_hold_r32('dish', d.id);
$$;

revoke all on function app_private.review_dish_display(text) from public;
grant execute on function app_private.review_dish_display(text) to anon, authenticated, service_role;

create or replace function app_private.review_feed_page(
  p_limit integer default 50,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_after timestamptz default null,
  p_venue_id text default null,
  p_dish_ids text[] default null,
  p_with_photos boolean default false,
  p_query text default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_query text := left(nullif(btrim(coalesce(p_query, '')), ''), 80);
  v_pattern text;
  v_allowed constant text[] := array[
    'Spicy', 'Sweet', 'Sour', 'Savoury', 'Rich', 'Light', 'Fragrant', 'Crispy', 'Soft',
    'Wok Hei', 'Lemak', 'QQ', 'Jelak', 'Hiam', 'Gao', 'Chao Ta', 'Shiok', 'Sedap',
    'Worth the queue', 'Good value'
  ];
  v_tag_hits text[] := '{}';
  v_result jsonb;
begin
  if v_query is not null then
    v_pattern := '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_tag_hits := coalesce(array(select t from unnest(v_allowed) t where t ilike v_pattern), '{}');
  end if;

  with page as materialized (
    select r.*
    from public.reviews r
    where (
        p_before is null
        or (p_before_id is null and r.created_at < p_before)
        or (p_before_id is not null and (r.created_at, r.id) < (p_before, p_before_id))
      )
      and (p_after is null or r.created_at >= p_after)
      and (p_venue_id is null or r.venue_id = p_venue_id)
      and (p_dish_ids is null or r.dish_id = any (p_dish_ids))
      and (not coalesce(p_with_photos, false)
           or exists (select 1 from public.review_photos rp0 where rp0.review_id = r.id))
      and (
        v_query is null
        or r.id in (
          select r1.id from public.reviews r1 where r1.text ilike v_pattern
          union
          select r2.id from public.reviews r2
          cross join lateral app_private.review_dish_display(r2.dish_id) d2
            where d2.name ilike v_pattern
          union
          select r3.id from public.reviews r3 join public.venues v3 on v3.id = r3.venue_id
            where v3.name ilike v_pattern
          union
          select r4.id from public.reviews r4 where r4.tags && v_tag_hits
        )
      )
    order by r.created_at desc, r.id desc
    limit v_limit
  ),
  own as (
    select o.review_id, o.state
    from app_private.viewer_review_moderation_states(
      (select array_agg(p.id) from page p where p.user_id = auth.uid())
    ) o
  ),
  voted as (
    select app_private.viewer_helpful_review_ids((select array_agg(p.id) from page p)) as ids
  ),
  entries as (
    select
      p.created_at,
      p.id,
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
      ) as j
    from page p
    left join lateral app_private.review_dish_display(p.dish_id) d on true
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
  )
  select jsonb_build_object(
    'entries', coalesce((select jsonb_agg(e.j order by e.created_at desc, e.id desc) from entries e), '[]'::jsonb),
    'raw_count', (select count(*) from page),
    'has_more', (select count(*) from page) >= v_limit,
    'next_cursor', (
      select jsonb_build_object('before', p.created_at, 'before_id', p.id)
      from page p
      order by p.created_at asc, p.id asc
      limit 1
    )
  )
  into v_result;

  return v_result;
end;
$$;

-- 6. Safe guest reads, private-account isolation, pre-limit hidden_posts filtering & display image provenance.
create or replace function app_private.get_profile_entry_summary(p_user_id uuid)
returns table (entry_count bigint, has_public boolean)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with gate as (
    select app_private.can_read_author_content(p_user_id) as readable
  ),
  entries as (
    select
      r.id as entry_id,
      not app_private.review_is_moderation_hidden(r.id)
        and (
          r.rating is not null
          or length(btrim(r.text)) > 0
          or exists (select 1 from public.review_photos rp where rp.review_id = r.id)
        ) as public_entry
    from public.reviews r
    cross join gate g
    where g.readable
      and r.user_id = p_user_id

    union all

    select coalesce(p.review_id, p.id), p.visibility = 'public'
    from public.posts p
    cross join gate g
    where g.readable
      and p.author_id = p_user_id
      and p.deleted_at is null
      and p.status = 'published'
      and (p.author_id = auth.uid() or p.visibility = 'public')
  )
  select
    case when (select readable from gate) then count(distinct entry_id) else 0::bigint end,
    case when (select readable from gate) then coalesce(bool_or(public_entry), false) else false end
  from entries;
$$;

revoke all on function app_private.get_profile_entry_summary(uuid) from public;
grant execute on function app_private.get_profile_entry_summary(uuid) to anon, authenticated, service_role;

create or replace function public.get_profile_entry_summary(p_user_id uuid)
returns table (entry_count bigint, has_public boolean)
language sql
volatile
security invoker
set search_path = public, app_private, pg_temp
as $$
  select * from app_private.get_profile_entry_summary(p_user_id);
$$;

revoke all on function public.get_profile_entry_summary(uuid) from public;
grant execute on function public.get_profile_entry_summary(uuid) to anon, authenticated, service_role;

create or replace function app_private.portfolio_post_cards(p_post_ids uuid[])
returns table (
  id uuid,
  author_id uuid,
  venue_id text,
  building_id text,
  dish_id text,
  visibility text,
  caption text,
  generated_content jsonb,
  like_count integer,
  comment_count integer,
  save_count integer,
  share_count integer,
  published_at timestamptz,
  created_at timestamptz,
  media jsonb,
  author_display_name text,
  author_avatar_url text,
  venue_name text,
  venue_unit_number text,
  venue_building_id text,
  building_name text,
  dish_name text,
  dish_price numeric,
  dish_rating numeric,
  dish_image_url text,
  dish_food_type text,
  viewer_has_liked boolean,
  viewer_has_saved boolean
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select
    p.id,
    p.author_id,
    p.venue_id,
    coalesce(p.building_id, v.building_id, d.building_id) as building_id,
    p.dish_id,
    p.visibility,
    p.caption,
    p.generated_content,
    p.like_count,
    p.comment_count,
    p.save_count,
    p.share_count,
    p.published_at,
    p.created_at,
    coalesce(media_items.media, '[]'::jsonb) as media,
    up.display_name as author_display_name,
    up.avatar_url as author_avatar_url,
    v.name as venue_name,
    v.unit_number as venue_unit_number,
    v.building_id as venue_building_id,
    b.name as building_name,
    d.name as dish_name,
    d.price as dish_price,
    d.rating_avg as dish_rating,
    public.catalog_display_image_url(
      d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
    ) as dish_image_url,
    d.food_type as dish_food_type,
    (auth.uid() is not null and exists (
      select 1 from public.post_likes pl where pl.post_id = p.id and pl.user_id = auth.uid()
    )) as viewer_has_liked,
    (auth.uid() is not null and exists (
      select 1 from public.post_saves ps where ps.post_id = p.id and ps.user_id = auth.uid()
    )) as viewer_has_saved
  from public.posts p
  left join public.user_profiles up on up.id = p.author_id
  left join public.venues v on v.id = p.venue_id
  left join public.dishes d on d.id = p.dish_id
  left join public.buildings b on b.id = coalesce(p.building_id, v.building_id, d.building_id)
  left join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'id', pm.id,
        'post_id', pm.post_id,
        'media_type', pm.media_type,
        'storage_bucket', pm.storage_bucket,
        'storage_path', pm.storage_path,
        'public_url', pm.public_url,
        'sort_order', pm.sort_order
      )
      order by pm.sort_order, pm.id
    ) as media
    from public.post_media pm
    where pm.post_id = p.id
  ) media_items on true
  where p.id = any (p_post_ids)
    and p.status = 'published'
    and p.deleted_at is null
    and (p.author_id = auth.uid() or p.visibility = 'public')
    and not exists (
      select 1 from public.post_moderation_states pms
      where pms.post_id = p.id and pms.state in ('hidden', 'removed')
    )
    and (
      auth.uid() is null
      or not exists (
        select 1 from public.hidden_posts hp
        where hp.viewer_id = auth.uid() and hp.post_id = p.id
      )
    )
    and app_private.can_read_post(p.id);
$$;

create or replace function app_private.get_portfolio_picks(p_user_id uuid)
returns table (
  kind text,
  slot text,
  id uuid,
  author_id uuid,
  venue_id text,
  building_id text,
  dish_id text,
  visibility text,
  caption text,
  generated_content jsonb,
  like_count integer,
  comment_count integer,
  save_count integer,
  share_count integer,
  published_at timestamptz,
  created_at timestamptz,
  media jsonb,
  author_display_name text,
  author_avatar_url text,
  venue_name text,
  venue_unit_number text,
  venue_building_id text,
  building_name text,
  dish_name text,
  dish_price numeric,
  dish_rating numeric,
  dish_image_url text,
  dish_food_type text,
  viewer_has_liked boolean,
  viewer_has_saved boolean
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with picks as (
    select pk.kind, pk.slot, pk.post_id
    from public.portfolio_picks pk
    where pk.user_id = p_user_id
      and app_private.can_read_author_content(p_user_id)
  )
  select picks.kind, picks.slot, c.*
  from picks
  join app_private.portfolio_post_cards(array(select post_id from picks)) c on c.id = picks.post_id
  where c.author_id = p_user_id
  order by picks.kind desc,
           case when picks.kind = 'overall' then picks.slot::integer end,
           lower(picks.slot);
$$;

grant execute on function public.get_portfolio_picks(uuid) to anon, authenticated, service_role;

create or replace function app_private.get_portfolio_diary(
  p_user_id uuid,
  p_limit integer default 30,
  p_before_published_at timestamptz default null,
  p_before_id uuid default null
)
returns table (
  pick_kinds text[],
  id uuid,
  author_id uuid,
  venue_id text,
  building_id text,
  dish_id text,
  visibility text,
  caption text,
  generated_content jsonb,
  like_count integer,
  comment_count integer,
  save_count integer,
  share_count integer,
  published_at timestamptz,
  created_at timestamptz,
  media jsonb,
  author_display_name text,
  author_avatar_url text,
  venue_name text,
  venue_unit_number text,
  venue_building_id text,
  building_name text,
  dish_name text,
  dish_price numeric,
  dish_rating numeric,
  dish_image_url text,
  dish_food_type text,
  viewer_has_liked boolean,
  viewer_has_saved boolean
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with page as (
    select p.id
    from public.posts p
    where p.author_id = p_user_id
      and p.status = 'published'
      and p.deleted_at is null
      and (p.author_id = auth.uid() or p.visibility = 'public')
      and (
        p_before_published_at is null
        or (p.published_at, p.id) < (p_before_published_at, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
      )
      and not exists (
        select 1 from public.post_moderation_states pms
        where pms.post_id = p.id and pms.state in ('hidden', 'removed')
      )
      and (
        auth.uid() is null
        or not exists (
          select 1 from public.hidden_posts hp
          where hp.viewer_id = auth.uid() and hp.post_id = p.id
        )
      )
      and app_private.can_read_post(p.id)
    order by p.published_at desc nulls last, p.id desc
    limit least(greatest(coalesce(p_limit, 30), 1), 60)
  )
  select
    coalesce((
      select array_agg(pk.kind order by pk.kind)
      from public.portfolio_picks pk
      where pk.post_id = c.id
    ), '{}') as pick_kinds,
    c.*
  from app_private.portfolio_post_cards(array(select id from page)) c
  order by c.published_at desc nulls last, c.id desc;
$$;

grant execute on function public.get_portfolio_diary(uuid, integer, timestamptz, uuid)
  to anon, authenticated, service_role;

create or replace function app_private.get_food_portfolio_stalls(p_user_id uuid, p_limit integer default 60)
returns table (
  venue_id text,
  venue_name text,
  building_id text,
  building_name text,
  dish_count integer,
  last_posted_at timestamptz
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with readable as (
    select p.venue_id, coalesce(p.published_at, p.created_at) as posted_at
    from public.posts p
    where p.author_id = p_user_id
      and p.venue_id is not null
      and p.status = 'published'
      and p.deleted_at is null
      and (p.author_id = auth.uid() or p.visibility = 'public')
      and not exists (
        select 1 from public.post_moderation_states pms
        where pms.post_id = p.id and pms.state in ('hidden', 'removed')
      )
      and (
        auth.uid() is null
        or not exists (
          select 1 from public.hidden_posts hp
          where hp.viewer_id = auth.uid() and hp.post_id = p.id
        )
      )
      and app_private.can_read_post(p.id)
  ),
  grouped as (
    select r.venue_id, count(*)::integer as dish_count, max(r.posted_at) as last_posted_at
    from readable r
    group by r.venue_id
    order by count(*) desc, max(r.posted_at) desc, r.venue_id
    limit least(greatest(coalesce(p_limit, 60), 1), 200)
  )
  select
    g.venue_id,
    v.name as venue_name,
    v.building_id,
    b.name as building_name,
    g.dish_count,
    g.last_posted_at
  from grouped g
  left join public.venues v on v.id = g.venue_id
  left join public.buildings b on b.id = v.building_id
  order by g.dish_count desc, g.last_posted_at desc, g.venue_id;
$$;

grant execute on function public.get_food_portfolio_stalls(uuid, integer)
  to anon, authenticated, service_role;

-- 7. Include 'task' events in leaderboard summary & points log, and re-rank visible rows without gaps.
create or replace function app_private.get_my_leaderboard_summary()
returns table (
  total_points numeric,
  week_points numeric,
  active_week_rank integer,
  active_all_rank integer,
  trending_rank integer,
  credited_posts_today integer,
  daily_cap integer,
  computed_at timestamptz
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select
    coalesce((
      select sum(e.points) from public.leaderboard_events e
      where e.user_id = auth.uid()
        and e.voided_at is null
        and e.kind in ('post', 'off_board_post', 'new_stall', 'first_dish_photo', 'rich_post', 'achievement', 'task')
    ), 0) as total_points,
    coalesce((
      select s.score from public.leaderboard_standings s
      where s.board = 'active' and s.period = 'week' and s.user_id = auth.uid()
    ), 0) as week_points,
    (select s.rank from public.leaderboard_standings s
      where s.board = 'active' and s.period = 'week' and s.user_id = auth.uid()) as active_week_rank,
    (select s.rank from public.leaderboard_standings s
      where s.board = 'active' and s.period = 'all' and s.user_id = auth.uid()) as active_all_rank,
    (select s.rank from public.leaderboard_standings s
      where s.board = 'trending' and s.period = 'week' and s.user_id = auth.uid()) as trending_rank,
    (
      select count(*)::integer from public.leaderboard_events e
      where e.user_id = auth.uid()
        and e.kind = 'post'
        and e.voided_at is null
        and e.event_day = (now() at time zone 'Asia/Singapore')::date
    ) as credited_posts_today,
    6 as daily_cap,
    (select max(s.computed_at) from public.leaderboard_standings s) as computed_at
  where auth.uid() is not null;
$$;

create or replace function app_private.get_my_portfolio_points(p_limit integer default 30)
returns table (
  id uuid,
  kind text,
  points numeric,
  post_id uuid,
  achievement_id text,
  tier smallint,
  created_at timestamptz,
  voided boolean
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select
    e.id,
    case when v.awarded_event_id is not null then 'verified_visit' else e.kind end,
    e.points,
    e.post_id,
    e.achievement_id,
    e.tier,
    e.created_at,
    e.voided_at is not null as voided
  from public.leaderboard_events e
  left join app_private.verified_passport_visits v on v.awarded_event_id = e.id
  where auth.uid() is not null
    and e.user_id = auth.uid()
    and (
      v.awarded_event_id is not null
      or e.kind in ('post', 'off_board_post', 'new_stall', 'first_dish_photo', 'rich_post', 'achievement', 'task')
    )
  order by e.created_at desc, e.id
  limit least(greatest(coalesce(p_limit, 30), 1), 100);
$$;

create or replace function app_private.get_leaderboard(
  p_board text,
  p_period text default 'week',
  p_scope text default 'everyone',
  p_limit integer default 50
)
returns table (
  rank integer,
  user_id uuid,
  display_name text,
  avatar_url text,
  score numeric,
  is_me boolean,
  computed_at timestamptz
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select
    (rank() over (order by s.score desc, s.user_id asc))::integer as rank,
    s.user_id,
    up.display_name,
    up.avatar_url,
    s.score,
    s.user_id = auth.uid() as is_me,
    s.computed_at
  from public.leaderboard_standings s
  join public.user_profiles up on up.id = s.user_id
  where auth.uid() is not null
    and s.board = p_board
    and s.period = case when p_board = 'trending' then 'week' else p_period end
    and (
      coalesce(p_scope, 'everyone') <> 'following'
      or s.user_id = auth.uid()
      or exists (
        select 1 from public.follows f
        where f.follower_id = auth.uid() and f.followee_id = s.user_id and f.status = 'approved'
      )
    )
    and not app_private.leaderboard_opted_out(s.user_id)
    and app_private.can_read_author_content(s.user_id)
  order by 1, s.user_id
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

-- 8. Enforce user blocks on portfolios (Lists) and expose owner_id on get_public_portfolio.
drop policy if exists portfolios_select_visible on public.portfolios;
create policy portfolios_select_visible
on public.portfolios
for select
to public
using (
  (
    auth.uid() is null
    or owner_id = (select auth.uid())
    or not app_private.app_user_block_exists((select auth.uid()), owner_id)
  )
  and (
    visibility = 'public'
    or owner_id = (select auth.uid())
    or (
      visibility = 'followers_only'
      and exists (
        select 1
        from public.follows
        where follows.follower_id = (select auth.uid())
          and follows.followee_id = portfolios.owner_id
          and follows.status = 'approved'
      )
    )
    or app_private.is_portfolio_collaborator(portfolios.id)
  )
);

create or replace function app_private.search_portfolios(
  p_query text,
  p_type text default null,
  p_visibility text default 'public'
)
returns table (
  id uuid,
  owner_id uuid,
  name text,
  description text,
  type text,
  visibility text,
  published_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  item_count bigint,
  follower_count bigint
)
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_pattern text := '%' || replace(replace(replace(lower(coalesce(p_query, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  return query
  select
    p.id,
    p.owner_id,
    p.name,
    p.description,
    p.type,
    p.visibility,
    p.published_at,
    p.created_at,
    p.updated_at,
    (select count(*) from public.portfolio_items where portfolio_id = p.id) as item_count,
    (select count(*) from public.portfolio_follows where portfolio_id = p.id) as follower_count
  from public.portfolios p
  where
    (p_visibility is null or p.visibility = p_visibility)
    and (p_type is null or p.type = p_type)
    and lower(p.name || ' ' || coalesce(p.description, '')) like v_pattern escape '\'
    and (p.owner_id = auth.uid() or not app_private.account_is_deactivated(p.owner_id))
    and (
      auth.uid() is null
      or p.owner_id = auth.uid()
      or not app_private.app_user_block_exists(auth.uid(), p.owner_id)
    )
    and (
      p.visibility = 'public'
      or p.owner_id = auth.uid()
      or (
        p.visibility = 'followers_only' and
        exists (
          select 1 from public.follows
          where follows.follower_id = auth.uid()
          and follows.followee_id = p.owner_id
          and follows.status = 'approved'
        )
      )
      or exists (
        select 1 from public.portfolio_collaborators
        where portfolio_collaborators.portfolio_id = p.id
        and portfolio_collaborators.user_id = auth.uid()
      )
    )
  order by
    case
      when nullif(trim(coalesce(p_query, '')), '') is null then 0
      else similarity(lower(p.name || ' ' || coalesce(p.description, '')), lower(p_query))
    end desc,
    p.created_at desc
  limit 100;
end;
$$;

create or replace function public.get_public_portfolio(p_portfolio_id uuid)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'owner_id', p.owner_id,
    'name', p.name,
    'description', p.description,
    'type', p.type,
    'owner_display_name', up.display_name,
    'updated_at', p.updated_at,
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'item_type', i.item_type,
          'dish_id', i.dish_id,
          'stall_id', coalesce(i.stall_id, d.venue_id),
          'name', coalesce(d.name, v.name),
          'stall_name', coalesce(dv.name, v.name),
          'price', d.price,
          'score', i.score,
          'public_notes', i.public_notes,
          'image_url', case when d.media_approved_for_display then d.image_url end,
          'map_query', nullif(concat_ws(', ',
            coalesce(dv.name, v.name),
            coalesce(dv.unit_number, v.unit_number),
            b.name,
            coalesce(dv.address, v.address, b.address),
            'Singapore ' || coalesce(dv.postal_code, v.postal_code, b.postal_code)
          ), '')
        )
        order by i.position, i.created_at
      )
      from public.portfolio_items i
      left join public.dishes d
        on d.id = i.dish_id
        and public.catalog_menu_is_displayable(
          d.menu_approved_for_display,
          d.menu_rights_status,
          d.menu_source_url
        )
      left join public.venues dv on dv.id = d.venue_id
      left join public.venues v on v.id = i.stall_id
      left join public.buildings b on b.id = coalesce(dv.building_id, v.building_id)
      where i.portfolio_id = p.id
        and (i.dish_id is null or d.id is not null)
    ), '[]'::jsonb)
  )
  from public.portfolios p
  left join public.user_profiles up on up.id = p.owner_id
  where p.id = p_portfolio_id
    and p.visibility = 'public'
    and not app_private.account_is_deactivated(p.owner_id)
    and (
      auth.uid() is null
      or p.owner_id = auth.uid()
      or not app_private.app_user_block_exists(auth.uid(), p.owner_id)
    );
$$;

-- 9. Allow handle lookup to resolve private accounts to their profile card (not "unavailable").
create or replace function app_private.find_public_profile_by_handle(p_handle text)
returns table(id uuid, handle text, display_name text, avatar_url text)
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select up.id, up.handle::text, up.display_name, up.avatar_url
  from public.user_profiles up
  join public.public_profiles pp on pp.id = up.id
  where lower(btrim(p_handle)) ~ '^[a-z0-9_]{3,24}$'
    and up.handle = lower(btrim(p_handle))::extensions.citext
    and (
      up.id = auth.uid()
      or (
        not app_private.account_is_deactivated(up.id)
        and (auth.uid() is null or not app_private.app_user_block_exists(auth.uid(), up.id))
      )
    );
$$;

-- 10. Filter deactivated/moderated taste ratings and allow safe anon summary reads.
create or replace function app_private.get_dish_taste_rating_summary(p_dish_id text)
returns table (axis text, average numeric, rater_count integer)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select v.axis, round(avg(v.level), 1), count(*)::integer
  from public.dish_taste_ratings t
  cross join lateral (values
    ('sweet', t.sweet), ('spicy', t.spicy), ('sour', t.sour),
    ('salty', t.salty), ('rich', t.rich), ('aromatic', t.aromatic)
  ) as v(axis, level)
  where t.dish_id = p_dish_id
    and v.level is not null
    and (t.user_id is null or not app_private.account_is_deactivated(t.user_id))
    and (
      t.review_id is null
      or not exists (
        select 1
        from public.review_moderation_states rms
        where rms.review_id = t.review_id
          and rms.state in ('hidden', 'removed')
      )
    )
  group by v.axis
  having count(*) >= 3;
$$;

revoke all on function app_private.get_dish_taste_rating_summary(text) from public;
grant execute on function app_private.get_dish_taste_rating_summary(text) to anon, authenticated, service_role;

create or replace function public.get_dish_taste_rating_summary(p_dish_id text)
returns table (axis text, average numeric, rater_count integer)
language sql
volatile
security invoker
set search_path = public, app_private, pg_temp
as $$
  select * from app_private.get_dish_taste_rating_summary(p_dish_id);
$$;

revoke all on function public.get_dish_taste_rating_summary(text) from public;
grant execute on function public.get_dish_taste_rating_summary(text) to anon, authenticated, service_role;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values
  ('rpc/get_profile_entry_summary', 60, 120, 'profile entry count and share eligibility'),
  ('rpc/get_portfolio_picks', 60, 120, 'public portfolio picks read'),
  ('rpc/get_portfolio_diary', 60, 120, 'public portfolio diary page read'),
  ('rpc/get_food_portfolio_stalls', 60, 120, 'public portfolio stalls read'),
  ('rpc/get_dish_taste_rating_summary', 60, 120, 'community dish taste summary')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;
