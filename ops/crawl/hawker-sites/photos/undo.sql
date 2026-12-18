\set ON_ERROR_STOP 1
begin;
update dishes d set image_url = b.old_image_url, media_source_url = b.old_media_source_url,
       media_rights_status = b.old_status, media_approved_for_display = b.old_approved, updated_at = now()
from app_private.site_photo_backup_20261218 b where b.id = d.id;
commit;
