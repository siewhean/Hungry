-- Hungry speed audit, part 2: database time of the reads behind every main screen (read only).
-- Everything runs in one transaction that is rolled back, so nothing is kept (rate-limit counters
-- included). Each read runs 6 times: the first call, then 5 more (warm). A read that errors is
-- reported with its error and the rest carry on.
-- Run through perf/app-audit.sh, or on the VM:
--   docker exec -i hungry-prod-db psql -U postgres -d postgres -X -f - < app-audit-screens.sql
\set ON_ERROR_STOP on
\pset footer off
\pset pager off

begin;
-- The whole run is one statement per role, so the limit covers all reads together.
set local statement_timeout = '15min';

create temp table audit_timing (ord integer, screen text, label text, run integer, ms numeric, err text, target_ms integer) on commit drop;
grant all on audit_timing to authenticated, anon;

-- Real ids, so each read does the work it does for a diner:
-- the stall with the longest menu, its first dish, the most reviewed dish, and the most active diner.
create temp table audit_ids on commit drop as
with r as (select public.catalog_raw_release_for_read(null) as id),
big_stall as (
  select c.venue_id from public.catalog_raw_dish_cards c, r
  where c.release_id = r.id group by c.venue_id order by count(*) desc limit 1
),
diner as (
  select u.id from auth.users u
  order by (select count(*) from public.reviews x where x.user_id = u.id)
         + (select count(*) from public.post_saves x where x.user_id = u.id)
         + (select count(*) from public.profile_favourite_dishes x where x.user_id = u.id) desc
  limit 1
)
select (select venue_id from big_stall) as venue_id,
       (select d.id from public.catalog_raw_dish_cards d, r where d.release_id = r.id
          and d.venue_id = (select venue_id from big_stall) order by d.id limit 1) as dish_id,
       (select d.id from public.catalog_raw_dish_cards d, r where d.release_id = r.id
          order by d.review_count desc nulls last, d.id limit 1) as popular_dish_id,
       (select id from diner) as user_id;
grant select on audit_ids to authenticated, anon;

\echo '== Ids used =='
select * from audit_ids;

create or replace function pg_temp.audit_run(p_cases text[], p_runs integer) returns void language plpgsql as $$
declare
  v_i integer; v_run integer; v_started timestamptz; v_err text;
begin
  for v_i in 1 .. array_length(p_cases, 1) / 5 loop
    for v_run in 1 .. p_runs loop
      v_err := null;
      v_started := clock_timestamp();
      begin
        -- n-plus-one-ok: a timing loop runs the same call repeatedly on purpose
        execute p_cases[(v_i - 1) * 5 + 4];
      exception when others then
        v_err := left(sqlerrm, 120);
      end;
      insert into audit_timing values ((p_cases[(v_i - 1) * 5 + 1])::integer, p_cases[(v_i - 1) * 5 + 2],
        p_cases[(v_i - 1) * 5 + 3], v_run, extract(epoch from clock_timestamp() - v_started) * 1000, v_err,
        (p_cases[(v_i - 1) * 5 + 5])::integer);
      -- A read over 8 s (the phone gives up there) is not repeated more than twice.
      exit when v_err is not null or (v_run >= 2 and clock_timestamp() - v_started > interval '8 seconds');
    end loop;
  end loop;
end $$;
grant execute on function pg_temp.audit_run(text[], integer) to authenticated, anon;

-- ---------------------------------------------------------------- as a guest (no account)
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select pg_temp.audit_run(array[
  '1', 'Guest', 'launch zone places',          $q$select public.get_launch_zone_places()$q$, '300',
  '2', 'Guest', 'search: chicken rice dishes', $q$select public.catalog_raw_dishes_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)$q$, '500'
], 6);
reset role;

-- ---------------------------------------------------------------- as the most active diner
select set_config('request.jwt.claim.sub', (select user_id::text from audit_ids), true);
select set_config('request.jwt.claims', json_build_object('sub', (select user_id from audit_ids), 'role', 'authenticated')::text, true);
set local role authenticated;

