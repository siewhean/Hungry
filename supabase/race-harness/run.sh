#!/usr/bin/env bash
# Two-session concurrency checks for supabase/migrations/20261022150000_race_condition_fixes.sql.
#
# Builds a throwaway Postgres cluster with minimal stand-in tables, loads the function bodies
# as they were BEFORE the fix migration, then replays each race with two overlapping
# transactions (session A holds its transaction open while session B starts). Runs once
# against the old bodies ("before", informational) and once after applying the migration
# ("after", asserted). Exits non-zero if any race still shows up.
#
#   bash supabase/race-harness/run.sh
#   RACE_SHOW_BEFORE=1 bash supabase/race-harness/run.sh   # also print the "before" outcomes
#
# Needs the Postgres 14+ server binaries (initdb, pg_ctl, psql) and python3. It does not
# touch Supabase or any real database.

set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATION=20261022150000_race_condition_fixes.sql
WORK="${RACE_HARNESS_DIR:-/var/tmp/hungry-race-harness}"
PORT="${RACE_HARNESS_PORT:-5544}"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
HOLD="${HOLD:-1.5}"

if [ -z "$PGBIN" ] || [ ! -x "$PGBIN/initdb" ]; then
  echo "Postgres server binaries not found (set PGBIN)." >&2
  exit 2
fi

as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }

rm -rf "$WORK"
mkdir -p "$WORK"
[ "$(id -u)" = 0 ] && chown postgres "$WORK"
as_pg "$PGBIN/initdb -D '$WORK/data' -U postgres -A trust >/dev/null"
as_pg "$PGBIN/pg_ctl -D '$WORK/data' -o '-p $PORT -k $WORK' -l '$WORK/log' -w start >/dev/null"
trap 'as_pg "$PGBIN/pg_ctl -D '"'$WORK/data'"' -m immediate stop >/dev/null 2>&1"' EXIT

PSQL=("$PGBIN/psql" -h "$WORK" -p "$PORT" -U postgres -X -q -At)
python3 "$HERE/extract_functions.py" "$WORK/fn" --before "$MIGRATION" >/dev/null

