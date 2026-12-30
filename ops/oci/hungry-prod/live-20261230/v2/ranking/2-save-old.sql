-- READ ONLY. Prints, as SQL, what the change replaces, so the undo can put back exactly what live had.
-- Run with -At and keep the output as old-defs.sql.
begin transaction read only;
select '-- what live had before the ranking change';
select pg_get_functiondef('app_private.export_my_data()'::regprocedure)||';';
select format('alter table public.notification_jobs drop constraint if exists %1$I; alter table public.notification_jobs add constraint %1$I %2$s;', conname, pg_get_constraintdef(oid))
from pg_constraint where conrelid='public.notification_jobs'::regclass and conname in ('notification_jobs_category_check','notification_jobs_change_kind_check') order by conname;
select '-- end';
rollback;
