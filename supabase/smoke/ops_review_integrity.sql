-- Read-only structural checks; behavioral rollback/ACL cases run in the isolated DB test.
do $$
declare
  v_function oid := to_regprocedure('public.app_review_dish_draft(uuid,uuid,text,text,text,text)');
begin
  if v_function is null then raise exception 'ops review RPC missing'; end if;
  if not exists (select 1 from pg_proc where oid = v_function and prosecdef
    and coalesce(proconfig, '{}'::text[]) @> array['search_path=""']) then
    raise exception 'ops review RPC must use definer privileges and empty search path';
  end if;
  if has_function_privilege('anon', v_function, 'execute')
    or has_function_privilege('authenticated', v_function, 'execute')
    or not has_function_privilege('service_role', v_function, 'execute') then
    raise exception 'ops review RPC grants are unsafe';
  end if;
  if not exists (select 1 from pg_attribute
    where attrelid = 'public.dishes_draft'::regclass and attname = 'review_notes'
      and not attisdropped) then raise exception 'review notes column missing'; end if;
  if to_regclass('public.dishes_draft_review_cursor_idx') is null then
    raise exception 'ops review cursor index missing';
  end if;
end;
$$;
