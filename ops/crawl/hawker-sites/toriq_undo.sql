\set ON_ERROR_STOP 1
begin;
update dishes set archived_at = now(), updated_at = now() where id in (select id from app_private.toriq_fix_added_20261218);
update dishes set archived_at = null, updated_at = now() where id in (select id from app_private.toriq_fix_hidden_20261218);
commit;
