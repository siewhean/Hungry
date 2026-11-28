begin;
insert into auth.users (id, email)
values ('00000000-0000-2813-b000-000000000001', 'offline-intent-smoke@example.test');
insert into public.user_profiles(id, display_name)
values ('00000000-0000-2813-b000-000000000001', 'Offline Intent Smoke')
on conflict (id) do nothing;

select set_config('request.jwt.claim.sub','00000000-0000-2813-b000-000000000001',true);
set local role authenticated;
do $$
declare
  owner_id constant uuid := '00000000-0000-2813-b000-000000000001';
  newest_id constant uuid := '00000000-0000-2813-b000-000000000003';
begin
  if not public.apply_dish_intent(newest_id,owner_id,'tried','smoke-offline-dish',true,now()) then
    raise exception 'Newest desired state was not applied';
  end if;
  if not public.apply_dish_intent(newest_id,owner_id,'tried','smoke-offline-dish',true,now()) then
    raise exception 'An already-completed operation should be acknowledged';
  end if;
  if public.apply_dish_intent('00000000-0000-2813-b000-000000000002',owner_id,
      'tried','smoke-offline-dish',false,now() - interval '1 minute') then
    raise exception 'An older intent overwrote the newest';
  end if;
  if not exists (select 1 from public.user_profiles where id = owner_id
      and 'smoke-offline-dish' = any(reviewed_dish_ids)) then
    raise exception 'Tried membership changed unexpectedly';
  end if;
end;
$$;

reset role;
set local role anon;
do $$
begin
  if (select count(*) from public.get_app_runtime_config()) <> 3 then
    raise exception 'Guests should receive the platform policy';
  end if;
  if has_function_privilege(
    'public.apply_dish_intent(uuid,uuid,text,text,boolean,timestamptz)', 'execute'
  ) then
    raise exception 'Guests must not be able to replay private writes';
  end if;
end;
$$;
rollback;
