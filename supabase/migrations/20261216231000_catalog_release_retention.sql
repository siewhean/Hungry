-- smoke: supabase/smoke/catalog_release_retention.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead, checked first in a rolled-back trial.
-- Speed audit 2026-12-16 (thread "Speed up data loading across the Hungry app"): every publish keeps
-- the previous catalog release, so the database held 5 full copies (1.5 million dish cards, 4.2 GB)
-- in a 2 GB container, and searches read from disk. Releases are now removed on a schedule, as
-- ops/oci/hungry-prod/release-prune-20261216/prune.sql did once by hand: the active release and the
-- newest retired one (so a switch back is still possible) stay.
--
-- app_private.catalog_prune_old_releases() deletes at most one old release per call (its dish,
-- stall and media cards go with it, on delete cascade), and nothing while a release is being built.
-- pg_cron calls it every 10 minutes (job catalog-prune-old-releases, '*/10 * * * *'), so a busy
-- publishing day is cleared within a few hours.
-- Kept releases: the five October 2026 releases listed in the function are never pruned. They were
-- loaded back onto the live Oracle database on 2027-01-02 as a backup, and the list is the only
-- thing that keeps them; remove it only on the owner's go-ahead.
-- Rollback: supabase/rollbacks/20261216231000_catalog_release_retention.down.sql.

create or replace function app_private.catalog_prune_old_releases()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_victim uuid;
begin
  -- A publish in progress may switch releases: leave everything for the next run.
  if exists (select 1 from public.catalog_releases where status = 'building') then
    return null;
  end if;
  select r.id into v_victim
  from public.catalog_releases r
  where r.status in ('retired', 'failed')
    and r.id not in ('f7f7b4e5-363f-4492-82ab-c5bbe8337c9f','25c3734e-123c-4697-8a30-2c5f208cbaf5','d85dfc93-f9dc-4b5a-8ab1-61ffe0870332','2b42c242-c3ac-4de8-b56a-ce2981a0e15e','5760945f-1911-4126-a4dc-59f65c127248')
    and r.id is distinct from (
      select k.id from public.catalog_releases k where k.status = 'retired' order by k.created_at desc limit 1
    )
  order by r.created_at
  limit 1;
  if v_victim is null then
    return null;
  end if;
  delete from public.catalog_releases where id = v_victim and status in ('retired', 'failed');
  return v_victim;
end;
$$;

revoke all on function app_private.catalog_prune_old_releases() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'catalog-prune-old-releases') then
      perform cron.unschedule('catalog-prune-old-releases');
    end if;
    perform cron.schedule(
      'catalog-prune-old-releases',
      '*/10 * * * *',
      'select app_private.catalog_prune_old_releases()'
    );
  end if;
end;
$$;
