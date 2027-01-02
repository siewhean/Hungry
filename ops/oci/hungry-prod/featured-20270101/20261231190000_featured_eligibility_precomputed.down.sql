-- Rollback for 20261231190000_featured_eligibility_precomputed.sql
-- down-loses-data: drops purely derived, rebuildable precomputed eligibility columns on app_private.featured_venue_candidates and app_private.featured_venue_dietary_candidates (no source-of-truth rows)

do $rollback$
declare
  rpc regprocedure := 'public.get_featured_stalls_nearby_v1(double precision,double precision,integer,text[],integer,integer,text[])'::regprocedure;
  definition text := pg_get_functiondef(rpc);
  restored text;
begin
  restored := replace(
    definition,
    'where v_dietary_count = 0
          and fc.distinct_photo_count >= 5
          and fc.hero_eligible_count >= 1
          and st_dwithin(fc.location, v_point, v_radius)',
    'where v_dietary_count = 0
          and st_dwithin(fc.location, v_point, v_radius)'
  );
  restored := replace(
    restored,
    'where v_dietary_count = 1
          and fd.dietary_slug = v_dietary[1]
          and fd.distinct_photo_count >= 5
          and fd.hero_eligible_count >= 1
          and st_dwithin(fd.location, v_point, v_radius)',
    'where v_dietary_count = 1
          and fd.dietary_slug = v_dietary[1]
          and st_dwithin(fd.location, v_point, v_radius)'
  );
  restored := replace(
    restored,
    'where v_dietary_count >= 2
          and fd.dietary_slug = any(v_dietary)
          and fd.distinct_photo_count >= 5
          and fd.hero_eligible_count >= 1
          and fc.distinct_photo_count >= 5
          and fc.hero_eligible_count >= 1
          and st_dwithin(fd.location, v_point, v_radius)',
    'where v_dietary_count >= 2
          and fd.dietary_slug = any(v_dietary)
          and st_dwithin(fd.location, v_point, v_radius)'
  );
  if restored <> definition then
    execute restored;
  end if;
end;
$rollback$;

drop function if exists app_private.recompute_featured_eligibility_counts(text[]);

drop index if exists app_private.idx_featured_venue_dietary_slug_eligible;
drop index if exists app_private.idx_featured_venue_dietary_eligible_gist;
drop index if exists app_private.idx_featured_venue_candidates_eligible_gist;

alter table app_private.featured_venue_dietary_candidates
  drop column if exists last_validated_at,
  drop column if exists avg_image_quality_score,
  drop column if exists hero_eligible_count,
  drop column if exists distinct_photo_count;

alter table app_private.featured_venue_candidates
  drop column if exists last_validated_at,
  drop column if exists avg_image_quality_score,
  drop column if exists hero_eligible_count,
  drop column if exists distinct_photo_count;
