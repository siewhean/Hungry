-- Puts the menu codes back. Republish afterwards.
update dishes d set name = b.old_name, updated_at = now()
from app_private.dish_code_backup_20261219 b where b.id = d.id and d.name = b.new_name;
