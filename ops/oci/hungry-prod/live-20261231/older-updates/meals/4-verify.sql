-- READ ONLY. Every line must say ok after 3 (inside the trial too).
set search_path='';
with r(x,h) as (values ('app_private.copied_menus_refresh()','78d02dbe6a9e1bdf717f42f9a901c7a1'),('app_private.dish_label_name(text)','bdb62ad4f145836aa1e27e42b8a6389a'),('app_private.dish_labels_after_dish_write()','70a52d50a3caceef2dec0cc1132841c5'),('app_private.dish_labels_refresh(text[])','9263bce6eb042bed7ec45b9a037a8f19'),('public.get_home_meal_picks(text,double precision,double precision,integer,text,integer,text)','a9f93e719aaa4d68423907bf979684f1'))
select 'functions are the new ones' as what, case when count(*)=0 then 'ok' else 'STOP' end as result, coalesce(string_agg(x,', '),'') as detail from r where (select md5(regexp_replace(p.prosrc,'(extensions|public)\.geography','geography','g')) from pg_catalog.pg_proc p where p.oid=to_regprocedure(r.x)) is distinct from r.h
union all select 'dishes are labelled', case when count(*)>100000 then 'ok' else 'STOP' end, count(*)::text from app_private.dish_labels
union all select 'labels stay in step', case when count(*)=2 then 'ok' else 'STOP' end, '' from pg_catalog.pg_trigger where tgrelid='public.dishes'::regclass and tgname like 'trg_dish_labels_after_%'
union all select 'visitors can read the picks', case when pg_catalog.has_function_privilege('anon','public.get_home_meal_picks(text,double precision,double precision,integer,text,integer,text)','execute') then 'ok' else 'STOP' end, '';
reset search_path;
