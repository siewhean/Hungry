lock table app_private.dish_intent_versions, app_private.app_runtime_config in share row exclusive mode;

create schema if not exists rollback_archive;
revoke all on schema rollback_archive from public, anon, authenticated;
create table if not exists rollback_archive.dish_intent_versions_20261128132000 as select * from app_private.dish_intent_versions with no data;
revoke all on table rollback_archive.dish_intent_versions_20261128132000 from public, anon, authenticated;
insert into rollback_archive.dish_intent_versions_20261128132000 select * from app_private.dish_intent_versions;
create table if not exists rollback_archive.app_runtime_config_20261128132000 as select * from app_private.app_runtime_config where min_supported_version <> '0.0.0' with no data;
revoke all on table rollback_archive.app_runtime_config_20261128132000 from public, anon, authenticated;
insert into rollback_archive.app_runtime_config_20261128132000 select * from app_private.app_runtime_config where min_supported_version <> '0.0.0';

delete from app_private.request_rate_rules where route in ('rpc/apply_dish_intent','rpc/get_app_runtime_config');
drop function public.get_app_runtime_config();
drop table app_private.app_runtime_config;
drop function public.apply_dish_intent(uuid,uuid,text,text,boolean,timestamptz);
drop table app_private.dish_intent_versions;
