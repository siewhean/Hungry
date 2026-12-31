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
-- LEFT OUT: the Home feed. Live has a newer, faster one of its own.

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
