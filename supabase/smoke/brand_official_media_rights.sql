-- brand_official photos pass the display rule; delivery-app, Unsplash, unapproved and unverified
-- photos still do not; the rights checks accept brand_official. Fixtures are rolled back.
begin;

do $$
begin
  if public.catalog_display_image_url('https://www.starbucks.com.sg/a.jpg', true, 'brand_official', null) is distinct from 'https://www.starbucks.com.sg/a.jpg' then
    raise exception 'brand_official photo should show';
  end if;
  if public.catalog_display_image_url('https://www.starbucks.com.sg/a.jpg', false, 'brand_official', null) is not null then
    raise exception 'an unapproved brand_official photo must stay hidden';
  end if;
  if public.catalog_display_image_url('https://www.starbucks.com.sg/a.jpg', true, 'unverified', null) is not null then
    raise exception 'an unverified photo must stay hidden';
  end if;
  if public.catalog_display_image_url('https://food-cms.grab.com/a.jpg', true, 'brand_official', null) is not null then
    raise exception 'a delivery-app photo must stay hidden unless licensed';
  end if;
  if public.catalog_display_image_url('https://images.unsplash.com/a.jpg', true, 'brand_official', null) is not null then
    raise exception 'an Unsplash photo must stay hidden';
  end if;
  if public.catalog_display_image_url('https://x.example/a.jpg', true, 'licensed', null) is distinct from 'https://x.example/a.jpg' then
    raise exception 'licensed photos must still show';
  end if;
end $$;

insert into public.buildings (id, name, building_type, latitude, longitude, media_rights_status)
values ('smoke-bom-building', 'Smoke BOM Building', 'hawker_centre', 1.2803, 103.8448, 'brand_official');

insert into public.venues (id, building_id, name, floor, operating_hours, image_url, media_approved_for_display, media_rights_status)
values ('smoke-bom-v1', 'smoke-bom-building', 'Smoke BOM Stall', '1', '09:00-17:00', 'https://www.starbucks.com.sg/s.jpg', true, 'brand_official');

insert into public.dishes (
  id, venue_id, building_id, name, price, rating_avg, review_count, distance_meters,
  availability_flags, image_url, media_approved_for_display, media_rights_status
)
values ('smoke-bom-dish', 'smoke-bom-v1', 'smoke-bom-building', 'Smoke BOM Dish', 5, 4, 2, 0, '{}',
  'https://www.starbucks.com.sg/d.jpg', true, 'brand_official');

do $$
begin
  if (select public.catalog_display_image_url(image_url, media_approved_for_display, media_rights_status, media_source_url)
      from public.dishes where id = 'smoke-bom-dish') is null then
    raise exception 'a stored brand_official dish photo should show';
  end if;
  begin
    update public.dishes set media_rights_status = 'not_a_status' where id = 'smoke-bom-dish';
    raise exception 'the rights check should reject an unknown status';
  exception when check_violation then null;
  end;
end $$;

rollback;
