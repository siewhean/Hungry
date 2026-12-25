do $$
begin
  if has_table_privilege('authenticated', 'app_private.push_token_order', 'SELECT')
    or has_table_privilege('anon', 'app_private.push_token_order', 'SELECT') then
    raise exception 'push ordering metadata is exposed';
  end if;
  if not has_function_privilege('authenticated', 'public.register_push_token_v2(text,text,uuid,bigint)', 'EXECUTE')
    or has_function_privilege('anon', 'public.register_push_token_v2(text,text,uuid,bigint)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.unregister_push_token_v2(text,uuid,bigint)', 'EXECUTE')
    or has_function_privilege('anon', 'public.unregister_push_token_v2(text,uuid,bigint)', 'EXECUTE') then
    raise exception 'push ordering execute privileges are inconsistent';
  end if;
end;
$$;
