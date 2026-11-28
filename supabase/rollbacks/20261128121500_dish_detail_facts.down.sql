-- down-loses-data: Removes only the rate-rule row inserted by up; no diner or catalog data changes.
delete from app_private.request_rate_rules where route = 'rpc/get_dish_display_facts';
drop function public.get_dish_display_facts(text);
drop index public.dish_detail_favourite_count_idx;
