-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/coderabbit_database_integrity.sql
create or replace function pg_temp.replace_hungry_audit_anchor(
  fn regprocedure, old_sql text, new_sql text, expected integer default 1
)
returns void language plpgsql as $$
declare
  definition text := pg_get_functiondef(fn);
  body text := (select prosrc from pg_proc where oid = fn);
  hits integer := (length(body) - length(replace(body, old_sql, ''))) / length(old_sql);
begin
  if hits <> expected then
    raise exception 'unexpected body for %: expected % patch anchors, found %', fn, expected, hits;
  end if;
  execute replace(definition, old_sql, new_sql);
end;
$$;

select pg_temp.replace_hungry_audit_anchor(
  'public.enforce_merchant_verification_decision_guard()'::regprocedure,
  $before$  elsif tg_op = 'UPDATE' then
    if old.verified_at is distinct from new.verified_at$before$,
  $after$  elsif tg_op = 'UPDATE' then
    if old.status = 'verified'
      and new.status is distinct from old.status
      and (old.expires_at is null or old.expires_at > now()) then
      raise exception 'current merchant verification decisions are admin-only' using errcode = '42501';
    end if;

    if old.verified_at is distinct from new.verified_at$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.get_home_social_feed_v2(integer,timestamp with time zone,uuid)'::regprocedure,
  $before$left join user_profiles up on up.id = p.author_id$before$,
  $after$left join public.public_profiles up on up.id = p.author_id$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'app_private.get_post_by_id(uuid)'::regprocedure,
  $before$    d.image_url as dish_image_url,$before$,
  $after$    public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) as dish_image_url,$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'app_private.get_post_by_id(uuid)'::regprocedure,
  $before$  left join public.dishes d on d.id = p.dish_id$before$,
  $after$  left join public.dishes d on d.id = p.dish_id
    and d.archived_at is null
    and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'app_private.search_profiles(text,integer,integer)'::regprocedure,
  $before$    and up.id <> auth.uid()$before$,
  $after$    and up.id <> auth.uid()
    and not app_private.account_is_deactivated(up.id)$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.app_enqueue_merchant_email(uuid,uuid,text,text,text,text,text,jsonb)'::regprocedure,
  $before$  v_template text := lower(trim(coalesce(p_template, '')));$before$,
  $after$  v_template text := lower(trim(coalesce(p_template, '')));
  v_scoped_key text;$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.app_enqueue_merchant_email(uuid,uuid,text,text,text,text,text,jsonb)'::regprocedure,
  $before$  insert into merchant_email_outbox ($before$,
  $after$  select mbo.dedupe_key into v_scoped_key
  from merchant_email_outbox mbo
  where mbo.merchant_account_id = p_merchant_account_id
    and mbo.dedupe_key = trim(p_dedupe_key);

  v_scoped_key := coalesce(
    v_scoped_key,
    'merchant:' || p_merchant_account_id::text || ':' || trim(p_dedupe_key)
  );

  insert into merchant_email_outbox ($after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.app_enqueue_merchant_email(uuid,uuid,text,text,text,text,text,jsonb)'::regprocedure,
  $before$    'queued',
    trim(p_dedupe_key),$before$,
  $after$    'queued',
    v_scoped_key,$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.app_enqueue_merchant_email(uuid,uuid,text,text,text,text,text,jsonb)'::regprocedure,
  $before$    end
  returning id into v_email_id;$before$,
  $after$    end
  where merchant_email_outbox.merchant_account_id = excluded.merchant_account_id
  returning id into v_email_id;

  if not found then
    raise exception 'merchant email dedupe ownership mismatch' using errcode = '42501';
  end if;$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.anonymize_account_deletion_request(uuid,uuid)'::regprocedure,
  $before$  v_user_id := v_request.user_id;$before$,
  $after$  if p_worker_id is null
    or v_request.status <> 'processing'
    or v_request.worker_lock_id is distinct from p_worker_id
    or v_request.worker_locked_at is null
    or v_request.worker_locked_at < now() - interval '15 minutes'
  then
    raise exception 'account deletion lease is no longer owned' using errcode = '55000';
  end if;

  v_user_id := v_request.user_id;$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.anonymize_account_deletion_request(uuid,uuid)'::regprocedure,
  $before$    worker_lock_id = coalesce(p_worker_id, worker_lock_id),$before$,
  $after$    worker_lock_id = p_worker_id,$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.purge_account_deletion_residual_data(uuid,uuid)'::regprocedure,
  $before$  if v_request.legal_hold then$before$,
  $after$  if p_worker_id is null
    or v_request.status <> 'processing'
    or v_request.worker_lock_id is distinct from p_worker_id
    or v_request.worker_locked_at is null
    or v_request.worker_locked_at < now() - interval '15 minutes'
  then
    raise exception 'account deletion lease is no longer owned' using errcode = '55000';
  end if;

  if v_request.legal_hold then$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.complete_account_deletion_request(uuid,uuid,boolean)'::regprocedure,
  $before$  where id = p_request_id
  returning user_id into v_user_id;$before$,
  $after$  where id = p_request_id
    and status = 'processing'
    and not legal_hold
    and anonymized_at is not null
    and p_worker_id is not null
    and worker_lock_id = p_worker_id
    and worker_locked_at >= now() - interval '15 minutes'
  returning user_id into v_user_id;$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.complete_account_deletion_request(uuid,uuid,boolean)'::regprocedure,
  $before$    raise exception 'account deletion request not found' using errcode = 'P0002';$before$,
  $after$    raise exception 'account deletion request is not owned or not ready' using errcode = '55000';$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.catalog_raw_dish_detail(text,uuid)'::regprocedure,
  $before$  select to_jsonb(c) - 'listing_location' || jsonb_build_object('media', coalesce((select jsonb_agg(jsonb_build_object('url', m.url, 'source_url', m.source_url, 'rights_status', m.rights_status, 'approved_for_display', m.approved_for_display, 'sort_order', m.sort_order) order by m.sort_order) from public.catalog_raw_dish_media m where m.release_id = v_release and m.dish_id = c.id), '[]'::jsonb)) into v_result
  from public.catalog_raw_dish_cards c where c.release_id = v_release and c.id = p_dish_id;$before$,
  $after$  select (to_jsonb(c) - 'listing_location' - 'gallery' - 'image_url') ||
    jsonb_build_object(
      'media', permitted.media,
      'gallery', permitted.gallery,
      'image_url', case
        when c.image_url = public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url)
          or c.image_url = any(permitted.urls)
          or c.image_url = public.catalog_display_image_url(v.image_url, v.media_approved_for_display, v.media_rights_status, v.media_source_url)
        then c.image_url
      end
    )
    into v_result
  from public.catalog_raw_dish_cards c
  join public.dishes d on d.id = c.id
  left join public.venues v on v.id = d.venue_id
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object(
             'url', m.url, 'source_url', live.source_url, 'rights_status', live.rights_status,
             'approved_for_display', true, 'sort_order', m.sort_order
           ) order by m.sort_order, m.media_key), '[]'::jsonb) as media,
           coalesce(jsonb_agg(m.url order by m.sort_order, m.media_key) filter (where m.sort_order >= 0), '[]'::jsonb) as gallery,
           coalesce(array_agg(m.url), '{}'::text[]) as urls
    from public.catalog_raw_dish_media m
    join lateral (
      select d.image_url as url, d.media_source_url as source_url, d.media_rights_status as rights_status,
             d.media_approved_for_display as approved
      where m.media_key = 'inline:' || d.id
      union all
      select di.url, di.media_source_url, di.media_rights_status, di.media_approved_for_display
      from public.dish_images di
      where di.dish_id = d.id and di.id::text = m.media_key
    ) live on live.url = m.url
    where m.release_id = v_release
      and m.dish_id = c.id
      and public.catalog_display_image_url(m.url, m.approved_for_display, m.rights_status, m.source_url) is not null
      and public.catalog_display_image_url(live.url, live.approved, live.rights_status, live.source_url) is not null
  ) permitted
  where c.release_id = v_release and c.id = p_dish_id
    and d.archived_at is null
    and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url);$after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.search_dishes(text,double precision,double precision,integer,text[],integer,double precision,text,text,text,text[],numeric,boolean,text[],text[])'::regprocedure,
  $before$  candidate_ids as materialized ($before$,
  $after$  eligible_dish_ids as not materialized (
    select d.id
    from dishes d
    join venues v on v.id = d.venue_id
    join buildings b on b.id = d.building_id
    cross join params
    where public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      and d.archived_at is null
      and (not params.area_requested or params.area_found)
      and (params.venue_id is null or d.venue_id = params.venue_id)
      and (not params.open_only or (v.is_open = true and b.is_closed_today = false))
      and (params.max_price is null or d.price <= params.max_price)
      and (
        cardinality(params.cuisine_patterns) = 0
        or lower(concat_ws(' ', d.name, d.food_type, d.course, array_to_string(d.taste_tags, ' '), array_to_string(d.cuisine_tags, ' '), array_to_string(v.cuisine_tags, ' '))) ~ any (params.cuisine_patterns)
      )
      and (
        cardinality(params.staple_patterns) = 0
        or lower(concat_ws(' ', d.name, d.food_type, d.course, array_to_string(d.taste_tags, ' '), array_to_string(d.cuisine_tags, ' '), array_to_string(v.cuisine_tags, ' '))) ~ any (params.staple_patterns)
      )
      and (
        cardinality(params.cuisine_tags) = 0
        or d.cuisine_tags && params.cuisine_tags
        or v.cuisine_tags && params.cuisine_tags
      )
      and (
        cardinality(params.dietary_flags) = 0
        or not exists (
          -- Every requested flag must hold, each one from the dish's own flags, its venue's
          -- tags or its dietary-flag rows. Before, one matching flag let the dish through.
          select 1
          from unnest(params.dietary_flags) as requested(flag)
          where not (
            requested.flag = any(coalesce(d.availability_flags, '{}'::text[]))
            or requested.flag = any(coalesce(v.dietary_tags, '{}'::text[]))
            or exists (
              select 1
              from dish_dietary_flags ddf
              join dietary_flags df on df.id = ddf.dietary_flag_id
              where ddf.dish_id = d.id
                and df.slug::text = requested.flag
            )
          )
        )
      )
      and (
        params.radius_meters is null
        or (
          params.lat is not null
          and params.lng is not null
          and st_dwithin(
            coalesce(v.location, b.location),
            st_setsrid(st_makepoint(params.lng, params.lat), 4326)::geography,
            params.radius_meters
          )
        )
        or (
          (params.lat is null or params.lng is null)
          and d.distance_meters <= params.radius_meters
        )
      )
  ),
  candidate_ids as materialized ($after$
);

select pg_temp.replace_hungry_audit_anchor(
  'public.search_dishes(text,double precision,double precision,integer,text[],integer,double precision,text,text,text,text[],numeric,boolean,text[],text[])'::regprocedure,
  $before$          and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)$before$,
  $after$          and exists (select 1 from eligible_dish_ids eligible where eligible.id = d.id)$after$, 4
);

alter function public.submit_user_stall_submission(text,text,text,text,text,text,text,text,text,text,text,text,jsonb,jsonb,text) set schema app_private;
alter function public.submit_user_stall_submission(text,text,text,text,text,text,text,text,text,text,text,text,text,jsonb,jsonb,text) set schema app_private;
