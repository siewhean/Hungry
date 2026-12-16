-- Undo set_site_logos_v3.sql where the logo is still the one it set.
update public.venues v set logo_url = b.old_logo_url, updated_at = now()
from app_private.site_logo_backup_v3_20261216 b
where b.row_id = v.id and v.logo_url is not distinct from b.new_logo_url;
select count(*) as in_backup from app_private.site_logo_backup_v3_20261216;
