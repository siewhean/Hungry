-- Smoke test for 20261218140000_fix_visibility_security_and_guest_lists
do $$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'get_public_user_portfolios'
  ) then
    raise exception 'get_public_user_portfolios function missing';
  end if;
end $$;
