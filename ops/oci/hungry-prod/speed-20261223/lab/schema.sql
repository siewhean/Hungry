-- SYNTHETIC lab only. Tables, columns and search indexes as on the live server (2026-12-22), no triggers.
create extension if not exists postgis schema public;
create extension if not exists pg_trgm schema extensions;
create extension if not exists btree_gin schema extensions;
create extension if not exists btree_gist schema extensions;
create schema if not exists app_private;
create table public.catalog_releases(id uuid primary key, status text not null, venue_total int not null, dish_total int not null, created_at timestamptz not null default now(), activated_at timestamptz, expires_at timestamptz);
create table public.catalog_release_highlights(release_id uuid primary key, featured_dishes jsonb);
create table public.dishes(id text primary key, dietary_status jsonb);
create table public.catalog_dish_search_names(release_id uuid not null, name_key uuid not null, name text not null, food_type text, venue_ids text[] not null, primary key(release_id,name_key));
create table public.catalog_raw_venue_cards(release_id uuid not null,id text not null,building_id text not null,name text not null,building_name text,building_type text,unit_number text,floor text,address text,postal_code text,operating_hours text,image_url text,latitude float8,longitude float8,listing_location geography,is_open bool not null,menu_count int not null,cuisine_tags text[] not null,dietary_flags text[] not null,min_price numeric,quality_rating numeric not null,quality_review_count int not null,representative_dish jsonb,verification_status text not null,menu_rights_status text not null,media_rights_status text not null,menu_source_url text,media_source_url text,updated_at timestamptz,logo_url text,main_price numeric,quality_score float8);
create table public.catalog_raw_dish_cards(release_id uuid not null,id text not null,venue_id text not null,building_id text not null,name text not null,venue_name text not null,building_name text,building_type text,description text,price numeric,price_range text,image_url text,distance_meters int,rating numeric not null,review_count int not null,cuisine_tags text[] not null,dietary_flags text[] not null,is_open bool not null,listing_location geography,verification_status text not null,menu_rights_status text not null,media_rights_status text not null,menu_source_url text,media_source_url text,updated_at timestamptz,food_type text,quality_score float8,price_basis text,food_category text);
create function public.catalog_raw_require_authenticated() returns void language plpgsql security definer set search_path to 'public','extensions' as $$
begin
  if auth.uid() is null and coalesce(auth.role(), '') not in ('anon', 'authenticated') then raise exception 'authentication required' using errcode = '42501'; end if;
end $$;
