-- Run on an isolated clone via local Unix socket as a superuser. Fixtures roll back.
begin;
set local statement_timeout = '10s';

do $$
begin
  if inet_server_addr() is not null
    or current_setting('hungry.discovery_test', true) is distinct from 'isolated' then
    raise exception 'Run this fixture only on an isolated PostgreSQL clone';
  end if;
end;
$$;

set local session_replication_role = replica;
insert into public.areas (name, name_normalized, center_lat, center_lng)
values ('R42 fixture area', 'r42 fixture area', 1.3, 103.8);

insert into public.buildings (id, name, building_type, latitude, longitude, planning_area)
values
  ('r42-fixture-b1', 'Fixture central', 'mall', 1.3001, 103.8, 'R42 fixture area'),
  ('r42-fixture-b2', 'Fixture other', 'mall', 1.301, 103.8, 'R42 fixture area'),
  ('r42-fixture-b3', 'Fixture distant', 'mall', 1.35, 103.85, 'R42 other area');

insert into public.venues (id, building_id, name, floor, latitude, longitude, planning_area)
values
  ('r42-fixture-fallback', 'r42-fixture-b1', 'Fallback', '1', null, null, 'R42 fixture area'),
  ('r42-fixture-mapped', 'r42-fixture-b2', 'Gallery', '1', 1.3002, 103.8, 'R42 fixture area'),
  ('r42-fixture-held', 'r42-fixture-b2', 'Whole venue hold', '1', 1.30005, 103.8, 'R42 fixture area'),
  ('r42-fixture-distant', 'r42-fixture-b3', 'Distant', '1', 1.35, 103.85, 'R42 other area');

insert into public.venues (id, building_id, name, floor, latitude, longitude, planning_area)
select 'r42-fixture-tie-' || lpad(i::text, 2, '0'), 'r42-fixture-b1',
  'Equal distance ' || i, '1', 1.30025, 103.8, 'R42 fixture area'
from generate_series(1, 8) i;

insert into public.dishes (
  id, venue_id, building_id, name, price, price_confidence, rating_avg,
  menu_approved_for_display, menu_rights_status, merchant_draft, archived_at
)
values
  ('r42-fixture-good', 'r42-fixture-mapped', 'r42-fixture-b2', 'Approved gallery', 8, 'listed_price', 3, true, 'operator_owned', false, null),
  ('r42-fixture-high', 'r42-fixture-mapped', 'r42-fixture-b2', 'Higher rating without image', 8, 'counter_price', 5, true, 'operator_owned', false, null),
  ('r42-fixture-draft', 'r42-fixture-mapped', 'r42-fixture-b2', 'Draft', 8, 'listed_price', 5, true, 'operator_owned', true, null),
  ('r42-fixture-archive', 'r42-fixture-mapped', 'r42-fixture-b2', 'Archived', 8, 'listed_price', 5, true, 'operator_owned', false, now()),
  ('r42-fixture-hold', 'r42-fixture-mapped', 'r42-fixture-b2', 'Held', 8, 'listed_price', 5, true, 'operator_owned', false, null),
  ('r42-fixture-private', 'r42-fixture-mapped', 'r42-fixture-b2', 'Unapproved', 8, 'listed_price', 5, false, 'unverified', false, null),
  ('r42-fixture-unmapped', 'r42-fixture-mapped', 'r42-fixture-b2', 'Publication missing', 8, 'listed_price', 5, true, 'operator_owned', false, null),
  ('r42-fixture-counter', 'r42-fixture-fallback', 'r42-fixture-b1', 'Counter', 6, 'counter_price', 3, true, 'operator_owned', false, null),
  ('r42-fixture-delivery', 'r42-fixture-distant', 'r42-fixture-b3', 'Delivery', 9, 'delivery_price', 3, true, 'operator_owned', false, null);

update public.dishes set canonical_dish_id = 'r42-fixture-unpublished'
where id = 'r42-fixture-unmapped';

insert into public.dish_images (
  dish_id, url, sort_order, media_approved_for_display, media_rights_status
)
values
  ('r42-fixture-good', 'https://example.invalid/unapproved', 0, false, 'unverified'),
  ('r42-fixture-good', 'https://example.invalid/approved', 1, true, 'operator_owned'),
  ('r42-fixture-draft', 'https://example.invalid/draft', 0, true, 'operator_owned'),
  ('r42-fixture-archive', 'https://example.invalid/archive', 0, true, 'operator_owned'),
  ('r42-fixture-hold', 'https://example.invalid/hold', 0, true, 'operator_owned'),
  ('r42-fixture-private', 'https://example.invalid/private', 0, true, 'operator_owned'),
  ('r42-fixture-unmapped', 'https://example.invalid/unmapped', 0, true, 'operator_owned');

