-- Run via psql -X -f ONLY in a disposable, empty local PostGIS cluster.
-- The fixture stubs external policy functions, not the Featured RPC.
\set ON_ERROR_STOP on
begin;
create extension postgis;
create role authenticated;
create role anon;
create role service_role;
create schema app_private;
create table app_private.featured_venue_candidates (venue_id text primary key, location geography, approx_photo_count int);
create table app_private.featured_venue_dietary_candidates (like app_private.featured_venue_candidates, dietary_slug text);
create table app_private.catalog_excluded_venues (venue_id text);
create table public.dietary_flags (id uuid, slug text);
create table public.dish_dietary_flags (dish_id text, dietary_flag_id uuid);
create table public.buildings (id text, name text, address text, planning_area text, latitude float8, longitude float8, location geography, is_closed_today boolean);
create table public.venues (like public.buildings, logo_url text, image_url text, media_rights_status text,
 media_approved_for_display boolean, media_source_url text, building_id text, unit_number text,
 floor text, cuisine_tags text[], google_rating numeric, google_review_count int, operating_hours text,
 is_open boolean, operating_status text);
create table public.dishes (id text primary key, venue_id text, archived_at timestamptz, merchant_draft boolean,
 menu_approved_for_display boolean, menu_rights_status text, menu_source_url text, canonical_dish_id text,
 variant_id text, name text, price numeric, price_range text, rating_avg numeric, review_count int,
 must_order boolean, image_url text, media_approved_for_display boolean, media_rights_status text,
 media_source_url text, image_quality_score smallint, hero_eligible boolean, perceptual_hash text,
 image_sha256 text, food_type text);
create index on public.dishes(venue_id);
create table public.dish_images (like public.dishes, dish_id text, url text, sort_order int);
create table public.dish_taste_vectors (dish_id text, sweet int, spicy int, sour int, salty int, rich int, aromatic int, source text, confidence numeric);
create function public.catalog_entity_has_whole_hold_r32(text,text) returns boolean language sql as 'select false';
create function public.catalog_display_image_url(text,boolean,text,text) returns text language sql as 'select $1';
create function public.dish_is_consumer_publishable_r32(text,text,timestamptz,boolean,boolean,text,text,text,text,text) returns boolean language sql as 'select true';

insert into public.buildings(id,location,is_closed_today) values ('b',st_setsrid(st_makepoint(103.697,1.337),4326),false);
insert into public.venues(id,building_id,location)
  select lpad(n::text,3,'0'),'b',b.location from public.buildings b, generate_series(1,201) n;
insert into app_private.featured_venue_candidates
  select id, location, case when id = '029' then 5 else 6 end from public.venues where id <= '029';
-- Six URLs, only four independent media keys for the first 28 venues.
insert into public.dishes(id,venue_id,merchant_draft,image_url,media_approved_for_display,
 media_rights_status,hero_eligible,perceptual_hash,image_quality_score)
 select id||'-'||n,id,false,'https://example.invalid/'||id||'/'||n,true,'licensed',true,
   case when id = '029' then n::text else (n % 4)::text end,100-n
 from public.venues,generate_series(1,6) n where id <> '029' or n <= 5;

\ir ../migrations/20261227040000_home_rpcs_tail_latency_optimization.sql
do $$
begin
 if exists(select from public.get_featured_stalls_nearby_v1(1.337,103.697,3000,'{}',24,5)) then
   raise exception 'Fixture failed to reproduce old shortlist failure';
 end if;
end;
$$;

\ir ../migrations/20261231171500_featured_candidate_continuation.sql
\ir ../smoke/featured_candidate_continuation.sql
do $$
declare
 n int;
begin
 foreach n in array array[1,12,24] loop
   if (select count(distinct f.perceptual_hash) from public.get_featured_stalls_nearby_v1(1.337,103.697,3000,'{}',n,5) f
       where f.venue_id = '029') <> 5 then
     raise exception 'Lost 29th stall for limit %',n;
   end if;
 end loop;
 if exists(select from public.get_featured_stalls_nearby_v1(1.337,103.697,3000,'{}',24,5,'{029}')) then
   raise exception 'Excluded venue repeated or duplicate photos accepted';
 end if;
end;
$$;

-- Cross the nearest-seed boundary, and put the fifth digest after 32 duplicates.
insert into app_private.featured_venue_candidates
  select id,location,6 from public.venues where id > '029';
insert into public.dishes(id,venue_id,merchant_draft,image_url,media_approved_for_display,
 media_rights_status,hero_eligible,perceptual_hash,image_quality_score)
 select '201-'||n,'201',false,'https://example.invalid/201/'||n,true,'licensed',true,
   case when n=33 then 'fifth' else '0' end,100-n from generate_series(7,33) n;
insert into public.dietary_flags select gen_random_uuid(),s from unnest(array['a','b']) s;
insert into public.dish_dietary_flags select d.id,df.id from public.dishes d,public.dietary_flags df;
create index on public.dish_dietary_flags(dish_id,dietary_flag_id);
insert into app_private.featured_venue_dietary_candidates
  select fc.*,df.slug from app_private.featured_venue_candidates fc,public.dietary_flags df;
