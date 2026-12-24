-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/fix_visibility_security_and_guest_lists.sql
-- Fix search_path on app_private.can_read_author_content and expose public-list
-- reads for signed-out guests via a tightly scoped SECURITY DEFINER RPC.

create or replace function app_private.can_read_author_content(p_author_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_author_id is not null
    and (
      auth.uid() = p_author_id
      or (
        not app_private.account_is_deactivated(p_author_id)
        and (
          auth.uid() is null
          or not public.app_user_block_exists(auth.uid(), p_author_id)
        )
      )
    );
$$;

revoke all on function app_private.can_read_author_content(uuid) from public;
grant execute on function app_private.can_read_author_content(uuid) to anon, authenticated, service_role;

create or replace function public.get_public_user_portfolios(p_user_id uuid)
returns setof public.portfolios
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select p.*
  from public.portfolios p
  where p.owner_id = p_user_id
    and p.visibility = 'public'
    and app_private.can_read_author_content(p_user_id)
  order by p.created_at desc
  limit 40;
$$;

revoke all on function public.get_public_user_portfolios(uuid) from public;
grant execute on function public.get_public_user_portfolios(uuid) to anon, authenticated, service_role;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/get_public_user_portfolios', 60, 120, 'guest and signed-in profile public portfolio list read')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;
