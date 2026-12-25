-- Read-only catalog smoke for the OCR integrity RPC. Does not process submissions
-- or touch draft evidence. Behavioral/rollback/concurrency checks run separately
-- in scripts/test_ocr_ingestion_integrity.py against disposable local PostgreSQL.
begin read only;
do $smoke$
declare
  v_function oid := to_regprocedure('public.app_complete_menu_photo_ingestion(uuid,text,jsonb,text)');
  v_definition record;
begin
  if v_function is null then raise exception 'OCR integrity function missing'; end if;
  select prosecdef, prorettype, proconfig, proargnames, prosrc, proacl, proowner
    into v_definition from pg_catalog.pg_proc where oid = v_function;
  if not v_definition.prosecdef or v_definition.prorettype <> 'integer'::regtype then
    raise exception 'OCR RPC must be SECURITY DEFINER returning integer';
  end if;
  if not coalesce('search_path=""' = any(v_definition.proconfig), false) then
    raise exception 'OCR RPC search_path is not empty';
  end if;
  if v_definition.proargnames is distinct from array['p_submission_id','p_ocr_job_id','p_items','p_ocr_text']::text[] then
    raise exception 'OCR RPC argument contract changed';
  end if;
  if has_function_privilege('anon', v_function, 'execute')
     or has_function_privilege('authenticated', v_function, 'execute')
     or not has_function_privilege('service_role', v_function, 'execute')
     or exists (
       select 1 from pg_catalog.aclexplode(coalesce(v_definition.proacl, pg_catalog.acldefault('f', v_definition.proowner))) a
       where a.grantee = 0 and a.privilege_type = 'EXECUTE'
     ) then
    raise exception 'OCR RPC execute privileges are not service-only';
  end if;
  if position('pg_advisory_xact_lock' in v_definition.prosrc) = 0
     or position('ocr_job_not_current' in v_definition.prosrc) = 0
     or position('confidence_bumps = confidence_bumps + 1' in v_definition.prosrc) = 0 then
    raise exception 'OCR RPC is missing expected locking/job/confidence guard';
  end if;
end;
$smoke$;
rollback;
