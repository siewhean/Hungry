-- Undo mark_new_dish_photos.sql: put each dish photo back as it was. Then republish.
update public.dishes d set media_rights_status = b.old_status, media_approved_for_display = b.old_approved, updated_at = now()
from app_private.photo_rights_backup_20261218 b where b.tbl = 'dishes' and b.row_id = d.id;
