-- Private import and standard Saved integration, exercised with two authenticated subjects.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-1127-b000-000000000001', 'shared-food-smoke-1@example.test'),
  ('00000000-0000-1127-b000-000000000002', 'shared-food-smoke-2@example.test');

insert into public.user_profiles (id, display_name) values
  ('00000000-0000-1127-b000-000000000001', 'Shared Food Smoke A'),
  ('00000000-0000-1127-b000-000000000002', 'Shared Food Smoke B')
on conflict (id) do nothing;

insert into public.buildings (id, name, building_type, latitude, longitude)
values ('shared-food-smoke-building', 'Shared Food Smoke Building', 'hawker_centre', 1.2803, 103.8448);

insert into public.venues (id, building_id, name, floor, unit_number) values
  ('shared-food-smoke-a', 'shared-food-smoke-building', 'Smoke Noodles', '1', '#01-01'),
  ('shared-food-smoke-b', 'shared-food-smoke-building', 'Smoke Noodles', '2', '#02-03'),
  ('shared-food-smoke-hidden', 'shared-food-smoke-building', '7-Eleven', '1', '#01-06');

insert into public.dishes (id, venue_id, building_id, name, menu_approved_for_display, menu_rights_status, menu_source_url)
values ('shared-food-smoke-dish', 'shared-food-smoke-b', 'shared-food-smoke-building', 'Smoke Noodles Bowl',
  true, 'operator_owned', 'https://merchant.example/menu');

-- Keep a synthetic release and its fixtures private to this rolled-back transaction.
update public.catalog_releases set status = 'retired', expires_at = now() + interval '1 hour'
where status = 'active';
insert into public.catalog_releases (id, status, activated_at)
values ('00000000-0000-1127-c000-000000000001', 'active', now());

insert into public.catalog_raw_venue_cards (release_id, id, building_id, name, verification_status) values
  ('00000000-0000-1127-c000-000000000001', 'shared-food-smoke-a', 'shared-food-smoke-building', 'Smoke Noodles', 'unverified'),
  ('00000000-0000-1127-c000-000000000001', 'shared-food-smoke-b', 'shared-food-smoke-building', 'Smoke Noodles', 'unverified');

insert into public.catalog_raw_dish_cards (release_id, id, venue_id, building_id, name, venue_name, verification_status)
values ('00000000-0000-1127-c000-000000000001', 'shared-food-smoke-dish', 'shared-food-smoke-b',
  'shared-food-smoke-building', 'Smoke Noodles Bowl', 'Smoke Noodles', 'unverified');

do $$
begin
  if has_function_privilege('anon', 'public.save_shared_food(uuid,uuid,text,text,text)', 'execute')
    or has_function_privilege('anon', 'public.list_shared_food(uuid,timestamptz,uuid,integer)', 'execute')
    or has_function_privilege('anon', 'public.get_shared_food(uuid,uuid)', 'execute')
    or has_function_privilege('anon', 'public.confirm_shared_food(uuid,uuid,integer,text,text)', 'execute')
    or has_function_privilege('anon', 'public.delete_shared_food(uuid,uuid)', 'execute')
    or has_table_privilege('authenticated', 'app_private.shared_food_imports', 'select,insert,update,delete')
    or has_table_privilege('authenticated', 'app_private.shared_food_receipts', 'select,insert,update,delete') then
    raise exception 'shared food RPC/table privacy is not enforced';
  end if;
end;
$$;

select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '00000000-0000-1127-b000-000000000001', true);
set local role authenticated;

do $$
declare
  v_user uuid := auth.uid();
  v_request uuid := '00000000-0000-1127-a000-000000000001';
  v_alias uuid := '00000000-0000-1127-a000-000000000002';
  v_url text := 'https://www.instagram.com/reel/SmokeImport/';
  v_item jsonb;
  v_alias_item jsonb;
  v_page jsonb;
  v_id uuid;
