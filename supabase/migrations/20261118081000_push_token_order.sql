-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/push_token_order.sql
create table app_private.push_token_order (
  token_hash bytea primary key,
  installation_id uuid not null,
  generation bigint not null check (generation > 0),
  session_started_at timestamptz not null,
  legacy_unbound boolean not null default false
);

alter table app_private.push_token_order enable row level security;
revoke all on table app_private.push_token_order from public, anon, authenticated;

create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_platform not in ('ios', 'android') then
    raise exception 'invalid platform' using errcode = '22023';
  end if;
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$' then
    raise exception 'invalid push token' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_token, 90728));
  if exists (select 1 from app_private.push_token_order where token_hash = sha256(convert_to(p_token, 'UTF8'))) then
    return;
  end if;
  insert into public.user_push_tokens (token, user_id, platform, updated_at)
  values (p_token, v_user_id, p_platform, now())
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        updated_at = now();
end;
$$;

create or replace function public.unregister_push_token(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_token_hash bytea;
  v_session_started_at timestamptz;
begin
  if v_user_id is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_token, 90728));
  v_token_hash := sha256(convert_to(p_token, 'UTF8'));
  if exists (select 1 from app_private.push_token_order where token_hash = v_token_hash) then
    select s.created_at into v_session_started_at
    from auth.sessions s
    where s.id = (auth.jwt()->>'session_id')::uuid and s.user_id = v_user_id;

    update app_private.push_token_order set
      legacy_unbound = true,
      session_started_at = v_session_started_at
    where token_hash = v_token_hash
      and session_started_at <= v_session_started_at
      and exists (
        select 1 from public.user_push_tokens
        where token = p_token and user_id = v_user_id
      );
    if not found then return; end if;
  end if;
  delete from public.user_push_tokens
  where token = p_token
    and user_id = v_user_id;
end;
$$;

create or replace function public.register_push_token_v2(p_token text, p_platform text, p_installation_id uuid, p_generation bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_session_started_at timestamptz;
  v_token_hash bytea;
  v_order app_private.push_token_order%rowtype;
begin
  if v_user_id is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_platform is null or p_platform not in ('ios', 'android') then
    raise exception 'invalid platform' using errcode = '22023';
  end if;
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$' then
    raise exception 'invalid push token' using errcode = '22023';
  end if;
  if p_installation_id is null or p_generation is null or p_generation <= 0 then
    raise exception 'invalid push registration order' using errcode = '22023';
  end if;

  select s.created_at into v_session_started_at
  from auth.sessions s
  where s.id = (auth.jwt()->>'session_id')::uuid and s.user_id = v_user_id;
  if v_session_started_at is null then
    raise exception 'active auth session required' using errcode = '42501';
  end if;

  v_token_hash := sha256(convert_to(p_token, 'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(p_token, 90728));
  select * into v_order from app_private.push_token_order where token_hash = v_token_hash;
  if found then
    if v_session_started_at < v_order.session_started_at then
      return;
    end if;
    if v_order.legacy_unbound and v_session_started_at <= v_order.session_started_at then
      return;
    end if;
    if v_order.installation_id = p_installation_id then
      if p_generation <= v_order.generation then return; end if;
    elsif v_session_started_at <= v_order.session_started_at then
      return;
    end if;
  end if;

  insert into app_private.push_token_order (token_hash, installation_id, generation, session_started_at)
  values (v_token_hash, p_installation_id, p_generation, v_session_started_at)
  on conflict (token_hash) do update set
    installation_id = excluded.installation_id,
    generation = excluded.generation,
    legacy_unbound = false,
    session_started_at = greatest(app_private.push_token_order.session_started_at, excluded.session_started_at);

  insert into public.user_push_tokens (token, user_id, platform, updated_at)
  values (p_token, v_user_id, p_platform, now())
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        updated_at = now();
end;
$$;

create or replace function public.unregister_push_token_v2(p_token text, p_installation_id uuid, p_generation bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_session_started_at timestamptz;
  v_token_hash bytea;
  v_order app_private.push_token_order%rowtype;
begin
  if v_user_id is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$' then
    raise exception 'invalid push token' using errcode = '22023';
  end if;
  if p_installation_id is null or p_generation is null or p_generation <= 0 then
    raise exception 'invalid push registration order' using errcode = '22023';
  end if;

  select s.created_at into v_session_started_at
  from auth.sessions s
  where s.id = (auth.jwt()->>'session_id')::uuid and s.user_id = v_user_id;
  if v_session_started_at is null then
    raise exception 'active auth session required' using errcode = '42501';
  end if;

  v_token_hash := sha256(convert_to(p_token, 'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(p_token, 90728));
  if exists (select 1 from public.user_push_tokens where token = p_token and user_id <> v_user_id) then
    return;
  end if;
  select * into v_order from app_private.push_token_order where token_hash = v_token_hash;
  if found and (v_order.installation_id <> p_installation_id
    or v_session_started_at < v_order.session_started_at
    or p_generation <= v_order.generation) then
    return;
  end if;

  insert into app_private.push_token_order (token_hash, installation_id, generation, session_started_at)
  values (v_token_hash, p_installation_id, p_generation, v_session_started_at)
  on conflict (token_hash) do update set
    generation = excluded.generation,
    session_started_at = greatest(app_private.push_token_order.session_started_at, excluded.session_started_at);

  delete from public.user_push_tokens
  where token = p_token
    and user_id = v_user_id;
end;
$$;

revoke all on function public.register_push_token_v2(text,text,uuid,bigint) from public, anon, authenticated;
grant execute on function public.register_push_token_v2(text,text,uuid,bigint) to authenticated;
revoke all on function public.unregister_push_token_v2(text,uuid,bigint) from public, anon, authenticated;
grant execute on function public.unregister_push_token_v2(text,uuid,bigint) to authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note) values
  ('rpc/register_push_token_v2', null, 10, 'generation-ordered mobile token registration'),
  ('rpc/unregister_push_token_v2', null, 10, 'generation-ordered mobile token unbind');

