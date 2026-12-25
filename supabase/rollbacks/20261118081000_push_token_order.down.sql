-- expect-row-loss: app_private.push_token_order,app_private.request_rate_rules
create schema if not exists rollback_archive;
create table if not exists rollback_archive.push_token_order_20261118081000
  (like app_private.push_token_order including all);
insert into rollback_archive.push_token_order_20261118081000
select * from app_private.push_token_order
on conflict (token_hash) do update set
  installation_id = excluded.installation_id, generation = excluded.generation,
  session_started_at = excluded.session_started_at,
  legacy_unbound = excluded.legacy_unbound;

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

  -- A device moves to whoever signed in on it last.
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
begin
  if v_user_id is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  delete from public.user_push_tokens
  where token = p_token
    and user_id = v_user_id;
end;
$$;

drop function public.register_push_token_v2(text,text,uuid,bigint);
drop function public.unregister_push_token_v2(text,uuid,bigint);
delete from app_private.request_rate_rules where route = 'rpc/register_push_token_v2';
delete from app_private.request_rate_rules where route = 'rpc/unregister_push_token_v2';
drop table app_private.push_token_order;

