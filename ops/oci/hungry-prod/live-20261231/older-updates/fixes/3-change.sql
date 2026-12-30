-- Older updates that live never got, in one go. Private accounts stay private.
-- Made from the repository's own migration files; functions that live already has in a newer form are left out.
-- run.sh adds the begin and the commit or rollback.

-- ======== 20261216180000_cross_user_visibility_and_integrity_fixes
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

-- ======== 20261218090000_visibility_public_accounts_and_pdpa
-- 1. Grant anon EXECUTE on app_private portfolio helpers invoked by security-invoker public RPCs.
grant execute on function app_private.get_portfolio_picks(uuid) to anon, authenticated, service_role;
grant execute on function app_private.get_portfolio_diary(uuid, integer, timestamptz, uuid) to anon, authenticated, service_role;
grant execute on function app_private.get_food_portfolio_stalls(uuid, integer) to anon, authenticated, service_role;

-- 2. Enforce public accounts across privacy_settings and cross-user profile/review/handle readers
--    (while preserving per-post 'private' ("Only me") diary isolation, deactivation hiding, and blocks).
alter table public.privacy_settings
  alter column account_visibility set default 'public';

-- LEFT OUT: making every private account public. That needs the owner's own answer.


revoke all on function app_private.can_read_author_content(uuid) from public;
grant execute on function app_private.can_read_author_content(uuid) to anon, authenticated, service_role;


revoke all on function app_private.get_profile_card(uuid) from public, anon, authenticated;
grant execute on function app_private.get_profile_card(uuid) to anon, authenticated, service_role;

-- 3. Reconcile speed_round5 pre-sort limit 8 with sold_out deprioritization and featured priority
--    in public.get_discovery_feed_by_location.
do $patch$
declare
  v_def text := pg_get_functiondef('public.get_discovery_feed_by_location(text,double precision,double precision,integer,integer,text)'::regprocedure);
  v_old_order text := E'          order by (di.approved_image is not null) desc,\n            (public.catalog_display_image_url(\n              d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url\n            ) is not null) desc,\n            d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id';
  v_new_order text := E'          order by (''sold_out'' = any(coalesce(d.availability_flags, ''{}''::text[]))) asc,\n            (di.approved_image is not null) desc,\n            (public.catalog_display_image_url(\n              d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url\n            ) is not null) desc,\n            (''featured'' = any(coalesce(d.availability_flags, ''{}''::text[]))) desc,\n            d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id';
  v_cols_old text := E'            d.menu_rights_status, d.menu_source_url, d.canonical_dish_id, d.variant_id, d.image_sha256,';
  v_cols_new text := E'            d.menu_rights_status, d.menu_source_url, d.canonical_dish_id, d.variant_id, d.image_sha256, d.availability_flags,';
begin
  if strpos(v_def, 'checked for publication in that order') > 0 and strpos(v_def, 'sold_out') = 0 then
    v_def := replace(v_def, v_cols_old, v_cols_new);
    v_def := replace(v_def, v_old_order, v_new_order);
    execute v_def;
  end if;
end
$patch$;

-- 4. Exclude deactivated authors from dish rating aggregates.
create or replace function app_private.dish_review_stats(p_dish_id text)
returns table (review_count integer, rating_avg numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    count(*)::int,
    coalesce(round(avg(latest.rating)::numeric, 2), 0)
  from (
    select distinct on (coalesce(r.user_id::text, r.id::text))
      r.rating
    from public.reviews r
    where r.dish_id = p_dish_id
      and r.rating between 1 and 5
      and not app_private.review_is_moderation_hidden(r.id)
      and (r.user_id is null or not app_private.account_is_deactivated(r.user_id))
    order by coalesce(r.user_id::text, r.id::text), r.created_at desc, r.id desc
  ) latest;
$$;

revoke all on function app_private.dish_review_stats(text) from public, anon, authenticated;
grant execute on function app_private.dish_review_stats(text) to authenticated, service_role;

-- 5. Exclude moderation-hidden reviews from profile entry summary counts.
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
      (
        r.rating is not null
        or length(btrim(r.text)) > 0
        or exists (select 1 from public.review_photos rp where rp.review_id = r.id)
      ) as public_entry
    from public.reviews r
    cross join gate g
    where g.readable
      and r.user_id = p_user_id
      and not app_private.review_is_moderation_hidden(r.id)

    union all

    select coalesce(p.review_id, p.id), p.visibility = 'public'
    from public.posts p
    cross join gate g
    where g.readable
      and p.author_id = p_user_id
      and p.deleted_at is null
      and p.status = 'published'
      and (p.author_id = auth.uid() or p.visibility = 'public')
      and not exists (
        select 1 from public.post_moderation_states pms
        where pms.post_id = p.id and pms.state in ('hidden', 'removed')
      )
  )
  select
    case when (select readable from gate) then count(distinct entry_id) else 0::bigint end,
    case when (select readable from gate) then coalesce(bool_or(public_entry), false) else false end
  from entries;
$$;

revoke all on function app_private.get_profile_entry_summary(uuid) from public;
grant execute on function app_private.get_profile_entry_summary(uuid) to anon, authenticated, service_role;

-- 6. Allow approved followers to open followers_only lists in get_public_portfolio,
--    and enforce catalog publication/media provenance/whole-hold gates.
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
    'visibility', p.visibility,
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
          'image_url', public.catalog_display_image_url(
            d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
          ),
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
        and d.archived_at is null
        and not d.merchant_draft
        and not public.catalog_entity_has_whole_hold_r32('dish', d.id)
        and public.catalog_menu_is_displayable(
          d.menu_approved_for_display,
          d.menu_rights_status,
          d.menu_source_url
        )
      left join public.venues dv
        on dv.id = d.venue_id
        and not public.catalog_entity_has_whole_hold_r32('venue', dv.id)
      left join public.venues v
        on v.id = i.stall_id
        and not public.catalog_entity_has_whole_hold_r32('venue', v.id)
      left join public.buildings b on b.id = coalesce(dv.building_id, v.building_id)
      where i.portfolio_id = p.id
        and (i.dish_id is null or (d.id is not null and dv.id is not null))
        and (i.stall_id is null or i.dish_id is not null or v.id is not null)
    ), '[]'::jsonb)
  )
  from public.portfolios p
  left join public.user_profiles up on up.id = p.owner_id
  where p.id = p_portfolio_id
    and not app_private.account_is_deactivated(p.owner_id)
    and (
      p.visibility = 'public'
      or p.owner_id = auth.uid()
      or (
        p.visibility = 'followers_only'
        and auth.uid() is not null
        and exists (
          select 1 from public.follows f
          where f.follower_id = auth.uid()
            and f.followee_id = p.owner_id
            and f.status = 'approved'
        )
      )
    )
    and (
      auth.uid() is null
      or p.owner_id = auth.uid()
      or not app_private.app_user_block_exists(auth.uid(), p.owner_id)
    );
$$;

-- 7. Enforce catalog_display_image_url, archived_at, and whole-hold checks in get_following_dish_feed.
create or replace function app_private.get_following_dish_feed(
  p_limit integer default 20,
  p_cursor_published_at timestamptz default null,
  p_cursor_post_id uuid default null
)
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
  viewer_has_liked boolean,
  viewer_has_saved boolean
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with feed as (
    select p.*
    from public.follows f
    join public.posts p on p.author_id = f.followee_id
    where auth.uid() is not null
      and f.follower_id = auth.uid()
      and f.status = 'approved'
      and p.status = 'published'
      and p.deleted_at is null
      and p.published_at is not null
      and not exists (
        select 1 from public.post_moderation_states pms
        where pms.post_id = p.id and pms.state in ('hidden', 'removed')
      )
      and not exists (
        select 1 from public.hidden_posts hp
        where hp.viewer_id = auth.uid() and hp.post_id = p.id
      )
      and app_private.can_read_post(p.id)
      and (
        p_cursor_published_at is null
        or p.published_at < p_cursor_published_at
        or (p.published_at = p_cursor_published_at and p_cursor_post_id is not null and p.id < p_cursor_post_id)
      )
    order by p.published_at desc, p.id desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  )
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
    case
      when d.id is not null
        and d.archived_at is null
        and not d.merchant_draft
        and not public.catalog_entity_has_whole_hold_r32('dish', d.id)
      then public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      )
    end as dish_image_url,
    exists (
      select 1 from public.post_likes pl where pl.post_id = p.id and pl.user_id = auth.uid()
    ) as viewer_has_liked,
    exists (
      select 1 from public.post_saves ps where ps.post_id = p.id and ps.user_id = auth.uid()
    ) as viewer_has_saved
  from feed p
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
  order by p.published_at desc, p.id desc;
