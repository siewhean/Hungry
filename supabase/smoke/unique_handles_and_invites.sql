do $$
begin
  if not has_function_privilege('anon', 'public.find_public_profile_by_handle(text)', 'execute')
    or has_function_privilege('anon', 'public.claim_profile_handle(text,boolean)', 'execute')
    or has_function_privilege('anon', 'public.redeem_profile_invite(uuid)', 'execute')
    or has_table_privilege('authenticated', 'public.invite_credits', 'insert')
    or has_column_privilege('authenticated', 'public.user_profiles', 'handle', 'update')
    or has_column_privilege('authenticated', 'public.user_profiles', 'invited_by_user_id', 'insert')
    or not exists (select 1 from pg_indexes
      where schemaname = 'public' and indexname = 'user_profiles_handle_lower_key')
    or (select count(*) from app_private.request_rate_rules where route in (
      'rpc/find_public_profile_by_handle', 'rpc/claim_profile_handle', 'rpc/redeem_profile_invite'
    )) <> 3 then
    raise exception 'Profile handles and invites are missing a permission, unique index or rate-limit contract';
  end if;
end;
$$;
