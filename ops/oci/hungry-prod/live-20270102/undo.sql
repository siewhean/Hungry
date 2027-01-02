-- Puts back what fix.sql changed, then publish.
\set ON_ERROR_STOP 1
begin;
update public.dishes d set dietary_status = x.old_status, updated_at = now() from app_private.halal_words_fix_20270102 x where x.id = d.id;
insert into public.dish_dietary_flags (dish_id, dietary_flag_id) select x.id, h.id from app_private.halal_words_fix_20270102 x, public.dietary_flags h
where x.had_flag and h.slug::text = 'halal' on conflict do nothing;
drop table app_private.halal_words_fix_20270102;
commit;
