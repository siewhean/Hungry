-- READ ONLY. Every line must say ok before 3 is run.
begin transaction read only;
select 'not applied yet' as what, case when to_regclass('app_private.dish_labels') is null and to_regprocedure('public.get_home_meal_picks(text,double precision,double precision,integer,text,integer,text)') is null then 'ok' else 'STOP' end as result
union all select 'the older updates are on', case when to_regprocedure('app_private.review_dish_display(text)') is not null then 'ok' else 'STOP' end;
select count(*) as dishes_to_label from public.dishes where archived_at is null;
rollback;
