lock table app_private.onboarding_feedback_batches, public.user_profiles in share row exclusive mode;

create schema if not exists rollback_archive;
revoke all on schema rollback_archive from public, anon, authenticated;
create table if not exists rollback_archive.onboarding_batches_20261128123000 as select * from app_private.onboarding_feedback_batches with no data;
revoke all on table rollback_archive.onboarding_batches_20261128123000 from public, anon, authenticated;
insert into rollback_archive.onboarding_batches_20261128123000 select * from app_private.onboarding_feedback_batches;
create table if not exists rollback_archive.onboarding_preferences_20261128123000 as select id, usual_areas, meal_times from public.user_profiles where coalesce(to_jsonb(usual_areas), '[]'::jsonb) <> '[]'::jsonb or coalesce(meal_times, '{}'::jsonb) <> '{}'::jsonb with no data;
revoke all on table rollback_archive.onboarding_preferences_20261128123000 from public, anon, authenticated;
insert into rollback_archive.onboarding_preferences_20261128123000 select id, usual_areas, meal_times from public.user_profiles where coalesce(to_jsonb(usual_areas), '[]'::jsonb) <> '[]'::jsonb or coalesce(meal_times, '{}'::jsonb) <> '{}'::jsonb;

delete from app_private.request_rate_rules
where route in ('rpc/get_onboarding_zone_dishes', 'rpc/record_onboarding_dish_feedback');
drop function public.get_onboarding_zone_dishes();
drop function public.record_onboarding_dish_feedback(jsonb);
drop function app_private.get_onboarding_zone_dishes();
drop function app_private.record_onboarding_dish_feedback(jsonb);
drop table app_private.onboarding_feedback_batches;
alter table public.user_profiles drop column usual_areas, drop column meal_times;
notify pgrst, 'reload schema';
