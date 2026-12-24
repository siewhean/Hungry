-- Puts every tag back as it was before tags_apply.sql, from the Dec 16 backups.
\set ON_ERROR_STOP on
begin;
update public.venues v set dietary_tags = b.dietary_tags from app_private.venue_tags_backup_20261216 b where b.id = v.id;
update public.dishes d set dietary_status = b.dietary_status from app_private.dish_tags_backup_20261216 b where b.id = d.id;
delete from public.dish_dietary_flags ddf using public.dietary_flags df
  where df.id = ddf.dietary_flag_id and df.slug in ('halal','vegetarian','vegan','pescatarian','pork_free','beef_free','shellfish_free','fish_free');
insert into public.dish_dietary_flags select * from app_private.dish_flags_backup_20261216 b
  where exists (select 1 from public.dishes d where d.id = b.dish_id);
commit;
\echo 'ROLLED BACK'