$$;

-- 8. Filter catalog_raw_venue_card_without_drafts by catalog_menu_is_displayable.
create or replace function app_private.catalog_raw_venue_card_without_drafts()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_catalog
as $$
begin
  if not exists (
    select 1 from public.dishes d
    where d.venue_id = new.id
      and (
        d.merchant_draft
        or d.archived_at is not null
        or not public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      )
  ) then
    return new;
  end if;

  select coalesce(count(*)::integer, 0), min(d.price)
  into new.menu_count, new.min_price
  from public.dishes d
  where d.venue_id = new.id
    and not d.merchant_draft
    and d.archived_at is null
    and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url);

  select coalesce(array_remove(array_agg(distinct tag), null), '{}')
  into new.cuisine_tags
  from public.dishes d
  left join lateral unnest(d.cuisine_tags) tag on true
  where d.venue_id = new.id
    and not d.merchant_draft
    and d.archived_at is null
    and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url);

  select coalesce(array_agg(distinct dfl.slug order by dfl.slug), '{}')
  into new.dietary_flags
  from public.dishes d
  join public.dish_dietary_flags ddf on ddf.dish_id = d.id
  join public.dietary_flags dfl on dfl.id = ddf.dietary_flag_id
  where d.venue_id = new.id
    and not d.merchant_draft
    and d.archived_at is null
    and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url);

  if exists (
    select 1 from public.dishes d
    where d.id = new.representative_dish ->> 'id'
      and (
        d.merchant_draft
        or d.archived_at is not null
        or not public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      )
  ) then
    select
      jsonb_build_object(
        'id', d.id,
        'name', d.name,
        'image_url', public.catalog_display_image_url(
          d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
        ),
        'price', d.price,
        'verification_status', case
          when d.menu_approved_for_display and d.media_approved_for_display then 'approved'
          when d.source_confidence >= 0.85 then 'verified'
          else 'raw'
        end
      ),
      coalesce(d.rating_avg, 0),
      coalesce(d.review_count, 0)
    into new.representative_dish, new.quality_rating, new.quality_review_count
    from public.dishes d
    where d.venue_id = new.id
      and not d.merchant_draft
      and d.archived_at is null
      and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
    order by d.rating_avg desc nulls last, d.review_count desc nulls last, d.id
    limit 1;
    if not found then
      new.representative_dish := null;
      new.quality_rating := 0;
      new.quality_review_count := 0;
    end if;
  end if;

  return new;
end;
$$;

-- 9. Sync merchant_outlets.closed_until, temporary_closure, logo_url clears, and cuisine_tags clears to venues.
create or replace function app_private.sync_merchant_outlet_to_venue()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_closure_text text := nullif(trim(coalesce(new.temporary_closure, '')), '');
  v_closed_until_notice text := case
    when new.closed_until is not null and new.closed_until > now() then
      case
        when new.closed_until <=
          ((date_trunc('day', now() at time zone 'Asia/Singapore') + interval '1 day') at time zone 'Asia/Singapore')
          then 'Closed today'
        else 'Reopens ' || to_char(new.closed_until at time zone 'Asia/Singapore', 'FMDD Mon')
      end
    else null
  end;
  v_effective_closure text := coalesce(v_closed_until_notice, v_closure_text);
  v_closure_changed boolean := (new.temporary_closure is distinct from old.temporary_closure)
    or (new.closed_until is distinct from old.closed_until);
  v_name text := nullif(trim(coalesce(new.name, '')), '');
  v_address text := nullif(trim(coalesce(new.address, '')), '');
  v_postal text := nullif(trim(coalesce(new.postal_code, '')), '');
  v_home_based boolean := new.business_type = 'home_based';
  v_hidden boolean := new.business_type = 'home_based' and new.location_privacy = 'hidden';
  v_pin_changed boolean := (new.latitude, new.longitude) is distinct from (old.latitude, old.longitude)
    and new.latitude is not null and new.longitude is not null;
  v_website text;
begin
  if new.venue_id is null or not public.merchant_outlet_is_verified(new.id) then
    return new;
  end if;

  select nullif(trim(link ->> 'url'), '')
  into v_website
  from jsonb_array_elements(
    case when jsonb_typeof(new.social_links) = 'array' then new.social_links else '[]'::jsonb end
  ) link
  where lower(link ->> 'platform') = 'website'
  limit 1;

  if v_website is not null and v_website !~* '^https://[^/@[:space:]]+\.[^/@[:space:]]+' then
    v_website := null;
  end if;

  update public.venues v
  set
    name = case
      when new.name is distinct from old.name and v_name is not null then v_name
      else v.name
    end,
    operating_hours = case
      when new.operating_hours is distinct from old.operating_hours
        then trim(coalesce(new.operating_hours, ''))
      else v.operating_hours
    end,
    opening_schedule = case
      when new.opening_schedule is distinct from old.opening_schedule then new.opening_schedule
      else v.opening_schedule
    end,
    unit_number = case
      when v_home_based then ''
      when new.unit_number is distinct from old.unit_number
        then trim(coalesce(new.unit_number, ''))
      else v.unit_number
    end,
    floor = case
      when v_home_based then ''
      when new.floor is distinct from old.floor then trim(coalesce(new.floor, ''))
      else v.floor
    end,
    latitude = case
      when v_home_based then null
      when v_pin_changed then new.latitude
      else v.latitude
    end,
    longitude = case
      when v_home_based then null
      when v_pin_changed then new.longitude
      else v.longitude
    end,
    address = case
      when v_hidden then null
      when new.address is distinct from old.address and v_address is not null then v_address
      else v.address
    end,
    postal_code = case
      when v_hidden then null
      when new.postal_code is distinct from old.postal_code and v_postal is not null then v_postal
      else v.postal_code
    end,
    closure_notice = case
      when v_closure_changed then v_effective_closure
      else v.closure_notice
    end,
    is_open = case
      when v_closure_changed then v_effective_closure is null
      else v.is_open
    end,
    contact_phone = case
      when new.contact_phone is distinct from old.contact_phone
        then nullif(trim(coalesce(new.contact_phone, '')), '')
      else v.contact_phone
    end,
    website_url = case
      when new.social_links is distinct from old.social_links then v_website
      else v.website_url
    end,
    cuisine_tags = case
      when new.cuisine_categories is distinct from old.cuisine_categories
        then coalesce(new.cuisine_categories, '{}')
      else v.cuisine_tags
    end,
    logo_url = case
      when new.profile_photo_url is distinct from old.profile_photo_url
        then nullif(trim(coalesce(new.profile_photo_url, '')), '')
      else v.logo_url
    end
  where v.id = new.venue_id;

  return new;
end;
$$;

revoke all on function app_private.sync_merchant_outlet_to_venue() from public, anon, authenticated;