begin
  v_item := public.save_shared_food(v_user, v_request, v_url, v_url, 'Private first note');
  v_id := (v_item->>'id')::uuid;
  if v_id is null or v_item->>'note' is distinct from 'Private first note'
    or v_item->>'revision' is distinct from '1' then
    raise exception 'shared food intake did not return an unlinked source';
  end if;
  if public.save_shared_food(v_user, v_request, v_url, v_url, 'Private first note') is distinct from v_item then
    raise exception 'same request did not replay its original source';
  end if;
  begin
    perform public.save_shared_food(v_user, v_request, null, null, 'Different request payload');
    raise exception 'request ID was reused for another payload';
  exception when invalid_parameter_value then null;
  end;

  v_alias_item := public.save_shared_food(v_user, v_alias, v_url, v_url, 'Later note');
  if v_alias_item is distinct from v_item then
    raise exception 'same URL did not preserve the first source and note';
  end if;

  perform public.save_shared_food(v_user, gen_random_uuid(), null, null, 'Text-only source');
  perform public.save_shared_food(v_user, gen_random_uuid(), null, null, 'Text-only source');
  if jsonb_array_length(public.list_shared_food(v_user, null, null, 50)) <> 3 then
    raise exception 'source dedup or text-only intake did not keep the expected rows';
  end if;
  v_page := public.list_shared_food(v_user, null, null, 1);
  if jsonb_array_length(public.list_shared_food(v_user,
    (v_page->0->>'created_at')::timestamptz, (v_page->0->>'id')::uuid, 50)) <> 2 then
    raise exception 'shared food cursor did not page without overlaps';
  end if;

  begin
    perform public.confirm_shared_food(v_user, v_id, 1, 'shared-food-smoke-hidden', null);
    raise exception 'hidden outlet was linked';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.confirm_shared_food(v_user, v_id, 1, 'shared-food-smoke-a', 'shared-food-smoke-dish');
    raise exception 'dish from another branch was linked';
  exception when invalid_parameter_value then null;
  end;
  perform public.upsert_stall_interaction('shared-food-smoke-b', null, true, null);
  v_item := public.confirm_shared_food(v_user, v_id, 1, 'shared-food-smoke-b', 'shared-food-smoke-dish');
  if v_item->>'revision' is distinct from '2' or v_item->>'dish_name' is distinct from 'Smoke Noodles Bowl'
    or not exists (select 1 from public.user_stall_interactions
      where user_id = v_user and stall_id = 'shared-food-smoke-b' and is_saved and is_tried)
    or not exists (select 1 from public.user_favourite_dishes
      where user_id = v_user and dish_id = 'shared-food-smoke-dish') then
    raise exception 'confirmation did not preserve normal Saved and tried state';
  end if;
  begin
    perform public.confirm_shared_food(v_user, v_id, 1, 'shared-food-smoke-a', null);
    raise exception 'stale confirmation overwrote a selection';
  exception when serialization_failure then null;
  end;
  if jsonb_array_length(public.export_my_data() #> '{data,sharedFood}') is distinct from 3
    or public.get_shared_food(v_user, v_id) is distinct from v_item then
    raise exception 'source detail or account export omitted owned private imports';
  end if;

  -- Other account uses both its own and the prior account's expected-owner fences.
  perform set_config('request.jwt.claim.sub', '00000000-0000-1127-b000-000000000002', true);
  if public.get_shared_food(auth.uid(), v_id) is not null
    or public.confirm_shared_food(auth.uid(), v_id, 2, 'shared-food-smoke-a', null) is not null
    or public.delete_shared_food(auth.uid(), v_id)
    or public.list_shared_food(auth.uid(), null, null, 50) is distinct from '[]'::jsonb then
    raise exception 'another account accessed a private shared source';
  end if;
  begin
    perform public.list_shared_food(v_user, null, null, 50);
    raise exception 'account change read fence was ignored';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_shared_food(v_user, gen_random_uuid(), null, null, 'A draft from the previous user');
    raise exception 'account change write fence was ignored';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform public.upsert_stall_interaction('shared-food-smoke-b', false, null, null);
  if public.confirm_shared_food(v_user, v_id, 1, 'shared-food-smoke-b', 'shared-food-smoke-dish') is distinct from v_item
    or exists (select 1 from public.user_stall_interactions
      where user_id = v_user and stall_id = 'shared-food-smoke-b' and is_saved) then
    raise exception 'confirmation replay restored a separately removed save';
  end if;
  if not public.delete_shared_food(v_user, v_id) then
    raise exception 'owned source could not be deleted';
  end if;
  if public.get_shared_food(v_user, v_id) is not null
    or public.save_shared_food(v_user, v_request, v_url, v_url, 'Private first note') is not null
    or public.save_shared_food(v_user, v_alias, v_url, v_url, 'Later note') is not null
    or not exists (select 1 from public.user_favourite_dishes
      where user_id = v_user and dish_id = 'shared-food-smoke-dish') then
    raise exception 'deletion failed to preserve other saves or prevent resurrection';
  end if;
end;
$$;

reset role;

-- The hosted account deletion worker ultimately deletes auth.users.
delete from auth.users where id = '00000000-0000-1127-b000-000000000001';

do $$
begin
  if exists (select 1 from app_private.shared_food_imports
      where user_id = '00000000-0000-1127-b000-000000000001')
    or exists (select 1 from app_private.shared_food_receipts
      where user_id = '00000000-0000-1127-b000-000000000001') then
    raise exception 'account deletion left shared food records behind';
  end if;
end;
$$;

rollback;