insert into public.catalog_item_publication_holds (entity_type, entity_id)
values ('venue', 'r42-fixture-held'), ('dish', 'r42-fixture-hold');

insert into public.merchant_accounts (id, user_id, display_name, email)
values ('04200000-0000-4000-8000-000000000001', '04200000-0000-4000-8000-000000000002',
  'Local fixture', 'r42@example.invalid');

insert into public.merchant_outlets (merchant_account_id, venue_id, name, business_type)
values
  ('04200000-0000-4000-8000-000000000001', 'r42-fixture-mapped', 'Local fixture mapped', 'mall_tenant'),
  ('04200000-0000-4000-8000-000000000001', 'r42-fixture-held', 'Local fixture held', 'mall_tenant');

set local session_replication_role = origin;
set local role anon;

do $$
declare
  v_gps text[];
  v_unknown_area text[];
begin
  select array_agg(venue_id) into v_gps
  from public.get_discovery_feed_by_location(null, 1.3, 103.8, 30, 2, null);
  select array_agg(venue_id) into v_unknown_area
  from public.get_discovery_feed_by_location('R42 unknown area', 1.3, 103.8, 30, 2, null);

  if v_gps is distinct from array['r42-fixture-mapped', 'r42-fixture-fallback']
    or v_unknown_area is distinct from v_gps then
    raise exception 'GPS scope, KNN cutoff or building-coordinate fallback changed: % / %', v_gps, v_unknown_area;
  end if;

  if (select array_agg(venue_id) from public.get_discovery_feed_by_location(null, 1.30025, 103.8, 1, 2, null))
     is distinct from array['r42-fixture-tie-01', 'r42-fixture-tie-02'] then
    raise exception 'KNN discarded equivalent-distance candidates before ID tie-breaking';
  end if;

  if not exists (
    select 1 from public.get_discovery_feed_by_location(' R42 FIXTURE AREA ', null, null, 1, 5, null)
    where venue_id = 'r42-fixture-mapped' and distance_meters = 22
      and top_dish_id = 'r42-fixture-good' and top_dish_price = 8 and top_dish_price_basis = 'menu'
      and top_dish_image = 'https://example.invalid/approved'
  ) then
    raise exception 'Area selection, exact distance, approved image, rank or listed price mapping changed';
  end if;

  if (select venue_id from public.get_discovery_feed_by_location(null, 1.3, 103.8, 30, 2, 'r42-fixture-b1') limit 1)
     is distinct from 'r42-fixture-fallback'
    or not exists (
      select 1 from public.get_discovery_feed_by_location(null, 1.3, 103.8, 30, 10, 'r42-fixture-b1')
      where venue_id = 'r42-fixture-mapped'
    ) then
    raise exception 'Building priority discarded the requested building or filtered nearby venues';
  end if;

  if not exists (
    select 1 from public.get_discovery_feed_by_location(null, null, null, null, 100, null)
    where venue_id = 'r42-fixture-distant' and top_dish_price_basis = 'delivery'
  ) or not exists (
    select 1 from public.get_discovery_feed_by_location(null, 1.3, 103.8, 30, 100, null)
    where venue_id = 'r42-fixture-fallback' and top_dish_price_basis = 'counter'
  ) or exists (
    select 1 from public.get_discovery_feed_by_location(null, 1.3, 103.8, 30, 100, null)
    where venue_id in ('r42-fixture-distant', 'r42-fixture-held')
  ) then
    raise exception 'National scope, radius, hold or price-basis behavior changed';
  end if;
end;
$$;

reset role;
set local role authenticated;
set local request.jwt.claim.sub = '04200000-0000-4000-8000-000000000002';

do $$
begin
  if not exists (select 1 from public.dishes where id = 'r42-fixture-hold')
    or not exists (select 1 from public.venues where id = 'r42-fixture-held') then
    raise exception 'Owner fixture failed to activate the existing merchant SELECT policies';
  end if;

  if not exists (
    select 1 from public.get_discovery_feed_by_location(null, 1.3, 103.8, 30, 100, null)
    where venue_id = 'r42-fixture-mapped' and top_dish_id = 'r42-fixture-good'
      and top_dish_image = 'https://example.invalid/approved'
      -- Baseline: 0.320 open + (0.320 - 22.1m / 10000) distance + 0.156 rating + 2 / 8 * 0.120 menus.
      and rank_score between 0.823 and 0.825
  ) or exists (
    select 1 from public.get_discovery_feed_by_location(null, 1.3, 103.8, 30, 100, null)
    where venue_id = 'r42-fixture-held'
  ) then
    raise exception 'Merchant visibility leaked into consumer discovery or rank';
  end if;
end;
$$;

rollback;
