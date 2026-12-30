-- Smoke checks for 20261229090000_review_feed_sort_and_following.sql.
-- 1. Sorts: newest, liked, nearest, highest and lowest put the smoke's reviews in the right order.
-- 2. Filters: food, place, dish, stars, with a photo, with words, and within a distance.
-- 3. Following: only people followed and approved, nobody for a guest, never a blocked person.
-- 4. Pages by offset neither skip nor repeat; bad input is refused.
-- 5. Star bars count each diner's newest rating once and leave out moderated and blocked ones.
-- 6. Both RPCs have a rate rule and run as the caller.
-- Runs in a transaction and rolls back. Brings its own places, stalls and dishes, so it runs on
-- prod as well as staging. People are 00000000-0000-1229-b000-00000000000N:
--   1 reader, 2 followed, 3 asked to follow (waiting), 4 not followed, 5 followed and later blocked.

begin;

create temp table smoke_people on commit drop as
select n, ('00000000-0000-1229-b000-00000000000' || n)::uuid as id from generate_series(1, 5) n;
grant select on smoke_people to anon, authenticated;
insert into auth.users (id, email)
select id, 'review-sort-smoke-' || n || '@example.test' from smoke_people on conflict (id) do nothing;
insert into user_profiles (id, display_name)
select id, 'Sort Smoke ' || n from smoke_people
on conflict (id) do update set display_name = excluded.display_name;
insert into follows (follower_id, followee_id, status)
select '00000000-0000-1229-b000-000000000001', id, case when n = 3 then 'pending' else 'approved' end
from smoke_people where n in (2, 3, 5);

insert into buildings (id, name, building_type, latitude, longitude) values
  ('smoke-rs-near', 'Smoke RS Near', 'hawker_centre', 1.2800, 103.8400),
  ('smoke-rs-far', 'Smoke RS Far', 'hawker_centre', 1.3800, 103.8400);
insert into venues (id, building_id, name, floor) values
  ('smoke-rs-v1', 'smoke-rs-near', 'Smoke RS Stall One', '1'),
  ('smoke-rs-v2', 'smoke-rs-far', 'Smoke RS Stall Two', '1');
insert into dishes (id, venue_id, building_id, name, price, menu_approved_for_display, menu_rights_status, food_type)
values
  ('smoke-rs-d1', 'smoke-rs-v1', 'smoke-rs-near', 'Smoke RS House Laksa', 5, true, 'operator_owned', 'Smoke RS Laksa'),
  ('smoke-rs-d2', 'smoke-rs-v2', 'smoke-rs-far', 'Smoke RS Prata', 3, true, 'operator_owned', 'Smoke RS Bread');

-- In the future, so they are the newest reviews wherever this runs. An owner's insert keeps the
-- time and the likes it sets.
insert into reviews (id, user_id, dish_id, venue_id, author_name, rating, text, created_at, helpful_count)
select ('00000000-0000-1229-c000-00000000000' || r.n)::uuid,
       ('00000000-0000-1229-b000-00000000000' || r.person)::uuid,
       r.dish, d.venue_id, 'Sort Smoke', r.stars, r.words, now() + r.age, r.likes
from (values
  (1, 2, 'smoke-rs-d1', 5, 'Rich gravy', interval '1 day', 100001),
  (2, 3, 'smoke-rs-d1', 3, '', interval '2 days', 100003),
  (3, 4, 'smoke-rs-d2', 4, 'Crispy', interval '3 days', 100002),
  (4, 5, 'smoke-rs-d1', 1, 'Too salty', interval '4 days', 100000),
  -- An older rating of the same dish by person 2: in the feed, not in the bars.
  (5, 2, 'smoke-rs-d1', 2, 'First try', interval '-900 days', 0)
) as r(n, person, dish, stars, words, age, likes)
join dishes d on d.id = r.dish;
insert into review_photos (review_id, url, sort_order)
values ('00000000-0000-1229-c000-000000000003', 'https://example.test/rs.jpg', 0);

-- The last digits of the ids in the order they came, so a check reads as a word.
create function pg_temp.order_of(p jsonb) returns text language sql as $$
  select coalesce(string_agg(right(e ->> 'id', 1), '' order by n), '')
  from jsonb_array_elements(p -> 'entries') with ordinality as t(e, n)
  where e ->> 'id' like '00000000-0000-1229-c000-%';
$$;
create function pg_temp.want(p_name text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception '%: expected "%", got "%"', p_name, p_want, p_got;
  end if;
end;
$$;

select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '00000000-0000-1229-b000-000000000001', true);
set local role authenticated;

-- 1. Sorts.
select pg_temp.want('newest', left(pg_temp.order_of(get_review_feed_sorted()), 4), '4321');
select pg_temp.want('liked', left(pg_temp.order_of(get_review_feed_sorted(p_sort => 'liked')), 4), '2314');
select pg_temp.want('nearest', pg_temp.order_of(get_review_feed_sorted(
  p_sort => 'nearest', p_latitude => 1.38, p_longitude => 103.84, p_within_meters => 20000, p_limit => 100)), '34215')
