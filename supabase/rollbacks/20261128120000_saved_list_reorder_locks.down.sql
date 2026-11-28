do $$
declare
  target record;
  body text;
  lock_line text;
begin
  for target in
    select *
    from (values
      ('app_private.reorder_checklist_items(uuid,uuid[])'::regprocedure, 'p_checklist_id', 'checklist'),
      ('app_private.reorder_portfolio_items(uuid,uuid[],timestamp with time zone)'::regprocedure, 'p_portfolio_id', 'portfolio')
    ) as fn(signature, list_id, kind)
  loop
    body := pg_get_functiondef(target.signature);
    lock_line := format(
      '  perform pg_advisory_xact_lock(hashtextextended(%L || %I::text, 0));%s',
      'saved-list-reorder:' || target.kind || ':', target.list_id, chr(10)
    );
    if strpos(body, lock_line) > 0 then
      execute replace(body, lock_line, '');
    end if;
  end loop;
end;
$$;
