-- Undo: gives the hidden copies back their old values, then publishes again.
begin;
update public.dishes d
set archived_at = b.archived_at, menu_approved_for_display = b.menu_approved_for_display
from app_private.dish_dedupe_backup_20261216 b
where d.id::text = b.dish_id;
commit;
select public.catalog_raw_publish_release(null, null);
\echo 'DEDUPE UNDONE'
