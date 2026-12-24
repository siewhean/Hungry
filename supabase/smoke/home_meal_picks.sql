-- Dish labels follow dish writes, and get_home_meal_picks returns meals for the time of day and
-- nothing else. Fixtures stand at sea, away from every real stall, and are rolled back.
begin;

insert into public.buildings (id, name, building_type, latitude, longitude)
values ('smoke-hmp-building', 'Smoke HMP Building', 'hawker_centre', 1.1500, 103.5000);

insert into public.venues (id, building_id, name, floor, operating_hours, latitude, longitude)
values
  ('smoke-hmp-v1', 'smoke-hmp-building', 'Smoke HMP Rice Stall', '1', '09:00-17:00', 1.1500, 103.5000),
  ('smoke-hmp-v2', 'smoke-hmp-building', 'Smoke HMP Drinks Stall', '1', '09:00-17:00', 1.1500, 103.5000);
update public.venues
set location = st_setsrid(st_makepoint(103.5000, 1.1500), 4326)::geography
where id like 'smoke-hmp-v%' and location is null;

insert into public.dishes (
  id, venue_id, building_id, name, price, rating_avg, review_count, distance_meters,
  availability_flags, menu_approved_for_display, menu_rights_status, food_type
)
values
  ('smoke-hmp-rice', 'smoke-hmp-v1', 'smoke-hmp-building', 'Hainanese Chicken Rice', 5, 0, 0, 0, '{}', true, 'merchant_owned', null),
  ('smoke-hmp-laksa', 'smoke-hmp-v1', 'smoke-hmp-building', 'Katong Laksa', 6, 0, 0, 0, '{}', true, 'merchant_owned', null),
  ('smoke-hmp-noodle', 'smoke-hmp-v1', 'smoke-hmp-building', 'Wanton Mee', 5, 0, 0, 0, '{sold_out}', true, 'merchant_owned', null),
  ('smoke-hmp-side', 'smoke-hmp-v1', 'smoke-hmp-building', 'Plain Rice', 3, 0, 0, 0, '{}', true, 'merchant_owned', 'Chicken Rice'),
  ('smoke-hmp-toast', 'smoke-hmp-v2', 'smoke-hmp-building', 'Kaya Toast Set', 4, 0, 0, 0, '{}', true, 'merchant_owned', null),
  ('smoke-hmp-kopi', 'smoke-hmp-v2', 'smoke-hmp-building', 'Iced Kopi', 3, 0, 0, 0, '{}', true, 'merchant_owned', null),
  ('smoke-hmp-cake', 'smoke-hmp-v2', 'smoke-hmp-building', 'Chocolate Cake', 6, 0, 0, 0, '{}', true, 'merchant_owned', null);

create function pg_temp.picks(p_slot text) returns text language sql as $$
  select coalesce(string_agg(top_dish_id, ',' order by top_dish_id), '')
  from public.get_home_meal_picks(p_lat => 1.15, p_lng => 103.5, p_radius_meters => 200, p_slot => p_slot)
$$;

do $$
declare
  v_role text;
begin
  select string_agg(r.role, ',' order by l.dish_id) into v_role
  from app_private.dish_labels l
  join app_private.dish_label_rules r on r.priority = l.rule
  where l.dish_id like 'smoke-hmp-%';
  -- cake, kopi, laksa, noodle, rice, side, toast
  if v_role is distinct from 'dessert,drink,meal,meal,meal,side,meal' then
    raise exception 'labels after insert are wrong: %', v_role;
  end if;

  if pg_temp.picks('lunch') <> 'smoke-hmp-laksa,smoke-hmp-rice' then
    raise exception 'lunch picks are wrong: %', pg_temp.picks('lunch');
  end if;
  if pg_temp.picks('breakfast') <> 'smoke-hmp-laksa,smoke-hmp-toast' then
    raise exception 'breakfast picks are wrong: %', pg_temp.picks('breakfast');
  end if;
  if not exists (
    select 1 from public.get_home_meal_picks(p_lat => 1.15, p_lng => 103.5, p_radius_meters => 200, p_slot => 'lunch')
    where top_dish_id = 'smoke-hmp-rice' and dish_type = 'Chicken Rice' and venue_name = 'Smoke HMP Rice Stall'
  ) then
    raise exception 'the pick lost its stall or its kind of dish';
  end if;

  -- A rename relabels; archiving takes the dish out of the picks.
  update public.dishes set name = 'Iced Lemon Tea' where id = 'smoke-hmp-laksa';
  if pg_temp.picks('lunch') <> 'smoke-hmp-rice' then
    raise exception 'a renamed dish kept its old label: %', pg_temp.picks('lunch');
  end if;
  update public.dishes set name = 'Zzqx' where id = 'smoke-hmp-laksa';
  if exists (select 1 from app_private.dish_labels where dish_id = 'smoke-hmp-laksa') then
    raise exception 'a name no rule knows must lose its label';
  end if;
  update public.dishes set archived_at = now() where id = 'smoke-hmp-rice';
  if pg_temp.picks('lunch') <> '' then
    raise exception 'an archived dish was picked: %', pg_temp.picks('lunch');
  end if;

  -- A dish held back from the app, a held stall and a closed stall are never picked.
  insert into public.catalog_item_publication_holds (entity_type, entity_id, reason)
  values ('dish', 'smoke-hmp-toast', 'smoke');
  if pg_temp.picks('breakfast') <> '' then
    raise exception 'a held dish was picked: %', pg_temp.picks('breakfast');
  end if;
  update public.catalog_item_publication_holds set entity_type = 'venue', entity_id = 'smoke-hmp-v2'
  where entity_id = 'smoke-hmp-toast';
  if pg_temp.picks('breakfast') <> '' then
    raise exception 'a held stall was picked: %', pg_temp.picks('breakfast');
  end if;
  update public.catalog_item_publication_holds set active = false where entity_id = 'smoke-hmp-v2';
  if pg_temp.picks('breakfast') <> 'smoke-hmp-toast' then
    raise exception 'a released stall is still missing: %', pg_temp.picks('breakfast');
  end if;
  update public.venues set operating_status = 'closed_permanently' where id = 'smoke-hmp-v2';
  if pg_temp.picks('breakfast') <> '' then
    raise exception 'a closed stall was picked: %', pg_temp.picks('breakfast');
  end if;

  if exists (select 1 from public.get_home_meal_picks(p_lat => null, p_lng => null)) then
    raise exception 'no location must give no picks';
  end if;