create or replace function app_private.sync_merchant_outlet_to_venue_full(p_outlet_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  o public.merchant_outlets;
  v_closure text;
  v_name text;
  v_hours text;
  v_unit text;
  v_floor text;
  v_address text;
  v_postal text;
  v_phone text;
  v_logo text;
  v_home_based boolean;
  v_hidden boolean;
  v_has_pin boolean;
  v_website text;
begin
  select * into o from public.merchant_outlets mo where mo.id = p_outlet_id;

  if o.id is null or o.venue_id is null or not public.merchant_outlet_is_verified(o.id) then
    return null;
  end if;

  v_closure := coalesce(
    case
      when o.closed_until is not null and o.closed_until > now() then
        case
          when o.closed_until <=
            ((date_trunc('day', now() at time zone 'Asia/Singapore') + interval '1 day') at time zone 'Asia/Singapore')
            then 'Closed today'
          else 'Reopens ' || to_char(o.closed_until at time zone 'Asia/Singapore', 'FMDD Mon')
        end
    end,
    nullif(trim(coalesce(o.temporary_closure, '')), '')
  );
  v_name := nullif(trim(coalesce(o.name, '')), '');
  v_hours := nullif(trim(coalesce(o.operating_hours, '')), '');
  v_unit := nullif(trim(coalesce(o.unit_number, '')), '');
  v_floor := nullif(trim(coalesce(o.floor, '')), '');
  v_address := nullif(trim(coalesce(o.address, '')), '');
  v_postal := nullif(trim(coalesce(o.postal_code, '')), '');
  v_phone := nullif(trim(coalesce(o.contact_phone, '')), '');
  v_logo := nullif(trim(coalesce(o.profile_photo_url, '')), '');
  v_home_based := o.business_type = 'home_based';
  v_hidden := o.business_type = 'home_based' and o.location_privacy = 'hidden';
  v_has_pin := o.latitude is not null and o.longitude is not null;

  select nullif(trim(link ->> 'url'), '')
  into v_website
  from jsonb_array_elements(
    case when jsonb_typeof(o.social_links) = 'array' then o.social_links else '[]'::jsonb end
  ) link
  where lower(link ->> 'platform') = 'website'
  limit 1;

  if v_website is not null and v_website !~* '^https://[^/@[:space:]]+\.[^/@[:space:]]+' then
    v_website := null;
  end if;

  update public.venues v
  set
    name = coalesce(v_name, v.name),
    operating_hours = coalesce(v_hours, v.operating_hours),
    opening_schedule = coalesce(o.opening_schedule, v.opening_schedule),
    unit_number = case when v_home_based then '' else coalesce(v_unit, v.unit_number) end,
    floor = case when v_home_based then '' else coalesce(v_floor, v.floor) end,
    latitude = case
      when v_home_based then null
      when v_has_pin then o.latitude
      else v.latitude
    end,
    longitude = case
      when v_home_based then null
      when v_has_pin then o.longitude
      else v.longitude
    end,
    address = case when v_hidden then null else coalesce(v_address, v.address) end,
    postal_code = case when v_hidden then null else coalesce(v_postal, v.postal_code) end,
    closure_notice = v_closure,
    is_open = (v_closure is null),
    contact_phone = coalesce(v_phone, v.contact_phone),
    website_url = coalesce(v_website, v.website_url),
    cuisine_tags = coalesce(o.cuisine_categories, '{}'),
    logo_url = v_logo
  where v.id = o.venue_id;

  return o.venue_id;
end;
$$;

revoke all on function app_private.sync_merchant_outlet_to_venue_full(uuid) from public, anon, authenticated;

-- 10. Include mascot tables & taste_eval_sessions in PDPA export_my_data.

-- ======== 20261218140000_fix_visibility_security_and_guest_lists
-- Fix search_path on app_private.can_read_author_content and expose public-list
-- reads for signed-out guests via a tightly scoped SECURITY DEFINER RPC.


revoke all on function app_private.can_read_author_content(uuid) from public;
grant execute on function app_private.can_read_author_content(uuid) to anon, authenticated, service_role;

create or replace function public.get_public_user_portfolios(p_user_id uuid)
returns setof public.portfolios
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select p.*
  from public.portfolios p
  where p.owner_id = p_user_id
    and p.visibility = 'public'
    and app_private.can_read_author_content(p_user_id)
  order by p.created_at desc
  limit 40;
$$;

revoke all on function public.get_public_user_portfolios(uuid) from public;
grant execute on function public.get_public_user_portfolios(uuid) to anon, authenticated, service_role;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/get_public_user_portfolios', 60, 120, 'guest and signed-in profile public portfolio list read')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

-- ======== 20261218190000_taste_vectors_and_rpc_repair
-- Phase 1A: Repair broken taste RPCs, unify [0..10] vector scale, keep dish_taste_vectors.vector
-- synced with scalar axes, upgrade dishes_needing_taste_tags, implement atomic community shrinkage,
-- and add batch taste-vector hydration RPC for catalog surfaces.

-- 1. Canonical SQL L1 taste match (0..1), matching src/lib/ai/tasteEngine.ts tasteMatchPercent.
-- Stored in app_private so it is never exposed as an unrated anon PostgREST RPC.
create or replace function app_private.taste_match_score_l1(
  p_user double precision[],
  p_sweet numeric,
  p_spicy numeric,
  p_sour numeric,
  p_salty numeric,
  p_rich numeric,
  p_aromatic numeric
)
returns double precision
language sql
immutable
as $$
  select case
    when p_user is null or cardinality(p_user) <> 6 then 0.5::double precision
    else coalesce(
      (
        select
          sum((1.0 + abs(u.uv - 5.0)) * greatest(0.0, 1.0 - abs(u.uv - u.dv) / 5.0))
          / nullif(sum(1.0 + abs(u.uv - 5.0)), 0.0)
        from unnest(
          p_user,
          array[
            coalesce(p_sweet, 5.0)::double precision,
            coalesce(p_spicy, 5.0)::double precision,
            coalesce(p_sour, 5.0)::double precision,
            coalesce(p_salty, 5.0)::double precision,
            coalesce(p_rich, 5.0)::double precision,
            coalesce(p_aromatic, 5.0)::double precision
          ]
        ) as u(uv, dv)
      ),
      0.5::double precision
    )
  end;
$$;

revoke all on function app_private.taste_match_score_l1(double precision[], numeric, numeric, numeric, numeric, numeric, numeric) from public, anon, authenticated;

-- 2. Keep dish_taste_vectors.vector synchronized with scalar [0..10] axes on write.
create or replace function app_private.sync_dish_taste_vector_col()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  new.sweet := least(10, greatest(0, coalesce(new.sweet, 5)));
  new.spicy := least(10, greatest(0, coalesce(new.spicy, 5)));
  new.sour := least(10, greatest(0, coalesce(new.sour, 5)));
  new.salty := least(10, greatest(0, coalesce(new.salty, 5)));
  new.rich := least(10, greatest(0, coalesce(new.rich, 5)));
  new.aromatic := least(10, greatest(0, coalesce(new.aromatic, 5)));
  new.vector := array[
    new.sweet::double precision,
    new.spicy::double precision,
    new.sour::double precision,
    new.salty::double precision,
    new.rich::double precision,
    new.aromatic::double precision
  ]::extensions.vector(6);
  return new;
end;
$$;

revoke all on function app_private.sync_dish_taste_vector_col() from public, anon, authenticated;

drop trigger if exists trg_sync_dish_taste_vector_col on public.dish_taste_vectors;
create trigger trg_sync_dish_taste_vector_col
before insert or update of sweet, spicy, sour, salty, rich, aromatic
on public.dish_taste_vectors
for each row
execute function app_private.sync_dish_taste_vector_col();

-- Bounded backfill helper so existing vector IS NULL rows can be hydrated in safe chunks.
create or replace function app_private.backfill_null_dish_taste_vectors(
  p_limit integer default 10000
)
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_updated integer := 0;
begin
  with target as (
    select dtv.dish_id
    from public.dish_taste_vectors dtv
    where dtv.vector is null
    order by dtv.dish_id
    limit least(greatest(coalesce(p_limit, 10000), 1), 25000)
  )
  update public.dish_taste_vectors dtv
  set vector = array[
    dtv.sweet::double precision,
    dtv.spicy::double precision,
    dtv.sour::double precision,
    dtv.salty::double precision,
    dtv.rich::double precision,
    dtv.aromatic::double precision
  ]::extensions.vector(6)
  from target
  where dtv.dish_id = target.dish_id;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function app_private.backfill_null_dish_taste_vectors(integer) from public, anon, authenticated;

-- 3. Repair upsert_user_taste_vector (20261214091000 wrote to non-existent column & [0..1] scale).
create or replace function public.upsert_user_taste_vector(
  p_sweet numeric,
  p_spicy numeric,
  p_sour numeric,
  p_salty numeric,
  p_rich numeric,
  p_aromatic numeric
)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_sw numeric(4, 2) := round(least(10, greatest(0, coalesce(p_sweet, 5)))::numeric, 2);
  v_sp numeric(4, 2) := round(least(10, greatest(0, coalesce(p_spicy, 5)))::numeric, 2);
  v_so numeric(4, 2) := round(least(10, greatest(0, coalesce(p_sour, 5)))::numeric, 2);
  v_sa numeric(4, 2) := round(least(10, greatest(0, coalesce(p_salty, 5)))::numeric, 2);
  v_ri numeric(4, 2) := round(least(10, greatest(0, coalesce(p_rich, 5)))::numeric, 2);
  v_ar numeric(4, 2) := round(least(10, greatest(0, coalesce(p_aromatic, 5)))::numeric, 2);
  v_vec extensions.vector(6);
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  v_vec := array[
    v_sw::double precision,
    v_sp::double precision,
    v_so::double precision,
    v_sa::double precision,
    v_ri::double precision,
    v_ar::double precision
  ]::extensions.vector(6);

  insert into public.user_taste_vectors (
    user_id, sweet, spicy, sour, salty, rich, aromatic, vector, updated_at
  )
  values (
    v_uid, v_sw, v_sp, v_so, v_sa, v_ri, v_ar, v_vec, now()
  )
  on conflict (user_id) do update
  set sweet = excluded.sweet,
      spicy = excluded.spicy,
      sour = excluded.sour,
      salty = excluded.salty,
      rich = excluded.rich,
      aromatic = excluded.aromatic,
      vector = excluded.vector,
      updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.upsert_user_taste_vector(numeric, numeric, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.upsert_user_taste_vector(numeric, numeric, numeric, numeric, numeric, numeric) to authenticated;

-- 4. Repair decide_for_me_candidates with real schema columns + L1 taste scoring.
create or replace function public.decide_for_me_candidates(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default 3000,
  p_dietary_flags text[] default '{}',
  p_max_price numeric default null,
  p_exclude_dish_ids text[] default '{}',
  p_limit integer default 24
)
returns table (
  dish_id text,
  dish_name text,
  venue_id text,
  venue_name text,
  price numeric,
  rating numeric,
  review_count integer,
  image_url text,
  dietary_flags text[],
  taste_confidence numeric,
  distance_meters integer
)
language plpgsql
volatile
security invoker
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_user_arr double precision[];
  v_centre geography;
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 60);
begin
  if p_lat is not null and p_lng is not null then
    v_centre := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  end if;

  if v_uid is not null then
    select array[
      utv.sweet::double precision,
      utv.spicy::double precision,
      utv.sour::double precision,
      utv.salty::double precision,
      utv.rich::double precision,
      utv.aromatic::double precision
    ]
    into v_user_arr
    from public.user_taste_vectors utv
    where utv.user_id = v_uid;
  end if;

  return query
  with base as (
    select
      d.id::text as dish_id,
      d.name as dish_name,
      v.id::text as venue_id,
      v.name as venue_name,
      d.price,
      d.rating_avg as rating,
      d.review_count,
      public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as image_url,
      coalesce(
        (
          select array_agg(df.slug::text order by df.slug::text)
          from public.dish_dietary_flags ddf
          join public.dietary_flags df on df.id = ddf.dietary_flag_id
          where ddf.dish_id = d.id
        ),
        '{}'::text[]
      ) as dietary_flags,
      case
        when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then 0::numeric
        else coalesce(dtv.confidence, 0)::numeric
      end as taste_confidence,
      case
        when v_centre is not null and coalesce(v.location, b.location) is not null
          then st_distance(coalesce(v.location, b.location), v_centre)::integer
        else d.distance_meters
      end as distance_meters,
      case
        when v_user_arr is not null and dtv.dish_id is not null and coalesce(dtv.source, 'default') <> 'default'
          then
            0.5 + (
              coalesce(
                (
                  select
                    sum((1.0 + abs(u.uv - 5.0)) * greatest(0.0, 1.0 - abs(u.uv - u.dv) / 5.0))
                    / nullif(sum(1.0 + abs(u.uv - 5.0)), 0.0)
                  from unnest(
                    v_user_arr,
                    array[coalesce(dtv.sweet, 5.0)::double precision, coalesce(dtv.spicy, 5.0)::double precision, coalesce(dtv.sour, 5.0)::double precision, coalesce(dtv.salty, 5.0)::double precision, coalesce(dtv.rich, 5.0)::double precision, coalesce(dtv.aromatic, 5.0)::double precision]
                  ) as u(uv, dv)
                ),
                0.5::double precision
              ) - 0.5
            ) * case
              when coalesce(dtv.confidence, 0) >= 0.7 then power(least(dtv.confidence, 1)::double precision, 0.7)
              else least(0.25::double precision, coalesce(dtv.confidence, 0)::double precision * 0.8)
            end
        else 0.45::double precision
      end as taste_fit
    from public.dishes d
    join public.venues v on v.id = d.venue_id
    join public.buildings b on b.id = d.building_id
    left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
    where public.dish_is_consumer_publishable_r32(
      d.id::text,
      d.venue_id::text,
      d.archived_at,
      d.merchant_draft,
      d.menu_approved_for_display,
      d.menu_rights_status,
      d.menu_source_url,
      d.canonical_dish_id::text,
      d.variant_id::text,
      d.image_sha256
    )
      and d.price > 0
      and (p_max_price is null or d.price <= p_max_price)
      and not (d.id::text = any(coalesce(p_exclude_dish_ids, '{}'::text[])))
      and (
        v_centre is null
        or coalesce(v.location, b.location) is null
        or st_dwithin(coalesce(v.location, b.location), v_centre, coalesce(p_radius_meters, 3000))
      )
      and (
        cardinality(coalesce(p_dietary_flags, '{}'::text[])) = 0
        or not exists (
          select 1
          from unnest(p_dietary_flags) as req(flag)
          where not exists (
            select 1
            from public.dish_dietary_flags ddf
            join public.dietary_flags df on df.id = ddf.dietary_flag_id
            where ddf.dish_id = d.id and df.slug::text = req.flag
          )
        )
      )
  )
  select
    base.dish_id,
    base.dish_name,
    base.venue_id,
    base.venue_name,
    base.price,
    base.rating,
    base.review_count,
    base.image_url,
    base.dietary_flags,
    base.taste_confidence,
    base.distance_meters
  from base
  order by
    (
      0.70 * base.taste_fit
      + 0.20 * least(1.0, greatest(0.0, coalesce(base.rating, 3.5)::double precision / 5.0))
      + 0.10 * case when base.image_url is not null then 1.0 else 0.0 end
    ) desc,
    base.dish_id
  limit v_limit;
end;
$$;

revoke all on function public.decide_for_me_candidates(double precision, double precision, integer, text[], numeric, text[], integer) from public;
grant execute on function public.decide_for_me_candidates(double precision, double precision, integer, text[], numeric, text[], integer) to anon, authenticated;

-- 5. Repair search_catalog_dishes_personalized with real schema columns + L1 taste scoring.
create or replace function public.search_catalog_dishes_personalized(
  p_query text default null,
  p_user_vector numeric[] default null,
  p_dietary_flags text[] default '{}',
  p_max_price numeric default null,
  p_exclude_dish_ids text[] default '{}',
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default 5000,
  p_limit integer default 24
)
returns table (
  dish_id text,
  dish_name text,
  venue_id text,
  venue_name text,
  price numeric,
  rating numeric,
  review_count integer,
  image_url text,
  dietary_flags text[],
  taste_confidence numeric,
  distance_meters integer
)
language plpgsql
volatile
security invoker
set search_path = public, extensions
as $$
declare
  v_user_arr double precision[];
  v_centre geography;
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 60);
  v_query text := nullif(btrim(p_query), '');
