-- Hides every dish the chain menu share step added. Republish afterwards.
update dishes set archived_at = now(), menu_approved_for_display = false, updated_at = now()
where id in (select id from app_private.chain_menu_shared) and archived_at is null;
