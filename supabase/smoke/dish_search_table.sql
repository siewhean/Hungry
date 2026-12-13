-- The narrow search copy matches its source and follows dish, stall and building writes.
-- Fixtures use their own building and are rolled back. Rare names only; no full-catalog scans
-- except the drift check, which runs once at the end.
begin;

insert into public.buildings (id, name, building_type, latitude, longitude)
values ('smoke-dst-building', 'Smoke DST Building', 'hawker_centre', 1.2803, 103.8448);

insert into public.venues (id, building_id, name, floor, operating_hours, cuisine_tags)
values ('smoke-dst-v1', 'smoke-dst-building', 'Smoke DST Stall', '1', '09:00-17:00', array['smokedstvcuis']);

insert into public.dishes (
  id, venue_id, building_id, name, price, rating_avg, review_count, distance_meters,
  availability_flags, menu_approved_for_display, menu_rights_status, food_type, taste_tags, cuisine_tags
)
values
  ('smoke-dst-shown', 'smoke-dst-v1', 'smoke-dst-building', 'Smoke DST Shown Dish', 5, 4, 2, 0, '{}', true, 'merchant_owned', 'smokedstfood', array['smokedsttaste'], array['smokedstcuis']),
  ('smoke-dst-hidden', 'smoke-dst-v1', 'smoke-dst-building', 'Smoke DST Hidden Dish', 5, 4, 2, 0, '{}', false, 'unverified', null, '{}', '{}');

do $$
declare
  r app_private.dish_search;
begin
  -- Insert: the shown dish is copied, the hidden one is not.
  select * into r from app_private.dish_search where dish_id = 'smoke-dst-shown';
  if not found then raise exception 'shown dish missing from dish_search after insert'; end if;
  if exists (select 1 from app_private.dish_search where dish_id = 'smoke-dst-hidden') then
    raise exception 'hidden dish must not be in dish_search';
  end if;
  if r.venue_name <> 'Smoke DST Stall' or r.name <> 'Smoke DST Shown Dish' or r.rating_avg <> 4 then
    raise exception 'dish_search row has wrong values: %', r;
  end if;
  if r.tag_text <> concat_ws(chr(31), 'smokedstfood', 'smokedsttaste', 'smokedstcuis', 'smokedstvcuis') then
    raise exception 'tag_text wrong: %', r.tag_text;
  end if;
  if r.location is null then raise exception 'location must fall back to the building'; end if;

  -- Update: rename and re-rate; show the hidden dish; archive the shown one.
  update public.dishes set name = 'Smoke DST Renamed', rating_avg = 3 where id = 'smoke-dst-shown';
  if (select name from app_private.dish_search where dish_id = 'smoke-dst-shown') <> 'Smoke DST Renamed'
    or (select rating_avg from app_private.dish_search where dish_id = 'smoke-dst-shown') <> 3 then
    raise exception 'dish update did not reach dish_search';
  end if;
  update public.dishes set menu_approved_for_display = true, menu_rights_status = 'merchant_owned' where id = 'smoke-dst-hidden';
  if not exists (select 1 from app_private.dish_search where dish_id = 'smoke-dst-hidden') then
    raise exception 'a dish that became visible must be added';
  end if;
  update public.dishes set archived_at = now() where id = 'smoke-dst-shown';
  if exists (select 1 from app_private.dish_search where dish_id = 'smoke-dst-shown') then
    raise exception 'an archived dish must be removed';
  end if;

  -- Stall rename and cuisine change reach every dish of the stall.
  update public.venues set name = 'Smoke DST Stall Renamed', cuisine_tags = array['smokedstvnew'] where id = 'smoke-dst-v1';
  if (select venue_name from app_private.dish_search where dish_id = 'smoke-dst-hidden') <> 'Smoke DST Stall Renamed'
    or (select tag_text from app_private.dish_search where dish_id = 'smoke-dst-hidden') not like '%smokedstvnew' then
    raise exception 'stall update did not reach dish_search';
  end if;

  -- Building move reaches dishes whose stall has no location of its own.
  update public.buildings set latitude = 1.3, longitude = 103.9 where id = 'smoke-dst-building';
  if (select st_x(location::geometry) from app_private.dish_search where dish_id = 'smoke-dst-hidden') <> 103.9 then
    raise exception 'building move did not reach dish_search';
  end if;

  -- Delete cascades.
  delete from public.dishes where id = 'smoke-dst-hidden';
  if exists (select 1 from app_private.dish_search where dish_id = 'smoke-dst-hidden') then
    raise exception 'a deleted dish must be removed';
  end if;

  -- Nobody but the owner reads the copy.
  if has_table_privilege('anon', 'app_private.dish_search', 'select')
    or has_table_privilege('authenticated', 'app_private.dish_search', 'select') then
    raise exception 'dish_search must not be readable by anon or authenticated';
  end if;
end $$;

-- The whole copy matches its source.
do $$
declare
  d record;
begin
  select * into d from app_private.dish_search_drift();
  if d.missing <> 0 or d.extra <> 0 or d.stale <> 0 then
    raise exception 'dish_search drift: missing %, extra %, stale %', d.missing, d.extra, d.stale;
  end if;
end $$;

rollback;
