-- down-loses-data: removes only the rate-limit config row added for get_public_user_portfolios
delete from app_private.request_rate_rules
where route = 'rpc/get_public_user_portfolios';

revoke execute on function public.get_public_user_portfolios(uuid) from anon, authenticated, service_role;
drop function if exists public.get_public_user_portfolios(uuid);

create or replace function app_private.can_read_author_content(p_author_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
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