begin
  if p_lat is not null and p_lng is not null then
    v_centre := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  end if;

  if p_user_vector is not null and array_length(p_user_vector, 1) = 6 then
    v_user_arr := array[
      least(10, greatest(0, coalesce(p_user_vector[1], 5)))::double precision,
      least(10, greatest(0, coalesce(p_user_vector[2], 5)))::double precision,
      least(10, greatest(0, coalesce(p_user_vector[3], 5)))::double precision,
      least(10, greatest(0, coalesce(p_user_vector[4], 5)))::double precision,
      least(10, greatest(0, coalesce(p_user_vector[5], 5)))::double precision,
      least(10, greatest(0, coalesce(p_user_vector[6], 5)))::double precision
    ];
  end if;

  return query
  with base as (
    select
      d.id::text as dish_id,
      d.name as dish_name,
      v.id::text as venue_id,
      v.name as venue_name,
      d.price,
      d.rating_avg as rating,
      d.review_count,
      public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as image_url,
      coalesce(
        (
          select array_agg(df.slug::text order by df.slug::text)
          from public.dish_dietary_flags ddf
          join public.dietary_flags df on df.id = ddf.dietary_flag_id
          where ddf.dish_id = d.id
        ),
        '{}'::text[]
      ) as dietary_flags,
      case
        when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then 0::numeric
        else coalesce(dtv.confidence, 0)::numeric
      end as taste_confidence,
      case
        when v_centre is not null and coalesce(v.location, b.location) is not null
          then st_distance(coalesce(v.location, b.location), v_centre)::integer
        else d.distance_meters
      end as distance_meters,
      case
        when v_user_arr is not null and dtv.dish_id is not null and coalesce(dtv.source, 'default') <> 'default'
          then
            0.5 + (
              coalesce(
                (
                  select
                    sum((1.0 + abs(u.uv - 5.0)) * greatest(0.0, 1.0 - abs(u.uv - u.dv) / 5.0))
                    / nullif(sum(1.0 + abs(u.uv - 5.0)), 0.0)
                  from unnest(
                    v_user_arr,
                    array[coalesce(dtv.sweet, 5.0)::double precision, coalesce(dtv.spicy, 5.0)::double precision, coalesce(dtv.sour, 5.0)::double precision, coalesce(dtv.salty, 5.0)::double precision, coalesce(dtv.rich, 5.0)::double precision, coalesce(dtv.aromatic, 5.0)::double precision]
                  ) as u(uv, dv)
                ),
                0.5::double precision
              ) - 0.5
            ) * case
              when coalesce(dtv.confidence, 0) >= 0.7 then power(least(dtv.confidence, 1)::double precision, 0.7)
              else least(0.25::double precision, coalesce(dtv.confidence, 0)::double precision * 0.8)
            end
        else 0.45::double precision
      end as taste_fit
    from public.dishes d
    join public.venues v on v.id = d.venue_id
    join public.buildings b on b.id = d.building_id
    left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
    where public.dish_is_consumer_publishable_r32(
      d.id::text,
      d.venue_id::text,
      d.archived_at,
      d.merchant_draft,
      d.menu_approved_for_display,
      d.menu_rights_status,
      d.menu_source_url,
      d.canonical_dish_id::text,
      d.variant_id::text,
      d.image_sha256
    )
      and (v_query is null or d.name ilike '%' || v_query || '%' or v.name ilike '%' || v_query || '%')
      and (p_max_price is null or (d.price > 0 and d.price <= p_max_price))
      and not (d.id::text = any(coalesce(p_exclude_dish_ids, '{}'::text[])))
      and (
        v_centre is null
        or coalesce(v.location, b.location) is null
        or st_dwithin(coalesce(v.location, b.location), v_centre, coalesce(p_radius_meters, 5000))
      )
      and (
        cardinality(coalesce(p_dietary_flags, '{}'::text[])) = 0
        or not exists (
          select 1
          from unnest(p_dietary_flags) as req(flag)
          where not exists (
            select 1
            from public.dish_dietary_flags ddf
            join public.dietary_flags df on df.id = ddf.dietary_flag_id
            where ddf.dish_id = d.id and df.slug::text = req.flag
          )
        )
      )
  )
  select
    base.dish_id,
    base.dish_name,
    base.venue_id,
    base.venue_name,
    base.price,
    base.rating,
    base.review_count,
    base.image_url,
    base.dietary_flags,
    base.taste_confidence,
    base.distance_meters
  from base
  order by
    (
      0.65 * base.taste_fit
      + 0.25 * least(1.0, greatest(0.0, coalesce(base.rating, 3.5)::double precision / 5.0))
      + 0.10 * case when base.image_url is not null then 1.0 else 0.0 end
    ) desc,
    base.dish_id
  limit v_limit;
