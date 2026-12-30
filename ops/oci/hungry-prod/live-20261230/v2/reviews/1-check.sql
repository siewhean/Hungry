-- READ ONLY. Every line must say ok before 3 is run. detail names what differs.
begin transaction read only;
with c(x,ty) as (values
  ('public.reviews.id','uuid'),('public.reviews.user_id','uuid'),('public.reviews.dish_id','text'),('public.reviews.venue_id','text'),('public.reviews.author_name','text'),('public.reviews.rating','numeric'),('public.reviews.text','text'),('public.reviews.tags','text[]'),('public.reviews.would_recommend','boolean'),('public.reviews.created_at','timestamp with time zone'),('public.reviews.merchant_reply_text','text'),('public.reviews.merchant_replied_at','timestamp with time zone'),('public.reviews.helpful_count','integer'),('public.reviews.edited_at','timestamp with time zone'),
  ('public.dishes.id','text'),('public.dishes.venue_id','text'),('public.dishes.building_id','text'),('public.dishes.food_type','text'),('public.dishes.name','text'),
  ('public.venues.id','text'),('public.venues.building_id','text'),('public.venues.name','text'),('public.venues.latitude',''),('public.venues.longitude',''),
  ('public.buildings.id','text'),('public.buildings.name','text'),('public.buildings.latitude',''),('public.buildings.longitude',''),
  ('public.follows.follower_id','uuid'),('public.follows.followee_id','uuid'),('public.follows.status','text'),
  ('public.review_photos.id','uuid'),('public.review_photos.review_id','uuid'),('public.review_photos.url','text'),('public.review_photos.sort_order','integer'),('public.review_photos.storage_bucket','text'),('public.review_photos.storage_path','text'),('public.review_photos.thumb_path','text'),
  ('public.public_profiles.id','uuid'),('public.public_profiles.display_name','text'),('public.public_profiles.avatar_url','text'),
  ('app_private.request_rate_rules.route','text'),('app_private.request_rate_rules.anon_per_minute','integer'),('app_private.request_rate_rules.user_per_minute','integer'),('app_private.request_rate_rules.note','text')),
 a as (select n.nspname||'.'||k.relname||'.'||t.attname as x, format_type(t.atttypid,null) as ty from pg_attribute t join pg_class k on k.oid=t.attrelid join pg_namespace n on n.oid=k.relnamespace where t.attnum>0 and not t.attisdropped and n.nspname in ('public','app_private')),
 f(x) as (values ('auth.uid()'),('app_private.viewer_review_moderation_states(uuid[])'),('app_private.viewer_helpful_review_ids(uuid[])'),('public.catalog_entity_has_whole_hold_r32(text,text)'),('public.dish_is_consumer_publishable_r32(text,text,timestamp with time zone,boolean,boolean,text,text,text,text,text)')),
 w(x) as (values ('anon'),('authenticated')),
 s(x) as (values ('public.reviews'),('public.dishes'),('public.venues'),('public.buildings'),('public.follows'),('public.review_photos'),('public.public_profiles')),
 p(x) as (values ('reviews_select_public'),('reviews_select_hide_blocked_or_reported'),('reviews_select_hide_moderated'))
select 'not applied yet' as what, case when not exists (select 1 from pg_proc where proname in ('get_review_feed_sorted','get_dish_rating_bars')) and to_regclass('public.idx_reviews_helpful_created') is null and not exists (select 1 from app_private.request_rate_rules where route in ('rpc/get_review_feed_sorted','rpc/get_dish_rating_bars')) and not exists (select 1 from supabase_migrations.schema_migrations where version='20261229090000') then 'ok' else 'STOP' end as result, '' as detail
union all select 'columns exist with the expected types', case when count(*)=0 then 'ok' else 'STOP' end, coalesce(string_agg(c.x||' '||coalesce(a.ty,'missing'),', '),'') from c left join a on a.x=c.x where a.x is null or (c.ty<>'' and c.ty<>a.ty)
union all select 'helper functions exist and people can use them', case when count(*)=0 then 'ok' else 'STOP' end, coalesce(string_agg(w.x||' '||f.x,', '),'') from f cross join w where not coalesce(has_function_privilege(w.x,to_regprocedure(f.x),'execute'),false)
union all select 'people can read what the calls read', case when count(*)=0 then 'ok' else 'STOP' end, coalesce(string_agg(w.x||' '||s.x,', '),'') from s cross join w where not coalesce(has_table_privilege(w.x,to_regclass(s.x),'select'),false) or not has_schema_privilege(w.x,'app_private','usage')
union all select 'the rules on who sees a review are on', case when count(*)=0 and (select relrowsecurity from pg_class where oid=to_regclass('public.reviews')) then 'ok' else 'STOP' end, coalesce(string_agg(p.x,', '),'') from p where not exists (select 1 from pg_policy l where l.polrelid=to_regclass('public.reviews') and l.polname=p.x)
union all select 'today''s feed reads the dish the same way', case when d like '%join public.dishes d on d.id = p.dish_id%' and d not like '%review_dish_display%' then 'ok' else 'STOP' end, 'checksum '||md5(d) from (select prosrc as d from pg_proc where oid=to_regprocedure('app_private.review_feed_page(integer,timestamp with time zone,uuid,timestamp with time zone,text,text[],boolean,text)')) q
union all select 'postgres can change these', case when bool_and(coalesce(pg_has_role('postgres',k.relowner,'USAGE'),false)) and has_schema_privilege('postgres','public','create') then 'ok' else 'STOP' end, '' from (values ('public.reviews'),('app_private.request_rate_rules')) o(x) left join pg_class k on k.oid=to_regclass(o.x);
-- Counts only, no names.
select (select count(*) from public.reviews) as reviews_now,
 (select count(*) from app_private.request_rate_rules) as rate_rules_now,
 (select count(*) from pg_indexes where schemaname='public' and tablename='reviews') as review_indexes_now,
 to_regclass('public.food_rankings') is not null as ranking_is_on;
rollback;
