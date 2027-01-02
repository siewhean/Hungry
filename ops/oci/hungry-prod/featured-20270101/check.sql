-- READ ONLY. Every line must say ok before the trial.
begin transaction read only;
with f(what, fn, h) as (values
 ('the featured function is the one live had on Jan 1', 'public.get_featured_stalls_nearby_v1(double precision,double precision,integer,text[],integer,integer,text[])', '8d5617af2f5e30db'),
 ('candidate refresh is the expected one', 'app_private.refresh_featured_venue_candidates(text[])', '53229333cc13294f'),
 ('candidate rebuild is the expected one', 'app_private.rebuild_featured_venue_candidates()', '9ed3844949bb2afb'),
 ('dish watcher is the expected one', 'app_private.trg_fvc_dishes_upd()', '075fd606ffd9ec17'),
 ('photo watcher is the expected one', 'app_private.trg_fvc_dish_images_upd()', 'ae5b795d1a08fcad'))
select what, case when (select left(encode(sha256(convert_to(p.prosrc,'utf8')),'hex'),16) from pg_proc p where p.oid=to_regprocedure(fn))=h then 'ok' else 'STOP' end as result from f
union all select 'not applied yet', case when not exists(select 1 from information_schema.columns where table_schema='app_private' and table_name='featured_venue_candidates' and column_name='hero_eligible_count') and to_regclass('public.idx_dish_dietary_claims_venue_req_verified') is null then 'ok' else 'STOP' end;
rollback;