end;
$$;

revoke all on function public.search_catalog_dishes_personalized(text, numeric[], text[], numeric, text[], double precision, double precision, integer, integer) from public;
grant execute on function public.search_catalog_dishes_personalized(text, numeric[], text[], numeric, text[], double precision, double precision, integer, integer) to anon, authenticated;

-- 6. Repair get_taste_recommendations: fix source='default' confidence bug, remove vector IS NOT NULL blindness,
--    and score with taste_match_score_l1 while keeping exact return signature.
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

revoke all on function public.get_taste_recommendations(text, double precision[], text[], text, double precision, double precision, integer, text[], integer) from public;
grant execute on function public.get_taste_recommendations(text, double precision[], text[], text, double precision, double precision, integer, text[], integer) to anon, authenticated;

-- 7. Atomic Bayesian shrinkage from community dish_taste_ratings -> dish_taste_vectors.
create or replace function app_private.apply_dish_taste_rating_shrinkage(
  p_prior_weight numeric default 3.0
)
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_updated integer := 0;
  v_prior numeric := greatest(coalesce(p_prior_weight, 3.0), 0.5);
begin
  if to_regclass('public.dish_taste_ratings') is null then
    return 0;
  end if;

  with agg as (
    select
      r.dish_id,
      count(*)::numeric as n,
      avg(r.sweet)::numeric as sweet_avg,
      avg(r.spicy)::numeric as spicy_avg,
      avg(r.sour)::numeric as sour_avg,
      avg(r.salty)::numeric as salty_avg,
      avg(r.rich)::numeric as rich_avg,
      avg(r.aromatic)::numeric as aromatic_avg
    from public.dish_taste_ratings r
    group by r.dish_id
    having count(*) >= 3
  ),
  blended as (
    select
      a.dish_id,
      round(coalesce((coalesce(dtv.sweet, 5.0) * v_prior + coalesce(a.sweet_avg, dtv.sweet, 5.0) * a.n) / (v_prior + a.n), 5.0), 2) as sweet,
      round(coalesce((coalesce(dtv.spicy, 5.0) * v_prior + coalesce(a.spicy_avg, dtv.spicy, 5.0) * a.n) / (v_prior + a.n), 5.0), 2) as spicy,
      round(coalesce((coalesce(dtv.sour, 5.0) * v_prior + coalesce(a.sour_avg, dtv.sour, 5.0) * a.n) / (v_prior + a.n), 5.0), 2) as sour,
      round(coalesce((coalesce(dtv.salty, 5.0) * v_prior + coalesce(a.salty_avg, dtv.salty, 5.0) * a.n) / (v_prior + a.n), 5.0), 2) as salty,
      round(coalesce((coalesce(dtv.rich, 5.0) * v_prior + coalesce(a.rich_avg, dtv.rich, 5.0) * a.n) / (v_prior + a.n), 5.0), 2) as rich,
      round(coalesce((coalesce(dtv.aromatic, 5.0) * v_prior + coalesce(a.aromatic_avg, dtv.aromatic, 5.0) * a.n) / (v_prior + a.n), 5.0), 2) as aromatic,
      least(0.98, round((a.n / (a.n + v_prior))::numeric, 3)) as confidence
    from agg a
    left join public.dish_taste_vectors dtv on dtv.dish_id = a.dish_id
  )
  insert into public.dish_taste_vectors (
    dish_id, sweet, spicy, sour, salty, rich, aromatic, confidence, source, updated_at
  )
  select
    b.dish_id, b.sweet, b.spicy, b.sour, b.salty, b.rich, b.aromatic,
    greatest(0.70, b.confidence), 'community', now()
  from blended b
  on conflict (dish_id) do update
  set sweet = excluded.sweet,
      spicy = excluded.spicy,
      sour = excluded.sour,
      salty = excluded.salty,
      rich = excluded.rich,
      aromatic = excluded.aromatic,
      confidence = greatest(public.dish_taste_vectors.confidence, excluded.confidence),
      source = 'community',
      updated_at = excluded.updated_at;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function app_private.apply_dish_taste_rating_shrinkage(numeric) from public, anon, authenticated;

