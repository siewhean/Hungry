-- READ ONLY. Every line must say ok after the change.
begin transaction read only;
with fn(x) as (values ('public.get_review_feed_sorted(text,text,text,text,text,integer,boolean,boolean,double precision,double precision,integer,integer,integer)'),('public.get_dish_rating_bars(text)'))
select 'recorded as applied' as what, case when exists (select 1 from supabase_migrations.schema_migrations where version='20261229090000') then 'ok' else 'STOP' end as result
union all select 'visitors and signed in people can use both calls', case when bool_and(coalesce(has_function_privilege('anon',to_regprocedure(x),'execute') and has_function_privilege('authenticated',to_regprocedure(x),'execute'),false)) then 'ok' else 'STOP' end from fn
union all select 'both calls run as the person asking', case when count(*)=2 and not bool_or(p.prosecdef) then 'ok' else 'STOP' end from fn join pg_proc p on p.oid=to_regprocedure(fn.x)
union all select 'the index is ready', case when exists (select 1 from pg_index where indexrelid=to_regclass('public.idx_reviews_helpful_created') and indisvalid) then 'ok' else 'STOP' end
union all select 'both have a rate rule', case when count(*)=2 then 'ok' else 'STOP' end from app_private.request_rate_rules where (route,anon_per_minute,user_per_minute) in (('rpc/get_review_feed_sorted',60,120),('rpc/get_dish_rating_bars',60,120));
set local role anon;
select 'a visitor sees the same newest reviews as today''s feed' as what, case when (select coalesce(jsonb_agg(e->>'id' order by n),'[]') from jsonb_array_elements(public.get_review_feed_sorted()->'entries') with ordinality t(e,n)) = (select coalesce(jsonb_agg(e->>'id' order by n),'[]') from jsonb_array_elements(public.get_review_feed_page(30)->'entries') with ordinality t(e,n)) then 'ok' else 'STOP' end as result
union all select 'star bars give 5 numbers', case when cardinality(public.get_dish_rating_bars('no-such-dish'))=5 then 'ok' else 'STOP' end
union all select 'a visitor follows nobody', case when jsonb_array_length(public.get_review_feed_sorted(p_scope=>'following')->'entries')=0 then 'ok' else 'STOP' end;
reset role;
select (select count(*) from public.reviews) as reviews_now, (select count(*) from app_private.request_rate_rules) as rate_rules_now;
rollback;
