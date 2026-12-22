create schema auth;
create schema app_private;
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end;
$$;
grant usage on schema auth, app_private to authenticated, service_role;
create function auth.uid() returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create table auth.users(id uuid primary key, email text);
create table public.user_profiles(id uuid primary key, display_name text);
create table public.buildings(id text primary key, name text, building_type text, latitude float, longitude float);
create table public.venues(id text primary key, building_id text, name text, floor text, unit_number text);
create table public.dishes(
  id text primary key, venue_id text not null, building_id text, name text,
  archived_at timestamptz, merchant_draft boolean not null default false,
  menu_approved_for_display boolean, menu_rights_status text, menu_source_url text
);
create table public.catalog_releases(id uuid primary key, status text, activated_at timestamptz, expires_at timestamptz);
create table public.catalog_raw_venue_cards(
  release_id uuid, id text, building_id text, name text, verification_status text,
  primary key(release_id, id)
);
create table public.catalog_raw_dish_cards(
  release_id uuid, id text, venue_id text, building_id text, name text, venue_name text, verification_status text,
  primary key(release_id, id)
);
create table app_private.catalog_excluded_venues(venue_id text primary key);
create table public.account_deletion_requests(user_id uuid, status text);
create table app_private.request_rate_rules(route text primary key, anon_per_minute int, user_per_minute int, note text);
create table public.user_favourite_dishes(user_id uuid, dish_id text, primary key(user_id, dish_id));
create table public.user_stall_interactions(
  user_id uuid, stall_id text, is_saved boolean, is_tried boolean, is_reviewed boolean,
  saved_at timestamptz, tried_at timestamptz, reviewed_at timestamptz, updated_at timestamptz,
  primary key(user_id, stall_id)
);
grant select on public.user_favourite_dishes, public.user_stall_interactions to authenticated;

create function app_private.export_my_data() returns jsonb language sql stable
as $$ select '{"data":{}}'::jsonb $$;
create function public.export_my_data() returns jsonb language sql
as $$ select app_private.export_my_data() $$;
create function public.catalog_url_is_delivery_app(p_url text) returns boolean language sql immutable
as $$ select coalesce(p_url like '%foodpanda.sg%', false) $$;

\ir ../migrations/20260524032500_fix_upsert_stall_interaction_return_query.sql
create function public.upsert_stall_interaction(text, boolean, boolean, boolean)
returns table (user_id uuid, stall_id text, is_saved boolean, is_tried boolean, is_reviewed boolean,
  saved_at timestamptz, tried_at timestamptz, reviewed_at timestamptz)
language sql as $$ select * from app_private.upsert_stall_interaction($1, $2, $3, $4) $$;
