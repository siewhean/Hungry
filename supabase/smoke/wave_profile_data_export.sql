begin;
select set_config('request.jwt.claim.sub', '00000000-0000-2813-b000-000000000011', true);
do $$
declare
  v_result jsonb := app_private.export_my_data();
begin
  if not ((v_result -> 'data') ?& array['feedback', 'notificationReceipts', 'inviteCredits',
    'verifiedVisits', 'passportMoments', 'leaderboardOptedOut', 'dishIntentVersions']) then
    raise exception 'Wave data export categories are missing';
  end if;
end;
$$;
rollback;