load_fn() { grep -v '^--' "$WORK/fn/$1.sql" | PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" -v ON_ERROR_STOP=1 -d "$2" || { echo "could not load $1" >&2; exit 2; }; }

"${PSQL[@]}" -d postgres -c "create database base" >/dev/null
"${PSQL[@]}" -d base -v ON_ERROR_STOP=1 -f "$HERE/stubs.sql" >/dev/null || exit 2
for f in public__assert_portfolio_expected_updated_at public__update_portfolio_item_with_version \
  public__reorder_checklist_items public__sync_post_engagement_counts public__submit_catalog_correction \
  public__enforce_portfolio_creation_rate_limit public__enforce_portfolio_flag_rate_limit \
  app_private__enforce_user_stall_submission_limits app_private__submit_merchant_claim_interest \
  public__increment_mission_progress app_private__award_food_cred app_private__report_content \
  app_private__sync_dish_review_stats app_private__refresh_dish_review_stats \
  app_private__sync_review_helpful_count app_private__request_my_account_deletion \
  app_private__refresh_user_profile_counters app_private__add_portfolio_item_with_passport \
  public__catalog_raw_publish_release public__refresh_merchant_analytics_daily_rollup \
  public__refresh_merchant_dish_analytics_daily; do
  load_fn "$f" base
done
# report_post lives in app_private behind a public wrapper in the real schema
sed 's/public\.report_post/app_private.report_post/' "$WORK/fn/public__report_post.sql" \
  | grep -v '^--' | PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" -v ON_ERROR_STOP=1 -d base || exit 2
"${PSQL[@]}" -d base -v ON_ERROR_STOP=1 <<'SQL' >/dev/null || exit 2
create trigger t_likes after insert or delete on post_likes
  for each row execute function public.sync_post_engagement_counts();
create trigger t_reviews after insert or update or delete on reviews
  for each row execute function app_private.sync_dish_review_stats();
SQL

for db in before after; do "${PSQL[@]}" -d postgres -c "create database $db template base" >/dev/null; done
PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" -d after -v ON_ERROR_STOP=1 \
  -f "$HERE/../migrations/$MIGRATION" >/dev/null || { echo "migration failed to apply" >&2; exit 2; }
# the migration must be safe to run twice
PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" -d after -v ON_ERROR_STOP=1 \
  -f "$HERE/../migrations/$MIGRATION" >/dev/null || { echo "migration is not idempotent" >&2; exit 2; }

# Pinned favourites (20261028100000): only the pin function is loaded, against stand-in tables.
"${PSQL[@]}" -d after -v ON_ERROR_STOP=1 <<'SQL' >/dev/null || exit 2
create table user_favourite_dishes (user_id uuid, dish_id text, primary key (user_id, dish_id));
create table profile_favourite_dishes (user_id uuid not null, dish_id text not null, position smallint not null, primary key (user_id, position), unique (user_id, dish_id));
SQL
awk '/^create or replace function app_private.set_profile_favourite_dishes/{p=1} p{print} p&&/^\$\$;/{exit}' \
  "$HERE/../migrations/20261028100000_profile_stats_taste_match_favourites.sql" \
  | PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" -v ON_ERROR_STOP=1 -d after >/dev/null \
  || { echo "could not load set_profile_favourite_dishes" >&2; exit 2; }

# Featured dish cap (20261029150000): the trigger function against stand-in columns and helpers.
"${PSQL[@]}" -d after -v ON_ERROR_STOP=1 <<'SQL' >/dev/null || exit 2
alter table dishes add column availability_flags text[], add column archived_at timestamptz;
grant select, insert, update on dishes to authenticated;
create function public.merchant_normalize_availability_flag(f text) returns text language sql immutable as $$ select lower(trim(f)) $$;
create function public.app_is_current_user_ops_admin() returns boolean language sql stable as $$ select false $$;
SQL
awk '/^create or replace function app_private.enforce_merchant_dish_featured_cap/{p=1} p{print} p&&/^\$\$;/{exit}' \
  "$HERE/../migrations/20261029150000_merchant_closed_until_and_daily_series.sql" \
  | PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" -v ON_ERROR_STOP=1 -d after >/dev/null \
  || { echo "could not load enforce_merchant_dish_featured_cap" >&2; exit 2; }
"${PSQL[@]}" -d after -v ON_ERROR_STOP=1 <<'SQL' >/dev/null || exit 2
create trigger trg_enforce_merchant_dish_featured_cap
before insert or update of availability_flags, archived_at, venue_id on dishes
for each row execute function app_private.enforce_merchant_dish_featured_cap();
SQL

# Review publishing (20261030120000): only submit_review is loaded, against stand-in tables.
awk '/^create or replace function public.submit_review/{p=1} p{print} p&&/^\$\$;/{exit}' \
  "$HERE/../migrations/20261030120000_reviews_server_side.sql" \
  | PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" -v ON_ERROR_STOP=1 -d after >/dev/null \
  || { echo "could not load submit_review" >&2; exit 2; }

# Saved reorder: the older harness has the checklist implementation in public;
# the deployed implementation lives in app_private behind the public wrapper.
"${PSQL[@]}" -d after -v ON_ERROR_STOP=1 -c "
select regexp_replace(pg_get_functiondef('public.reorder_checklist_items(uuid,uuid[])'::regprocedure),
  'public[.]reorder_checklist_items', 'app_private.reorder_checklist_items')
" | PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" -d after -v ON_ERROR_STOP=1 >/dev/null || exit 2
awk '/^create or replace function public.reorder_portfolio_items/{p=1} p{print} p&&/^[$][$];/{exit}' \
  "$HERE/../migrations/20260527103000_checklist_portfolio_passport.sql" \
  | sed 's/function public[.]reorder_portfolio_items/function app_private.reorder_portfolio_items/' \
  | PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" -d after -v ON_ERROR_STOP=1 >/dev/null || exit 2
for phase in up down up; do
  if [ "$phase" = up ]; then
    list_file="$HERE/../migrations/20261128120000_saved_list_reorder_locks.sql"
  else
    list_file="$HERE/../rollbacks/20261128120000_saved_list_reorder_locks.down.sql"
  fi
  PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" -d after -v ON_ERROR_STOP=1 -f "$list_file" >/dev/null || exit 2
done
"${PSQL[@]}" -d after -v ON_ERROR_STOP=1 -f "$HERE/../smoke/saved_list_reorder_locks.sql" >/dev/null || exit 2

U1=00000000-0000-0000-0000-000000000001
U2=00000000-0000-0000-0000-000000000002
U3=00000000-0000-0000-0000-000000000003
POST=33333333-0000-0000-0000-000000000001
PORTFOLIO=11111111-0000-0000-0000-000000000001
ITEM=22222222-0000-0000-0000-000000000001
OUTLET=44444444-0000-0000-0000-000000000001
CONVO=66666666-0000-0000-0000-000000000001
DRAFT=77777777-0000-0000-0000-000000000001

# run_scenarios <db> <results file>
run_scenarios() {
  local db=$1 out=$2
  local q=("${PSQL[@]}" -d "$db")
  : >"$out"
  record() { echo "$1=$2" >>"$out"; }

  session() { # uid delay sql -> prints the first error line, if any
    ( sleep "$2"
      "${q[@]}" -c "begin; select set_config('request.jwt.claim.sub','$1',true);" -c "$3" \
        -c "select pg_sleep($HOLD);" -c "commit;" 2>&1 | grep -i "error" | head -1 | cut -c1-120 )
  }
  race() { # key uidA uidB sqlA sqlB -> records <key>_errors
    local a b
    a=$(mktemp) b=$(mktemp)
    session "$2" 0 "$4" >"$a" & local pa=$!
    session "$3" 0.5 "$5" >"$b" & local pb=$!
    wait $pa $pb
    local n=0
    [ -s "$a" ] && n=$((n + 1))
    [ -s "$b" ] && n=$((n + 1))
    record "$1_errors" "$n"
    rm -f "$a" "$b"
  }
  reset() {
    PGOPTIONS="-c client_min_messages=warning" "${q[@]}" -c "truncate portfolios, portfolio_items, posts, post_likes, post_reports, moderation_actions, post_moderation_states, home_feed_items, venues, catalog_corrections, food_cred_events, user_food_cred, merchant_popular_visitor_pins, reviews, dishes, account_deletion_requests, read_receipts, messages, conversation_participants, dishes_draft cascade" >/dev/null
  }
  val() { "${q[@]}" -c "$1"; }

  reset
  val "insert into portfolios(id, owner_id, updated_at) values ('$PORTFOLIO','$U1','2026-01-01'); insert into portfolio_items(id,portfolio_id,item_type,stall_id,position) values ('$ITEM','$PORTFOLIO','stall','s1',0);" >/dev/null
  race T1 $U1 $U1 \
    "select public.update_portfolio_item_with_version('$ITEM', 5, null, null, '2026-01-01');" \
    "select public.update_portfolio_item_with_version('$ITEM', 7, null, null, '2026-01-01');"

  reset
  val "insert into posts(id) values ('$POST');" >/dev/null
  race T2 $U1 $U2 "insert into post_likes values ('$POST','$U1');" "insert into post_likes values ('$POST','$U2');"
  record T2_like_count "$(val 'select like_count from posts')"

  reset
  val "insert into posts(id) values ('$POST'); insert into post_reports(reporter_id,post_id,reason_code,status,created_at) values ('$U3','$POST','spam','open',now());" >/dev/null
  race T3 $U1 $U2 "select app_private.report_post('$POST','harassment',null);" "select app_private.report_post('$POST','harassment',null);"
  record T3_state "$(val 'select state from post_moderation_states')"

  reset
  val "insert into venues values ('v1','b1'); insert into catalog_corrections(venue_id,reporter_id,kind) select 'v1','$U1','other' from generate_series(1,9);" >/dev/null
  race T4 $U1 $U1 "select public.submit_catalog_correction('v1','closed',null,null);" "select public.submit_catalog_correction('v1','wrong_price',null,null);"
  record T4_corrections "$(val "select count(*) from catalog_corrections where reporter_id='$U1'")"

  reset
  race T5 $U1 $U1 "select * from app_private.award_food_cred('daily_checkin','e1');" "select * from app_private.award_food_cred('daily_checkin','e2');"
  record T5_points "$(val 'select coalesce(sum(points),0) from food_cred_events where points>0')"

  reset
  val "insert into merchant_popular_visitor_pins(outlet_id,review_id,sort_order) select '$OUTLET', gen_random_uuid(), g from generate_series(0,4) g;" >/dev/null
  race T6 $U1 $U1 \
    "insert into merchant_popular_visitor_pins(outlet_id,review_id,sort_order) values ('$OUTLET', gen_random_uuid(), 0);" \
    "insert into merchant_popular_visitor_pins(outlet_id,review_id,sort_order) values ('$OUTLET', gen_random_uuid(), 0);"
  record T6_active "$(val 'select count(*) from merchant_popular_visitor_pins where is_active')"
  record T6_sort "$(val "select string_agg(sort_order::text, ',' order by sort_order) from merchant_popular_visitor_pins")"

  reset
  val "insert into dishes(id) values ('d1');" >/dev/null
  race T7 $U1 $U2 "insert into reviews(dish_id,user_id,rating) values ('d1','$U1',5);" "insert into reviews(dish_id,user_id,rating) values ('d1','$U2',3);"
  record T7_review_count "$(val 'select review_count from dishes')"
  record T7_rating_avg "$(val 'select rating_avg from dishes')"

  reset
  val "insert into user_profiles values ('$U1') on conflict do nothing;" >/dev/null
  race T8 $U1 $U1 "select app_private.request_my_account_deletion('x');" "select app_private.request_my_account_deletion('x');"
  record T8_requests "$(val 'select count(*) from account_deletion_requests')"

  reset
  val "insert into portfolios(id, owner_id) values ('$PORTFOLIO','$U1');" >/dev/null
  race T9 $U1 $U1 \
    "select app_private.add_portfolio_item_with_passport('$PORTFOLIO','stall',null,'sA');" \
    "select app_private.add_portfolio_item_with_passport('$PORTFOLIO','stall',null,'sB');"
  record T9_positions "$(val "select string_agg(position::text, ',' order by position) from portfolio_items")"

  if [ "$db" = after ]; then
    reset
    val "insert into messages(id,conversation_id,sender_user_id) values ('55555555-0000-0000-0000-000000000001','$CONVO','$U2'),('55555555-0000-0000-0000-000000000002','$CONVO','$U2'); insert into conversation_participants values ('$CONVO','$U1',null);" >/dev/null
    race T10 $U1 $U1 "select public.mark_conversation_read('$CONVO');" "select public.mark_conversation_read('$CONVO');"
    record T10_receipts "$(val 'select count(*) from read_receipts')"

    reset
    val "insert into dishes_draft(id,extraction_confidence) values ('$DRAFT',0.5);" >/dev/null
    race T11 $U1 $U1 "select public.bump_dish_draft_confidence('$DRAFT', 0.8);" "select public.bump_dish_draft_confidence('$DRAFT', 0.9);"
    record T11_bumps "$(val 'select confidence_bumps from dishes_draft')"
    record T11_confidence "$(val 'select extraction_confidence from dishes_draft')"

    val "truncate user_favourite_dishes, profile_favourite_dishes; insert into user_favourite_dishes values ('$U1','d1'),('$U1','d2');" >/dev/null
    race T12 $U1 $U1 "select app_private.set_profile_favourite_dishes(array['d1','d2']);" "select app_private.set_profile_favourite_dishes(array['d2','d1']);"
    record T12_pins "$(val "select string_agg(dish_id, ',' order by position) from profile_favourite_dishes")"

    reset
    val "insert into dishes(id, venue_id, availability_flags) values ('f1','vf',array['featured']),('f2','vf',array['featured']),('f3','vf','{}'),('f4','vf','{}');" >/dev/null
    race T13 $U1 $U2 \
      "set local role authenticated; update dishes set availability_flags = array['featured'] where id = 'f3';" \
      "set local role authenticated; update dishes set availability_flags = array['featured'] where id = 'f4';"
    record T13_featured "$(val "select count(*) from dishes where venue_id = 'vf' and availability_flags @> array['featured']")"

    reset
    val "insert into dishes(id) values ('d1');" >/dev/null
    race T14 $U1 $U1 \
      "select public.submit_review('{\"id\":\"88888888-0000-0000-0000-000000000001\",\"dish_id\":\"d1\",\"rating\":4}'::jsonb, '[{\"storage_path\":\"$U1/r/photo-0-a.jpg\"}]'::jsonb);" \
      "select public.submit_review('{\"id\":\"88888888-0000-0000-0000-000000000001\",\"dish_id\":\"d1\",\"rating\":4}'::jsonb, '[{\"storage_path\":\"$U1/r/photo-0-b.jpg\"}]'::jsonb);"
    record T14_reviews "$(val 'select count(*) from reviews')"
    record T14_photos "$(val 'select count(*) from review_photos')"

    local second_item=22222222-0000-0000-0000-000000000002
    val "insert into checklists values ('$PORTFOLIO','$U1'); insert into checklist_items(id,checklist_id,position) values ('$ITEM','$PORTFOLIO',0),('$second_item','$PORTFOLIO',1);" >/dev/null
    race T33 $U1 $U1 \
      "select app_private.reorder_checklist_items('$PORTFOLIO',array['$ITEM','$second_item']::uuid[]);" \
      "select app_private.reorder_checklist_items('$PORTFOLIO',array['$second_item','$ITEM']::uuid[]);"
    record T33_positions "$(val "select string_agg(position::text, ',' order by id) from checklist_items where checklist_id = '$PORTFOLIO'")"
    # These helper copies were inserted for T33. Remove them before the older
    # migration's full-schema rollback comparison.
    val "drop function app_private.reorder_checklist_items(uuid,uuid[]); drop function app_private.reorder_portfolio_items(uuid,uuid[],timestamp with time zone);" >/dev/null

  fi
}

# key=expected after the fix
EXPECTED="T1_errors=1
T2_errors=0
T2_like_count=2
T3_errors=0
T3_state=hidden
T4_errors=1
T4_corrections=10
T5_errors=0
T5_points=10
T6_errors=1
T6_active=6
T6_sort=0,1,2,3,4,5
T7_errors=0
T7_review_count=2
T7_rating_avg=4.00
T8_errors=0
T8_requests=1
T9_errors=0
T9_positions=0,1
T10_errors=0
T10_receipts=2
T11_errors=0
T11_bumps=2
T11_confidence=0.9
T12_errors=0
T12_pins=d2,d1
T13_errors=1
T13_featured=3
T14_errors=0
T14_reviews=1
T14_photos=1
T33_errors=0
T33_positions=1,0"

DESC="T1 two saves with the same expected version (second must be rejected)
T2 two likes at once (like_count)
T3 third and fourth report at once (post must be hidden)
T4 two corrections at once with one slot left of the daily cap
T5 two Food Cred awards at once under a cap of one a day
T6 two pins at once with one slot left of the 6-pin cap
T7 two reviews at once (review_count, rating_avg)
T8 double tap on delete account
T9 two list items added at once (positions)
T10 mark_conversation_read from two tabs
T11 two OCR confidence bumps at once
T12 two pinned-favourites saves at once (primary key / unique violation, final list)
T13 two merchants feature the 3rd and 4th dish of one stall at once (one refused, 3 featured)
T14 two submit_review calls with one review id (one review, photos attached once)
T15 two dish posts at once with one credited slot left of the daily cap of 6
T16 two likes at once from one person on two posts by the same author (one Trending row a day)
T17 a post deleted while someone likes it (no live points left on the deleted post)
T18 two leaderboard refreshes at once (no error, each person ranked once, each tier paid once)
T19 two refreshes at once after rank movement (one top ten Activity row per person a week)
T20 two week closes at once (one rank snapshot row per person)
T21 two dishes ranked at once by one person (both land in the ranking, neither overwrites the other)
T22 one post published twice at once (one live post with one set of media)
T23 one review submitted twice at once with two different entry ids (one linked portfolio entry)
T24 two dishes made the best of the same dish type at once (one best, the later one)
T25 two first awards of the week at once for one person (one league membership, both task rows)
T26 two people join a league cohort with one place left (the cohort stops at 30, one new cohort)
T27 two league week closes at once (one result per person, the tier moves once)
T28 a new week's first points while last week closes (the new membership takes the closed tier)
T29 points still in flight while their week closes (the close waits and counts them)
T30 points that reach the week lock after their week closed (they count in the current week)
T31 a refresh paying points (it holds the refresh lock) while last week closes (no deadlock)
T32 a late first award after a week closed with no players (it counts in the current week)"

if [ -n "${RACE_SHOW_BEFORE:-}" ]; then
  run_scenarios before "$WORK/before.txt"
  echo "--- before the fix (old function bodies; every line that differs from the expected value is a race):"
  while IFS= read -r line; do
    key=${line%%=*}; want=$(printf '%s\n' "$EXPECTED" | grep "^$key=" | cut -d= -f2-)
    [ "$line" = "$key=$want" ] && echo "  ok    $line" || echo "  RACE  $line   (expected $want)"
  done <"$WORK/before.txt"
fi

run_scenarios after "$WORK/after.txt"
echo "--- after the fix:"
fail=0
while IFS= read -r line; do
  key=${line%%=*}; want=$(printf '%s\n' "$EXPECTED" | grep "^$key=" | cut -d= -f2-)
  if [ "$line" = "$key=$want" ]; then echo "  ok    $line"; else echo "  FAIL  $line   (expected $want)"; fail=1; fi
done <"$WORK/after.txt"
missing=$(printf '%s\n' "$EXPECTED" | cut -d= -f1 | while read -r k; do grep -q "^$k=" "$WORK/after.txt" || echo "$k"; done)
if [ -n "$missing" ]; then echo "  FAIL  no result recorded for: $missing"; fail=1; fi
# The down migration must restore the old bodies exactly, and the up migration must re-apply.
"${PSQL[@]}" -d postgres -c "create database down template after" >/dev/null
PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" -d down -v ON_ERROR_STOP=1 \
  -f "$HERE/../rollbacks/${MIGRATION%.sql}.down.sql" >/dev/null || { echo "  FAIL  down migration failed to apply"; fail=1; }
bodies() { "${PSQL[@]}" -d "$1" -c "select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')=' || md5(p.prosrc) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','app_private') and p.proname not in ('mark_conversation_read','bump_dish_draft_confidence','enforce_popular_visitor_pin_limit','set_profile_favourite_dishes','enforce_merchant_dish_featured_cap','merchant_normalize_availability_flag','app_is_current_user_ops_admin','submit_review') order by 1"; }
if diff <(bodies before) <(bodies down) >/dev/null; then
  echo "  ok    down migration restores every function body"
else
  echo "  FAIL  down migration left different function bodies:"; diff <(bodies before) <(bodies down) | head; fail=1
fi
PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" -d down -v ON_ERROR_STOP=1 \
  -f "$HERE/../migrations/$MIGRATION" >/dev/null 2>&1 && echo "  ok    up migration re-applies after down" || { echo "  FAIL  up migration does not re-apply after down"; fail=1; }
# Leaderboards (20261107120000): the whole migration against its own stand-in tables.
LB_MIGRATION=20261107120000_food_portfolio_leaderboards
"${PSQL[@]}" -d postgres -c "create database lb" >/dev/null
"${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/leaderboard_stubs.sql" >/dev/null || exit 2
for pass in 1 2; do
  "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$LB_MIGRATION.sql" >/dev/null 2>&1 \
    || { echo "  FAIL  $LB_MIGRATION does not apply (pass $pass)"; fail=1; }
done
lb_val() { "${PSQL[@]}" -d lb -c "$1"; }
lb_race() { # key sqlA sqlB -> prints <key>_errors=<n>
  local a b
  a=$(mktemp) b=$(mktemp)
  ( "${PSQL[@]}" -d lb -c "begin;" -c "$2" -c "select pg_sleep($HOLD);" -c "commit;" 2>&1 | grep -i error | head -1 >"$a" ) &
  local pa=$!
  ( sleep 0.5; "${PSQL[@]}" -d lb -c "begin;" -c "$3" -c "select pg_sleep($HOLD);" -c "commit;" 2>&1 | grep -i error | head -1 >"$b" ) &
  local pb=$!
  wait $pa $pb
  local n=0
  [ -s "$a" ] && n=$((n + 1))
  [ -s "$b" ] && n=$((n + 1))
  echo "$1_errors=$n"
  rm -f "$a" "$b"
}
lb_reset() {
  lb_val "truncate leaderboard_events, leaderboard_standings, achievement_unlocks, post_likes, post_media, follows, reviews, posts cascade; delete from user_profiles; delete from auth.users;
    insert into auth.users(id) values ('$U1'),('$U2');
    insert into user_profiles(id) values ('$U1'),('$U2');
    insert into reviews(user_id) values ('$U2');" >/dev/null
}
LB_OUT="$WORK/leaderboards.txt"
: >"$LB_OUT"

lb_reset
lb_val "insert into leaderboard_events(user_id, kind, points, venue_id, created_at) select '$U1', 'post', 10, 'v' || g, now() - interval '2 hours' from generate_series(1, 5) g;
  insert into posts(id, author_id, venue_id) values ('$POST', '$U1', 'v8'), ('$ITEM', '$U1', 'v9');
  insert into post_media(post_id) values ('$POST'), ('$ITEM');" >/dev/null
lb_race T15 "update posts set status = 'published' where id = '$POST';" "update posts set status = 'published' where id = '$ITEM';" >>"$LB_OUT"
echo "T15_credited=$(lb_val "select count(*) from leaderboard_events where user_id = '$U1' and kind = 'post'")" >>"$LB_OUT"

lb_reset
lb_val "insert into posts(id, author_id, status, venue_id) values ('$POST', '$U1', 'published', 'v1'), ('$ITEM', '$U1', 'published', 'v2');" >/dev/null
lb_race T16 "insert into post_likes(post_id, user_id) values ('$POST', '$U2');" "insert into post_likes(post_id, user_id) values ('$ITEM', '$U2');" >>"$LB_OUT"
echo "T16_like_rows=$(lb_val "select count(*) from leaderboard_events where kind = 'like' and voided_at is null")" >>"$LB_OUT"

lb_reset
lb_val "insert into posts(id, author_id, status, venue_id) values ('$POST', '$U1', 'published', 'v1');" >/dev/null
lb_race T17 "update posts set status = 'deleted', deleted_at = now() where id = '$POST';" "insert into post_likes(post_id, user_id) values ('$POST', '$U2');" >>"$LB_OUT"
echo "T17_live_rows=$(lb_val "select count(*) from leaderboard_events where post_id = '$POST' and voided_at is null")" >>"$LB_OUT"

lb_reset
lb_val "insert into leaderboard_events(user_id, kind, points) values ('$U1', 'post', 10), ('$U2', 'post', 20);" >/dev/null
lb_race T18 "select app_private.refresh_leaderboards();" "select app_private.refresh_leaderboards();" >>"$LB_OUT"
echo "T18_standings=$(lb_val "select count(*) from leaderboard_standings")" >>"$LB_OUT"
echo "T18_achievement_rows=$(lb_val "select count(*) from leaderboard_events where kind = 'achievement'")" >>"$LB_OUT"

# Rank movement (20261108120000) on top of the leaderboards: top ten Activity rows and the
# weekly rank snapshot, each written once when two runs overlap.
RM_MIGRATION=20261108120000_leaderboard_rank_movement
lb_val "create table activity_events (id uuid primary key default gen_random_uuid(), recipient_id uuid not null references user_profiles(id) on delete cascade, actor_id uuid not null references user_profiles(id) on delete cascade, event_type text not null check (event_type in ('new_like', 'new_comment', 'new_reply', 'new_follower', 'follow_request')), target_type text not null, target_id uuid not null, read_at timestamptz, created_at timestamptz not null default now());" >/dev/null
for pass in 1 2; do
  "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$RM_MIGRATION.sql" >/dev/null 2>&1 \
    || { echo "  FAIL  $RM_MIGRATION does not apply (pass $pass)"; fail=1; }
done
lb_race T19 "select app_private.refresh_leaderboards();" "select app_private.refresh_leaderboards();" >>"$LB_OUT"
echo "T19_top_ten_rows=$(lb_val "select count(*) from activity_events where event_type = 'board_top_ten'")" >>"$LB_OUT"
RM_WEEK="date_trunc('week', now() at time zone 'Asia/Singapore')::date"
lb_race T20 "select app_private.close_leaderboard_week($RM_WEEK);" "select app_private.close_leaderboard_week($RM_WEEK);" >>"$LB_OUT"
echo "T20_snapshots=$(lb_val "select count(*) from leaderboard_rank_snapshots")" >>"$LB_OUT"

# Portfolio ranking (20261109150000): rank_portfolio_post is one UPDATE from the committed row.
RK_MIGRATION=20261109150000_portfolio_ranking
lb_val "alter table user_profiles add column pinned_post_ids uuid[] not null default '{}';" >/dev/null
for pass in 1 2; do
  "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$RK_MIGRATION.sql" >/dev/null 2>&1 \
    || { echo "  FAIL  $RK_MIGRATION does not apply (pass $pass)"; fail=1; }
done
RK1=44444444-0000-0000-0000-000000000001
RK2=44444444-0000-0000-0000-000000000002
lb_val "insert into posts(id, author_id, status, venue_id, dish_id) values ('$RK1', '$U1', 'published', 'v1', 'd1'), ('$RK2', '$U1', 'published', 'v1', 'd2');" >/dev/null
lb_race T21 "select set_config('request.jwt.claim.sub', '$U1', true); select app_private.rank_portfolio_post('$RK1', 1);" "select set_config('request.jwt.claim.sub', '$U1', true); select app_private.rank_portfolio_post('$RK2', 1);" >>"$LB_OUT"
echo "T21_ranked=$(lb_val "select cardinality(pinned_post_ids) from user_profiles where id = '$U1'")" >>"$LB_OUT"

# Post publish gate (20261110120000): publish_post and submit_review with a portfolio entry, each
# serialised so a double tap or a retry makes one post (and one entry per review).
PG_MIGRATION=20261110120000_post_publish_gate
lb_val "create schema if not exists storage;
  create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb);
  alter table posts add column if not exists post_type text, add column if not exists building_id text, add column if not exists review_id uuid references reviews(id) on delete set null, add column if not exists updated_at timestamptz;
  alter table post_media add column if not exists storage_bucket text, add column if not exists public_url text, add column if not exists mime_type text, add column if not exists size_bytes bigint;
  alter table reviews add column if not exists venue_id text, add column if not exists tags text[], add column if not exists would_recommend boolean;
  create table if not exists review_photos (id uuid primary key default gen_random_uuid(), review_id uuid references reviews(id) on delete cascade, url text, storage_bucket text, storage_path text, thumb_path text, sort_order int);" >/dev/null
