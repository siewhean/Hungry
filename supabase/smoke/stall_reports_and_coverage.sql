-- The rehearsal runs this as an admin; all fixtures and events are rolled back.
begin;

insert into public.buildings (id, name, building_type, latitude, longitude)
values ('smoke-detail-place', 'Smoke Detail Place', 'hawker_centre', 1.2803, 103.8448);

insert into public.venues (id, building_id, name, floor, unit_number)
values
  ('smoke-detail-empty', 'smoke-detail-place', 'Smoke Empty', '1', '#01-01'),
  ('smoke-detail-covered', 'smoke-detail-place', 'Smoke Covered', '1', '#01-02'),
  ('smoke-detail-hidden', 'smoke-detail-place', 'Smoke Hidden', '1', '#01-03');

insert into app_private.catalog_excluded_venues (venue_id, reason)
values ('smoke-detail-hidden', 'manual');

insert into public.dishes (
  id, venue_id, building_id, name, menu_approved_for_display, menu_rights_status
)
values (
  'smoke-detail-dish', 'smoke-detail-covered', 'smoke-detail-place', 'Smoke Covered Dish',
  true, 'merchant_owned'
);

insert into public.user_profiles (id, display_name)
values
  ('6d8db4cc-ab99-4fef-b3d0-3ee0fd821f18', 'Smoke First Reporter'),
  ('2ba5ccd4-4f12-47f5-81f4-5ae5b6860b41', 'Smoke Second Reporter');

insert into public.catalog_corrections (id, venue_id, reporter_id, kind)
values (
  '1aeb39e5-dc83-4473-ba08-45d5bc5983ae', 'smoke-detail-empty',
  '6d8db4cc-ab99-4fef-b3d0-3ee0fd821f18', 'sold_out'
);

do $$
declare
  detail record;
begin
  select * into detail from public.get_stall_refinements('smoke-detail-empty');
  if detail.sold_out_until is not null then
    raise exception 'One reporter must not mark a stall sold out';
  end if;
  if detail.start_here->0->>'id' is distinct from 'smoke-detail-covered'
    or jsonb_array_length(detail.neighbors) is distinct from 1
    or detail.neighbors->0->>'unit_number' is distinct from '#01-02'
    or exists (select 1 from public.get_stall_refinements('smoke-detail-hidden'))
  then
    raise exception 'Expected only public related stalls and their real units';
  end if;
end
$$;

insert into public.catalog_corrections (venue_id, reporter_id, kind)
values (
  'smoke-detail-empty', '2ba5ccd4-4f12-47f5-81f4-5ae5b6860b41', 'sold_out'
);

insert into app_private.verified_building_cleaning_closures
  (building_id, starts_at, ends_at, source_url, verified_at)
values ('smoke-detail-place', now() - interval '1 hour', now() + interval '1 hour',
  'https://example.com/smoke-fixture', now() - interval '2 hours');

set local role anon;

do $$
declare
  detail record;
begin
  select * into detail from public.get_stall_refinements('smoke-detail-empty');
  if detail.sold_out_until is distinct from
    ((date_trunc('day', now() at time zone 'Asia/Singapore') + interval '1 day')
      at time zone 'Asia/Singapore')
  then
    raise exception 'Two distinct diners should yield a cue through Singapore midnight';
  end if;
  if detail.cleaning_until is distinct from (now() + interval '1 hour') then
    raise exception 'Verified active cleaning schedule was omitted';
  end if;
end
$$;

reset role;
update public.catalog_corrections set status = 'fixed'
where id = '1aeb39e5-dc83-4473-ba08-45d5bc5983ae';
update public.catalog_corrections set status = 'open'
where id = '1aeb39e5-dc83-4473-ba08-45d5bc5983ae';
update public.catalog_corrections set status = 'dismissed'
where id = '1aeb39e5-dc83-4473-ba08-45d5bc5983ae';

do $$
begin
  if (select count(*) from public.activity_events
    where target_id = '1aeb39e5-dc83-4473-ba08-45d5bc5983ae'
      and event_type = 'catalog_correction_resolved'
      and recipient_id = '6d8db4cc-ab99-4fef-b3d0-3ee0fd821f18') <> 1
  then
    raise exception 'Resolution must add exactly one Activity acknowledgement to the reporter';
  end if;
end
$$;

rollback;