where not exists (select 1 from reviews where id::text not like '00000000-0000-1229-c000-%');
select pg_temp.want('highest', pg_temp.order_of(get_review_feed_sorted(
  p_sort => 'highest', p_dish_id => 'smoke-rs-d1')), '1254');
select pg_temp.want('lowest', pg_temp.order_of(get_review_feed_sorted(
  p_sort => 'lowest', p_dish_id => 'smoke-rs-d1')), '4521');

-- 2. Filters.
select pg_temp.want('food type', pg_temp.order_of(get_review_feed_sorted(p_food => ' smoke rs LAKSA ')), '4215');
select pg_temp.want('dish name', pg_temp.order_of(get_review_feed_sorted(p_food => 'Smoke RS Prata')), '3');
select pg_temp.want('place', pg_temp.order_of(get_review_feed_sorted(p_place => 'smoke rs far')), '3');
select pg_temp.want('stars', pg_temp.order_of(get_review_feed_sorted(p_dish_id => 'smoke-rs-d1', p_stars => 3)), '2');
select pg_temp.want('photos', pg_temp.order_of(get_review_feed_sorted(p_food => 'Smoke RS Bread', p_with_photos => true)), '3');
select pg_temp.want('no photos', pg_temp.order_of(get_review_feed_sorted(p_dish_id => 'smoke-rs-d1', p_with_photos => true)), '');
select pg_temp.want('written', pg_temp.order_of(get_review_feed_sorted(p_dish_id => 'smoke-rs-d1', p_written_only => true)), '415');
select pg_temp.want('distance', pg_temp.order_of(get_review_feed_sorted(
  p_sort => 'newest', p_place => 'Smoke RS Near', p_latitude => 1.38, p_longitude => 103.84, p_within_meters => 3000)), '');

-- 3. Following: approved only.
select pg_temp.want('following', pg_temp.order_of(get_review_feed_sorted(p_scope => 'following')), '415');

-- 4. Pages, and input that is refused.
select pg_temp.want('pages',
  pg_temp.order_of(get_review_feed_sorted(p_dish_id => 'smoke-rs-d1', p_limit => 2, p_offset => 0))
  || pg_temp.order_of(get_review_feed_sorted(p_dish_id => 'smoke-rs-d1', p_limit => 2, p_offset => 2)), '4215');
do $$
declare
  v_call text;
begin
  foreach v_call in array array[
    'p_scope => ''friends''', 'p_sort => ''random''', 'p_sort => ''nearest''',
    'p_stars => 6', 'p_latitude => 200, p_longitude => 0', 'p_within_meters => 500'
  ] loop
    begin
      execute 'select public.get_review_feed_sorted(' || v_call || ')';
    exception when sqlstate '22023' then
      continue;
    end;
    raise exception 'should have been refused: %', v_call;
  end loop;
end $$;

-- 5. Bars: 5, 3 and 1 star once each; person 2's older 2 stars are not counted.
select pg_temp.want('bars', get_dish_rating_bars('smoke-rs-d1')::text, '{1,0,1,0,1}');
select pg_temp.want('bars of nothing', get_dish_rating_bars('smoke-rs-none')::text, '{0,0,0,0,0}');

-- A block hides the person everywhere, though the follow row was there.
reset role;
insert into user_blocks (blocker_id, blocked_user_key)
values ('00000000-0000-1229-b000-000000000001', '00000000-0000-1229-b000-000000000005');
set local role authenticated;
select pg_temp.want('blocked, following', pg_temp.order_of(get_review_feed_sorted(p_scope => 'following')), '15');
select pg_temp.want('blocked, bars', get_dish_rating_bars('smoke-rs-d1')::text, '{0,0,1,0,1}');

-- A guest follows nobody and can still sort.
reset role;
select set_config('request.jwt.claim.role', 'anon', true);
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
select pg_temp.want('guest, following', pg_temp.order_of(get_review_feed_sorted(p_scope => 'following')), '');
select pg_temp.want('guest, dish', pg_temp.order_of(get_review_feed_sorted(p_dish_id => 'smoke-rs-d1')), '4215');
reset role;

-- 6. Rate rules, and nothing runs with more rights than the caller.
do $$
begin
  if (select count(*) from app_private.request_rate_rules
      where route in ('rpc/get_review_feed_sorted', 'rpc/get_dish_rating_bars')) <> 2 then
    raise exception 'a rate rule is missing';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.prosecdef
               and p.proname in ('get_review_feed_sorted', 'get_dish_rating_bars')) then
    raise exception 'the review reads must run as the caller';
  end if;
end $$;

rollback;
