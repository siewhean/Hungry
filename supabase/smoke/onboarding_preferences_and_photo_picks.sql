-- Prove pre-auth reads only include approved launch-zone media and that a lost
-- batch response can be retried without counting any signal again.
begin;

insert into public.buildings (id, name, building_type, latitude, longitude) values
  ('smoke-ob-zone', 'Smoke Onboarding Zone', 'hawker_centre', 1.3404, 103.7066),
  ('smoke-ob-outside', 'Smoke Outside Zone', 'hawker_centre', 1.3200, 103.8200);
insert into public.launch_zone_places (slug, building_id, sort_order)
values ('smoke-ob-zone', 'smoke-ob-zone', -999);
insert into public.venues (id, building_id, name, floor) values
  ('smoke-ob-venue', 'smoke-ob-zone', 'Smoke Onboarding Stall', '1'),
  ('smoke-ob-outside-venue', 'smoke-ob-outside', 'Smoke Outside Stall', '1');
insert into public.dishes (
  id, venue_id, building_id, name, price, menu_approved_for_display, menu_rights_status,
  image_url, media_approved_for_display, media_rights_status
) values
  ('smoke-ob-photo', 'smoke-ob-venue', 'smoke-ob-zone', 'Smoke Photo Dish', 4.5,
   true, 'operator_owned', 'https://example.com/photo.jpg', true, 'operator_owned'),
  ('smoke-ob-unapproved', 'smoke-ob-venue', 'smoke-ob-zone', 'Smoke Unapproved Dish', 4.5,
   true, 'operator_owned', 'https://example.com/unapproved.jpg', false, 'unverified'),
  ('smoke-ob-outside-dish', 'smoke-ob-outside-venue', 'smoke-ob-outside', 'Smoke Outside Dish', 4.5,
   true, 'operator_owned', 'https://example.com/outside.jpg', true, 'operator_owned');

insert into public.catalog_releases (id, status)
select '00000000-0000-1230-9000-000000000001', 'active'
where not exists (select 1 from public.catalog_releases where status = 'active');
insert into public.catalog_raw_dish_cards (release_id, id, venue_id, building_id, name, venue_name, verification_status)
select r.id, d.id, d.venue_id, d.building_id, d.name, v.name, 'approved'
from public.catalog_releases r
cross join public.dishes d
join public.venues v on v.id = d.venue_id
where r.status = 'active' and d.id in ('smoke-ob-photo', 'smoke-ob-unapproved', 'smoke-ob-outside-dish');

insert into auth.users (id, email)
values ('00000000-0000-1230-9000-000000000009', 'onboarding-smoke-20261128@example.test');
insert into public.user_profiles (id, display_name)
values ('00000000-0000-1230-9000-000000000009', 'Onboarding Smoke')
on conflict (id) do nothing;

set local role anon;
do $$
declare
  v_result jsonb := public.get_onboarding_zone_dishes();
begin
  if not v_result @> '[{"id":"smoke-ob-photo","image_url":"https://example.com/photo.jpg"}]'
    or v_result @> '[{"id":"smoke-ob-unapproved"}]'
    or v_result @> '[{"id":"smoke-ob-outside-dish"}]'
    or jsonb_array_length(v_result) > 72 then
    raise exception 'Onboarding picks did not respect the zone and approved media';
  end if;
  if has_function_privilege('anon', 'public.record_onboarding_dish_feedback(jsonb)', 'EXECUTE') then
    raise exception 'anon can call the onboarding batch write';
  end if;
end;
$$;
reset role;

select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '00000000-0000-1230-9000-000000000009', true);
set local role authenticated;

do $$
declare
  v_input jsonb := '{"user_id":"00000000-0000-1230-9000-000000000009",
    "batch_id":"00000000-0000-1230-9000-000000000012",
    "usual_areas":["jurong-west","clementi"],
    "meal_times":{"lunch":"12:30"},
    "liked":["smoke-ob-photo"],"passed":["smoke-ob-unapproved"]}';
  v_expected jsonb := '{"usual_areas":["jurong-west","clementi"],"meal_times":{"lunch":"12:30"}}';
begin
  if public.record_onboarding_dish_feedback(v_input) is distinct from v_expected
    or public.record_onboarding_dish_feedback(v_input) is distinct from v_expected
    or public.record_onboarding_dish_feedback(jsonb_build_object('user_id', auth.uid())) is distinct from v_expected then
    raise exception 'The account preferences did not restore or replay correctly';
  end if;

  begin
    perform public.record_onboarding_dish_feedback('{"user_id":"00000000-0000-1230-9000-000000000010"}');
    raise exception 'The batch accepted another account ID';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
reset role;

do $$
begin
  if (select count(*) from public.taste_interaction_events
      where user_id = '00000000-0000-1230-9000-000000000009'
        and metadata ->> 'source' = 'onboarding') <> 2 then
    raise exception 'The onboarding batch did not insert exactly one event per dish';
  end if;
end;
$$;

rollback;