for pass in 1 2; do
  "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$PG_MIGRATION.sql" >/dev/null 2>&1 \
    || { echo "  FAIL  $PG_MIGRATION does not apply (pass $pass)"; fail=1; }
done
PP1=55555555-0000-0000-0000-000000000001
PP2=55555555-0000-0000-0000-000000000002
PP3=55555555-0000-0000-0000-000000000003
PR1=66666666-0000-0000-0000-0000000000a1
lb_val "insert into storage.objects(bucket_id, name, metadata) values
    ('post-media', '$U1/$PP1/a.jpg', '{\"mimetype\": \"image/jpeg\"}'),
    ('post-media', '$U1/$PP2/a.jpg', '{\"mimetype\": \"image/jpeg\"}'),
    ('post-media', '$U1/$PP3/a.jpg', '{\"mimetype\": \"image/jpeg\"}');
  select public.record_photo_safety_checks('$U1', 'post-media', jsonb_build_array(
    jsonb_build_object('path', '$U1/$PP1/a.jpg', 'status', 'clear'),
    jsonb_build_object('path', '$U1/$PP2/a.jpg', 'status', 'clear'),
    jsonb_build_object('path', '$U1/$PP3/a.jpg', 'status', 'clear')));" >/dev/null
PUB1="select set_config('request.jwt.claim.sub', '$U1', true); select public.publish_post('{\"id\": \"$PP1\", \"venue_id\": \"v3\"}', '[{\"storage_path\": \"$U1/$PP1/a.jpg\", \"media_type\": \"image\"}]');"
lb_race T22 "$PUB1" "$PUB1" >>"$LB_OUT"
echo "T22_posts=$(lb_val "select count(*) from posts where id = '$PP1' and status = 'published'")_$(lb_val "select count(*) from post_media where post_id = '$PP1'")" >>"$LB_OUT"
REV() { echo "select set_config('request.jwt.claim.sub', '$U1', true); select public.submit_review('{\"id\": \"$PR1\", \"dish_id\": \"d1\", \"venue_id\": \"v4\", \"rating\": 5}', '[{\"storage_path\": \"$U1/r/x.jpg\"}]', '{\"post\": {\"id\": \"$1\"}, \"media\": [{\"storage_path\": \"$U1/$1/a.jpg\", \"media_type\": \"image\"}]}');"; }
lb_race T23 "$(REV $PP2)" "$(REV $PP3)" >>"$LB_OUT"
echo "T23_entries=$(lb_val "select count(*) from posts where review_id = '$PR1' and deleted_at is null")" >>"$LB_OUT"

