-- Moves food wrongly filed under Drinks (Fishball On-Stik, herbal chicken, meal sets with a drink)
-- to a food category. Only dishes still under Drinks change. Run through cat_trial.sql or cat_apply.sql.
create temp table moves (id text primary key, food_category text, food_type text);
\copy moves from 'moves.csv' with (format csv, header true)
create table if not exists app_private.dish_category_backup_20261216 as
  select d.id, d.food_category, d.food_type from public.dishes d join moves m on m.id = d.id;
create temp table moved as
with u as (
  update public.dishes d set food_category = m.food_category, food_type = m.food_type, updated_at = now()
  from moves m where m.id = d.id and d.food_category = 'Drinks'
  returning d.id, d.name, m.food_category, m.food_type)
select * from u;
\echo '== Dishes moved, by new category'
select food_category, food_type, count(*) from moved group by 1, 2 order by 3 desc;
\echo '== Examples'
select distinct on (name) food_category || ' / ' || food_type as moved_to, left(name, 70) as dish from moved order by name limit 30;
