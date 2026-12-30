-- Undo 20261228090000_food_rankings: drops the rankings, styles, likes and their RPCs, puts
-- set_portfolio_pick, remove_portfolio_pick and the drop triggers back to 20261111090000 and
-- the data export back to what live had, and deletes the top picks alerts.
-- expect-row-loss: public.food_rankings, public.food_ranking_styles, public.food_ranking_style_values, public.food_ranking_settings, public.food_ranking_likes, public.activity_events, public.notification_jobs, public.notification_receipts, app_private.request_rate_rules
-- down-loses-data: rankings below first place, tips, styles and likes. The best of each food stays in portfolio_picks.

delete from app_private.request_rate_rules where route in (
  'rpc/save_food_ranking',
  'rpc/set_food_ranking_like',
  'rpc/save_food_ranking_style',
  'rpc/delete_food_ranking_style',
  'rpc/save_food_ranking_style_values',
  'rpc/set_food_ranking_default_view',
  'rpc/get_food_portfolio_rankings',
  'rpc/get_food_ranking'
);

drop function if exists public.save_food_ranking(text, jsonb);
drop function if exists public.set_food_ranking_like(uuid, text, boolean);
drop function if exists public.save_food_ranking_style(text, text, text[], uuid);
drop function if exists public.delete_food_ranking_style(uuid);
drop function if exists public.save_food_ranking_style_values(uuid, text, jsonb, text[]);
drop function if exists public.set_food_ranking_default_view(text);
drop function if exists public.get_food_portfolio_rankings(uuid);
drop function if exists public.get_food_ranking(uuid, text);

-- Before the tables go, so nothing reads them.
create or replace function app_private.drop_portfolio_picks_for_post()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.deleted_at is not null or new.status <> 'published' or new.visibility = 'private' then
    delete from portfolio_picks where post_id = new.id;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_posts_drop_portfolio_picks on public.posts;
create trigger trg_posts_drop_portfolio_picks
after update of status, deleted_at, visibility on public.posts
for each row execute function app_private.drop_portfolio_picks_for_post();

create or replace function app_private.drop_portfolio_picks_for_moderation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.state in ('hidden', 'removed') then
    delete from portfolio_picks where post_id = new.post_id;
  end if;
  return null;
end;
$$;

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
  if v_post.visibility = 'private' then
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
  where pk.user_id = v_user and pk.kind = p_kind and pk.slot = v_slot;

  insert into portfolio_picks (user_id, kind, slot, post_id)
  values (v_user, p_kind, v_slot, v_post.id)
  on conflict (user_id, kind, slot)
  do update set post_id = excluded.post_id, updated_at = now();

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
begin
  if v_user is null then
    raise exception 'Sign in to change your bests.' using errcode = '42501';
  end if;
  delete from portfolio_picks
  where user_id = v_user and post_id = p_post_id and (p_kind is null or kind = p_kind);
  get diagnostics v_removed = row_count;
  return v_removed;
end;
$$;

-- LIVE VERSION: the earlier data export comes back from old-defs.sql, which 2-save-old.sql wrote.
drop trigger if exists trg_dishes_food_rankings on public.dishes;
drop trigger if exists trg_user_blocks_ranking_alerts on public.user_blocks;
drop table if exists public.food_ranking_likes;
drop table if exists public.food_ranking_settings;
drop table if exists public.food_ranking_style_values;
drop table if exists public.food_ranking_styles;
drop table if exists public.food_rankings;

drop function if exists app_private.save_food_ranking(text, jsonb);
drop function if exists app_private.set_food_ranking_like(uuid, text, boolean);
drop function if exists app_private.save_food_ranking_style(uuid, text, text, text[]);
drop function if exists app_private.delete_food_ranking_style(uuid);
drop function if exists app_private.save_food_ranking_style_values(uuid, text, jsonb, text[]);
drop function if exists app_private.set_food_ranking_default_view(text);
drop function if exists app_private.get_food_portfolio_rankings(uuid);
drop function if exists app_private.get_food_ranking(uuid, text);
drop function if exists app_private.announce_food_ranking(uuid, text, uuid[], uuid[]);
drop function if exists app_private.food_ranking_alert_text(text, text, text, integer, text, text);
drop function if exists app_private.url_encode(text);
drop function if exists app_private.food_rankings_follow_dish();
drop function if exists app_private.drop_ranking_alerts_for_block();
drop function if exists app_private.mirror_food_ranking_best();
drop function if exists app_private.food_ranking_text(text, integer, text);
drop function if exists app_private.food_key(text);

delete from public.activity_events where event_type = 'top_picks';
drop index if exists public.activity_events_top_picks_once_a_day;
alter table public.activity_events drop constraint if exists activity_events_food_type_check;
alter table public.activity_events drop column if exists food_type;
alter table public.activity_events drop constraint if exists activity_events_event_type_check;
alter table public.activity_events add constraint activity_events_event_type_check
  check (event_type in ('new_like', 'new_comment', 'new_reply', 'new_follower',
    'follow_request', 'board_top_ten', 'catalog_correction_resolved'));
alter table public.activity_events drop constraint if exists activity_events_target_type_check;
alter table public.activity_events add constraint activity_events_target_type_check
  check (target_type in ('post', 'comment', 'profile', 'catalog_correction'));

delete from public.notification_jobs where category = 'social_top_picks';
-- LIVE VERSION: the two earlier notification_jobs rules come back from old-defs.sql too.

notify pgrst, 'reload schema';

delete from supabase_migrations.schema_migrations where version = '20261228090000';
