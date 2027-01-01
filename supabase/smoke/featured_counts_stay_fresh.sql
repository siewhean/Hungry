-- Smoke check for 20270101120000_featured_counts_stay_fresh.sql (changes nothing)
\set ON_ERROR_STOP on
do $$
declare
  missing text;
  stale integer;
begin
  select string_agg(x.fn, ', ') into missing
  from (values ('app_private.refresh_featured_venue_candidates(text[])'),
               ('app_private.rebuild_featured_venue_candidates()')) x(fn)
  where position('hero_eligible_count = excluded.hero_eligible_count' in pg_get_functiondef(x.fn::regprocedure)) = 0;
  if missing is not null then
    raise exception 'These do not keep the Featured counts: %', missing;
  end if;
  select count(*) into stale from app_private.featured_venue_candidates;
  if stale > 0 and not exists (
    select 1 from app_private.featured_venue_candidates where distinct_photo_count > 0
  ) then
    raise exception 'None of the % Featured candidates was counted', stale;
  end if;
end;
$$;