# Portfolio picks (20261111090000): two picks for the same dish type at once leave one best.
# The read functions are SQL over tables these stand-ins do not have, so bodies are not checked.
PK_MIGRATION=20261111090000_portfolio_picks
lb_val "alter table dishes add column if not exists food_type text;
  insert into dishes(id, name, food_type) values ('dpk1', 'laksa a', 'Laksa'), ('dpk2', 'laksa b', 'Laksa');" >/dev/null
for pass in 1 2; do
  PGOPTIONS='-c check_function_bodies=off' "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$PK_MIGRATION.sql" >/dev/null 2>&1 \
    || { echo "  FAIL  $PK_MIGRATION does not apply (pass $pass)"; fail=1; }
done
PK1=77777777-0000-0000-0000-000000000001
PK2=77777777-0000-0000-0000-000000000002
lb_val "insert into posts(id, author_id, status, venue_id, dish_id) values ('$PK1', '$U1', 'published', 'v5', 'dpk1'), ('$PK2', '$U1', 'published', 'v5', 'dpk2');" >/dev/null
PICK() { echo "select set_config('request.jwt.claim.sub', '$U1', true); select public.set_portfolio_pick('$1', 'dish_type');"; }
lb_race T24 "$(PICK $PK1)" "$(PICK $PK2)" >>"$LB_OUT"
echo "T24_bests=$(lb_val "select count(*) from portfolio_picks where user_id = '$U1' and kind = 'dish_type' and slot = 'Laksa'")" >>"$LB_OUT"