select pg_temp.audit_run(array[
  -- Home
  '10', 'Home', 'discovery feed, first 10',     $q$select count(*) from public.get_discovery_feed_by_location(p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 3000, p_limit => 10)$q$, '500',
  '11', 'Home', 'discovery feed, 100',          $q$select count(*) from public.get_discovery_feed_by_location(p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 3000, p_limit => 100)$q$, '800',
  '12', 'Home', 'hawker rail',                  $q$select public.catalog_raw_dishes_page(p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_building_types => array['hawker_centre'], p_sort => 'quality', p_limit => 12)$q$, '500',
  '13', 'Home', 'nearby rail (quality)',        $q$select public.catalog_raw_dishes_page(p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_sort => 'quality', p_limit => 12)$q$, '500',
  '14', 'Home', 'vegetarian chip',              $q$select public.catalog_raw_dishes_page(p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_dietary_flags => array['vegetarian'], p_sort => 'quality', p_limit => 24)$q$, '500',
  '15', 'Home', 'halal chip',                   $q$select public.catalog_raw_dishes_page(p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_dietary_flags => array['halal'], p_sort => 'quality', p_limit => 24)$q$, '500',
  '16', 'Home', 'friends feed',                 $q$select count(*) from public.get_home_social_feed_v3(20, null, null)$q$, '500',
  '17', 'Home', 'network stall picks',          $q$select count(*) from public.get_network_stall_picks(30)$q$, '500',
  -- Search
  '20', 'Search', 'suggest: (empty)',           $q$select public.catalog_suggest(null, 8)$q$, '100',
  '21', 'Search', 'suggest: chick',             $q$select public.catalog_suggest('chick', 8)$q$, '100',
  '22', 'Search', 'dishes: chicken rice',       $q$select public.catalog_raw_dishes_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)$q$, '500',
  '23', 'Search', 'dishes: noodle',             $q$select public.catalog_raw_dishes_page(p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)$q$, '500',
  '24', 'Search', 'dishes: noodle, page 2',     $q$select public.catalog_raw_dishes_page(p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24, p_cursor => (public.catalog_raw_dishes_page(p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24))->>'next_cursor')$q$, '1000',
  '25', 'Search', 'dishes: nearby sort',        $q$select public.catalog_raw_dishes_page(p_lat => 1.3404, p_lng => 103.7090, p_sort => 'nearby', p_limit => 24)$q$, '500',
  '26', 'Search', 'stalls: chicken rice',       $q$select public.catalog_raw_venues_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)$q$, '500',
  '27', 'Search', 'map view (Jurong West)',     $q$select public.catalog_raw_map_view(1.330, 103.695, 1.352, 103.725, 15, null, 1.3404, 103.7090)$q$, '500',
  '28', 'Search', 'taste picks',                $q$select count(*) from public.get_taste_recommendations('home', array_fill(0.5::double precision, array[6]), '{}', null, 1.3404, 103.7090, 5000, '{}', 20)$q$, '500',
  -- Stall page
  '30', 'Stall page', 'header',                 $q$select * from public.get_stall_header((select venue_id from audit_ids))$q$, '300',
  '31', 'Stall page', 'first menu page',        $q$select * from public.get_stall_menu_page((select venue_id from audit_ids), null, 20)$q$, '300',
  '32', 'Stall page', 'reviews (6)',            $q$select public.get_review_feed_page(p_limit => 6, p_venue_id => (select venue_id from audit_ids))$q$, '300',
  '33', 'Stall page', 'closures',               $q$select * from public.get_venue_closures(array[(select venue_id from audit_ids)])$q$, '100',
  -- Dish page
  '40', 'Dish page', 'detail',                  $q$select * from public.get_dish_detail((select popular_dish_id from audit_ids))$q$, '300',
  '41', 'Dish page', 'reviews (50 asked)',      $q$select public.get_review_feed_page(p_limit => 50, p_dish_ids => array[(select popular_dish_id from audit_ids)])$q$, '300',
  '42', 'Dish page', 'item details',            $q$select count(*) from public.get_item_details(array[(select popular_dish_id from audit_ids)], '{}')$q$, '200',
  -- Reviews tab
  '50', 'Reviews', 'feed, first 18',            $q$select public.get_review_feed_page(p_limit => 18)$q$, '300',
  '51', 'Reviews', 'feed, first 50',            $q$select public.get_review_feed_page(p_limit => 50)$q$, '500',
  '52', 'Reviews', 'feed, photos only',         $q$select public.get_review_feed_page(p_limit => 50, p_with_photos => true)$q$, '500',
  -- Saved
  '60', 'Saved', 'saved dish ids',              $q$select count(*) from public.profile_favourite_dishes where user_id = auth.uid()$q$, '100',
  '61', 'Saved', 'saved posts (4 app reads)',   $q$select count(*) from (select p.*, (select count(*) from public.post_media m where m.post_id = p.id) from public.posts p where p.id in (select post_id from public.post_saves where user_id = auth.uid() order by created_at desc limit 100) and p.status = 'published' and p.deleted_at is null) x$q$, '300',
  '62', 'Saved', 'my lists',                    $q$select count(*) from public.portfolios where owner_id = auth.uid()$q$, '100',
  -- Profile
  '70', 'Profile', 'my reviews',                $q$select count(*) from public.get_user_profile_reviews((select user_id from audit_ids))$q$, '300',
  '71', 'Profile', 'entry summary',             $q$select * from public.get_profile_entry_summary((select user_id from audit_ids))$q$, '200',
  '72', 'Profile', 'follow counts',             $q$select * from public.get_follow_counts((select user_id from audit_ids))$q$, '100',
  '73', 'Profile', 'my review stats',           $q$select * from public.get_my_review_stats()$q$, '200',
  '74', 'Profile', 'activity inbox (50)',       $q$select count(*) from (select a.*, p.display_name from public.activity_events a left join public.public_profiles p on p.id = a.actor_id order by a.created_at desc limit 50) x$q$, '200',
  -- Leaderboard
  '80', 'Leaderboard', 'trending board',        $q$select count(*) from public.get_leaderboard('trending', 'week', 'everyone', 50)$q$, '300',
  '81', 'Leaderboard', 'active board',          $q$select count(*) from public.get_leaderboard('active', 'week', 'everyone', 50)$q$, '300'
], 6);

