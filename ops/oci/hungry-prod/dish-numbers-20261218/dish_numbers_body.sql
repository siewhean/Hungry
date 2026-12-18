-- Takes the menu numbers off the front of dish names ("43. Grilled Char Siew Rice" becomes
-- "Grilled Char Siew Rice", also "D61. Kopi O", "R33) Tom Yam Fried Bee Hoon"): one to three
-- digits, with up to two letters before and one after, then a full stop or a bracket and a space.
-- Owner's ask, Dec 18. Each old name is kept in app_private.dish_number_backup_20261218.
create table if not exists app_private.dish_number_backup_20261218 as
  select id, name as old_name, now() as saved_at from public.dishes where false;
revoke all on table app_private.dish_number_backup_20261218 from public, anon, authenticated;
create temp table dish_number_fix on commit drop as
select id, name as old_name,
  btrim(regexp_replace(name, '^\s*[A-Za-z]{0,2}[0-9]{1,3}[A-Za-z]?\s*[.)]\s+', '')) as new_name
from public.dishes
where name ~ '^\s*[A-Za-z]{0,2}[0-9]{1,3}[A-Za-z]?\s*[.)]\s+';
delete from dish_number_fix where length(new_name) < 2;
insert into app_private.dish_number_backup_20261218 (id, old_name)
select f.id, f.old_name from dish_number_fix f
where not exists (select 1 from app_private.dish_number_backup_20261218 b where b.id = f.id);
update public.dishes d set name = f.new_name from dish_number_fix f where d.id = f.id;
select count(*) as dish_names_fixed,
  count(*) filter (where d.archived_at is null and d.menu_approved_for_display is not false) as shown_in_the_app
from dish_number_fix f join public.dishes d on d.id = f.id;
select old_name, new_name from dish_number_fix order by md5(id::text) limit 12;
