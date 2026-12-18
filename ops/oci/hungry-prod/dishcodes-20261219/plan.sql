-- Plan only. Finds dish names that start with a menu code like "D9 ", "S1 ", "W12. " or "43) " and
-- works out the name without it. Writes app_private.dish_code_plan_20261219; changes nothing the app reads.
\set ON_ERROR_STOP 1
\pset footer off
drop table if exists app_private.dish_code_plan_20261219;
create table app_private.dish_code_plan_20261219 as
select id, venue_id, name as old_name, btrim(regexp_replace(name, '^\s*([A-Z]{1,3}[0-9]{1,3}[a-z]?|[0-9]{1,3}[a-z]?(?=[.)]))\s*[.):-]?\s+', '')) as new_name
from dishes
where archived_at is null
  and name ~ '^\s*([A-Z]{1,3}[0-9]{1,3}[a-z]?|[0-9]{1,3}[a-z]?(?=[.)]))\s*[.):-]?\s+\S';
-- keep the code when what is left is not a dish name
delete from app_private.dish_code_plan_20261219
where length(new_name) < 3 or new_name !~ '^[[:alpha:][:digit:]"''(]' or new_name ~* '^(pcs?|pieces?|for|x|ml|g|kg|oz|cups?|sticks?)\M';
\echo '== dish names that would lose their menu code'
select count(*) dishes, count(distinct venue_id) stalls from app_private.dish_code_plan_20261219;
\echo '== sample'
select old_name, new_name from app_private.dish_code_plan_20261219 order by md5(id) limit 40;
