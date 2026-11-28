create schema auth;
create schema app_private;
create schema extensions;
create extension citext with schema extensions;

create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create table auth.users (id uuid primary key, created_at timestamptz not null default now());
create table public.user_profiles (id uuid primary key, display_name text, avatar_url text);
create table public.public_profiles (id uuid primary key);
create table public.privacy_settings (user_id uuid primary key, account_visibility text);
create table app_private.request_rate_rules (
  route text primary key, anon_per_minute integer, user_per_minute integer, note text
);
grant usage on schema app_private to anon, authenticated;
grant insert (id, display_name), update (display_name) on table public.user_profiles to authenticated;
create function app_private.can_read_author_content(p_author_id uuid)
returns boolean language sql stable as $$
  select auth.uid() = p_author_id or coalesce(
    (select account_visibility = 'public' from privacy_settings where user_id = p_author_id), true
  );
$$;

insert into auth.users(id) values
  ('00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002'),
  ('00000000-0000-0000-0000-000000000003');
insert into public.user_profiles(id, display_name) select id, 'Diner' from auth.users;
insert into public.public_profiles(id) select id from auth.users;
