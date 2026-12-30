-- smoke: supabase/smoke/food_rankings.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; owner (sh) approved skipping it on 2026-12-28. Run up, down and up again on a separate test copy, with the smoke file and a ten person test.
-- Food rankings per dish type: a diner puts their dishes of one food (laksa, chicken rice) in
-- order. The first three are gold, silver and bronze.
--
-- 1. public.food_rankings: one row per ranked post, at most 50 per food. A food is the dish's own
--    food_type, compared without case (food_key). A post that is deleted, made private, moderated
--    or whose dish becomes another food leaves its ranking.
-- 2. portfolio_picks kind 'dish_type' (review labels, older builds) always holds the gold dish of
--    each food: a trigger on food_rankings writes it. Nothing on portfolio_picks writes back.
--    set_portfolio_pick and remove_portfolio_pick change the ranking for that kind.
-- 3. A diner's own styles (food_ranking_styles, food_ranking_style_values), the view visitors see
--    first (food_ranking_settings) and likes on a ranking (food_ranking_likes).
-- 4. save_food_ranking tells approved followers about a new or changed top three, once per food per
--    Singapore day, when the diner has at least 5 dishes of that food posted. activity_events gets
--    event_type 'top_picks' with a food_type column: target_id is a uuid, so it holds the gold post.
--    The push rides the outbox as category 'social_top_picks', so the worker's opt-out, quiet
--    hours, dedupe and weekly cap apply unchanged.
-- 5. get_food_portfolio_rankings and get_food_ranking: one batched call per screen, with the
--    visibility of get_portfolio_picks. Places come from the stored rows before anything is hidden
--    from one viewer, so silver never becomes gold for one person.
--
-- The tables are read and written only through the RPCs. Bodies live in app_private (SECURITY
-- DEFINER); public.* are SECURITY INVOKER wrappers, VOLATILE so the request hook counts them.
-- Every writer takes locks in the same order: posts, then the per-person lock, then rows.
--
-- The app works without this migration: reads fall back to get_portfolio_picks, and saving says
-- to try again later.
--
-- Replaces, from their latest definitions: set_portfolio_pick, remove_portfolio_pick and the two
-- drop triggers (20261111090000), export_my_data (20261218193000), the activity_events checks
-- (20261128121600) and the notification_jobs checks (20261107150000).
--
-- Rollback: supabase/rollbacks/20261228090000_food_rankings.down.sql.

create schema if not exists app_private;

-- How foods are compared: "Laksa" and " laksa" are one food.
create or replace function app_private.food_key(p_food_type text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select nullif(lower(left(btrim(p_food_type), 80)), '');
$$;

-- A short text other people read: trimmed, null when blank, refused when it is too long, holds
-- control characters (or ones that reorder text), or breaks the rules reviews follow.
create or replace function app_private.food_ranking_text(p_text text, p_max integer, p_what text)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_text text := nullif(btrim(p_text), '');
begin
  if v_text is null then
    return null;
  end if;
  if char_length(v_text) > p_max then
    raise exception '% can be up to % characters.', p_what, p_max using errcode = '22023';
  end if;
  if v_text ~ '[\u0001-\u001F\u007F-\u009F\u2028-\u202E\u2066-\u2069]' then
    raise exception '% must be one line of plain text.', p_what using errcode = '22023';
  end if;
  if app_private.review_text_violation(v_text) is not null then
    raise exception '% can''t include those words or links.', p_what using errcode = '22023';
  end if;
  return v_text;
end;
$$;

-- 1. Tables.
create table if not exists public.food_rankings (
  post_id uuid primary key references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  food_type text not null check (char_length(food_type) between 1 and 80),
  food_key text not null generated always as (lower(food_type)) stored,
  position smallint not null check (position between 1 and 50),
  advice text check (advice in ('must_try', 'worth_a_trip', 'if_nearby')),
  tip text check (char_length(tip) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Deferrable, so one statement can swap two places.
  constraint food_rankings_place unique (user_id, food_key, position) deferrable initially immediate
);

create table if not exists public.food_ranking_styles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  method text not null check (method in ('order', 'score', 'groups')),
  labels text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint food_ranking_styles_labels check (
    case when method = 'order' then cardinality(labels) = 0
         else cardinality(labels) between 1 and 5 end
  )
);
create unique index if not exists food_ranking_styles_name
  on public.food_ranking_styles (user_id, lower(name));

-- scores holds 0 where a label was added after the dish was scored.
create table if not exists public.food_ranking_style_values (
  style_id uuid not null references public.food_ranking_styles (id) on delete cascade,
  post_id uuid not null references public.food_rankings (post_id) on delete cascade,
  position smallint check (position between 1 and 50),
  scores smallint[] check (cardinality(scores) between 1 and 5 and 0 <= all (scores) and 5 >= all (scores)),
  group_index smallint check (group_index between 0 and 4),
  primary key (style_id, post_id),
  constraint food_ranking_style_values_one check (num_nonnulls(position, scores, group_index) = 1)
);
create index if not exists idx_food_ranking_style_values_post
  on public.food_ranking_style_values (post_id);

-- style_id wins over default_view, so deleting the default style puts the view back to Ranking.
create table if not exists public.food_ranking_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  default_view text not null default 'ranking'
    check (default_view in ('ranking', 'recommended', 'location')),
  style_id uuid references public.food_ranking_styles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists idx_food_ranking_settings_style
  on public.food_ranking_settings (style_id) where style_id is not null;

create table if not exists public.food_ranking_likes (
  owner_id uuid not null references auth.users (id) on delete cascade,
  food_key text not null check (char_length(food_key) between 1 and 80),
  viewer_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, food_key, viewer_id),
  constraint food_ranking_likes_not_own check (owner_id <> viewer_id)
);
create index if not exists idx_food_ranking_likes_viewer
  on public.food_ranking_likes (viewer_id);

alter table public.food_rankings enable row level security;
alter table public.food_ranking_styles enable row level security;
alter table public.food_ranking_style_values enable row level security;
alter table public.food_ranking_settings enable row level security;
alter table public.food_ranking_likes enable row level security;

-- No policies: only the RPCs read these.
revoke all on table public.food_rankings, public.food_ranking_styles,
  public.food_ranking_style_values, public.food_ranking_settings, public.food_ranking_likes
  from public, anon, authenticated;
grant all on table public.food_rankings, public.food_ranking_styles,
  public.food_ranking_style_values, public.food_ranking_settings, public.food_ranking_likes
  to service_role;

