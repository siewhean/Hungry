-- Smoke checks for 20261228090000_food_rankings.sql.
-- 1. save_food_ranking keeps the order, the advice and the tip; refuses another person's, an Only
--    me and another food's dish, a dish twice and more than 50; an empty list takes the food off.
-- 2. The gold dish is the best of its food in portfolio_picks, both ways: an older build's
--    set_portfolio_pick moves its dish to first place, remove_portfolio_pick takes it out.
-- 3. Followers are told once a day about a new top three, only with 5 dishes posted: an activity
--    row for approved followers, a push job for those with a device and social activity on.
--    Never the requested, blocked or deactivated ones, and a block takes back what is not sent.
-- 4. Reads: places survive hiding a post, blocked people see nothing, guests can read. Likes count
--    each person once and refuse your own ranking.
-- 5. Styles: at most 5, values follow their label, deleting the default puts Ranking back.
-- 6. A post that goes Only me, is moderated or whose dish becomes another food leaves the ranking.
-- 7. The export has the five tables, nobody touches them directly, each RPC has a rate rule.
-- Runs in a transaction and rolls back. People are 00000000-0000-1228-b000-00000000000N:
--   1 owner, 2 follower, 3 follower with social activity off, 4 requested, 5 blocked, 6 deactivated.

begin;

create temp table smoke_people on commit drop as
select n, ('00000000-0000-1228-b000-00000000000' || n)::uuid as id from generate_series(1, 6) n;
insert into auth.users (id, email)
select id, 'food-rankings-smoke-' || n || '@example.test' from smoke_people on conflict (id) do nothing;
insert into user_profiles (id, display_name)
select id, case when n = 1 then 'Smoke Sarah' else 'Rankings ' || n end from smoke_people
on conflict (id) do update set display_name = excluded.display_name;
insert into follows (follower_id, followee_id, status)
select id, '00000000-0000-1228-b000-000000000001', case when n = 4 then 'pending' else 'approved' end
from smoke_people where n > 1;
insert into notification_preferences (user_id, push_enabled, social_activity)
select id, true, n <> 3 from smoke_people
on conflict (user_id) do update set push_enabled = true, social_activity = excluded.social_activity;
insert into user_push_tokens (token, user_id, platform)
select 'food-rankings-smoke-' || n, id, 'ios' from smoke_people;
insert into user_blocks (blocker_id, blocked_user_key)
values ('00000000-0000-1228-b000-000000000001', '00000000-0000-1228-b000-000000000005');
insert into account_deletion_requests (user_id) values ('00000000-0000-1228-b000-000000000006');

-- Seven catalog dishes with a food of the smoke's own: 1 to 6 share one, 7 has another.
create temp table smoke_dishes on commit drop as
select d.id, d.venue_id, row_number() over (order by d.id) as n
from (select d.id, d.venue_id from dishes d where d.venue_id is not null order by d.id limit 7) d;
do $$
begin
  if (select count(*) from smoke_dishes) < 7 then
    raise exception 'smoke needs seven dishes with a stall in the catalog';
  end if;
end $$;
update dishes d set food_type = case when sd.n <= 6 then 'Smoke Laksa' else 'Smoke Prata' end
from smoke_dishes sd where sd.id = d.id;

insert into posts (id, author_id, status, visibility, caption, published_at, venue_id, dish_id)
select ('00000000-0000-1228-c000-00000000000' || d.n)::uuid, '00000000-0000-1228-b000-000000000001',
  'published', case when d.n = 6 then 'private' else 'public' end, 'p' || d.n, now(), d.venue_id, d.id
from smoke_dishes d;
insert into posts (id, author_id, status, visibility, caption, published_at, venue_id, dish_id)
select '00000000-0000-1228-c000-000000000008', '00000000-0000-1228-b000-000000000002',
  'published', 'public', 'p8', now(), d.venue_id, d.id
from smoke_dishes d where d.n = 1;

-- "[1,2]" as a list of posts, and the order a person reads as "1:2,2:1" (place:post).
create function pg_temp.items(variadic p_posts integer[]) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('post_id', '00000000-0000-1228-c000-00000000000' || n) order by i), '[]')
  from unnest(p_posts) with ordinality p(n, i);
$$;
create function pg_temp.places() returns text language sql as $$
  select string_agg((d ->> 'place') || ':' || right(d ->> 'id', 1), ',' order by (d ->> 'place')::integer)
  from jsonb_array_elements(
    public.get_food_ranking('00000000-0000-1228-b000-000000000001', 'smoke laksa') -> 'dishes') d;
