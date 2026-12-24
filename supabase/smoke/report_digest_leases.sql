do $$
begin
  if not has_function_privilege('service_role', 'public.claim_report_digest_batch(integer,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.claim_report_digest_batch(integer,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.claim_report_digest_batch(integer,uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.finish_report_digest_batch(uuid,uuid,boolean)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.finish_report_digest_batch(uuid,uuid,boolean)', 'EXECUTE')
    or has_function_privilege('anon', 'public.finish_report_digest_batch(uuid,uuid,boolean)', 'EXECUTE') then
    raise exception 'report digest lease RPCs must remain service-only';
  end if;
end;
$$;
