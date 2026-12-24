-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/catalog_correction_wrong_address.sql
-- Add 'wrong_address' to catalog_corrections so diners can flag street-only addresses
-- that should reference a named building/landmark (e.g. Pioneer Polyclinic).

alter table public.catalog_corrections
  drop constraint if exists catalog_corrections_kind_check;

alter table public.catalog_corrections
  add constraint catalog_corrections_kind_check
  check (
    kind in (
      'closed',
      'wrong_price',
      'wrong_hours',
      'wrong_unit',
      'wrong_address',
      'wrong_dish_info',
      'duplicate',
      'sold_out',
      'other'
    )
  );

create or replace function public.submit_catalog_correction(
  p_venue_id text,
  p_kind text,
  p_dish_id text default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_kind text := lower(nullif(trim(coalesce(p_kind, '')), ''));
  v_note text := left(nullif(trim(coalesce(p_note, '')), ''), 500);
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Sign in to report a problem.' using errcode = '42501';
  end if;

  if v_kind is null
     or v_kind not in (
       'closed',
       'wrong_price',
       'wrong_hours',
       'wrong_unit',
       'wrong_address',
       'wrong_dish_info',
       'duplicate',
       'sold_out',
       'other'
     ) then
    raise exception 'Unsupported correction kind.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.venues v where v.id = p_venue_id) then
    raise exception 'Unknown stall.' using errcode = '22023';
  end if;

  if p_dish_id is not null
     and not exists (
       select 1 from public.dishes d where d.id = p_dish_id and d.venue_id = p_venue_id
     ) then
    raise exception 'That dish does not belong to this stall.' using errcode = '22023';
  end if;

  if p_dish_id is not null and v_kind in ('wrong_unit', 'wrong_address', 'duplicate', 'sold_out') then
    raise exception 'Report this from the stall page.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('catalog_correction:' || v_user::text, 0));

  -- The same open report from the same diner is already in the queue.
  select cc.id into v_id
  from public.catalog_corrections cc
  where cc.reporter_id = v_user
    and cc.venue_id = p_venue_id
    and cc.dish_id is not distinct from p_dish_id
    and cc.kind = v_kind
    and cc.status = 'open'
    and cc.created_at > case
      when v_kind = 'sold_out' then
        date_trunc('day', now() at time zone 'Asia/Singapore') at time zone 'Asia/Singapore'
      else now() - interval '24 hours'
    end
  order by cc.created_at desc
  limit 1;

  if v_id is not null then
    return v_id;
  end if;

  if (
    select count(*)
    from public.catalog_corrections cc
    where cc.reporter_id = v_user
      and cc.created_at > now() - interval '24 hours'
  ) >= 10 then
    raise exception 'You have reached today''s report limit. Try again tomorrow.' using errcode = '54000';
  end if;

  insert into public.catalog_corrections (reporter_id, venue_id, dish_id, kind, note)
  values (v_user, p_venue_id, p_dish_id, v_kind, v_note)
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.submit_catalog_correction(text, text, text, text) from public, anon;
grant execute on function public.submit_catalog_correction(text, text, text, text) to authenticated;
