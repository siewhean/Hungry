# Sourced by run.sh inside the disposable cluster.
run_profile_identity_checks() {
  local migration="20261128130000_unique_handles_and_invites"
  local query=("${PSQL[@]}" -d profile_identity -v ON_ERROR_STOP=1)
  "${PSQL[@]}" -d postgres -v ON_ERROR_STOP=1 -c 'create database profile_identity' >/dev/null &&
    "${query[@]}" -f "$HERE/profile_identity_stubs.sql" >/dev/null &&
    "${query[@]}" -f "$HERE/../migrations/$migration.sql" >/dev/null &&
    "${query[@]}" -f "$HERE/../smoke/unique_handles_and_invites.sql" >/dev/null || return 1

  # Both claim the same normalized handle with overlapping transactions. Either
  # claimant can win. The unique index returns one clean, actionable conflict.
  "${query[@]}" -c "begin; set local role authenticated; select set_config('request.jwt.claim.sub','$U1',true); select public.claim_profile_handle('SiewHean'); select pg_sleep($HOLD); commit;" >"$WORK/handle-a" &
  local claimant_a=$!
  "${query[@]}" -c "begin; set local role authenticated; select set_config('request.jwt.claim.sub','$U2',true); select public.claim_profile_handle('siewhean'); select pg_sleep($HOLD); commit;" >"$WORK/handle-b" &
  local claimant_b=$!
  wait "$claimant_a" && wait "$claimant_b" || return 1
  local outcomes
  outcomes=$(awk '/^(saved|handle_taken)$/' "$WORK/handle-a" "$WORK/handle-b" | sort)
  [ "$outcomes" = "$(printf 'handle_taken\nsaved')" ] || return 1

  local inviter_id
  inviter_id=$("${query[@]}" -c "select id from user_profiles where handle::text = 'siewhean'")
  [ -n "$inviter_id" ] || return 1
  [ "$("${query[@]}" -c "set role anon; select count(*) from public.find_public_profile_by_handle('SIEWHEAN')")" = 1 ] || return 1
  [ "$("${query[@]}" -c "begin; set local role authenticated; select set_config('request.jwt.claim.sub','$inviter_id',true); select public.claim_profile_handle('newhandle'); commit;" | tail -1)" = rename_cooldown ] || return 1

  local result
  result=$("${query[@]}" -c "begin; set local role authenticated; select set_config('request.jwt.claim.sub','$U3',true); select public.redeem_profile_invite('$inviter_id'); select public.redeem_profile_invite('$inviter_id'); commit;")
  [ "$(printf '%s\n' "$result" | awk '/^credited$/{n++} END {print n}')" = 2 ] || return 1
  [ "$("${query[@]}" -c 'select count(*) from invite_credits')" = 1 ] || return 1
  "${query[@]}" -c "insert into privacy_settings values ('$inviter_id','private')" >/dev/null || return 1
  [ "$("${query[@]}" -c "set role anon; select count(*) from public.find_public_profile_by_handle('siewhean')")" = 0 ] || return 1

  "${query[@]}" -1 -f "$HERE/../rollbacks/$migration.down.sql" >/dev/null &&
    "${query[@]}" -f "$HERE/../migrations/$migration.sql" >/dev/null &&
    "${query[@]}" -f "$HERE/../smoke/unique_handles_and_invites.sql" >/dev/null
}