analyze public.dishes;
analyze public.dish_dietary_flags;
do $$
declare
 flags text[];
begin
 for flags in select f from (values ('{}'::text[]),('{a}'),('{a,b}')) t(f) loop
   if (select count(distinct f.perceptual_hash) from public.get_featured_stalls_nearby_v1(1.337,103.697,3000,flags,24,5,'{029}') f
       where f.venue_id = '201') <> 5 then
     raise exception 'Lost 201st stall or fifth digest, flags %',flags;
   end if;
 end loop;
end;
$$;
-- Exercise the independent gallery path. Compare all paged IDs to an
-- uncapped digest count for this fixture (one image per eligible dish).
insert into public.dish_images(id,dish_id,url,media_approved_for_display,media_rights_status,
 hero_eligible,perceptual_hash,image_quality_score,sort_order)
 select id,id,image_url,true,'licensed',true,perceptual_hash,image_quality_score,0
 from public.dishes where venue_id='201';
update public.dishes set media_approved_for_display=false where venue_id='201';
do $$
declare
 page text[];
 seen text[] := '{}';
 expected text[];
begin
 with images as (
    select d.venue_id, d.perceptual_hash from public.dishes d where d.media_approved_for_display
    union all
    select d.venue_id, di.perceptual_hash from public.dish_images di join public.dishes d on d.id=di.dish_id
 ) select array_agg(c.venue_id order by c.venue_id) into expected
 from (select i.venue_id from images i group by i.venue_id having count(distinct i.perceptual_hash) >= 5) c;
 loop
   select array_agg(distinct f.venue_id) into page
   from public.get_featured_stalls_nearby_v1(1.337,103.697,3000,'{}',1,5,seen) f;
   exit when page is null;
   if cardinality(page) <> 1 or page && seen then raise exception 'Duplicate or oversized page'; end if;
   seen := seen || page;
 end loop;
 if seen is distinct from expected or expected is distinct from '{029,201}'::text[] then
   raise exception 'Paged gallery mismatch: % vs %', seen, expected;
 end if;
end;
$$;
\ir ../rollbacks/20261231171500_featured_candidate_continuation.down.sql

-- Recreate the deployed canonical projection with sentinel fields. Its
-- function body must survive upgrade and roll back byte-for-byte.
create function app_private.resolve_canonical_dish_fields_r4(text,text,text,text,numeric)
returns table(name text,description text,price numeric) language sql as $$
 select 'canonical-' || $1,null::text,42.25::numeric
$$;
do $$
declare
 rpc regprocedure := 'public.get_featured_stalls_nearby_v1(double precision,double precision,integer,text[],integer,integer,text[])'::regprocedure;
 definition text := pg_get_functiondef(rpc);
begin
 definition := replace(definition, 'bpd.dish_name,
      bpd.price,', 'c.name as dish_name,
      c.price,');
 definition := replace(definition, 'from best_per_dish bpd', 'from best_per_dish bpd
    cross join lateral app_private.resolve_canonical_dish_fields_r4(bpd.dish_id, bpd.venue_id, bpd.dish_name, null::text, bpd.price) c');
 execute definition;
end;
$$;
create temp table before_canonical as
 select p.prosrc,p.proacl from pg_proc p
 where p.oid='public.get_featured_stalls_nearby_v1(double precision,double precision,integer,text[],integer,integer,text[])'::regprocedure;
create function pg_temp.check_canonical() returns void language plpgsql as $$
begin
 if (select count(*) from public.get_featured_stalls_nearby_v1(1.337,103.697,3000,'{}',1,5,
       array(select v.id from public.venues v where v.id <> '029')) f
     where f.dish_name = 'canonical-' || f.dish_id and f.price=42.25) <> 5 then
   raise exception 'Canonical name or price lost';
 end if;
end;
$$;
select pg_temp.check_canonical();
\ir ../migrations/20261231171500_featured_candidate_continuation.sql
select pg_temp.check_canonical();
do $$
begin
 if (select count(*) from public.get_featured_stalls_nearby_v1(1.337,103.697,3000,'{}',24,5) f
     where f.venue_id='029' and f.dish_name = 'canonical-' || f.dish_id and f.price=42.25) <> 5 then
   raise exception 'Canonical continuation failed';
 end if;
end;
$$;
\ir ../rollbacks/20261231171500_featured_candidate_continuation.down.sql
select pg_temp.check_canonical();
do $$
begin
 if not exists (select from pg_proc p cross join before_canonical b
    where p.oid='public.get_featured_stalls_nearby_v1(double precision,double precision,integer,text[],integer,integer,text[])'::regprocedure
      and p.prosrc = b.prosrc and p.proacl is not distinct from b.proacl) then
   raise exception 'Canonical routine body or grants drifted';
 end if;
end;
$$;
rollback;