# Ranking cleanup (20261111120000): applies twice, drops the column and the RPCs, takes the rank
# branch out of submit_review; the down puts all of it back and the up re-applies. Ends at "down"
# so the ranking down/up checks below still find the column.
DR_MIGRATION=20261111120000_drop_portfolio_ranking
DR_RPCS="proname in ('set_pinned_posts', 'rank_portfolio_post', 'get_my_portfolio_ranking', 'get_review_portfolio_ranks')"
DR_HAS_COL="select count(*) from information_schema.columns where table_name = 'user_profiles' and column_name = 'pinned_post_ids'"
DR_RANKS="select count(*) from pg_proc where proname = 'submit_review' and prosrc like '%rank_portfolio_post%'"
lb_val "update user_profiles set pinned_post_ids = array['$RK2'::uuid] where id = '$U1'" >/dev/null
"${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$DR_MIGRATION.sql" >/dev/null 2>&1 \
  && "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$DR_MIGRATION.sql" >/dev/null 2>&1 \
  && [ "$(lb_val "$DR_HAS_COL")" = 0 ] \
  && [ "$(lb_val "select count(*) from pg_proc where $DR_RPCS")" = 0 ] \
  && [ "$(lb_val "$DR_RANKS")" = 0 ] \
  && PGOPTIONS='-c check_function_bodies=off' "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../rollbacks/$DR_MIGRATION.down.sql" >/dev/null 2>&1 \
  && [ "$(lb_val "$DR_HAS_COL")" = 1 ] \
  && [ "$(lb_val "select pinned_post_ids = array['$RK2'::uuid] from user_profiles where id = '$U1'")" = t ] \
  && [ "$(lb_val "select count(*) from pg_proc where $DR_RPCS")" = 8 ] \
  && [ "$(lb_val "$DR_RANKS")" = 1 ] \
  && "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$DR_MIGRATION.sql" >/dev/null 2>&1 \
  && PGOPTIONS='-c check_function_bodies=off' "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../rollbacks/$DR_MIGRATION.down.sql" >/dev/null 2>&1 \
  && echo "  ok    ranking cleanup drops the column and RPCs, the down restores them with their values" \
  || { echo "  FAIL  ranking cleanup up/down migration"; fail=1; }

