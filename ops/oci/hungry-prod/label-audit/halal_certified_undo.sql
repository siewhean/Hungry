\set ON_ERROR_STOP 1
begin;
update public.venues v set dietary_tags = b.dietary_tags from app_private.halal_fix_venues_20261227 b where b.id = v.id and v.dietary_tags is distinct from b.dietary_tags;
update public.dishes d set dietary_status = b.dietary_status, updated_at = now() from app_private.halal_fix_status_20261227 b where b.id = d.id and d.dietary_status is distinct from b.dietary_status;
delete from public.dish_dietary_flags ddf using public.dietary_flags df where df.id = ddf.dietary_flag_id and df.slug = 'halal';
insert into public.dish_dietary_flags select * from app_private.halal_fix_flags_20261227 on conflict do nothing;
commit;
