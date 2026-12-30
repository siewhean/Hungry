delete from app_private.request_rate_rules where route = 'rpc/get_home_meal_picks';
drop function public.get_home_meal_picks(text, double precision, double precision, integer, text, integer, text);

drop trigger trg_dish_labels_after_dish_insert on public.dishes;
drop trigger trg_dish_labels_after_dish_update on public.dishes;
drop function app_private.dish_labels_after_dish_write();
drop function app_private.dish_labels_refresh(text[]);
drop function app_private.copied_menus_refresh();
drop function app_private.dish_label_name(text);
drop table app_private.dish_labels;
drop table app_private.dish_label_rules;
drop table app_private.copied_menu_venues;
