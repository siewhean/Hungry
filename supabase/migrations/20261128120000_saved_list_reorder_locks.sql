-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/saved_list_reorder_locks.sql
-- Retain the current public RPC contracts and their parent-row locks. Take each
-- list's transaction lock after its existing authorization and parent lock, then
-- validate and update the complete order while both locks are held.

do $$
declare
  target record;
  body text;
  anchor constant text := '  select count(*) into v_expected_count';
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
      continue;
    end if;
    if length(body) - length(replace(body, anchor, '')) <> length(anchor) then
      raise exception 'Cannot locate validation in %', target.signature;
    end if;
    execute replace(body, anchor, lock_line || anchor);
  end loop;
end;
$$;