-- 2. The gold dish of each food is its dish_type pick.
create or replace function app_private.mirror_food_ranking_best()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- race:portfolio-picks (the same lock as every other change to a person's picks)
  perform pg_advisory_xact_lock(hashtextextended('portfolio_picks:' || u.user_id::text, 0))
  from (select distinct user_id from changed_rows order by user_id) u;

  -- The join on posts leaves out posts being hard deleted in this same statement.
  with foods as (
    select distinct user_id, food_key from changed_rows
  ),
  best as (
    select distinct on (f.user_id, f.food_key) f.user_id, f.food_key, fr.food_type, fr.post_id
    from foods f
    join food_rankings fr on fr.user_id = f.user_id and fr.food_key = f.food_key
    join posts p on p.id = fr.post_id
    order by f.user_id, f.food_key, fr.position
  )
  delete from portfolio_picks pk
  using foods f
  left join best b on b.user_id = f.user_id and b.food_key = f.food_key
  where pk.user_id = f.user_id
    and pk.kind = 'dish_type'
    and (lower(pk.slot) = f.food_key or pk.post_id = b.post_id)
    and (b.post_id is null or pk.post_id <> b.post_id or pk.slot <> b.food_type);

  insert into portfolio_picks (user_id, kind, slot, post_id)
  select distinct on (f.user_id, f.food_key) f.user_id, 'dish_type', fr.food_type, fr.post_id
  from (select distinct user_id, food_key from changed_rows) f
  join food_rankings fr on fr.user_id = f.user_id and fr.food_key = f.food_key
  join posts p on p.id = fr.post_id
  order by f.user_id, f.food_key, fr.position
  on conflict do nothing;
  return null;
end;
$$;

drop trigger if exists trg_food_rankings_best_insert on public.food_rankings;
create trigger trg_food_rankings_best_insert
after insert on public.food_rankings
referencing new table as changed_rows
for each statement execute function app_private.mirror_food_ranking_best();

drop trigger if exists trg_food_rankings_best_update on public.food_rankings;
create trigger trg_food_rankings_best_update
after update on public.food_rankings
referencing new table as changed_rows
for each statement execute function app_private.mirror_food_ranking_best();

drop trigger if exists trg_food_rankings_best_delete on public.food_rankings;
create trigger trg_food_rankings_best_delete
after delete on public.food_rankings
referencing old table as changed_rows
for each statement execute function app_private.mirror_food_ranking_best();

-- A post that is no longer live and public, or now has a dish of another food, leaves the ranking.
create or replace function app_private.drop_portfolio_picks_for_post()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_live boolean := new.deleted_at is null and new.status = 'published' and new.visibility <> 'private';
begin
  if v_live and new.visibility = 'public' and new.dish_id is not distinct from old.dish_id then
    return null;
  end if;
  -- race:portfolio-picks
  perform pg_advisory_xact_lock(hashtextextended('portfolio_picks:' || new.author_id::text, 0));
  delete from food_rankings fr
  where fr.post_id = new.id
    and (
      not v_live
      or new.visibility <> 'public'
      or fr.food_key is distinct from (
        select app_private.food_key(d.food_type) from dishes d where d.id = new.dish_id
      )
    );
  if not v_live then
    delete from portfolio_picks where post_id = new.id;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_posts_drop_portfolio_picks on public.posts;
create trigger trg_posts_drop_portfolio_picks
after update of status, deleted_at, visibility, dish_id on public.posts
for each row execute function app_private.drop_portfolio_picks_for_post();

create or replace function app_private.drop_portfolio_picks_for_moderation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_author uuid;
begin
  if new.state in ('hidden', 'removed') then
    -- Waits for a ranking being saved with this post, so the row it writes is seen below.
    select p.author_id into v_author from posts p where p.id = new.post_id for no key update;
    -- race:portfolio-picks
    perform pg_advisory_xact_lock(hashtextextended('portfolio_picks:' || v_author::text, 0));
    delete from food_rankings where post_id = new.post_id;
    delete from portfolio_picks where post_id = new.post_id;
  end if;
  return null;
end;
$$;

-- The catalog giving a dish another food takes its posts out of the old food's rankings.
create or replace function app_private.food_rankings_follow_dish()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid;
begin
  -- Each owner's lock first, in one order, as a ranking being saved takes it before the rows.
  for v_user in
    select distinct fr.user_id from food_rankings fr
    join posts p on p.id = fr.post_id
    where p.dish_id = new.id
    order by fr.user_id
  loop
    -- race:portfolio-picks
    perform pg_advisory_xact_lock(hashtextextended('portfolio_picks:' || v_user::text, 0));
  end loop;
  delete from food_rankings fr
  using posts p
  where p.dish_id = new.id
    and fr.post_id = p.id
    and fr.food_key is distinct from app_private.food_key(new.food_type);
  update food_rankings fr
  set food_type = left(btrim(new.food_type), 80)
  from posts p
  where p.dish_id = new.id
    and fr.post_id = p.id
    and fr.food_type <> left(btrim(new.food_type), 80);
  return null;
end;
$$;

drop trigger if exists trg_dishes_food_rankings on public.dishes;
create trigger trg_dishes_food_rankings
after update of food_type on public.dishes
for each row when (old.food_type is distinct from new.food_type)
execute function app_private.food_rankings_follow_dish();

-- The bests people already chose become the first place of their food.
insert into public.food_rankings (user_id, food_type, post_id, position)
select r.user_id, r.food_type, r.post_id, r.place
from (
  select pk.user_id, left(btrim(d.food_type), 80) as food_type, pk.post_id,
    row_number() over (
      partition by pk.user_id, app_private.food_key(d.food_type)
      order by (lower(pk.slot) = app_private.food_key(d.food_type)) desc, pk.updated_at desc, pk.post_id
    ) as place
  from public.portfolio_picks pk
  join public.posts p
    on p.id = pk.post_id
   and p.author_id = pk.user_id
   and p.status = 'published'
   and p.deleted_at is null
   and p.visibility = 'public'
  join public.dishes d on d.id = p.dish_id and app_private.food_key(d.food_type) is not null
  where pk.kind = 'dish_type'
    and not exists (
      select 1 from public.post_moderation_states pms
      where pms.post_id = p.id and pms.state in ('hidden', 'removed')
    )
    and not exists (
      select 1 from public.food_rankings fr
      where fr.user_id = pk.user_id and fr.food_key = app_private.food_key(d.food_type)
    )
) r
where r.place <= 50
on conflict (post_id) do nothing;

-- Older builds choose and remove one best per food; both now change the ranking.
create or replace function app_private.set_portfolio_pick(
  p_post_id uuid,
  p_kind text,
  p_place integer default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_post posts%rowtype;
  v_slot text;
  v_food_type text;
  v_replaced uuid;
begin
  if v_user is null then
    raise exception 'Sign in to choose your bests.' using errcode = '42501';
  end if;
  if p_kind not in ('dish_type', 'overall') then
    raise exception 'Choose a best of its dish type or a top three place.' using errcode = '22023';
  end if;
  if p_kind = 'overall' and (p_place is null or p_place not between 1 and 3) then
    raise exception 'Choose a place from 1 to 3.' using errcode = '22023';
  end if;

  perform 1 from posts p where p.id = p_post_id and p.author_id = v_user for share;
  -- race:portfolio-picks (one change to a diner's picks at a time, so a move and a replace
  -- cannot interleave; the slot upsert below is atomic on its own)
  perform pg_advisory_xact_lock(hashtextextended('portfolio_picks:' || v_user::text, 0));

  select * into v_post from posts p where p.id = p_post_id;
  if not found
     or v_post.author_id <> v_user
     or v_post.status <> 'published'
     or v_post.deleted_at is not null
     or exists (
       select 1 from post_moderation_states pms
       where pms.post_id = v_post.id and pms.state in ('hidden', 'removed')
     ) then
    raise exception 'Only your own live dishes can be your bests.' using errcode = '42501';
  end if;
  if v_post.visibility = 'private' or (p_kind = 'dish_type' and v_post.visibility <> 'public') then
    raise exception 'Make this dish public before choosing it as a best.' using errcode = '22023';
  end if;

  if p_kind = 'dish_type' then
    select nullif(trim(d.food_type), '') into v_food_type from dishes d where d.id = v_post.dish_id;
    if v_food_type is null then
      raise exception 'This dish has no dish type yet.' using errcode = '22023';
    end if;
    v_slot := left(v_food_type, 80);
  else
    v_slot := p_place::text;
    -- Moving within the top three frees the old place first.
    delete from portfolio_picks
    where user_id = v_user and kind = 'overall' and post_id = v_post.id and slot <> v_slot;
  end if;

  select pk.post_id into v_replaced
  from portfolio_picks pk
  where pk.user_id = v_user and pk.kind = p_kind and lower(pk.slot) = lower(v_slot);

  if p_kind = 'dish_type' then
    if (
      select count(*) from food_rankings fr
      where fr.user_id = v_user and fr.food_key = lower(v_slot) and fr.post_id <> v_post.id
    ) >= 50 then
      raise exception 'You can rank up to 50 dishes of one food.' using errcode = '22023';
    end if;
    -- First place, everything else one down. The mirror trigger writes the pick.
    insert into food_rankings (user_id, food_type, post_id, position)
    select v_user, r.food_type, r.post_id,
      row_number() over (order by r.post_id = v_post.id desc, r.position)
    from (
      select v_slot as food_type, v_post.id as post_id, 0 as position
      union all
      select fr.food_type, fr.post_id, fr.position from food_rankings fr
      where fr.user_id = v_user and fr.food_key = lower(v_slot) and fr.post_id <> v_post.id
    ) r
    on conflict (post_id) do update
      set position = excluded.position, food_type = excluded.food_type, updated_at = now();
  else
    insert into portfolio_picks (user_id, kind, slot, post_id)
    values (v_user, p_kind, v_slot, v_post.id)
    on conflict (user_id, kind, slot)
    do update set post_id = excluded.post_id, updated_at = now();
  end if;

  return jsonb_build_object(
    'kind', p_kind,
    'slot', v_slot,
    'post_id', v_post.id,
    'replaced_post_id', case when v_replaced = v_post.id then null else v_replaced end
  );
end;
$$;

create or replace function app_private.remove_portfolio_pick(p_post_id uuid, p_kind text)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_removed integer;
  v_was_best boolean;
begin
  if v_user is null then
    raise exception 'Sign in to change your bests.' using errcode = '42501';
  end if;
  -- race:portfolio-picks
  perform pg_advisory_xact_lock(hashtextextended('portfolio_picks:' || v_user::text, 0));
  with gone as (
    delete from portfolio_picks
    where user_id = v_user and post_id = p_post_id and (p_kind is null or kind = p_kind)
    returning kind
  )
  select count(*), coalesce(bool_or(kind = 'dish_type'), false) into v_removed, v_was_best from gone;
  if v_was_best then
    delete from food_rankings where user_id = v_user and post_id = p_post_id;
  end if;
  return v_removed;
end;
$$;

-- 3. The alert for followers.
alter table public.activity_events add column if not exists food_type text;
alter table public.activity_events drop constraint if exists activity_events_event_type_check;
alter table public.activity_events add constraint activity_events_event_type_check
  check (event_type in ('new_like', 'new_comment', 'new_reply', 'new_follower',
    'follow_request', 'board_top_ten', 'catalog_correction_resolved', 'top_picks'));
alter table public.activity_events drop constraint if exists activity_events_target_type_check;
alter table public.activity_events add constraint activity_events_target_type_check
  check (target_type in ('post', 'comment', 'profile', 'catalog_correction', 'food_ranking'));
alter table public.activity_events drop constraint if exists activity_events_food_type_check;
alter table public.activity_events add constraint activity_events_food_type_check
  check ((event_type = 'top_picks') = (food_type is not null) and char_length(food_type) <= 80);

create unique index if not exists activity_events_top_picks_once_a_day
  on public.activity_events (
    recipient_id, actor_id, lower(food_type), ((created_at at time zone 'Asia/Singapore')::date)
  )
  where event_type = 'top_picks';

alter table public.notification_jobs drop constraint if exists notification_jobs_category_check;
alter table public.notification_jobs add constraint notification_jobs_category_check
  check (category in (
    'stall_update',
    'weekly_picks',
    'merchant_low_rating',
    'mealtime',
    'social_follow_request',
    'social_like_digest',
    'social_new_dishes_digest',
    'social_top_picks'
  ));
alter table public.notification_jobs drop constraint if exists notification_jobs_change_kind_check;
alter table public.notification_jobs add constraint notification_jobs_change_kind_check
  check (change_kind in (
    'new_dish',
    'price_change',
    'back_in_stock',
    'weekly_picks',
    'low_rating',
    'mealtime',
    'follow_request',
    'like_digest',
    'new_dishes_digest',
    'top_picks'
  ));

create or replace function app_private.url_encode(p_text text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select coalesce(string_agg(
    case when b.byte < 128 and chr(b.byte) ~ '[A-Za-z0-9._~-]' then chr(b.byte)
         else '%' || upper(lpad(to_hex(b.byte), 2, '0')) end,
    '' order by b.i), '')
  from (
    select i, get_byte(convert_to(p_text, 'UTF8'), i) as byte
    from generate_series(0, octet_length(convert_to(p_text, 'UTF8')) - 1) i
  ) b;
$$;

-- One wording, picked by the seed, so the same alert always reads the same. p_change is 'first'
-- (a new top three), 'gold' (another winner) or 'places' (silver or bronze changed).
create or replace function app_private.food_ranking_alert_text(
  p_name text,
  p_food text,
  p_stall text,
  p_dishes integer,
  p_change text,
  p_seed text,
  out title text,
  out body text
)
language sql
immutable
set search_path = pg_catalog
as $$
  with words as (
    select
      case when char_length(p_name) > 24 then rtrim(left(p_name, 23)) || '…' else p_name end as who,
      case when char_length(p_food) > 28 then rtrim(left(p_food, 27)) || '…' else p_food end as food,
      case when char_length(p_stall) > 32 then rtrim(left(p_stall, 31)) || '…' else p_stall end as stall
  ),
  choices as (
    select v.title, v.body, row_number() over (order by v.n) - 1 as i, count(*) over () as total
    from words w
    cross join lateral (values
      (1, 'first', w.who || '''s ' || w.food || ' medals are in',
        p_dishes || ' dishes tried, 3 on the podium.'),
      (2, 'first', 'New ' || w.food || ' picks',
        w.who || ' just added a top 3 for ' || w.food || '.'),
      (3, 'first', 'Do you agree with ' || w.who || '?',
        w.who || ' just gave ' || w.stall || ' gold for ' || w.food || '.'),
      (4, 'first', 'The ' || w.food || ' podium is set',
        w.who || ' tried ' || p_dishes || ' dishes and picked the best 3.'),
      (5, 'first', w.who || ' picked a top 3',
        'See which ' || w.food || ' took gold, silver and bronze.'),
      (6, 'gold', 'There''s a new gold',
        w.who || ' changed the winner in the ' || w.food || ' ranking.'),
      (7, 'gold', 'Do you agree with ' || w.who || '?',
        w.who || ' just gave ' || w.stall || ' gold for ' || w.food || '.'),
      (8, 'gold', 'A new number one for ' || w.food,
        w.who || ' just moved ' || w.stall || ' to first place.'),
      (9, 'gold', w.who || ' changed their mind',
        'Another dish now has gold in the ' || w.food || ' ranking.'),
      (10, 'places', 'The ' || w.food || ' podium moved',
        w.who || ' kept the gold and changed the places below it.'),
      (11, 'places', w.who || '''s ' || w.food || ' medals moved',
        'The gold stayed, but there was a change below it.'),
      (12, 'places', 'New ' || w.food || ' picks',
        w.who || ' just changed their top 3 for ' || w.food || '.')
    ) v(n, change, title, body)
    where v.change = p_change and v.body is not null
  )
  select c.title, c.body
  from choices c
  where c.i = mod(mod(hashtextextended(p_seed, 0), c.total) + c.total, c.total);
$$;

-- Tells approved followers about a changed top three. Returns how many were told.
create or replace function app_private.announce_food_ranking(
  p_user uuid,
  p_food_key text,
  p_old_top uuid[],
  p_new_top uuid[]
)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_day text := (now() at time zone 'Asia/Singapore')::date::text;
  v_food_type text;
  v_name text;
  v_dishes integer;
  v_text record;
  v_told integer;
begin
  if cardinality(p_new_top) < 3 or p_new_top = p_old_top or app_private.account_is_deactivated(p_user) then
    return 0;
  end if;

  select count(distinct p.dish_id) into v_dishes
  from posts p
  join dishes d on d.id = p.dish_id
  where p.author_id = p_user
    and p.status = 'published'
    and p.deleted_at is null
    and p.visibility = 'public'
    and app_private.food_key(d.food_type) = p_food_key
    and not exists (
      select 1 from post_moderation_states pms
      where pms.post_id = p.id and pms.state in ('hidden', 'removed')
    );
  if v_dishes < 5 then
    return 0;
  end if;

  select fr.food_type into v_food_type from food_rankings fr where fr.post_id = p_new_top[1];
  select coalesce(nullif(btrim(up.display_name), ''), 'Someone you follow') into v_name
  from user_profiles up where up.id = p_user;
  select t.title, t.body into v_text
  from posts p
  left join venues v on v.id = p.venue_id
  cross join lateral app_private.food_ranking_alert_text(
    v_name, p_food_key, nullif(btrim(v.name), ''), v_dishes,
    case when cardinality(p_old_top) < 3 then 'first'
         when p_old_top[1] <> p_new_top[1] then 'gold' else 'places' end,
    concat_ws(':', p_user, p_food_key, v_day)
  ) t
  where p.id = p_new_top[1];

  with told as (
    insert into activity_events (recipient_id, actor_id, event_type, target_type, target_id, food_type)
    select f.follower_id, p_user, 'top_picks', 'food_ranking', p_new_top[1], v_food_type
    from follows f
    where f.followee_id = p_user
      and f.status = 'approved'
      and not app_private.app_user_block_exists(f.follower_id, p_user)
      and not app_private.account_is_deactivated(f.follower_id)
    on conflict (recipient_id, actor_id, lower(food_type), ((created_at at time zone 'Asia/Singapore')::date))
      where event_type = 'top_picks'
      do nothing
    returning recipient_id
  ),
  pushed as (
    insert into notification_jobs (user_id, category, change_kind, dedupe_key, title, body, deep_link)
    select
      t.recipient_id,
      'social_top_picks',
      'top_picks',
      concat_ws(':', t.recipient_id, 'social_top_picks', p_user, p_food_key, v_day),
      v_text.title,
      v_text.body,
      'https://usehungry.com/user/' || p_user || '/portfolio?food=' || app_private.url_encode(v_food_type)
    from told t
    left join notification_preferences np on np.user_id = t.recipient_id
    where coalesce(np.social_activity, true)
      and exists (select 1 from user_push_tokens pt where pt.user_id = t.recipient_id)
    on conflict (dedupe_key) do nothing
  )
  select count(*) into v_told from told;
  return v_told;
end;
$$;

-- 4. Writing.
-- A block also stops the alerts about each other's rankings that are not sent yet.
create or replace function app_private.drop_ranking_alerts_for_block()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from notification_jobs j
  where j.category = 'social_top_picks'
    and j.status = 'pending'
    and (
      (j.user_id = new.blocker_id
        and starts_with(j.dedupe_key, new.blocker_id || ':social_top_picks:' || new.blocked_user_key || ':'))
      or (j.user_id::text = new.blocked_user_key
        and starts_with(j.dedupe_key, new.blocked_user_key || ':social_top_picks:' || new.blocker_id || ':'))
    );
  return null;
end;
$$;

drop trigger if exists trg_user_blocks_ranking_alerts on public.user_blocks;
create trigger trg_user_blocks_ranking_alerts
after insert on public.user_blocks
for each row execute function app_private.drop_ranking_alerts_for_block();

create or replace function app_private.save_food_ranking(p_food_type text, p_items jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_key text := app_private.food_key(p_food_type);
  v_ids uuid[];
  v_not_mine integer;
  v_not_public integer;
  v_other_food integer;
  v_old_top uuid[];
begin
  if v_user is null then
    raise exception 'Sign in to rank your dishes.' using errcode = '42501';
  end if;
  if v_key is null then
    raise exception 'Choose a food to rank.' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'This ranking could not be read. Try again.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'You can rank up to 50 dishes of one food.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e ->> 'post_id', '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       or coalesce(e ->> 'advice', 'must_try') not in ('must_try', 'worth_a_trip', 'if_nearby')
       or coalesce(jsonb_typeof(e -> 'tip'), 'null') not in ('string', 'null')
  ) then
    raise exception 'This ranking could not be read. Try again.' using errcode = '22023';
  end if;
  select coalesce(array_agg((e.item ->> 'post_id')::uuid order by e.n), '{}') into v_ids
  from jsonb_array_elements(p_items) with ordinality e(item, n);
  if (select count(distinct i.id) from unnest(v_ids) i(id)) <> cardinality(v_ids) then
    raise exception 'A dish can be in a ranking only once.' using errcode = '22023';
  end if;

  -- Holds the posts, so none of them goes private or is deleted until this ranking is written.
  perform 1 from posts p where p.id = any (v_ids) and p.author_id = v_user order by p.id for share;
  -- race:portfolio-picks (one change to a diner's rankings and picks at a time)
  perform pg_advisory_xact_lock(hashtextextended('portfolio_picks:' || v_user::text, 0));

  select
    count(*) filter (where p.id is null or p.author_id <> v_user or p.status <> 'published'
      or p.deleted_at is not null or pms.post_id is not null),
    count(*) filter (where p.visibility <> 'public'),
    count(*) filter (where app_private.food_key(d.food_type) is distinct from v_key)
  into v_not_mine, v_not_public, v_other_food
  from unnest(v_ids) i(id)
  left join posts p on p.id = i.id
  left join dishes d on d.id = p.dish_id
  left join post_moderation_states pms on pms.post_id = p.id and pms.state in ('hidden', 'removed');
  if v_not_mine > 0 then
    raise exception 'Only your own live dishes can be ranked.' using errcode = '42501';
  end if;
  if v_not_public > 0 then
    raise exception 'Make this dish public before ranking it.' using errcode = '22023';
  end if;
  if v_other_food > 0 then
    raise exception 'Only % dishes can go in this ranking.', v_key using errcode = '22023';
  end if;

  select coalesce(array_agg(t.post_id order by t.position), '{}') into v_old_top
  from (
    select fr.post_id, fr.position from food_rankings fr
    where fr.user_id = v_user and fr.food_key = v_key
    order by fr.position limit 3
  ) t;

  with gone as (
    delete from food_rankings
    where user_id = v_user and food_key = v_key and post_id <> all (v_ids)
  )
  insert into food_rankings (user_id, food_type, post_id, position, advice, tip)
  select v_user, left(btrim(d.food_type), 80), p.id, e.n, e.item ->> 'advice',
    app_private.food_ranking_text(e.item ->> 'tip', 80, 'Tips')
  from jsonb_array_elements(p_items) with ordinality e(item, n)
  join posts p on p.id = (e.item ->> 'post_id')::uuid
  join dishes d on d.id = p.dish_id
  on conflict (post_id) do update
    set food_type = excluded.food_type, position = excluded.position, advice = excluded.advice,
        tip = excluded.tip, updated_at = now();

  return jsonb_build_object(
    'announced', app_private.announce_food_ranking(v_user, v_key, v_old_top, v_ids[1:3]) > 0
  );
end;
$$;

create or replace function app_private.set_food_ranking_like(
  p_owner_id uuid,
  p_food_type text,
  p_liked boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_viewer uuid := auth.uid();
  v_key text := app_private.food_key(p_food_type);
  v_visible boolean;
begin
  if v_viewer is null then
    raise exception 'Sign in to like a ranking.' using errcode = '42501';
  end if;
  if p_owner_id is null or v_key is null or p_liked is null then
    raise exception 'Choose a ranking to like.' using errcode = '22023';
  end if;
  if p_owner_id = v_viewer then
    raise exception 'You can''t like your own ranking.' using errcode = '22023';
  end if;
  v_visible := app_private.can_read_author_content(p_owner_id) and exists (
    select 1 from food_rankings fr
    where fr.user_id = p_owner_id and fr.food_key = v_key
      and not exists (
        select 1 from hidden_posts hp where hp.viewer_id = v_viewer and hp.post_id = fr.post_id
      )
      and app_private.can_read_post(fr.post_id)
  );
  if p_liked then
    if not v_visible then
      raise exception 'This ranking isn''t available.' using errcode = '42501';
    end if;
    insert into food_ranking_likes (owner_id, food_key, viewer_id)
    values (p_owner_id, v_key, v_viewer)
    on conflict do nothing;
  else
    delete from food_ranking_likes
    where owner_id = p_owner_id and food_key = v_key and viewer_id = v_viewer;
  end if;
  return jsonb_build_object(
    'liked', p_liked,
    'like_count', case when v_visible then (
      select count(*) from food_ranking_likes l where l.owner_id = p_owner_id and l.food_key = v_key
    ) else 0 end
  );
end;
$$;

-- Adds a style, or renames and relabels one. Values follow their label: a label that moved takes
-- its values along, a removed one loses them, a new one starts unscored (0).
create or replace function app_private.save_food_ranking_style(
  p_id uuid,
  p_name text,
  p_method text,
  p_labels text[]
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_name text := app_private.food_ranking_text(p_name, 30, 'Style names');
  v_labels text[];
  v_old food_ranking_styles%rowtype;
  v_from integer[];
  v_style food_ranking_styles%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in to make a style.' using errcode = '42501';
  end if;
  if v_name is null then
    raise exception 'Give your style a name.' using errcode = '22023';
  end if;
  if p_method is null or p_method not in ('order', 'score', 'groups') then
    raise exception 'Choose how this style works.' using errcode = '22023';
  end if;
  if cardinality(coalesce(p_labels, '{}')) > 5 then
    raise exception 'A style can have up to 5 labels.' using errcode = '22023';
  end if;
  select coalesce(array_agg(app_private.food_ranking_text(l.label, 20, 'Labels') order by l.n), '{}')
  into v_labels
  from unnest(p_labels) with ordinality l(label, n);
  if (p_method = 'order') <> (cardinality(v_labels) = 0) then
    raise exception 'Scores and groups need 1 to 5 labels.' using errcode = '22023';
  end if;
  if array_position(v_labels, null) is not null
     or (select count(distinct lower(l)) from unnest(v_labels) l) <> cardinality(v_labels) then
    raise exception 'Give each label its own name.' using errcode = '22023';
  end if;

  -- race:portfolio-picks
  perform pg_advisory_xact_lock(hashtextextended('portfolio_picks:' || v_user::text, 0));

  if exists (
    select 1 from food_ranking_styles s
    where s.user_id = v_user and lower(s.name) = lower(v_name) and s.id is distinct from p_id
  ) then
    raise exception 'You already have a style with this name.' using errcode = '22023';
  end if;

  if p_id is null then
    if (select count(*) from food_ranking_styles s where s.user_id = v_user) >= 5 then
      raise exception 'You can have up to 5 styles.' using errcode = '22023';
    end if;
    insert into food_ranking_styles (user_id, name, method, labels)
    values (v_user, v_name, p_method, v_labels)
    returning * into v_style;
  else
    select * into v_old from food_ranking_styles s where s.id = p_id and s.user_id = v_user;
    if not found then
      raise exception 'Only your own styles can be changed.' using errcode = '42501';
    end if;
    if v_old.method <> p_method then
      raise exception 'A style keeps the way it works. Make a new style instead.' using errcode = '22023';
    end if;

    if v_old.labels <> v_labels then
      -- For each new label, the old label its values come from: the same name, else the one it
      -- renames in the same place, else none (0).
      select array_agg(coalesce(
        (select o.n from unnest(v_old.labels) with ordinality o(label, n) where lower(o.label) = lower(l.label)),
        case when l.n <= cardinality(v_old.labels) and not exists (
          select 1 from unnest(v_labels) k where lower(k) = lower(v_old.labels[l.n])
        ) then l.n end,
        0
      ) order by l.n) into v_from
      from unnest(v_labels) with ordinality l(label, n);

      delete from food_ranking_style_values v
      where v.style_id = p_id
        and case when p_method = 'groups' then array_position(v_from, v.group_index + 1) is null
                 else not exists (select 1 from unnest(v_from) f where f > 0 and v.scores[f] > 0) end;
      update food_ranking_style_values v
      set group_index = case when p_method = 'groups' then array_position(v_from, v.group_index + 1) - 1 end,
          scores = case when p_method = 'score' then (
            select array_agg(coalesce(v.scores[nullif(f.o, 0)], 0) order by f.n)
            from unnest(v_from) with ordinality f(o, n)
          ) end
      where v.style_id = p_id;
    end if;

    update food_ranking_styles
    set name = v_name, labels = v_labels, updated_at = now()
    where id = p_id
    returning * into v_style;
  end if;

  return jsonb_build_object(
    'id', v_style.id, 'name', v_style.name, 'method', v_style.method, 'labels', to_jsonb(v_style.labels)
  );
end;
$$;

create or replace function app_private.delete_food_ranking_style(p_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to change your styles.' using errcode = '42501';
  end if;
  -- race:portfolio-picks
  perform pg_advisory_xact_lock(hashtextextended('portfolio_picks:' || v_user::text, 0));
  delete from food_ranking_styles where id = p_id and user_id = v_user;
  return found;
end;
$$;

-- Replaces one food's values in one style. Every post must already be in that ranking.
create or replace function app_private.save_food_ranking_style_values(
  p_style_id uuid,
  p_food_type text,
  p_values jsonb,
  p_labels text[]
)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_key text := app_private.food_key(p_food_type);
  v_style food_ranking_styles%rowtype;
  v_labels integer;
  v_count integer;
begin
  if v_user is null then
    raise exception 'Sign in to change your styles.' using errcode = '42501';
  end if;
  if v_key is null or p_values is null or jsonb_typeof(p_values) <> 'array' then
    raise exception 'These values could not be read. Try again.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_values);
  if v_count > 50 then
    raise exception 'You can rank up to 50 dishes of one food.' using errcode = '22023';
  end if;

  -- race:portfolio-picks
  perform pg_advisory_xact_lock(hashtextextended('portfolio_picks:' || v_user::text, 0));
  select * into v_style from food_ranking_styles s where s.id = p_style_id and s.user_id = v_user;
  if not found then
    raise exception 'Only your own styles can be changed.' using errcode = '42501';
  end if;
  -- The values are kept by place, so they only fit the labels they were given for.
  if p_labels is not null and p_labels <> v_style.labels then
    raise exception 'This style was changed on another device. Open it again.' using errcode = '22023';
  end if;
  v_labels := cardinality(v_style.labels);

  if exists (
    select 1 from jsonb_array_elements(p_values) e
    where coalesce(e ->> 'post_id', '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       or case v_style.method
            when 'order' then coalesce(e ->> 'position', '') !~ '^([1-9]|[1-4][0-9]|50)$'
            when 'groups' then case when coalesce(e ->> 'group', '') ~ '^[0-4]$'
              then (e ->> 'group')::integer >= v_labels else true end
            else case when jsonb_typeof(e -> 'scores') = 'array'
              then jsonb_array_length(e -> 'scores') <> v_labels
                or (select bool_or(coalesce(s.score, '') !~ '^[0-5]$') or bool_and(s.score = '0')
                    from jsonb_array_elements_text(e -> 'scores') s(score))
              else true end
          end
  ) or (
    select count(distinct lower(e ->> 'post_id')) from jsonb_array_elements(p_values) e
  ) <> v_count or (
    v_style.method = 'order'
    and (select count(distinct e ->> 'position') from jsonb_array_elements(p_values) e) <> v_count
  ) then
    raise exception 'These values could not be read. Try again.' using errcode = '22023';
  end if;
  if (
    select count(*) from jsonb_array_elements(p_values) e
    join food_rankings fr on fr.post_id = (e ->> 'post_id')::uuid
    where fr.user_id = v_user and fr.food_key = v_key
  ) <> v_count then
    raise exception 'Add this dish to your ranking first.' using errcode = '22023';
  end if;

  delete from food_ranking_style_values v
  using food_rankings fr
  where v.style_id = p_style_id
    and fr.post_id = v.post_id and fr.user_id = v_user and fr.food_key = v_key;
  insert into food_ranking_style_values (style_id, post_id, position, scores, group_index)
  select p_style_id, (e ->> 'post_id')::uuid,
    case when v_style.method = 'order' then (e ->> 'position')::smallint end,
    case when v_style.method = 'score' then array(
      select s.score::smallint from jsonb_array_elements_text(e -> 'scores') with ordinality s(score, n)
      order by s.n
    ) end,
    case when v_style.method = 'groups' then (e ->> 'group')::smallint end
  from jsonb_array_elements(p_values) e;
  return v_count;
end;
$$;

create or replace function app_private.set_food_ranking_default_view(p_view text)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_style uuid;
begin
  if v_user is null then
    raise exception 'Sign in to change your page.' using errcode = '42501';
  end if;
  -- race:portfolio-picks (the style chosen here cannot be deleted halfway)
  perform pg_advisory_xact_lock(hashtextextended('portfolio_picks:' || v_user::text, 0));
  if p_view is null or p_view not in ('ranking', 'recommended', 'location') then
    select s.id into v_style from food_ranking_styles s
    where s.user_id = v_user and s.id::text = lower(p_view);
    if v_style is null then
      raise exception 'Choose one of your own views.' using errcode = '22023';
    end if;
  end if;
  insert into food_ranking_settings (user_id, default_view, style_id)
  values (v_user, case when v_style is null then p_view else 'ranking' end, v_style)
  on conflict (user_id) do update
    set default_view = excluded.default_view, style_id = excluded.style_id, updated_at = now();
  return p_view;
end;
$$;

-- 5. Reading. Each food with its first three dishes, the styles and the default view.
create or replace function app_private.get_food_portfolio_rankings(p_user_id uuid)
returns jsonb
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with visible as materialized (
    select app_private.can_read_author_content(p_user_id) as yes
  ),
  placed as (
    select fr.food_key, fr.food_type, fr.post_id,
      row_number() over (partition by fr.food_key order by fr.position) as place
    from public.food_rankings fr
    where fr.user_id = p_user_id and (select yes from visible)
  ),
  readable as materialized (
    select p.* from placed p
    where not exists (
      select 1 from public.hidden_posts hp where hp.viewer_id = auth.uid() and hp.post_id = p.post_id
    )
  ),
  top as (
    select r.food_key, jsonb_agg(to_jsonb(c) || jsonb_build_object('place', r.place) order by r.place) as cards
    from readable r
    join app_private.portfolio_post_cards(array(select post_id from readable where place <= 3)) c
      on c.id = r.post_id
    group by r.food_key
  ),
  foods as (
    select r.food_key, (array_agg(r.food_type order by r.place))[1] as food_type, count(*) as dishes
    from readable r
    group by r.food_key
  )
  select jsonb_build_object(
    'foods', coalesce((
      select jsonb_agg(jsonb_build_object(
        'food_type', f.food_type,
        'dish_count', f.dishes,
        'top', coalesce(t.cards, '[]'::jsonb),
        'like_count', (
          select count(*) from public.food_ranking_likes l
          where l.owner_id = p_user_id and l.food_key = f.food_key
        ),
        'viewer_has_liked', exists (
          select 1 from public.food_ranking_likes l
          where l.owner_id = p_user_id and l.food_key = f.food_key and l.viewer_id = auth.uid()
        )
      ) order by f.dishes desc, f.food_key)
      from foods f
      left join top t on t.food_key = f.food_key
    ), '[]'::jsonb),
    'styles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'method', s.method, 'labels', to_jsonb(s.labels)
      ) order by s.created_at, s.id)
      from public.food_ranking_styles s
      where s.user_id = p_user_id and (select yes from visible)
    ), '[]'::jsonb),
    'default_view', coalesce((
      select coalesce(st.style_id::text, st.default_view)
      from public.food_ranking_settings st
      where st.user_id = p_user_id and (select yes from visible)
    ), 'ranking')
  );
$$;

-- One food's whole ranking, with where each dish is and its value in every style.
create or replace function app_private.get_food_ranking(p_user_id uuid, p_food_type text)
returns jsonb
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with placed as materialized (
    select fr.post_id, fr.advice, fr.tip, row_number() over (order by fr.position) as place
    from public.food_rankings fr
    where fr.user_id = p_user_id
      and fr.food_key = app_private.food_key(p_food_type)
      and app_private.can_read_author_content(p_user_id)
  ),
  style_values as (
    select sv.post_id, s.created_at, s.id as style_id, sv.scores, sv.group_index,
      case when sv.position is not null
        then row_number() over (partition by sv.style_id order by sv.position) end as position
    from placed p
    join public.food_ranking_style_values sv on sv.post_id = p.post_id
    join public.food_ranking_styles s on s.id = sv.style_id
  ),
  dishes as materialized (
    select c.dish_food_type, p.place,
      to_jsonb(c) || jsonb_build_object(
        'place', p.place,
        'advice', p.advice,
        'tip', p.tip,
        'area', coalesce(nullif(btrim(v.planning_area), ''), nullif(btrim(b.planning_area), '')),
        'latitude', case when v.location is null then b.latitude else v.latitude end,
        'longitude', case when v.location is null then b.longitude else v.longitude end,
        'style_values', coalesce((
          select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'style_id', sv.style_id, 'position', sv.position,
            'scores', to_jsonb(sv.scores), 'group', sv.group_index
          )) order by sv.created_at, sv.style_id)
          from style_values sv where sv.post_id = p.post_id
        ), '[]'::jsonb)
      ) as dish
    from placed p
    join app_private.portfolio_post_cards(array(select post_id from placed)) c on c.id = p.post_id
    left join public.venues v on v.id = c.venue_id
    left join public.buildings b on b.id = c.building_id
  )
  select jsonb_build_object(
    'food_type', coalesce((select btrim(d.dish_food_type) from dishes d order by d.place limit 1), btrim(p_food_type)),
    'dishes', coalesce((select jsonb_agg(d.dish order by d.place) from dishes d), '[]'::jsonb),
    'like_count', case when exists (select 1 from dishes) then (
      select count(*) from public.food_ranking_likes l
      where l.owner_id = p_user_id and l.food_key = app_private.food_key(p_food_type)
    ) else 0 end,
    'viewer_has_liked', exists (select 1 from dishes) and exists (
      select 1 from public.food_ranking_likes l
      where l.owner_id = p_user_id and l.food_key = app_private.food_key(p_food_type)
        and l.viewer_id = auth.uid()
    )
  );
$$;

revoke all on function app_private.food_key(text) from public, anon, authenticated;
revoke all on function app_private.food_ranking_text(text, integer, text) from public, anon, authenticated;
revoke all on function app_private.url_encode(text) from public, anon, authenticated;
revoke all on function app_private.food_ranking_alert_text(text, text, text, integer, text, text) from public, anon, authenticated;
revoke all on function app_private.announce_food_ranking(uuid, text, uuid[], uuid[]) from public, anon, authenticated;
revoke all on function app_private.mirror_food_ranking_best() from public, anon, authenticated;
revoke all on function app_private.food_rankings_follow_dish() from public, anon, authenticated;
revoke all on function app_private.drop_ranking_alerts_for_block() from public, anon, authenticated;
revoke all on function app_private.save_food_ranking(text, jsonb) from public, anon, authenticated;
revoke all on function app_private.set_food_ranking_like(uuid, text, boolean) from public, anon, authenticated;
revoke all on function app_private.save_food_ranking_style(uuid, text, text, text[]) from public, anon, authenticated;
revoke all on function app_private.delete_food_ranking_style(uuid) from public, anon, authenticated;
revoke all on function app_private.save_food_ranking_style_values(uuid, text, jsonb, text[]) from public, anon, authenticated;
revoke all on function app_private.set_food_ranking_default_view(text) from public, anon, authenticated;
revoke all on function app_private.get_food_portfolio_rankings(uuid) from public, anon, authenticated;
revoke all on function app_private.get_food_ranking(uuid, text) from public, anon, authenticated;
grant execute on function app_private.save_food_ranking(text, jsonb) to authenticated, service_role;
grant execute on function app_private.set_food_ranking_like(uuid, text, boolean) to authenticated, service_role;
grant execute on function app_private.save_food_ranking_style(uuid, text, text, text[]) to authenticated, service_role;
grant execute on function app_private.delete_food_ranking_style(uuid) to authenticated, service_role;
grant execute on function app_private.save_food_ranking_style_values(uuid, text, jsonb, text[]) to authenticated, service_role;
grant execute on function app_private.set_food_ranking_default_view(text) to authenticated, service_role;
-- Guests read public profiles, as they do with get_portfolio_picks.
grant execute on function app_private.get_food_portfolio_rankings(uuid) to anon, authenticated, service_role;
grant execute on function app_private.get_food_ranking(uuid, text) to anon, authenticated, service_role;

create or replace function public.save_food_ranking(p_food_type text, p_items jsonb)
returns jsonb
language sql
volatile
security invoker
set search_path = public, pg_temp
as $$
  select app_private.save_food_ranking(p_food_type, p_items);
$$;

create or replace function public.set_food_ranking_like(p_owner_id uuid, p_food_type text, p_liked boolean)
returns jsonb
language sql
volatile
security invoker
set search_path = public, pg_temp
as $$
  select app_private.set_food_ranking_like(p_owner_id, p_food_type, p_liked);
$$;

create or replace function public.save_food_ranking_style(
  p_name text,
  p_method text,
  p_labels text[] default '{}',
  p_id uuid default null
)
returns jsonb
language sql
volatile
security invoker
set search_path = public, pg_temp
as $$
  select app_private.save_food_ranking_style(p_id, p_name, p_method, p_labels);
$$;

create or replace function public.delete_food_ranking_style(p_id uuid)
returns boolean
language sql
volatile
security invoker
set search_path = public, pg_temp
as $$
  select app_private.delete_food_ranking_style(p_id);
$$;

create or replace function public.save_food_ranking_style_values(
  p_style_id uuid,
  p_food_type text,
  p_values jsonb,
  p_labels text[] default null
)
returns integer
language sql
volatile
security invoker
set search_path = public, pg_temp
as $$
  select app_private.save_food_ranking_style_values(p_style_id, p_food_type, p_values, p_labels);
$$;

create or replace function public.set_food_ranking_default_view(p_view text)
returns text
language sql
volatile
security invoker
set search_path = public, pg_temp
as $$
  select app_private.set_food_ranking_default_view(p_view);
$$;

create or replace function public.get_food_portfolio_rankings(p_user_id uuid)
returns jsonb
language sql
volatile
security invoker
set search_path = public, pg_temp
as $$
  select app_private.get_food_portfolio_rankings(p_user_id);
$$;

create or replace function public.get_food_ranking(p_user_id uuid, p_food_type text)
returns jsonb
language sql
volatile
security invoker
set search_path = public, pg_temp
as $$
  select app_private.get_food_ranking(p_user_id, p_food_type);
$$;

revoke all on function public.save_food_ranking(text, jsonb) from public, anon;
revoke all on function public.set_food_ranking_like(uuid, text, boolean) from public, anon;
revoke all on function public.save_food_ranking_style(text, text, text[], uuid) from public, anon;
revoke all on function public.delete_food_ranking_style(uuid) from public, anon;
revoke all on function public.save_food_ranking_style_values(uuid, text, jsonb, text[]) from public, anon;
revoke all on function public.set_food_ranking_default_view(text) from public, anon;
revoke all on function public.get_food_portfolio_rankings(uuid) from public;
revoke all on function public.get_food_ranking(uuid, text) from public;
grant execute on function public.save_food_ranking(text, jsonb) to authenticated, service_role;
grant execute on function public.set_food_ranking_like(uuid, text, boolean) to authenticated, service_role;
grant execute on function public.save_food_ranking_style(text, text, text[], uuid) to authenticated, service_role;
grant execute on function public.delete_food_ranking_style(uuid) to authenticated, service_role;
grant execute on function public.save_food_ranking_style_values(uuid, text, jsonb, text[]) to authenticated, service_role;
grant execute on function public.set_food_ranking_default_view(text) to authenticated, service_role;
grant execute on function public.get_food_portfolio_rankings(uuid) to anon, authenticated, service_role;
grant execute on function public.get_food_ranking(uuid, text) to anon, authenticated, service_role;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note) values
  ('rpc/save_food_ranking', null, 30, 'save a ranking of one food'),
  ('rpc/set_food_ranking_like', null, 60, 'like a ranking or take it back'),
  ('rpc/save_food_ranking_style', null, 30, 'add or change a ranking style'),
  ('rpc/delete_food_ranking_style', null, 30, 'delete a ranking style'),
  ('rpc/save_food_ranking_style_values', null, 30, 'save a food''s values in a style'),
  ('rpc/set_food_ranking_default_view', null, 30, 'choose the view visitors see first'),
  ('rpc/get_food_portfolio_rankings', 60, 120, 'every food a person ranked'),
  ('rpc/get_food_ranking', 60, 120, 'one food''s ranking')
