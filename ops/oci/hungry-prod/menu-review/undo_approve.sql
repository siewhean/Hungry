-- Undo one approval: hide the dishes it added and put its lines back to waiting.
-- psql -v up=<upload id> -f undo_approve.sql, then republish.
begin;
update dishes set archived_at = now(), updated_at = now()
 where id in (select promoted_dish_id from dishes_draft where source_photo_id = :'up'::uuid and review_status = 'promoted')
   and source_type = 'menu_photo' and archived_at is null;
update dishes_draft set review_status = 'pending', promoted_dish_id = null, reviewed_at = null, updated_at = now()
 where source_photo_id = :'up'::uuid and review_status in ('promoted', 'rejected', 'duplicate');
commit;