end;
$$;

-- Names that once got the wrong label.
create temp table smoke_hmp_names (name text primary key, role text, dish_type text) on commit drop;
insert into smoke_hmp_names values
  ('A12. Steamed Chicken Rice', 'meal', 'Chicken Rice'),
  ('Char Siew Noodles', 'meal', 'Roast Meat Rice'),
  ('Fried Carrot Cake (Black)', 'meal', 'Carrot Cake'),
  ('Carrot Cake with Cream Cheese', 'dessert', 'Cake'),
  ('Mango Sticky Rice', 'dessert', 'Dessert'),
  ('Extra Chicken', 'addon', 'Add-on'),
  ('Garlic Chilli Sauce', 'addon', 'Add-on'),
  ('Half Boiled Eggs', 'side', 'Eggs'),
  ('Half Boiled Egg Curry Rice', 'meal', 'Curry Rice'),
  ('Teh Tarik', 'drink', 'Drink'),
  ('Truffle Fries', 'side', 'Side'),
  ('Chocolate Rice Roll', 'dessert', 'Dessert'),
  ('Family Feast for 4 Pax', 'party', 'Sharing set'),
  ('Signature Rice Set', 'placeholder', 'Not one dish'),
  ('Sweet and Sour Pork', 'shared', 'Shared dish'),
  ('Laksa Loaded Fries', 'side', 'Side'),
  ('Carrot Cake Stick (4 pc)', 'side', 'Side'),
  ('Roasted Beef Sushi', 'side', 'Sushi pieces'),
  ('Chicken Kebab', 'meal', 'Sandwiches & Wraps');
insert into public.dishes (
  id, venue_id, building_id, name, price, rating_avg, review_count, distance_meters,
  availability_flags, menu_approved_for_display, menu_rights_status
)
select 'smoke-hmpn-' || md5(name), 'smoke-hmp-v2', 'smoke-hmp-building', name, 5, 0, 0, 0, '{}', true, 'merchant_owned'
from smoke_hmp_names;

do $$
declare
  v_wrong text;
begin
  select string_agg(format('%s is %s/%s', n.name, r.role, r.dish_type), '; ') into v_wrong
  from smoke_hmp_names n
  left join app_private.dish_labels l on l.dish_id = 'smoke-hmpn-' || md5(n.name)
  left join app_private.dish_label_rules r on r.priority = l.rule
  where (n.role, n.dish_type) is distinct from (r.role, r.dish_type);
  if v_wrong is not null then
    raise exception 'wrong labels: %', v_wrong;
  end if;
end;
$$;

-- A menu also found at ten unrelated stalls is a copy; editing one of its dishes clears that stall.
insert into public.venues (id, building_id, name, floor, operating_hours)
select 'smoke-hmpc-' || n, 'smoke-hmp-building', chr(96 + n) || ' smoke hmp copy', '1', '09:00-17:00'
from generate_series(1, 10) n;
insert into public.dishes (
  id, venue_id, building_id, name, price, rating_avg, review_count, distance_meters,
  availability_flags, menu_approved_for_display, menu_rights_status
)
select 'smoke-hmpc-' || n || '-' || k, 'smoke-hmpc-' || n, 'smoke-hmp-building', 'Smoke HMP Copy Rice ' || k,
  5, 0, 0, 0, '{}', true, 'merchant_owned'
from generate_series(1, 10) n, generate_series(1, 3) k;
select app_private.copied_menus_refresh();
update public.dishes set name = 'Smoke HMP Own Rice' where id = 'smoke-hmpc-1-1';
do $$
begin
  if (select count(*) from app_private.copied_menu_venues where venue_id like 'smoke-hmpc-%') <> 9 then
    raise exception 'copied menus are not marked, or an edited one still is';
  end if;
end;
$$;

-- The app calls it as a guest or a signed-in diner, who cannot read the label tables themselves.
set local role anon;
select count(*) from public.get_home_meal_picks(p_lat => 1.3376, p_lng => 103.6965);
reset role;

rollback;
