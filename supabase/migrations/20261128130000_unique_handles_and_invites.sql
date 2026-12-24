-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/unique_handles_and_invites.sql
-- Public identity and single-credit first-signup attribution. Account-owned writes
-- go through locked RPCs; the existing profile column grants exclude these columns.
alter table public.user_profiles
  add column handle extensions.citext,
  add column handle_changed_at timestamptz,
  add column invited_by_user_id uuid references public.user_profiles(id) on delete set null,
  add constraint user_profiles_normalized_handle check (
    handle is null or
    (handle::text = lower(handle::text) and handle::text ~ '^[a-z0-9_]{3,24}$')
  );

create unique index user_profiles_handle_lower_key on public.user_profiles (handle)
  where handle is not null;
create index user_profiles_inviter_idx on public.user_profiles (invited_by_user_id)
  where invited_by_user_id is not null;

create table public.invite_credits (
  invitee_id uuid primary key references public.user_profiles(id) on delete cascade,
  inviter_id uuid not null references public.user_profiles(id) on delete cascade,
  credited_at timestamptz not null default now(),
  check (invitee_id <> inviter_id)
);
create index invite_credits_inviter_idx on public.invite_credits (inviter_id);
alter table public.invite_credits enable row level security;
revoke all on table public.invite_credits from public, anon, authenticated;

create or replace function app_private.claim_profile_handle(p_handle text, p_on_signup boolean)
returns text
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_handle text := lower(btrim(p_handle));
  v_profile public.user_profiles%rowtype;
  v_constraint text;
begin
  if v_user_id is null then
    raise exception 'Sign in to choose a handle.' using errcode = '42501';
  end if;
  if v_handle is null or v_handle !~ '^[a-z0-9_]{3,24}$'
    or v_handle in ('admin','administrator','api','apple','guest','help','hungry','invite','login',
                    'logout','moderator','official','profile','root','settings','signup','support',
                    'system','usehungry','www') then
    return 'invalid_handle';
  end if;

  select * into v_profile from public.user_profiles where id = v_user_id for update;
  if not found then return 'profile_missing'; end if;
  if v_profile.handle = v_handle::extensions.citext then return 'saved'; end if;
  if p_on_signup is true and (
    v_profile.handle is not null or not exists (
      select 1 from auth.users u where u.id = v_user_id and u.created_at >= now() - interval '1 day'
    )
  ) then return 'signup_closed'; end if;
  if v_profile.handle_changed_at > now() - interval '30 days' then return 'rename_cooldown'; end if;

  begin
    update public.user_profiles
    set handle = v_handle::extensions.citext, handle_changed_at = now()
    where id = v_user_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint <> 'user_profiles_handle_lower_key' then raise; end if;
    return 'handle_taken';
  end;
  return 'saved';
end;
$$;

create or replace function public.claim_profile_handle(p_handle text, p_on_signup boolean default false)
returns text
language sql
volatile
security invoker
set search_path = public, app_private, pg_temp
as $$
  select app_private.claim_profile_handle(p_handle, p_on_signup);
$$;

create or replace function app_private.find_public_profile_by_handle(p_handle text)
returns table(id uuid, handle text, display_name text, avatar_url text)
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select up.id, up.handle::text, up.display_name, up.avatar_url
  from public.user_profiles up
  join public.public_profiles pp on pp.id = up.id
  where lower(btrim(p_handle)) ~ '^[a-z0-9_]{3,24}$'
    and up.handle = lower(btrim(p_handle))::extensions.citext
    and app_private.can_read_author_content(up.id);
$$;

create or replace function public.find_public_profile_by_handle(p_handle text)
returns table(id uuid, handle text, display_name text, avatar_url text)
language sql
volatile
security invoker
set search_path = public, app_private, pg_temp
as $$
  select * from app_private.find_public_profile_by_handle(p_handle);
$$;

create or replace function app_private.redeem_profile_invite(p_inviter_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_invitee_id uuid := auth.uid();
  v_previous_inviter uuid;
begin
  if v_invitee_id is null then
    raise exception 'Sign in to accept the invite.' using errcode = '42501';
  end if;
  if p_inviter_id is null or v_invitee_id = p_inviter_id then return 'invalid_inviter'; end if;
  if not exists (
    select 1 from auth.users u where u.id = v_invitee_id and u.created_at >= now() - interval '1 day'
  ) then return 'signup_closed'; end if;
  -- Keep the row locks ordered when two new accounts accept each other's link.
  perform 1 from public.user_profiles
    where id in (v_invitee_id, p_inviter_id) order by id for no key update;
  select up.invited_by_user_id into v_previous_inviter
    from public.user_profiles up where up.id = v_invitee_id;
  if not found then return 'profile_missing'; end if;
  if v_previous_inviter = p_inviter_id then return 'credited'; end if;
  if v_previous_inviter is not null then return 'already_credited'; end if;
  if not exists (
    select 1 from public.user_profiles up
    where up.id = p_inviter_id and up.handle is not null
      and app_private.can_read_author_content(up.id)
      and coalesce((select ps.account_visibility = 'public' from public.privacy_settings ps
        where ps.user_id = up.id), true)
  ) then return 'invalid_inviter'; end if;

  insert into public.invite_credits (inviter_id, invitee_id)
    values (p_inviter_id, v_invitee_id);
  update public.user_profiles set invited_by_user_id = p_inviter_id where id = v_invitee_id;
  return 'credited';
end;
$$;

create or replace function public.redeem_profile_invite(p_inviter_id uuid)
returns text
language sql
volatile
security invoker
set search_path = public, app_private, pg_temp
as $$
  select app_private.redeem_profile_invite(p_inviter_id);
$$;

revoke all on function public.claim_profile_handle(text, boolean) from public, anon, authenticated;
revoke all on function public.redeem_profile_invite(uuid) from public, anon, authenticated;
revoke all on function app_private.claim_profile_handle(text, boolean) from public, anon, authenticated;
revoke all on function app_private.redeem_profile_invite(uuid) from public, anon, authenticated;
grant execute on function public.claim_profile_handle(text, boolean) to authenticated;
grant execute on function public.redeem_profile_invite(uuid) to authenticated;
grant execute on function app_private.claim_profile_handle(text, boolean) to authenticated;
grant execute on function app_private.redeem_profile_invite(uuid) to authenticated;
revoke all on function public.find_public_profile_by_handle(text) from public, anon, authenticated;
revoke all on function app_private.find_public_profile_by_handle(text) from public, anon, authenticated;
grant execute on function public.find_public_profile_by_handle(text) to anon, authenticated;
grant execute on function app_private.find_public_profile_by_handle(text) to anon, authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note) values
  ('rpc/claim_profile_handle', null, 8, 'Claim or rename a profile handle'),
  ('rpc/find_public_profile_by_handle', 25, 45, 'Exact lookup of a visible handle'),
  ('rpc/redeem_profile_invite', null, 8, 'Attribute an invite on signup')
on conflict (route) do update set
  anon_per_minute = excluded.anon_per_minute,
  user_per_minute = excluded.user_per_minute,
  note = excluded.note;