# Weekly leagues (20261127150000) on top of the boards.
LG_MIGRATION=20261127150000_weekly_leagues
lb_val "create table if not exists user_food_cred (user_id uuid primary key references user_profiles(id) on delete cascade, total_points integer not null default 0 check (total_points >= 0), level_index integer not null default 0, updated_at timestamptz not null default now());
  create table if not exists food_cred_events (id uuid primary key default gen_random_uuid(), user_id uuid not null references user_profiles(id) on delete cascade, source_action text not null, points integer not null check (points >= 0), related_entity_id text, related_entity_type text, created_at timestamptz not null default now());
  create table if not exists user_stall_interactions (user_id uuid not null references user_profiles(id) on delete cascade, stall_id text not null, is_saved boolean not null default false, is_tried boolean not null default false, tried_at timestamptz, updated_at timestamptz not null default now(), primary key (user_id, stall_id));
" >/dev/null
for m in "$LG_MIGRATION"; do
  for pass in 1 2; do
    PGOPTIONS='-c check_function_bodies=off' "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$m.sql" >/dev/null 2>&1 \
      || { echo "  FAIL  $m does not apply (pass $pass)"; fail=1; }
  done
done
lg_reset() {
  lb_val "truncate league_week_results, league_user_tiers, league_memberships, league_cohorts, food_cred_events, user_food_cred, user_stall_interactions, leaderboard_events, leaderboard_week_results, leaderboard_rank_snapshots, app_private.league_closed_weeks cascade;" >/dev/null
}
lg_reset
lb_race T25 "insert into food_cred_events(user_id, source_action, points) values ('$U1', 'stall_saved', 2);" "insert into food_cred_events(user_id, source_action, points) values ('$U1', 'review_created', 15);" >>"$LB_OUT"
echo "T25_memberships=$(lb_val "select count(*) from league_memberships where user_id = '$U1'")_$(lb_val "select count(*) from leaderboard_events where user_id = '$U1' and kind = 'task'")" >>"$LB_OUT"
echo "T25_status=$(lb_val "select set_config('request.jwt.claim.sub', '$U1', false); select tier || '_' || is_member || '_' || rank || '_' || week_points || '_' || points_to_promotion || '_' || cohort_size || '_' || (week_ends_at > now()) from public.get_my_league_status()" | tail -1)" >>"$LB_OUT"