$$;
create function pg_temp.expect(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception '%: got %, expected %', p_what, p_got, p_want;
  end if;
end;
$$;
create function pg_temp.refused(p_what text, p_sql text, p_state text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate = p_state then return; end if;
    raise;
  end;
  raise exception '% must be refused', p_what;
end;
$$;

select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '00000000-0000-1228-b000-000000000001', true);
set local role authenticated;

-- 1, 2 and 3 as the owner.
do $$
declare
  v_items jsonb := pg_temp.items(2, 1) || jsonb_build_array(jsonb_build_object(
    'post_id', '00000000-0000-1228-c000-000000000003', 'advice', 'must_try', 'tip', '  Extra cockles '));
  v_dish jsonb;
begin
  perform public.save_food_ranking('smoke laksa', pg_temp.items(1, 2));
  if (public.save_food_ranking('Smoke Laksa', v_items) ->> 'announced')::boolean is not true then
    raise exception 'a new top three with 5 dishes must be announced';
  end if;
  perform pg_temp.expect('order', pg_temp.places(), '1:2,2:1,3:3');
  v_dish := public.get_food_ranking('00000000-0000-1228-b000-000000000001', 'smoke laksa') #> '{dishes,2}';
  perform pg_temp.expect('advice and tip', (v_dish ->> 'advice') || '/' || (v_dish ->> 'tip'), 'must_try/Extra cockles');
  if (public.save_food_ranking('Smoke Laksa', pg_temp.items(3, 2, 1)) ->> 'announced')::boolean then
    raise exception 'a second change on the same day must not be announced';
  end if;

  perform pg_temp.refused('another person''s dish', $q$select public.save_food_ranking('Smoke Laksa', pg_temp.items(8))$q$, '42501');
  perform pg_temp.refused('an Only me dish', $q$select public.save_food_ranking('Smoke Laksa', pg_temp.items(6))$q$, '22023');
  perform pg_temp.refused('another food''s dish', $q$select public.save_food_ranking('Smoke Laksa', pg_temp.items(7))$q$, '22023');
  perform pg_temp.refused('a dish twice', $q$select public.save_food_ranking('Smoke Laksa', pg_temp.items(1, 1))$q$, '22023');
  perform pg_temp.refused('51 dishes', $q$select public.save_food_ranking('Smoke Laksa', (select jsonb_agg(jsonb_build_object('post_id', gen_random_uuid())) from generate_series(1, 51)))$q$, '22023');
  perform pg_temp.refused('a tip with a line break', $q$select public.save_food_ranking('Smoke Laksa', jsonb_build_array(pg_temp.items(1) -> 0 || jsonb_build_object('tip', E'a\nb')))$q$, '22023');

  perform public.set_portfolio_pick('00000000-0000-1228-c000-000000000004', 'dish_type');
  perform pg_temp.expect('an older build''s best goes first', pg_temp.places(), '1:4,2:3,3:2,4:1');
  perform public.remove_portfolio_pick('00000000-0000-1228-c000-000000000004', 'dish_type');
  perform pg_temp.expect('a best removed there', pg_temp.places(), '1:3,2:2,3:1');
  perform pg_temp.expect('the gold is the best', (
    select string_agg(slot || ':' || right(post_id::text, 1), ',') from portfolio_picks
    where user_id = '00000000-0000-1228-b000-000000000001' and kind = 'dish_type'), 'Smoke Laksa:3');
end $$;

-- 5. Styles.
do $$
declare
  v_style jsonb := public.save_food_ranking_style('Broth', 'score', array['Soup', 'Noodles', 'Value']);
  v_scores text;
begin
  perform public.save_food_ranking_style_values((v_style ->> 'id')::uuid, 'Smoke Laksa',
    jsonb_build_array(pg_temp.items(1) -> 0 || '{"scores": [5, 2, 1]}'));
  perform pg_temp.refused('values given for other labels', format(
    $q$select public.save_food_ranking_style_values(%L, 'Smoke Laksa', '[]', array['Soup'])$q$, v_style ->> 'id'), '22023');
  perform public.set_food_ranking_default_view(v_style ->> 'id');
  perform public.save_food_ranking_style('Broth', 'score', array['Soup', 'Value'], (v_style ->> 'id')::uuid);
  select d #>> '{style_values,0,scores}' into v_scores
  from jsonb_array_elements(
    public.get_food_ranking('00000000-0000-1228-b000-000000000001', 'Smoke Laksa') -> 'dishes') d
  where right(d ->> 'id', 1) = '1';
  perform pg_temp.expect('values follow their label', v_scores, '[5, 1]');
  perform pg_temp.refused('a name taken in other letters', $q$select public.save_food_ranking_style('BROTH', 'order')$q$, '22023');
  perform public.save_food_ranking_style('Style ' || n, 'order') from generate_series(1, 4) n;
  perform pg_temp.refused('a sixth style', $q$select public.save_food_ranking_style('Sixth', 'order')$q$, '22023');
  perform public.delete_food_ranking_style((v_style ->> 'id')::uuid);
  perform pg_temp.expect('default after deleting it',
    public.get_food_portfolio_rankings('00000000-0000-1228-b000-000000000001') ->> 'default_view', 'ranking');
end $$;
reset role;

-- 3. Who was told.
do $$
begin
  perform pg_temp.expect('activity rows', (
    select string_agg(right(recipient_id::text, 1), ',' order by recipient_id) from activity_events
    where event_type = 'top_picks' and food_type = 'Smoke Laksa'), '2,3');
  perform pg_temp.expect('push jobs', (
    select string_agg(right(user_id::text, 1) || ' ' || deep_link, ',') from notification_jobs
    where category = 'social_top_picks' and dedupe_key like '%00000000-0000-1228-b000-000000000001%'),
    '2 https://usehungry.com/user/00000000-0000-1228-b000-000000000001/portfolio?food=Smoke%20Laksa');
  insert into user_blocks (blocker_id, blocked_user_key)
  values ('00000000-0000-1228-b000-000000000002', '00000000-0000-1228-b000-000000000001');
  perform pg_temp.expect('push jobs after a block', (
    select count(*) from notification_jobs where category = 'social_top_picks'
      and dedupe_key like '%00000000-0000-1228-b000-000000000001%')::text, '0');
  delete from user_blocks where blocker_id = '00000000-0000-1228-b000-000000000002';
end $$;

-- 4. The follower hides the gold: silver stays silver. A like counts once.
insert into hidden_posts (viewer_id, post_id)
values ('00000000-0000-1228-b000-000000000002', '00000000-0000-1228-c000-000000000003');
select set_config('request.jwt.claim.sub', '00000000-0000-1228-b000-000000000002', true);
set local role authenticated;
do $$
begin
  perform pg_temp.expect('places with the gold hidden', pg_temp.places(), '2:2,3:1');
  perform public.set_food_ranking_like('00000000-0000-1228-b000-000000000001', 'Smoke Laksa', true);
  perform pg_temp.expect('likes', public.set_food_ranking_like(
    '00000000-0000-1228-b000-000000000001', 'smoke laksa', true) ->> 'like_count', '1');
  perform pg_temp.refused('direct reads', 'select 1 from public.food_rankings', '42501');
  perform pg_temp.refused('direct writes', 'delete from public.food_ranking_likes', '42501');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-1228-b000-000000000005', true);
set local role authenticated;
do $$
begin
  perform pg_temp.expect('a blocked viewer', pg_temp.places(), null);
  perform pg_temp.refused('a like from a blocked viewer', $q$select public.set_food_ranking_like('00000000-0000-1228-b000-000000000001', 'Smoke Laksa', true)$q$, '42501');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claim.role', 'anon', true);
set local role anon;
do $$
begin
  perform pg_temp.expect('a guest', pg_temp.places(), '1:3,2:2,3:1');
  perform pg_temp.refused('a guest saving', $q$select public.save_food_ranking('Smoke Laksa', '[]')$q$, '42501');
end $$;
reset role;

-- 6. Leaving the ranking.
update posts set visibility = 'private' where id = '00000000-0000-1228-c000-000000000003';
do $$ begin perform pg_temp.expect('after Only me', pg_temp.places(), '1:2,2:1'); end $$;
insert into post_moderation_states (post_id, state) values ('00000000-0000-1228-c000-000000000002', 'hidden')
on conflict (post_id) do update set state = excluded.state;
do $$ begin perform pg_temp.expect('after moderation', pg_temp.places(), '1:1'); end $$;
update dishes set food_type = 'Smoke Prata' where id = (select id from smoke_dishes where n = 1);
do $$
begin
  perform pg_temp.expect('after the dish became another food', pg_temp.places(), null);
  if exists (select 1 from portfolio_picks where user_id = '00000000-0000-1228-b000-000000000001') then
    raise exception 'an empty ranking must leave no best';
  end if;
end $$;

-- 7. Export and rate rules.
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '00000000-0000-1228-b000-000000000001', true);
set local role authenticated;
do $$
begin
  if not (public.export_my_data() -> 'data') ?& array[
    'foodRankings', 'foodRankingStyles', 'foodRankingStyleValues', 'foodRankingSettings', 'foodRankingLikes'
  ] then
    raise exception 'the export must include the rankings';
  end if;
end $$;
reset role;
do $$
begin
  if (select count(*) from app_private.request_rate_rules where route in (
    'rpc/save_food_ranking', 'rpc/set_food_ranking_like', 'rpc/save_food_ranking_style',
    'rpc/delete_food_ranking_style', 'rpc/save_food_ranking_style_values',
    'rpc/set_food_ranking_default_view', 'rpc/get_food_portfolio_rankings', 'rpc/get_food_ranking'
  )) <> 8 then
    raise exception 'each food ranking RPC needs a rate rule';
  end if;
end $$;

rollback;
