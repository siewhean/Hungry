-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/report_digest_leases.sql
alter table public.content_reports
  add column alert_batch_id uuid,
  add column alert_lease_id uuid,
  add column alert_leased_at timestamptz;

create index content_reports_alert_batch_idx on public.content_reports (alert_batch_id)
  where alerted_at is null and alert_batch_id is not null;

create function public.claim_report_digest_batch(p_limit integer, p_lease_id uuid)
returns table (id uuid, target_type text, target_id text, reason text, created_at timestamptz, batch_id uuid)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_batch_id uuid;
begin
  if p_lease_id is null then
    raise exception 'report digest lease ID required' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(873119302);
  select cr.alert_batch_id into v_batch_id
  from public.content_reports cr
  where cr.alert_batch_id is not null and cr.alerted_at is null
    and (cr.alert_leased_at is null or cr.alert_leased_at < now() - interval '15 minutes')
  order by cr.created_at, cr.id
  limit 1;

  if v_batch_id is null then
    v_batch_id := gen_random_uuid();
    with picked as (
      select cr.id
      from public.content_reports cr
      where cr.alerted_at is null and cr.alert_batch_id is null and cr.status = 'open'
      order by cr.created_at, cr.id
      limit greatest(1, least(coalesce(p_limit, 50), 200))
      for update skip locked
    )
    update public.content_reports cr
    set alert_batch_id = v_batch_id
    from picked where cr.id = picked.id;
  end if;

  return query
  with claimed as (
    update public.content_reports cr
    set alert_lease_id = p_lease_id, alert_leased_at = now()
    where cr.alert_batch_id = v_batch_id and cr.alerted_at is null
      and (cr.alert_leased_at is null or cr.alert_leased_at < now() - interval '15 minutes')
    returning cr.id, cr.target_type, cr.target_id, cr.reason, cr.created_at, cr.alert_batch_id
  )
  select c.id, c.target_type, c.target_id, c.reason, c.created_at, c.alert_batch_id
  from claimed c order by c.created_at, c.id;
end;
$$;

create function public.finish_report_digest_batch(
  p_batch_id uuid, p_lease_id uuid, p_delivered boolean
)
returns integer
language sql
security invoker
set search_path = ''
as $$
  with finished as (
    update public.content_reports cr
    set alerted_at = case when p_delivered then now() end,
        alert_lease_id = null, alert_leased_at = null,
        alert_batch_id = case when not p_delivered then cr.alert_batch_id end
    where cr.alert_batch_id = p_batch_id and cr.alert_lease_id = p_lease_id
      and cr.alerted_at is null and p_delivered is not null
    returning cr.id
  )
  select count(*)::integer from finished;
$$;

revoke all on function public.claim_report_digest_batch(integer,uuid) from public, anon, authenticated;
grant execute on function public.claim_report_digest_batch(integer,uuid) to service_role;
revoke all on function public.finish_report_digest_batch(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.finish_report_digest_batch(uuid,uuid,boolean) to service_role;

create or replace function public.claim_content_reports_for_alert(p_limit integer default 50)
returns table (id uuid, target_type text, target_id text, reason text, created_at timestamptz)
language sql volatile security invoker set search_path = public
as $$
  with picked as (
    select cr.id from public.content_reports cr
    where cr.alerted_at is null and cr.alert_batch_id is null and cr.status = 'open'
    order by cr.created_at
    limit greatest(1, least(coalesce(p_limit, 50), 200))
    for update skip locked
  )
  update public.content_reports cr set alerted_at = now()
  from picked where cr.id = picked.id
  returning cr.id, cr.target_type, cr.target_id, cr.reason, cr.created_at;
$$;
