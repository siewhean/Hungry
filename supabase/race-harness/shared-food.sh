# Loaded by run.sh against its throwaway cluster. No hosted databases are used.
run_shared_food_checks() {
  local migration=20261127120000_save_shared_food
  local u1=00000000-0000-1127-d000-000000000001
  local request_a=00000000-0000-1127-e000-000000000001
  local request_b=00000000-0000-1127-e000-000000000002
  local url=https://www.instagram.com/reel/Concurrent/
  local auth_sql
  local save_a save_b confirm source_id session_one session_two

  "${PSQL[@]}" -v ON_ERROR_STOP=1 -d postgres -c "create database shared_food" >/dev/null || return 1
  local db=("${PSQL[@]}" -v ON_ERROR_STOP=1 -d shared_food)
  "${db[@]}" -f "$HERE/shared-food-stubs.sql" >/dev/null || return 1

  # Load the real source-eligibility, owner-deactivation and active-release helpers.
  awk '/^create or replace function public.catalog_menu_is_displayable\(/{p=1} p{print} p&&/^\$\$;/{exit}' \
    "$HERE/../migrations/20260610120000_catalog_display_provenance_guardrails.sql" \
    | "${db[@]}" || return 1
  awk '/^create or replace function app_private.account_is_deactivated\(/{p=1} p{print} p&&/^\$\$;/{exit}' \
    "$HERE/../migrations/20261022100000_account_deactivation_on_deletion_request.sql" \
    | "${db[@]}" || return 1
  awk '/^create or replace function public.catalog_raw_release_for_read\(/{p=1} p{print} p&&/^\$\$;/{exit}' \
    "$HERE/../migrations/20260713120000_versioned_raw_catalog_reads.sql" \
    | "${db[@]}" || return 1

  "${db[@]}" -f "$HERE/../migrations/$migration.sql" >/dev/null || return 1
  "${db[@]}" -f "$HERE/../smoke/save_shared_food.sql" >/dev/null || return 1
  "${db[@]}" -f "$HERE/../rollbacks/$migration.down.sql" >/dev/null || return 1
  "${db[@]}" -f "$HERE/../migrations/$migration.sql" >/dev/null || return 1

  "${db[@]}" -c "insert into auth.users(id) values ('$u1');" >/dev/null || return 1
  auth_sql="set local role authenticated; select set_config('request.jwt.claim.sub', '$u1', true);"
  save_a="select public.save_shared_food('$u1', '$request_a', '$url', '$url', 'First note');"
  save_b="select public.save_shared_food('$u1', '$request_b', '$url', '$url', 'Second note');"

  "${db[@]}" -c "begin; $auth_sql $save_a select pg_sleep($HOLD); commit;" >/dev/null &
  session_one=$!
  sleep 0.25
  "${db[@]}" -c "begin; $auth_sql $save_b commit;" >/dev/null &
  session_two=$!
  wait "$session_one" || return 1
  wait "$session_two" || return 1

  [ "$("${db[@]}" -c "select count(*) from app_private.shared_food_imports where user_id = '$u1';")" = 1 ] \
    && [ "$("${db[@]}" -c "select count(*) from app_private.shared_food_receipts where user_id = '$u1';")" = 2 ] \
    || return 1

  source_id=$("${db[@]}" -c "select id from app_private.shared_food_imports where user_id = '$u1';") || return 1

  "${db[@]}" <<'SQL' >/dev/null || return 1
insert into public.venues(id, name) values ('overlap-venue', 'Overlap Venue');
insert into public.dishes(id, venue_id, name, menu_approved_for_display, menu_rights_status)
values ('overlap-dish', 'overlap-venue', 'Overlap Dish', true, 'operator_owned');
insert into public.catalog_releases(id, status, activated_at)
values ('00000000-0000-1127-c000-000000000002', 'active', now());
insert into public.catalog_raw_venue_cards(release_id, id) values
  ('00000000-0000-1127-c000-000000000002', 'overlap-venue');
insert into public.catalog_raw_dish_cards(release_id, id, venue_id) values
  ('00000000-0000-1127-c000-000000000002', 'overlap-dish', 'overlap-venue');
SQL
  confirm="select public.confirm_shared_food('$u1', '$source_id', 1, 'overlap-venue', 'overlap-dish');"
  "${db[@]}" -c "begin; $auth_sql $confirm select pg_sleep($HOLD); commit;" >/dev/null &
  session_one=$!
  sleep 0.25
  "${db[@]}" -c "begin; $auth_sql $confirm commit;" >/dev/null &
  session_two=$!
  wait "$session_one" || return 1
  wait "$session_two" || return 1

  [ "$("${db[@]}" -c "select revision from app_private.shared_food_imports where id = '$source_id';")" = 2 ] \
    && [ "$("${db[@]}" -c "select count(*) from public.user_stall_interactions where user_id = '$u1' and is_saved;")" = 1 ] \
    && [ "$("${db[@]}" -c "select count(*) from public.user_favourite_dishes where user_id = '$u1';")" = 1 ] \
    || return 1

  "${db[@]}" -c "begin; $auth_sql select public.delete_shared_food('$u1', '$source_id'); select pg_sleep($HOLD); commit;" >/dev/null &
  session_one=$!
  sleep 0.25
  "${db[@]}" -c "begin; $auth_sql $save_b commit;" >/dev/null &
  session_two=$!
  wait "$session_one" || return 1
  wait "$session_two" || return 1

  [ "$("${db[@]}" -c "select count(*) from app_private.shared_food_imports where user_id = '$u1';")" = 0 ] \
    && [ "$("${db[@]}" -c "select count(*) from app_private.shared_food_receipts where user_id = '$u1' and import_id is null and fingerprint is null;")" = 2 ] \
    || return 1

  # With user data, the down migration moves the private tables intact.
  "${db[@]}" -f "$HERE/../rollbacks/$migration.down.sql" >/dev/null || return 1
  [ "$("${db[@]}" -c "select count(*) from rollback_archive.shared_food_receipts where user_id = '$u1';")" = 2 ] || return 1
  "${db[@]}" -f "$HERE/../migrations/$migration.sql" >/dev/null || return 1
  [ "$("${db[@]}" -c "select count(*) from app_private.shared_food_receipts where user_id = '$u1';")" = 2 ] || return 1
  echo "  ok    shared food SQL smoke, up/down/up, concurrent URL dedup, confirmation and deletion replay"
}
