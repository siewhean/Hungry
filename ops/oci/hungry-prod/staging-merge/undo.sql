-- Hides every dish this import added. Then republish.
update dishes set archived_at = now(), updated_at = now()
where id in (select id from app_private.stg_import_added_20261217) and archived_at is null;
