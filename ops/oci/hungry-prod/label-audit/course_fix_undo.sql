\set ON_ERROR_STOP 1
begin;
update dishes d set course = f.old_course, updated_at = now()
from app_private.course_fix_20261227 f where f.id = d.id and d.course = f.new_course;
drop table app_private.course_fix_20261227;
commit;
