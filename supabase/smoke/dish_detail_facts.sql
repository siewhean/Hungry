begin;

insert into public.buildings (id, name, building_type, latitude, longitude)
values ('smoke-facts-building', 'Smoke Facts Building', 'hawker_centre', 1.2803, 103.8448);

insert into public.venues (id, building_id, name, floor)
values ('smoke-facts-stall', 'smoke-facts-building', 'Smoke Facts Stall', '1');

insert into public.dishes (id, venue_id, building_id, name, price_checked_at,
  menu_approved_for_display, menu_rights_status)
values
  ('smoke-facts-dish', 'smoke-facts-stall', 'smoke-facts-building', 'Smoke Facts Dish', null,
    true, 'merchant_owned'),
  ('smoke-facts-hidden', 'smoke-facts-stall', 'smoke-facts-building', 'Smoke Hidden Dish', null,
    false, 'unverified');

insert into public.user_favourite_dishes (user_id, dish_id)
values
  ('bd418ee3-2121-4f0f-8e43-6171d3caebc4', 'smoke-facts-dish'),
  ('fb874b28-8853-4d9f-bfb3-bfc231b41309', 'smoke-facts-dish');

set local role anon;

do $$
declare
  facts record;
begin
  select * into facts from public.get_dish_display_facts('smoke-facts-dish');
  if facts.saved_count is distinct from 2::bigint
    or facts.price_checked_at is not null
    or facts.taste_verified is distinct from false
    or exists (select 1 from public.get_dish_display_facts('smoke-facts-hidden'))
    or exists (select 1 from public.get_dish_display_facts('smoke-facts-missing'))
  then
    raise exception 'Expected aggregate saves and only confirmed detail facts for a public dish';
  end if;
end
$$;

reset role;

do $$
begin
  if not has_function_privilege('authenticated', 'public.get_dish_display_facts(text)', 'execute')
    or not exists (
      select 1 from app_private.request_rate_rules
      where route = 'rpc/get_dish_display_facts' and anon_per_minute > 0 and user_per_minute > 0
    )
  then
    raise exception 'Dish display facts diner grants or rate limits failed';
  end if;
end
$$;

rollback;
