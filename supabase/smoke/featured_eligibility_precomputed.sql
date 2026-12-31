-- Smoke check for 20261231190000_featured_eligibility_precomputed.sql
\set ON_ERROR_STOP on
do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'app_private'
      and table_name = 'featured_venue_candidates'
      and column_name in ('distinct_photo_count', 'hero_eligible_count', 'avg_image_quality_score', 'last_validated_at')
    group by table_name
    having count(*) = 4
  ) then
    raise exception 'Missing precomputed columns on app_private.featured_venue_candidates';
  end if;

  if not exists (
    select 1
    from pg_indexes
    where schemaname = 'app_private'
      and indexname = 'idx_featured_venue_candidates_eligible_gist'
  ) then
    raise exception 'Missing partial GiST index idx_featured_venue_candidates_eligible_gist';
  end if;

  if position('distinct_photo_count >= 5' in pg_get_functiondef(
    'public.get_featured_stalls_nearby_v1(double precision,double precision,integer,text[],integer,integer,text[])'::regprocedure
  )) = 0 then
    raise exception 'get_featured_stalls_nearby_v1 not updated with precomputed filter';
  end if;
end;
$$;
