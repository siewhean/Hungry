-- Undo 20261228090000_food_rankings: drops the rankings, styles, likes and their RPCs, puts
-- set_portfolio_pick, remove_portfolio_pick and the drop triggers back to 20261111090000 and
-- export_my_data back to 20261218193000, and deletes the top picks alerts.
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
alter table public.notification_jobs drop constraint if exists notification_jobs_category_check;
alter table public.notification_jobs add constraint notification_jobs_category_check
  check (category in (
    'stall_update',
    'weekly_picks',
    'merchant_low_rating',
    'mealtime',
    'social_follow_request',
    'social_like_digest',
    'social_new_dishes_digest'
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
    'new_dishes_digest'
  ));

notify pgrst, 'reload schema';

delete from supabase_migrations.schema_migrations where version = '20261228090000';
