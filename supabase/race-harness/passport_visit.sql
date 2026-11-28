alter table public.venues add column building_id text,
  add column latitude double precision, add column longitude double precision,
  add column floor text;
create table public.buildings (
  id text primary key, name text, building_type text, latitude double precision, longitude double precision
);
create table public.launch_zone_places (slug text primary key, building_id text);
create table app_private.catalog_excluded_venues (venue_id text primary key);
insert into public.buildings (id, latitude, longitude) values ('race-passport-building', 1.3404, 103.709);
insert into public.venues (id, building_id) values ('race-passport-stall', 'race-passport-building');
