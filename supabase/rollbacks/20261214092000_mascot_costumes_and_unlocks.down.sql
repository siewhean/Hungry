-- down-loses-data: drops mascot costume unlock tables and column added in this migration
-- Rollback for 20261214092000_mascot_costumes_and_unlocks.sql

drop function if exists app_private.export_my_mascot_data();
drop function if exists public.equip_mascot_costume(text);
drop function if exists public.get_mascot_wardrobe();
drop function if exists public.record_mascot_dish_try(text, text);

delete from app_private.request_rate_rules
where route in (
  'rpc/record_mascot_dish_try',
  'rpc/get_mascot_wardrobe',
  'rpc/equip_mascot_costume'
);

drop table if exists public.user_mascot_costumes;
drop table if exists public.user_mascot_dish_tries;

alter table public.user_profiles
  drop column if exists equipped_costume_slug;
