-- Read-only catalog smoke; never dispatches pushes or mutates jobs/receipts.
do $$
declare f regprocedure;
begin
  if to_regclass('public.notification_receipts') is null then raise exception 'receipt table missing'; end if;
  if not (select relrowsecurity from pg_class where oid='public.notification_receipts'::regclass) then
    raise exception 'receipt RLS disabled'; end if;
  if has_table_privilege('anon','public.notification_receipts','select') or
     has_table_privilege('authenticated','public.notification_receipts','select') then
    raise exception 'receipt tokens exposed'; end if;
  foreach f in array array['public.record_notification_tickets(uuid,jsonb)'::regprocedure,
    'public.claim_notification_receipts(integer)'::regprocedure,'public.settle_notification_receipts(jsonb)'::regprocedure]
  loop
    if has_function_privilege('anon',f,'execute') or has_function_privilege('authenticated',f,'execute') then
      raise exception 'receipt RPC exposed: %',f; end if;
    if not has_function_privilege('service_role',f,'execute') then raise exception 'service receipt RPC grant missing'; end if;
  end loop;
  if not exists(select 1 from pg_constraint where conrelid='public.notification_jobs'::regclass and
    conname='notification_jobs_status_check' and pg_get_constraintdef(oid) like '%delivery_unknown%' and pg_get_constraintdef(oid) like '%accepted%') then
    raise exception 'notification lifecycle states missing'; end if;
  if position('notification_receipts' in pg_get_functiondef('public.invoke_notification_worker()'::regprocedure))=0 then
    raise exception 'existing scheduler does not wake for receipts'; end if;
end;
$$;
