-- Smoke for 20261224140000_structured_meal_classification.sql
\set ON_ERROR_STOP on
do $$
begin
  assert exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'dishes' and column_name = 'meal_slots'
  ), 'dishes.meal_slots must exist';
  assert exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'dishes' and column_name = 'is_standalone_meal'
  ), 'dishes.is_standalone_meal must exist';
  assert exists (
    select 1 from pg_trigger
    where tgname = 'trg_preserve_manual_meal_classification'
  ), 'manual meal classification preservation trigger must exist';
end $$;
