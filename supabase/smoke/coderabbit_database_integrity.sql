do $$
begin
  if position('current merchant verification decisions are admin-only' in pg_get_functiondef(
    'public.enforce_merchant_verification_decision_guard()'::regprocedure
  )) = 0 then raise exception 'current merchant approval transition is not guarded'; end if;

  if position('left join public.public_profiles up' in pg_get_functiondef(
    'public.get_home_social_feed_v2(integer,timestamp with time zone,uuid)'::regprocedure
  )) = 0 then raise exception 'feed does not read the public author projection'; end if;

  if position('public.catalog_menu_is_displayable' in pg_get_functiondef(
    'app_private.get_post_by_id(uuid)'::regprocedure
  )) = 0 then raise exception 'linked dish display rules absent'; end if;

  if position('app_private.account_is_deactivated(up.id)' in pg_get_functiondef(
    'app_private.search_profiles(text,integer,integer)'::regprocedure
  )) = 0 then raise exception 'profile lifecycle filter absent'; end if;

  if position('m.media_key' in pg_get_functiondef(
    'public.catalog_raw_dish_detail(text,uuid)'::regprocedure
  )) = 0 then raise exception 'current source proof absent for snapshot media'; end if;

  if position('where merchant_email_outbox.merchant_account_id = excluded.merchant_account_id'
    in pg_get_functiondef(
      'public.app_enqueue_merchant_email(uuid,uuid,text,text,text,text,text,jsonb)'::regprocedure
    )) = 0 then raise exception 'outbox write lacks account scope'; end if;

  if position('worker_lock_id = p_worker_id' in pg_get_functiondef(
    'public.complete_account_deletion_request(uuid,uuid,boolean)'::regprocedure
  )) = 0 then raise exception 'deletion completion lacks lease ownership'; end if;

  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'submit_user_stall_submission') <> 1
  then raise exception 'public stall submission signatures are ambiguous'; end if;

  if position('eligible_dish_ids as not materialized' in pg_get_functiondef(
    'public.search_dishes(text,double precision,double precision,integer,text[],integer,double precision,text,text,text,text[],numeric,boolean,text[],text[])'::regprocedure
  )) = 0 then raise exception 'candidate search eligibility is not applied before caps'; end if;
end;
$$;
