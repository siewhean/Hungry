-- READ ONLY. Every line must say ok after the change.
begin transaction read only;
with fn(x) as (values ('save_food_ranking(text,jsonb)'),('set_food_ranking_like(uuid,text,boolean)'),('save_food_ranking_style(text,text,text[],uuid)'),('delete_food_ranking_style(uuid)'),('save_food_ranking_style_values(uuid,text,jsonb,text[])'),('set_food_ranking_default_view(text)'),('get_food_portfolio_rankings(uuid)'),('get_food_ranking(uuid,text)')),
 t(x) as (values ('food_rankings'),('food_ranking_styles'),('food_ranking_style_values'),('food_ranking_settings'),('food_ranking_likes')),
 g(tab,x) as (values ('food_rankings','trg_food_rankings_best_insert'),('food_rankings','trg_food_rankings_best_update'),('food_rankings','trg_food_rankings_best_delete'),('posts','trg_posts_drop_portfolio_picks'),('dishes','trg_dishes_food_rankings'),('user_blocks','trg_user_blocks_ranking_alerts'))
select 'recorded as applied' as what, case when exists (select 1 from supabase_migrations.schema_migrations where version='20261228090000') then 'ok' else 'STOP' end as result
union all select 'signed in people can use all 8 calls', case when bool_and(coalesce(has_function_privilege('authenticated',to_regprocedure('public.'||x),'execute'),false)) then 'ok' else 'STOP' end from fn
union all select 'visitors can only read', case when count(*) filter (where has_function_privilege('anon',to_regprocedure('public.'||x),'execute'))=2 and has_function_privilege('anon','public.get_food_ranking(uuid,text)','execute') then 'ok' else 'STOP' end from fn
union all select 'nobody reaches the 5 tables directly', case when bool_and(c.relrowsecurity) and not bool_or(has_table_privilege('authenticated',c.oid,'select,insert,update,delete') or has_table_privilege('anon',c.oid,'select,insert,update,delete')) and count(*)=5 then 'ok' else 'STOP' end from t join pg_class c on c.oid=to_regclass('public.'||t.x)
union all select 'all 6 triggers are on', case when count(*)=6 then 'ok' else 'STOP' end from g join pg_trigger p on p.tgrelid=to_regclass('public.'||g.tab) and p.tgname=g.x and p.tgenabled='O'
union all select 'reading a ranking works', case when jsonb_typeof(public.get_food_portfolio_rankings('00000000-0000-0000-0000-000000000000'::uuid)::jsonb) is not null then 'ok' else 'STOP' end
union all select 'the data export has the rankings', case when pg_get_functiondef('app_private.export_my_data()'::regprocedure) like '%''foodRankings''%' then 'ok' else 'STOP' end
union all select 'both alert rules take the new kind', case when (select count(*) from pg_constraint where conrelid='public.notification_jobs'::regclass and conname in ('notification_jobs_category_check','notification_jobs_change_kind_check') and pg_get_constraintdef(oid) like '%top_picks%')=2 then 'ok' else 'STOP' end
union all select 'no alert was sent by the change', case when not exists (select 1 from public.activity_events where event_type='top_picks') and not exists (select 1 from public.notification_jobs where category='social_top_picks') then 'ok' else 'STOP' end;
select (select count(*) from public.food_rankings) as rankings_now, (select count(*) from public.portfolio_picks) as picks_now;
rollback;