on conflict (route) do nothing;

-- 6. The PDPA export: the live definition (20261218090000 as patched by 20261218193000) plus the ranking tables.
create or replace function app_private.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_data jsonb;
begin
  if v_user is null then
    raise exception 'export_my_data requires a signed-in user' using errcode = '42501';
  end if;

  v_data := jsonb_build_object(
    'profile',
      (select to_jsonb(t) from public.user_profiles t where t.id = v_user),
    'privacySettings',
      (select to_jsonb(t) from public.privacy_settings t where t.user_id = v_user),
    'appSettings',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_settings t where t.user_id = v_user), '[]'::jsonb),
    'notificationPreferences',
      (select to_jsonb(t) from public.notification_preferences t where t.user_id = v_user),
    'tasteVector',
      (select to_jsonb(t) from public.user_taste_vectors t where t.user_id = v_user),
    'quizResponses',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.quiz_responses t where t.user_id = v_user), '[]'::jsonb),
    'tasteEvents',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.taste_interaction_events t where t.user_id = v_user), '[]'::jsonb),
    'favouriteDishes',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_favourite_dishes t where t.user_id = v_user), '[]'::jsonb),
    'foodHistory',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_dish_affinities t where t.user_id = v_user), '[]'::jsonb),
    'stallHistory',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_stall_affinities t where t.user_id = v_user), '[]'::jsonb),
    'reviews',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.reviews t where t.user_id = v_user), '[]'::jsonb),
    'posts',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.posts t where t.author_id = v_user), '[]'::jsonb),
    'postComments',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_comments t where t.user_id = v_user), '[]'::jsonb),
    'postLikes',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_likes t where t.user_id = v_user), '[]'::jsonb),
    'savedPosts',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_saves t where t.user_id = v_user), '[]'::jsonb),
    'postShares',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_shares t where t.user_id = v_user), '[]'::jsonb),
    'hiddenPosts',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.hidden_posts t where t.viewer_id = v_user), '[]'::jsonb),
    'bites',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.bites t where t.author_id = v_user), '[]'::jsonb),
    'biteReactions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.bite_reactions t where t.user_id = v_user), '[]'::jsonb),
    'follows',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.follows t where t.follower_id = v_user or t.followee_id = v_user), '[]'::jsonb),
    'followedStalls',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.stall_follows t where t.user_id = v_user), '[]'::jsonb),
    'activityDays',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_activity_days t where t.user_id = v_user), '[]'::jsonb),
    'blocks',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_blocks t where t.blocker_id = v_user), '[]'::jsonb),
    'contentReports',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.content_reports t where t.reporter_id = v_user), '[]'::jsonb),
    'postReports',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_reports t where t.reporter_id = v_user), '[]'::jsonb),
    'checklists',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.checklists t where t.user_id = v_user), '[]'::jsonb),
    'checklistItems',
      coalesce((
        select jsonb_agg(to_jsonb(i))
        from public.checklist_items i
        join public.checklists c on c.id = i.checklist_id
        where c.user_id = v_user
      ), '[]'::jsonb),
    'portfolios',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.portfolios t where t.owner_id = v_user), '[]'::jsonb),
    'passportStamps',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.passport_stamps t where t.user_id = v_user), '[]'::jsonb),
    'foodCred',
      (select to_jsonb(t) from public.user_food_cred t where t.user_id = v_user),
    'foodCredEvents',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.food_cred_events t where t.user_id = v_user), '[]'::jsonb),
    'stallSubmissions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_stall_submissions t where t.user_id = v_user), '[]'::jsonb),
    'menuPhotoSubmissions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.menu_photo_submissions t where t.submitted_by = v_user), '[]'::jsonb),
    'activity',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.activity_events t where t.recipient_id = v_user), '[]'::jsonb),
    'merchantAccounts',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.merchant_accounts t where t.user_id = v_user), '[]'::jsonb),
    'accountDeletionRequests',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.account_deletion_requests t where t.user_id = v_user), '[]'::jsonb),
    'reviewHelpfulVotes',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.review_helpful_votes t where t.user_id = v_user), '[]'::jsonb),
    'portfolioItems',
      coalesce((
        select jsonb_agg(to_jsonb(i))
        from public.portfolio_items i
        join public.portfolios p on p.id = i.portfolio_id
        where p.owner_id = v_user
      ), '[]'::jsonb),
    'portfolioCollaborations',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.portfolio_collaborators t where t.user_id = v_user), '[]'::jsonb),
    'portfolioFollows',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.portfolio_follows t where t.user_id = v_user), '[]'::jsonb),
    'recommendationImpressions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.recommendation_impressions t where t.user_id = v_user), '[]'::jsonb),
    'passportProgressEvents',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.passport_progress_events t where t.user_id = v_user), '[]'::jsonb),
    'stallInteractions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_stall_interactions t where t.user_id = v_user), '[]'::jsonb),
    'missionProgress',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_mission_progress t where t.user_id = v_user), '[]'::jsonb),
    'moodSearchQueries',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.mood_search_queries t where t.user_id = v_user), '[]'::jsonb),
    'merchantMemberships',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.merchant_members t where t.user_id = v_user), '[]'::jsonb),
    'merchantClaimInterests',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.merchant_claim_interests t where t.claimed_by = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'profileFavouriteDishes',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.position) from public.profile_favourite_dishes t where t.user_id = v_user), '[]'::jsonb),
    'tasteRatings',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.dish_taste_ratings t where t.user_id = v_user), '[]'::jsonb),
    'catalogCorrections',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.catalog_corrections t where t.reporter_id = v_user), '[]'::jsonb),
    'notificationJobs',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.notification_jobs t where t.user_id = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'portfolioPoints',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at) from public.leaderboard_events t where t.user_id = v_user), '[]'::jsonb),
    'achievementUnlocks',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.unlocked_at) from public.achievement_unlocks t where t.user_id = v_user), '[]'::jsonb),
    'leaderboardWeekResults',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.week_start) from public.leaderboard_week_results t where t.user_id = v_user), '[]'::jsonb),
    'portfolioPicks',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.kind, t.slot) from public.portfolio_picks t where t.user_id = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'leagueMemberships',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.week_start) from public.league_memberships t where t.user_id = v_user), '[]'::jsonb),
    'leagueTier',
      (select to_jsonb(t) from public.league_user_tiers t where t.user_id = v_user),
    'leagueWeekResults',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.week_start) from public.league_week_results t where t.user_id = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'notificationReceipts',
      coalesce((select jsonb_agg(to_jsonb(t) - array['token', 'ticket_id', 'token_updated_at'])
        from public.notification_receipts t where t.user_id = v_user), '[]'::jsonb),
    'feedback',
      coalesce((select jsonb_agg(jsonb_build_object('category', t.category, 'message', t.message,
        'created_at', t.created_at, 'delivered_at', t.delivered_at))
        from public.user_feedback t where t.user_id = v_user), '[]'::jsonb),
    'inviteCredits',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.invite_credits t
        where t.inviter_id = v_user or t.invitee_id = v_user), '[]'::jsonb),
    'verifiedVisits',
      coalesce((select jsonb_agg(to_jsonb(t))
        from app_private.verified_passport_visits t where t.user_id = v_user), '[]'::jsonb),
    'passportMoments',
      coalesce((select jsonb_agg(to_jsonb(t))
        from app_private.passport_moments t where t.user_id = v_user), '[]'::jsonb),
    'leaderboardOptedOut',
      exists (select 1 from app_private.leaderboard_opt_outs t where t.user_id = v_user),
    'dishIntentVersions',
      coalesce((select jsonb_agg(to_jsonb(t))
        from app_private.dish_intent_versions t where t.user_id = v_user), '[]'::jsonb),
    'mascotDishTries',
      coalesce((select jsonb_agg(to_jsonb(t))
        from public.user_mascot_dish_tries t where t.user_id = v_user), '[]'::jsonb),
    'mascotCostumes',
      coalesce((select jsonb_agg(to_jsonb(t))
        from public.user_mascot_costumes t where t.user_id = v_user), '[]'::jsonb),
    'tasteEvalSessions',
      coalesce((select jsonb_agg(to_jsonb(t))
        from public.taste_eval_sessions t where t.user_id = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'tasteClusters',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.cluster_index)
        from public.user_taste_clusters t where t.user_id = v_user), '[]'::jsonb),
    'recommendationEvents',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at)
        from public.recommendation_events t where t.user_id = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'foodRankings',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.food_key, t.position)
        from public.food_rankings t where t.user_id = v_user), '[]'::jsonb),
    'foodRankingStyles',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at)
        from public.food_ranking_styles t where t.user_id = v_user), '[]'::jsonb),
    'foodRankingStyleValues',
      coalesce((select jsonb_agg(to_jsonb(t))
        from public.food_ranking_style_values t
        join public.food_ranking_styles s on s.id = t.style_id
        where s.user_id = v_user), '[]'::jsonb),
    'foodRankingSettings',
      (select to_jsonb(t) from public.food_ranking_settings t where t.user_id = v_user),
    'foodRankingLikes',
      coalesce((select jsonb_agg(to_jsonb(t))
        from public.food_ranking_likes t where t.viewer_id = v_user), '[]'::jsonb)
  );

  return jsonb_build_object(
    'exportVersion', 2,
    'generatedAt', now(),
    'categories', (select jsonb_agg(k order by k) from jsonb_object_keys(v_data) as k),
    'notIncluded', jsonb_build_array(
      'Push notification tokens (device identifiers that are only used to deliver alerts).',
      'Security, moderation and legal records. Email support to request these.',
      'Rate-limit counters and abuse-protection logs (security records, not personal content).',
      'Lists you reported (list reports are moderation records).'
    ),
    'data', v_data
  );
end;
$$;

notify pgrst, 'reload schema';

-- Recorded in the same transaction.
insert into supabase_migrations.schema_migrations (version, name) values ('20261228090000', 'food_rankings') on conflict do nothing;
