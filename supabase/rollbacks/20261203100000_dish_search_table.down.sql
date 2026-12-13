-- down-loses-data: none; app_private.dish_search is a derived copy of public dishes, rebuilt from them on the next up.
-- expect-row-loss: app_private.dish_search
set local lock_timeout = '5s';

drop trigger trg_dish_search_after_dish_insert on public.dishes;
drop trigger trg_dish_search_after_dish_update on public.dishes;
drop trigger trg_dish_search_after_venue_update on public.venues;
drop trigger trg_dish_search_after_building_update on public.buildings;

drop function app_private.dish_search_after_dish_write();
drop function app_private.dish_search_after_venue_update();
drop function app_private.dish_search_after_building_update();
drop function app_private.dish_search_drift();
drop function app_private.dish_search_rebuild();
drop function app_private.dish_search_refresh(text[]);
drop view app_private.dish_search_rows;

drop table app_private.dish_search;
