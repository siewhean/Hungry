-- Smoke verification for 20261214092000_mascot_costumes_and_unlocks.sql
do $$
begin
  assert exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'user_profiles' and column_name = 'equipped_costume_slug'
  ), 'user_profiles.equipped_costume_slug missing';

  assert to_regclass('public.user_mascot_dish_tries') is not null, 'user_mascot_dish_tries missing';
  assert to_regclass('public.user_mascot_costumes') is not null, 'user_mascot_costumes missing';
end $$;
