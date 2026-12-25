create schema if not exists rollback_archive;
create table if not exists rollback_archive.report_digest_leases_20261118082000 (
  id uuid primary key,
  alert_batch_id uuid not null,
  alert_lease_id uuid,
  alert_leased_at timestamptz
);
insert into rollback_archive.report_digest_leases_20261118082000
select id, alert_batch_id, alert_lease_id, alert_leased_at
from public.content_reports where alert_batch_id is not null
on conflict (id) do update set
  alert_batch_id = excluded.alert_batch_id, alert_lease_id = excluded.alert_lease_id,
  alert_leased_at = excluded.alert_leased_at;

create or replace function public.claim_content_reports_for_alert(p_limit integer default 50)
returns table (
  id uuid,
  target_type text,
  target_id text,
  reason text,
  created_at timestamptz
)
language sql
volatile
security invoker
set search_path = public
as $$
  with picked as (
    select cr.id
    from public.content_reports cr
    where cr.alerted_at is null
      and cr.status = 'open'
    order by cr.created_at
    limit greatest(1, least(coalesce(p_limit, 50), 200))
    for update skip locked
  )
  update public.content_reports cr
  set alerted_at = now()
  from picked
  where cr.id = picked.id
  returning cr.id, cr.target_type, cr.target_id, cr.reason, cr.created_at;
$$;

drop function public.finish_report_digest_batch(uuid,uuid,boolean);
drop function public.claim_report_digest_batch(integer,uuid);
drop index public.content_reports_alert_batch_idx;
alter table public.content_reports
  drop column alert_batch_id,
  drop column alert_lease_id,
  drop column alert_leased_at;
