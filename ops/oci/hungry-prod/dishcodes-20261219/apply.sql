-- Removes the menu codes in front of dish names, as planned. Backup in app_private.dish_code_backup_20261219.
\set ON_ERROR_STOP 1
begin;
create table if not exists app_private.dish_code_backup_20261219 (id text primary key, old_name text, new_name text);
insert into app_private.dish_code_backup_20261219 select id, old_name, new_name from app_private.dish_code_plan_20261219 on conflict (id) do nothing;
update dishes d set name = p.new_name, updated_at = now()
from app_private.dish_code_plan_20261219 p where p.id = d.id and d.name = p.old_name;
select count(*) as renamed from app_private.dish_code_backup_20261219 b join dishes d on d.id = b.id and d.name = b.new_name;
commit;