-- 8. Upgrade dishes_needing_taste_tags to target unverified/category_baseline/default rows
--    and prioritize launch zones + photo-approved popular dishes.
drop function if exists public.dishes_needing_taste_tags(integer, text);
create or replace function public.dishes_needing_taste_tags(
  p_limit integer default 25,
  p_source text default 'gemini_tagging_v2',
  p_planning_areas text[] default null
)
returns table (
  dish_id text,
  dish_name text,
  description text,
  venue_name text,
  taste_tags text[],
  price numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with area_filter as (
    select array_agg(lower(trim(a))) as areas
    from unnest(coalesce(p_planning_areas, '{}'::text[])) as a
    where nullif(trim(a), '') is not null
  )
  select
    d.id,
    d.name,
    d.description,
    v.name,
    d.taste_tags,
    d.price
  from public.dishes d
  join public.venues v on v.id = d.venue_id
  left join public.buildings b on b.id = d.building_id
  left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
  cross join area_filter af
  where d.archived_at is null
    and not d.merchant_draft
    and d.price > 0
    and (
      dtv.dish_id is null
      or coalesce(dtv.confidence, 0) < 0.7
      or coalesce(dtv.source, 'default') in ('default', 'category_baseline')
    )
    and not exists (
      select 1
      from public.dish_flavor_tags t
      where t.dish_id = d.id
        and t.tag_slug = 'taste_profile'
        and t.source = p_source
    )
  order by
    (
      af.areas is not null
      and cardinality(af.areas) > 0
      and lower(coalesce(v.planning_area, b.planning_area, '')) = any(af.areas)
    ) desc,
    (d.image_url is not null) desc,
    coalesce(d.must_order, false) desc,
    coalesce(d.review_count, 0) desc,
    d.id
  limit least(greatest(coalesce(p_limit, 25), 1), 500);
$$;

revoke all on function public.dishes_needing_taste_tags(integer, text, text[]) from public, anon, authenticated;
grant execute on function public.dishes_needing_taste_tags(integer, text, text[]) to service_role;

-- 9. Single-trip batch taste vector hydration RPC for catalog pages & endless rails (zero N+1).
create or replace function public.get_dish_taste_vectors_batch(
  p_dish_ids text[]
)
returns table (
  dish_id text,
  sweet numeric,
  spicy numeric,
  sour numeric,
  salty numeric,
  rich numeric,
  aromatic numeric,
  confidence numeric,
  source text
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select
    dtv.dish_id,
    dtv.sweet,
    dtv.spicy,
    dtv.sour,
    dtv.salty,
    dtv.rich,
    dtv.aromatic,
    case
      when coalesce(dtv.source, 'default') = 'default' then 0::numeric
      else coalesce(dtv.confidence, 0)::numeric
    end as confidence,
    dtv.source
  from public.dish_taste_vectors dtv
  where dtv.dish_id in (
    select distinct id
    from unnest(coalesce(p_dish_ids, '{}'::text[])) as id
    limit 100
  )
    and coalesce(dtv.source, 'default') <> 'default';
$$;

revoke all on function public.get_dish_taste_vectors_batch(text[]) from public;
grant execute on function public.get_dish_taste_vectors_batch(text[]) to anon, authenticated;

-- Ensure anon + authenticated can invoke publishability helper inside SECURITY INVOKER RPCs.
grant execute on function public.dish_is_consumer_publishable_r32(
  text, text, timestamptz, boolean, boolean, text, text, text, text, text
) to anon, authenticated;

-- 10. Rate limit rules for every public RPC in this migration.
insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values
  ('rpc/upsert_user_taste_vector', 1, 30, 'authenticated onboarding taste vector upsert'),
  ('rpc/decide_for_me_candidates', 20, 90, 'single-trip Decide Swipe Deck candidate query'),
  ('rpc/search_catalog_dishes_personalized', 30, 120, 'personalized catalog search with dietary, budget, and exclusion gates'),
  ('rpc/get_taste_recommendations', 20, 90, 'taste recommendations RPC'),
  ('rpc/get_dish_taste_vectors_batch', 60, 180, 'batch taste vector hydration for catalog dish pages')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

-- ======== 20261218193000_recommendation_telemetry_and_clusters
-- Phase 3: Multi-interest taste clusters, recommendation funnel telemetry, batched RPC,
-- PDPA export inclusion, and daily personalization KPI scorecard view.

-- 1. Multi-interest taste clusters (max 4 per user).
create table if not exists public.user_taste_clusters (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  cluster_index smallint not null check (cluster_index between 0 and 3),
  sweet numeric(4, 2) not null default 5 check (sweet between 0 and 10),
  spicy numeric(4, 2) not null default 5 check (spicy between 0 and 10),
  sour numeric(4, 2) not null default 5 check (sour between 0 and 10),
  salty numeric(4, 2) not null default 5 check (salty between 0 and 10),
  rich numeric(4, 2) not null default 5 check (rich between 0 and 10),
  aromatic numeric(4, 2) not null default 5 check (aromatic between 0 and 10),
  vector extensions.vector(6),
  weight numeric(6, 2) not null default 1 check (weight >= 0),
  sample_count integer not null default 1 check (sample_count >= 1),
  meal_slot text check (meal_slot is null or meal_slot in ('breakfast', 'lunch', 'afternoon', 'dinner', 'supper')),
  updated_at timestamptz not null default now(),
  primary key (user_id, cluster_index)
);

alter table public.user_taste_clusters enable row level security;
revoke all on public.user_taste_clusters from anon, authenticated;
grant select, delete on public.user_taste_clusters to authenticated;

drop policy if exists user_taste_clusters_select_own on public.user_taste_clusters;
create policy user_taste_clusters_select_own on public.user_taste_clusters
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists user_taste_clusters_delete_own on public.user_taste_clusters;
create policy user_taste_clusters_delete_own on public.user_taste_clusters
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 2. Recommendation funnel telemetry events (impressions, dwells, quick bounces, conversions, skips).
create table if not exists public.recommendation_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  slate_id text,
  surface text not null check (surface in ('home', 'see_more', 'search', 'decide', 'dish_detail')),
  ranking_version text not null default 'v3-multi-interest',
  dish_id text not null,
  position integer check (position is null or position >= 0),
  event_type text not null check (event_type in (
    'impression',
    'card_open',
    'dwell_light',
    'dwell_deep',
    'quick_bounce',
    'photo_zoom',
    'directions_tap',
    'map_open',
    'save',
    'mark_tried',
    'share',
    'review_submitted',
    'not_today',
    'not_for_me',
    'repeated_skip_3x'
  )),
  dwell_ms integer check (dwell_ms is null or dwell_ms >= 0),
  taste_score numeric(5, 2),
  taste_confidence_tier text check (taste_confidence_tier is null or taste_confidence_tier in ('verified', 'baseline', 'untagged')),
  created_at timestamptz not null default now()
);

create index if not exists recommendation_events_user_created_idx
  on public.recommendation_events (user_id, created_at desc);
create index if not exists recommendation_events_slate_dish_idx
  on public.recommendation_events (slate_id, dish_id)
  where slate_id is not null;

alter table public.recommendation_events enable row level security;
revoke all on public.recommendation_events from anon, authenticated;
grant select, delete on public.recommendation_events to authenticated;

drop policy if exists recommendation_events_select_own on public.recommendation_events;
create policy recommendation_events_select_own on public.recommendation_events
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists recommendation_events_delete_own on public.recommendation_events;
create policy recommendation_events_delete_own on public.recommendation_events
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 3. Atomic batched telemetry ingest RPC (authenticated only, capped at 50 events).
create or replace function public.record_recommendation_events_batch(
  p_events jsonb
)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_inserted integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    raise exception 'p_events must be a jsonb array' using errcode = '22023';
  end if;

  with parsed as (
    select
      nullif(trim(e->>'slate_id'), '') as slate_id,
      case
        when e->>'surface' in ('home', 'see_more', 'search', 'decide', 'dish_detail') then e->>'surface'
        else 'home'
      end as surface,
      coalesce(nullif(trim(e->>'ranking_version'), ''), 'v3-multi-interest') as ranking_version,
      nullif(trim(e->>'dish_id'), '') as dish_id,
      case
        when (e->>'position') ~ '^\d+$' then (e->>'position')::integer
        else null
      end as position,
      e->>'event_type' as event_type,
      case
        when (e->>'dwell_ms') ~ '^\d+$' then (e->>'dwell_ms')::integer
        else null
      end as dwell_ms,
      case
        when (e->>'taste_score') ~ '^-?\d+(\.\d+)?$' then (e->>'taste_score')::numeric(5, 2)
        else null
      end as taste_score,
      case
        when e->>'taste_confidence_tier' in ('verified', 'baseline', 'untagged') then e->>'taste_confidence_tier'
        else null
      end as taste_confidence_tier,
      coalesce((e->>'created_at')::timestamptz, now()) as created_at
    from jsonb_array_elements(p_events) as e
    limit 50
  ),
  valid as (
    select *
    from parsed
    where dish_id is not null
      and event_type in (
        'impression', 'card_open', 'dwell_light', 'dwell_deep', 'quick_bounce',
        'photo_zoom', 'directions_tap', 'map_open', 'save', 'mark_tried',
        'share', 'review_submitted', 'not_today', 'not_for_me', 'repeated_skip_3x'
      )
  )
  insert into public.recommendation_events (
    user_id, slate_id, surface, ranking_version, dish_id, position,
    event_type, dwell_ms, taste_score, taste_confidence_tier, created_at
  )
  select
    v_uid, slate_id, surface, ranking_version, dish_id, position,
    event_type, dwell_ms, taste_score, taste_confidence_tier, created_at
  from valid;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.record_recommendation_events_batch(jsonb) from public, anon;
grant execute on function public.record_recommendation_events_batch(jsonb) to authenticated;

-- 4. Atomic multi-interest cluster upsert RPC (authenticated only, max 4 clusters).
create or replace function public.upsert_user_taste_clusters(
  p_clusters jsonb
)
returns integer
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_clusters is null or jsonb_typeof(p_clusters) <> 'array' then
    raise exception 'p_clusters must be a jsonb array' using errcode = '22023';
  end if;

  delete from public.user_taste_clusters where user_id = v_uid;

  with parsed as (
    select
      (row_number() over () - 1)::smallint as cluster_index,
      round(least(10, greatest(0, coalesce((c->>'sweet')::numeric, 5))), 2) as sweet,
      round(least(10, greatest(0, coalesce((c->>'spicy')::numeric, 5))), 2) as spicy,
      round(least(10, greatest(0, coalesce((c->>'sour')::numeric, 5))), 2) as sour,
      round(least(10, greatest(0, coalesce((c->>'salty')::numeric, 5))), 2) as salty,
      round(least(10, greatest(0, coalesce((c->>'rich')::numeric, 5))), 2) as rich,
      round(least(10, greatest(0, coalesce((c->>'aromatic')::numeric, 5))), 2) as aromatic,
      greatest(0, coalesce((c->>'weight')::numeric, 1))::numeric(6, 2) as weight,
      greatest(1, coalesce((c->>'sample_count')::integer, 1)) as sample_count,
      case
        when c->>'meal_slot' in ('breakfast', 'lunch', 'afternoon', 'dinner', 'supper') then c->>'meal_slot'
        else null
      end as meal_slot
    from jsonb_array_elements(p_clusters) as c
    limit 4
  )
  insert into public.user_taste_clusters (
    user_id, cluster_index, sweet, spicy, sour, salty, rich, aromatic, vector,
    weight, sample_count, meal_slot, updated_at
  )
  select
    v_uid, cluster_index, sweet, spicy, sour, salty, rich, aromatic,
    array[sweet::double precision, spicy::double precision, sour::double precision,
          salty::double precision, rich::double precision, aromatic::double precision]::extensions.vector(6),
    weight, sample_count, meal_slot, now()
  from parsed;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.upsert_user_taste_clusters(jsonb) from public, anon;
grant execute on function public.upsert_user_taste_clusters(jsonb) to authenticated;

-- 5. Rate limit rules for telemetry & cluster RPCs.
insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values
  ('rpc/record_recommendation_events_batch', null, 60, 'batched implicit recommendation telemetry'),
  ('rpc/upsert_user_taste_clusters', null, 30, 'sync multi-interest taste clusters')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

-- 6. Include tasteClusters & recommendationEvents in PDPA export_my_data.
do $patch_export$
declare
  v_def text := pg_get_functiondef('app_private.export_my_data()'::regprocedure);
  v_anchor text := E'  );\n\n  return jsonb_build_object(';
  v_replacement text := $b$  ) || jsonb_build_object(
    'tasteClusters',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.cluster_index)
        from public.user_taste_clusters t where t.user_id = v_user), '[]'::jsonb),
    'recommendationEvents',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at)
        from public.recommendation_events t where t.user_id = v_user), '[]'::jsonb)
  );

  return jsonb_build_object($b$;
begin
  if strpos(v_def, '''tasteClusters''') > 0 then
    raise notice 'export_my_data already includes tasteClusters';
    return;
  end if;
  if strpos(v_def, v_anchor) = 0 then
    raise exception 'export_my_data anchor not found';
  end if;
  execute replace(v_def, v_anchor, v_replacement);
end;
$patch_export$;

-- 7. Daily Personalization KPI Scorecard view (private ops/analytics only).
create or replace view app_private.recommendation_kpi_daily as
select
  date_trunc('day', created_at)::date as day,
  surface,
  ranking_version,
  coalesce(taste_confidence_tier, 'unknown') as taste_confidence_tier,
  count(*) filter (where event_type = 'impression') as impressions,
  count(*) filter (where event_type = 'impression' and position < 6) as top6_impressions,
  count(*) filter (where event_type = 'card_open' and position < 6) as top6_opens,
  round(
    (count(*) filter (where event_type = 'card_open' and position < 6))::numeric
    / nullif(count(*) filter (where event_type = 'impression' and position < 6), 0),
    4
  ) as ctr_at_6,
  count(*) filter (where event_type in ('directions_tap', 'map_open', 'save', 'mark_tried', 'share', 'review_submitted')) as high_intent_conversions,
  round(
    (count(*) filter (where event_type in ('directions_tap', 'map_open', 'save', 'mark_tried', 'share', 'review_submitted')))::numeric
    / nullif(count(*) filter (where event_type = 'impression'), 0),
    4
  ) as high_intent_conversion_rate,
  round(
    (count(*) filter (where event_type = 'quick_bounce'))::numeric
    / nullif(count(*) filter (where event_type in ('quick_bounce', 'dwell_light', 'dwell_deep')), 0),
    4
  ) as quick_bounce_rate,
  round(
    (count(*) filter (where event_type in ('not_for_me', 'not_today')))::numeric
    / nullif(count(*) filter (where event_type = 'impression'), 0),
    4
  ) as negative_feedback_rate,
  count(distinct dish_id) filter (where event_type = 'impression') as unique_dishes_served
from public.recommendation_events
group by 1, 2, 3, 4;

revoke all on app_private.recommendation_kpi_daily from public, anon, authenticated;

-- ======== 20261219000100_catalog_correction_wrong_address
-- Add 'wrong_address' to catalog_corrections so diners can flag street-only addresses
-- that should reference a named building/landmark (e.g. Pioneer Polyclinic).

alter table public.catalog_corrections
  drop constraint if exists catalog_corrections_kind_check;

alter table public.catalog_corrections
  add constraint catalog_corrections_kind_check
  check (
    kind in (
      'closed',
      'wrong_price',
      'wrong_hours',
      'wrong_unit',
      'wrong_address',
      'wrong_dish_info',
      'duplicate',
      'sold_out',
      'other'
    )
  );

create or replace function public.submit_catalog_correction(
  p_venue_id text,
  p_kind text,
  p_dish_id text default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_kind text := lower(nullif(trim(coalesce(p_kind, '')), ''));
  v_note text := left(nullif(trim(coalesce(p_note, '')), ''), 500);
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Sign in to report a problem.' using errcode = '42501';
  end if;

  if v_kind is null
     or v_kind not in (
       'closed',
       'wrong_price',
       'wrong_hours',
       'wrong_unit',
       'wrong_address',
       'wrong_dish_info',
       'duplicate',
       'sold_out',
       'other'
     ) then
    raise exception 'Unsupported correction kind.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.venues v where v.id = p_venue_id) then
    raise exception 'Unknown stall.' using errcode = '22023';
  end if;

  if p_dish_id is not null
     and not exists (
       select 1 from public.dishes d where d.id = p_dish_id and d.venue_id = p_venue_id
     ) then
    raise exception 'That dish does not belong to this stall.' using errcode = '22023';
  end if;

  if p_dish_id is not null and v_kind in ('wrong_unit', 'wrong_address', 'duplicate', 'sold_out') then
    raise exception 'Report this from the stall page.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('catalog_correction:' || v_user::text, 0));

  -- The same open report from the same diner is already in the queue.
  select cc.id into v_id
  from public.catalog_corrections cc
  where cc.reporter_id = v_user
    and cc.venue_id = p_venue_id
    and cc.dish_id is not distinct from p_dish_id
    and cc.kind = v_kind
    and cc.status = 'open'
    and cc.created_at > case
      when v_kind = 'sold_out' then
        date_trunc('day', now() at time zone 'Asia/Singapore') at time zone 'Asia/Singapore'
      else now() - interval '24 hours'
    end
  order by cc.created_at desc
  limit 1;

  if v_id is not null then
    return v_id;
  end if;

  if (
    select count(*)
    from public.catalog_corrections cc
    where cc.reporter_id = v_user
      and cc.created_at > now() - interval '24 hours'
  ) >= 10 then
    raise exception 'You have reached today''s report limit. Try again tomorrow.' using errcode = '54000';
  end if;

  insert into public.catalog_corrections (reporter_id, venue_id, dish_id, kind, note)
  values (v_user, p_venue_id, p_dish_id, v_kind, v_note)
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.submit_catalog_correction(text, text, text, text) from public, anon;
grant execute on function public.submit_catalog_correction(text, text, text, text) to authenticated;

-- ======== 20261219000200_catalog_corrections_reporter_read
-- Allow reporters to read their own submitted catalog corrections so Activity Inbox
-- notifications can display what was reported and what changed when resolved.

drop policy if exists catalog_corrections_reporter_read on public.catalog_corrections;
create policy catalog_corrections_reporter_read
  on public.catalog_corrections
  for select
  to authenticated
  using (reporter_id = auth.uid());

-- ======== 20261224010000_allow_ai_illustrative_r2_and_brand_official
-- Migration: Allow approved R2-hosted ai_illustrative assets and keep brand_official
--
-- Aligns public.catalog_display_image_url() with:
--   1. Live Oracle prod status 'brand_official' (already active on 138,646 dishes).
--   2. Approved 'ai_illustrative' assets ONLY when hosted on Hungry's Cloudflare R2
--      custom domain (media.usehungry.com) or legacy r2.dev buckets.
--   3. Continues blocking Unsplash, unapproved rows, and unlicensed delivery-app URLs.

alter table public.dishes
  drop constraint if exists dishes_media_rights_status_check;

alter table public.dishes
  add constraint dishes_media_rights_status_check check (
    media_rights_status = any (array[
      'unverified'::text,
      'placeholder'::text,
      'merchant_owned'::text,
      'operator_owned'::text,
      'user_submitted'::text,
      'permitted_api'::text,
      'licensed'::text,
      'brand_official'::text,
      'ai_illustrative'::text,
      'rejected'::text
    ])
  ) not valid;

alter table public.dish_images
  drop constraint if exists dish_images_media_rights_status_check;

alter table public.dish_images
  add constraint dish_images_media_rights_status_check check (
    media_rights_status = any (array[
      'unverified'::text,
      'placeholder'::text,
      'merchant_owned'::text,
      'operator_owned'::text,
      'user_submitted'::text,
      'permitted_api'::text,
      'licensed'::text,
      'brand_official'::text,
      'ai_illustrative'::text,
      'rejected'::text
    ])
  ) not valid;

create or replace function public.catalog_display_image_url(
  p_url text,
  p_approved boolean,
  p_rights_status text,
  p_source_url text default null::text
)
returns text
language sql
immutable
set search_path to 'public', 'pg_catalog'
as $function$
  select case
    when nullif(trim(coalesce(p_url, '')), '') is null then null
    when coalesce(p_approved, false) = false then null
    when coalesce(p_rights_status, 'unverified') = 'ai_illustrative' then
      case
        when lower(trim(p_url)) ~ '^https?://(media\.usehungry\.com|pub-c6bb7333dc094d33ac1c8769124ca867\.r2\.dev|pub-c1fce340eb504fc7a0d9a52d4b151a01\.r2\.dev)/'
          then trim(p_url)
        else null
      end
    when coalesce(p_rights_status, 'unverified') not in (
      'merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'brand_official'
    ) then null
    when lower(p_url) like '%images.unsplash.com%' then null
    when public.catalog_url_is_delivery_app(concat_ws(' ', p_url, p_source_url))
      and coalesce(p_rights_status, 'unverified') <> 'licensed' then null
    else trim(p_url)
  end;
$function$;

-- ======== The data export: three parts live's copy lacks
do $patch_export$
declare
  v_def text := pg_get_functiondef('app_private.export_my_data()'::regprocedure);
  v_anchor text := E'  );\n\n  return jsonb_build_object(';
  v_parts text := $b$  ) || jsonb_build_object(
    'mascotDishTries',
      coalesce((select jsonb_agg(to_jsonb(t))
        from public.user_mascot_dish_tries t where t.user_id = v_user), '[]'::jsonb),
    'mascotCostumes',
      coalesce((select jsonb_agg(to_jsonb(t))
        from public.user_mascot_costumes t where t.user_id = v_user), '[]'::jsonb),
    'tasteEvalSessions',
      coalesce((select jsonb_agg(to_jsonb(t))
        from public.taste_eval_sessions t where t.user_id = v_user), '[]'::jsonb)
  );

  return jsonb_build_object($b$;
begin
  if strpos(v_def, 'mascotDishTries') > 0 then return; end if;
  if strpos(v_def, v_anchor) = 0 then raise exception 'export_my_data anchor not found'; end if;
  execute replace(v_def, v_anchor, v_parts);
end;
$patch_export$;

-- ======== The Reviews change again, now that review_dish_display is there (same as the repository)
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
  $query$, v_order)
  into v_result
  using v_viewer, v_followed, p_dish_id, v_food, v_venue_ids, p_stars, coalesce(p_with_photos, false),
    p_latitude, p_longitude, p_within_meters, v_limit, v_offset, coalesce(p_written_only, false);

  return v_result;
end;
$$;

notify pgrst, 'reload schema';