lg_reset
lb_val "insert into auth.users(id) select ('99999999-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid from generate_series(1, 29) g on conflict do nothing;
  insert into user_profiles(id) select ('99999999-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid from generate_series(1, 29) g on conflict do nothing;
  insert into food_cred_events(user_id, source_action, points) select ('99999999-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, 'stall_saved', 2 from generate_series(1, 29) g;" >/dev/null
lb_race T26 "insert into food_cred_events(user_id, source_action, points) values ('$U1', 'stall_saved', 2);" "insert into food_cred_events(user_id, source_action, points) values ('$U2', 'stall_saved', 2);" >>"$LB_OUT"
echo "T26_cohorts=$(lb_val "select count(*) || '_' || max(member_count) || '_' || bool_and(member_count = (select count(*) from league_memberships m where m.cohort_id = c.id)) from league_cohorts c")" >>"$LB_OUT"

lg_reset
LG_WEEK="(date_trunc('week', now() at time zone 'Asia/Singapore')::date - 7)"
lb_val "insert into leaderboard_events(user_id, kind, points, created_at) values ('$U1', 'task', 20, (($LG_WEEK)::timestamp + interval '1 day') at time zone 'Asia/Singapore'), ('$U2', 'task', 5, (($LG_WEEK)::timestamp + interval '2 days') at time zone 'Asia/Singapore');" >/dev/null
lb_race T27 "select app_private.close_leaderboard_week($LG_WEEK);" "select app_private.close_leaderboard_week($LG_WEEK);" >>"$LB_OUT"
echo "T27_results=$(lb_val "select count(*) from league_week_results")_$(lb_val "select tier from league_user_tiers where user_id = '$U1'")" >>"$LB_OUT"

lg_reset
lb_val "insert into leaderboard_events(user_id, kind, points, created_at) values ('$U1', 'task', 20, (($LG_WEEK)::timestamp + interval '1 day') at time zone 'Asia/Singapore');" >/dev/null
lb_race T28 "select app_private.close_leaderboard_week($LG_WEEK);" "insert into food_cred_events(user_id, source_action, points) values ('$U1', 'stall_saved', 2);" >>"$LB_OUT"
echo "T28_tier=$(lb_val "select count(*) from league_week_results")_$(lb_val "select tier from league_memberships where user_id = '$U1' and week_start = date_trunc('week', now() at time zone 'Asia/Singapore')::date")" >>"$LB_OUT"

lg_reset
lb_val "update user_profiles set created_at = now() - interval '30 days' where id = '$U1';" >/dev/null
lb_val "select app_private.join_league_week('$U1', (($LG_WEEK)::timestamp + interval '1 day') at time zone 'Asia/Singapore');" >/dev/null
lb_race T29 "insert into leaderboard_events(user_id, kind, points, created_at) values ('$U1', 'task', 20, (($LG_WEEK)::timestamp + interval '1 day') at time zone 'Asia/Singapore');" "select app_private.close_leaderboard_week($LG_WEEK);" >>"$LB_OUT"
echo "T29_counted=$(lb_val "select score || '_' || outcome from league_week_results where user_id = '$U1'")" >>"$LB_OUT"
echo "T29_board=$(lb_val "select score from leaderboard_week_results where board = 'active' and user_id = '$U1'")_$(lb_val "select score from leaderboard_rank_snapshots where user_id = '$U1'")" >>"$LB_OUT"

lg_reset
lb_val "insert into leaderboard_events(user_id, kind, points, created_at) values ('$U1', 'task', 20, (($LG_WEEK)::timestamp + interval '1 day') at time zone 'Asia/Singapore');" >/dev/null
lb_race T30 "select app_private.close_leaderboard_week($LG_WEEK);" "insert into leaderboard_events(user_id, kind, points, created_at) values ('$U1', 'task', 7, (($LG_WEEK)::timestamp + interval '2 days') at time zone 'Asia/Singapore');" >>"$LB_OUT"
echo "T30_late=$(lb_val "select score from league_week_results where user_id = '$U1'")_$(lb_val "select count(*) from leaderboard_events where user_id = '$U1' and created_at < (($LG_WEEK) + 7)::timestamp at time zone 'Asia/Singapore'")_$(lb_val "select count(*) from league_memberships where user_id = '$U1' and week_start = date_trunc('week', now() at time zone 'Asia/Singapore')::date")_$(lb_val "select count(*) from leaderboard_events where user_id = '$U1' and points = 7 and date_trunc('week', created_at at time zone 'Asia/Singapore') = date_trunc('week', now() at time zone 'Asia/Singapore')")" >>"$LB_OUT"

lg_reset
lb_val "insert into leaderboard_events(user_id, kind, points, created_at) values ('$U1', 'task', 20, (($LG_WEEK)::timestamp + interval '1 day') at time zone 'Asia/Singapore');" >/dev/null
lb_race T31 "select pg_advisory_xact_lock(hashtextextended('leaderboard:refresh', 0)); select pg_sleep(1); insert into leaderboard_events(user_id, kind, points) values ('$U1', 'task', 5);" "select app_private.close_leaderboard_week($LG_WEEK);" >>"$LB_OUT"
echo "T31_closed=$(lb_val "select count(*) from league_week_results where user_id = '$U1'")_$(lb_val "select tier from league_memberships where user_id = '$U1' and week_start = date_trunc('week', now() at time zone 'Asia/Singapore')::date")" >>"$LB_OUT"

lg_reset
lb_race T32 "select app_private.close_leaderboard_week($LG_WEEK);" "insert into leaderboard_events(user_id, kind, points, created_at) values ('$U1', 'task', 7, (($LG_WEEK)::timestamp + interval '2 days') at time zone 'Asia/Singapore');" >>"$LB_OUT"
echo "T32_empty=$(lb_val "select count(*) from league_memberships where user_id = '$U1' and week_start = $LG_WEEK")_$(lb_val "select count(*) from league_memberships where user_id = '$U1' and week_start = date_trunc('week', now() at time zone 'Asia/Singapore')::date")_$(lb_val "select count(*) from leaderboard_events where user_id = '$U1' and created_at < (($LG_WEEK) + 7)::timestamp at time zone 'Asia/Singapore'")" >>"$LB_OUT"

# Two check-ins for the same stall and day must create one visit and one award.
VISIT_MIGRATION=20261128124000_verified_passport_and_leaderboard
lg_reset
"${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/passport_visit.sql" >/dev/null || exit 2
PGOPTIONS='-c check_function_bodies=off' "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$VISIT_MIGRATION.sql" >/dev/null || exit 2
"${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../smoke/verified_passport_and_leaderboard.sql" >/dev/null || exit 2
VISIT_SQL="select set_config('request.jwt.claim.sub', '$U1', true); select public.record_verified_passport_visit('$U1', 'race-passport-stall', 1.3404, 103.709, 10, now());"
lb_race PASSPORT_VISIT "$VISIT_SQL" "$VISIT_SQL" >>"$LB_OUT"
echo "PASSPORT_VISIT_awards=$(lb_val "select count(*) || '_' || sum(v.points) from app_private.verified_passport_visits v join public.leaderboard_events e on e.id = v.awarded_event_id where e.venue_id = 'race-passport-stall'")" >>"$LB_OUT"
MOMENT_SQL="select set_config('request.jwt.claim.sub', '$U1', true); select public.claim_passport_moments('$U1', array['stamp:race-passport-1']);"
lb_race PASSPORT_MOMENT "$MOMENT_SQL" "$MOMENT_SQL" >>"$LB_OUT"
echo "PASSPORT_MOMENT_unlocks=$(lb_val "select count(*) from app_private.passport_moments")" >>"$LB_OUT"
PGOPTIONS='-c check_function_bodies=off' "${PSQL[@]}" -d lb -1 -v ON_ERROR_STOP=1 -f "$HERE/../rollbacks/$VISIT_MIGRATION.down.sql" >/dev/null || exit 2
[ "$(lb_val "select count(*) from public.leaderboard_events where venue_id = 'race-passport-stall'")" = 0 ] \
  && [ "$(lb_val "select to_regclass('app_private.verified_passport_visits') is null")" = t ] \
  || { echo "  FAIL  Passport rollback retains verified visit state"; fail=1; }


PGOPTIONS='-c check_function_bodies=off' "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../rollbacks/$LG_MIGRATION.down.sql" >/dev/null 2>&1 \
  && [ "$(lb_val "select count(*) from pg_proc where proname like '%league%'")" = 0 ] \
  && [ "$(lb_val "select to_regclass('public.league_cohorts') is null")" = t ] \
  && [ "$(lb_val "select count(*) from information_schema.columns where table_name = 'leaderboard_events' and column_name = 'food_cred_event_id'")" = 0 ] \
  && PGOPTIONS='-c check_function_bodies=off' "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$LG_MIGRATION.sql" >/dev/null 2>&1 \
  && PGOPTIONS='-c check_function_bodies=off' "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../rollbacks/$LG_MIGRATION.down.sql" >/dev/null 2>&1 \
  && echo "  ok    weekly leagues down migration removes its tables and functions and re-applies after up" \
  || { echo "  FAIL  weekly leagues down/up migration"; fail=1; }

LB_EXPECTED="T15_errors=0
T15_credited=6
T16_errors=0
T16_like_rows=1
T17_errors=0
T17_live_rows=0
T18_errors=0
T18_standings=4
T18_achievement_rows=2
T19_errors=0
T19_top_ten_rows=2
T20_errors=0
T20_snapshots=2
T21_errors=0
T21_ranked=2
T22_errors=0
T22_posts=1_1
T23_errors=0
T23_entries=1
T24_errors=0
T24_bests=1
T25_errors=0
T25_memberships=1_2
T25_status=1_true_1_17.00_0_1_true
T26_errors=0
T26_cohorts=2_30_true
T27_errors=0
T27_results=2_2
T28_errors=0
T28_tier=1_2
T29_errors=0
T29_counted=20.00_promoted
T29_board=20.00_20.00
T30_errors=0
T30_late=20.00_1_1_1
T31_errors=0
T31_closed=1_2
T32_errors=0
T32_empty=0_1_0
PASSPORT_VISIT_errors=0
PASSPORT_VISIT_awards=1_5.00
PASSPORT_MOMENT_errors=0
PASSPORT_MOMENT_unlocks=1"
echo "--- leaderboards:"
while IFS= read -r line; do
  key=${line%%=*}; want=$(printf '%s\n' "$LB_EXPECTED" | grep "^$key=" | cut -d= -f2-)
  if [ "$line" = "$key=$want" ]; then echo "  ok    $line"; else echo "  FAIL  $line   (expected $want)"; fail=1; fi
done <"$LB_OUT"
[ "$(wc -l <"$LB_OUT")" = "$(printf '%s\n' "$LB_EXPECTED" | wc -l)" ] || { echo "  FAIL  leaderboard results missing"; fail=1; }
"${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../rollbacks/$PK_MIGRATION.down.sql" >/dev/null 2>&1 \
  && [ "$(lb_val "select to_regclass('public.portfolio_picks') is null")" = t ] \
  && [ "$(lb_val "select count(*) from pg_proc where prosrc like '%visibility = ''private''%' and proname in ('credit_post_board_points', 'void_post_board_points', 'publish_post_core')")" = 0 ] \
  && PGOPTIONS='-c check_function_bodies=off' "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$PK_MIGRATION.sql" >/dev/null 2>&1 \
  && "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../rollbacks/$PK_MIGRATION.down.sql" >/dev/null 2>&1 \
  && echo "  ok    portfolio picks down migration restores the board triggers and re-applies after up" \
  || { echo "  FAIL  portfolio picks down/up migration"; fail=1; }
"${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../rollbacks/$RK_MIGRATION.down.sql" >/dev/null 2>&1 \
  && [ "$(lb_val "select count(*) from pg_proc where proname in ('rank_portfolio_post', 'get_review_portfolio_ranks', 'get_my_portfolio_ranking')")" = 0 ] \
  && "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$RK_MIGRATION.sql" >/dev/null 2>&1 \
  && "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../rollbacks/$RK_MIGRATION.down.sql" >/dev/null 2>&1 \
  && echo "  ok    portfolio ranking down migration removes its RPCs and re-applies after up" \
  || { echo "  FAIL  portfolio ranking down/up migration"; fail=1; }
"${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../rollbacks/$RM_MIGRATION.down.sql" >/dev/null 2>&1 \
  && [ "$(lb_val "select count(*) from pg_proc where proname = 'get_my_rank_movement'")" = 0 ] \
  && [ "$(lb_val "select count(*) from activity_events where event_type = 'board_top_ten'")" = 0 ] \
  && [ "$(lb_val "select to_regclass('public.leaderboard_rank_snapshots') is null")" = t ] \
  && echo "  ok    rank movement down migration removes its table, rows and RPC" \
  || { echo "  FAIL  rank movement down migration"; fail=1; }
"${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$RM_MIGRATION.sql" >/dev/null 2>&1 \
  && "${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../rollbacks/$RM_MIGRATION.down.sql" >/dev/null 2>&1 \
  && echo "  ok    rank movement up migration re-applies after down" \
  || { echo "  FAIL  rank movement up migration does not re-apply after down"; fail=1; }
"${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../rollbacks/$LB_MIGRATION.down.sql" >/dev/null 2>&1 \
  && [ "$(lb_val "select count(*) from pg_proc where proname like '%board%'")" = 0 ] \
  && echo "  ok    leaderboard down migration removes every function" \
  || { echo "  FAIL  leaderboard down migration"; fail=1; }
"${PSQL[@]}" -d lb -v ON_ERROR_STOP=1 -f "$HERE/../migrations/$LB_MIGRATION.sql" >/dev/null 2>&1 \
  && echo "  ok    leaderboard up migration re-applies after down" \
  || { echo "  FAIL  leaderboard up migration does not re-apply after down"; fail=1; }

# The helpers share the existing cluster and use their own database.
source "$HERE/profile_identity_checks.sh"
if run_profile_identity_checks; then
  echo "  ok    profile handles have one race winner, attribution is idempotent, and rollback re-applies"
else
  echo "  FAIL  profile handle/identity scenarios"
  fail=1
fi

echo
printf '%s\n' "$DESC"
[ "$fail" = 0 ] && echo "All race checks passed." || echo "Race checks FAILED."
exit "$fail"