-- The same catalog reads with the query compiler (JIT) off for this transaction only, to see how
-- much of their time is compile time. Nothing changes for the app.
set local jit = off;
select pg_temp.audit_run(array[
  '90', 'JIT test', 'nearby rail, jit off',      $q$select public.catalog_raw_dishes_page(p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_sort => 'quality', p_limit => 12)$q$, '500',
  '91', 'JIT test', 'vegetarian chip, jit off',  $q$select public.catalog_raw_dishes_page(p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_dietary_flags => array['vegetarian'], p_sort => 'quality', p_limit => 24)$q$, '500',
  '92', 'JIT test', 'dishes: noodle, jit off',   $q$select public.catalog_raw_dishes_page(p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)$q$, '500',
  '93', 'JIT test', 'discovery feed 100, jit off', $q$select count(*) from public.get_discovery_feed_by_location(p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 3000, p_limit => 100)$q$, '800'
], 6);
reset jit;
reset role;

\echo
\echo '== Database time per read (ms). first = first call, p50 and worst = the 5 calls after it =='
select screen, label,
       round(max(ms) filter (where run = 1), 0) as first_ms,
       round((percentile_cont(0.5) within group (order by ms) filter (where run > 1))::numeric, 0) as p50_ms,
       round(max(ms) filter (where run > 1), 0) as worst_ms,
       max(target_ms) as target_ms,
       case when max(err) is not null then 'ERROR: ' || max(err)
            when (percentile_cont(0.5) within group (order by ms) filter (where run > 1)) <= max(target_ms)
             and max(ms) filter (where run = 1) <= 3 * max(target_ms) then 'ok'
            when (percentile_cont(0.5) within group (order by ms) filter (where run > 1)) <= max(target_ms) then 'slow first call'
            else 'SLOW' end as verdict
from audit_timing
group by ord, screen, label
order by ord;

\echo
\echo '== Score: reads within target =='
select count(*) filter (where ok) as within_target, count(*) as reads,
       round(100.0 * count(*) filter (where ok) / count(*)) as pct
from (select ord, max(err) is null
             and (percentile_cont(0.5) within group (order by ms) filter (where run > 1)) <= max(target_ms) as ok
      from audit_timing group by ord) s;

rollback;
