-- Matches the new website items to live stalls that still have no priced menu and shows what would
-- be added. Changes nothing the app reads.
\set ON_ERROR_STOP 1
\pset footer off
drop table if exists app_private.site_menu_plan_crawl5;
create table app_private.site_menu_plan_crawl5 as
with v as (
  select v.id, v.name, v.building_id,
    regexp_replace(lower(split_part(split_part(v.website_url, '://', 2), '/', 1)), '^www\.', '') host,
    lower(regexp_replace(translate(v.name, 'éèêëáàâäíìîïóòôöúùûüçñ', 'eeeeaaaaiiiioooouuuucn'), '[^A-Za-z0-9]+', '', 'g')) nm
  from venues v
  where nullif(v.website_url, '') is not null and v.building_id is not null
    and not exists (select 1 from dishes d where d.venue_id = v.id and d.archived_at is null and d.price > 0)),
t as (select v.*, replace(regexp_replace(regexp_replace(host, '\.(com\.sg|com|sg|net|co|biz|org|com\.my|com\.cn|restaurant|website|app)$', ''), '^.*\.', ''), '-', '') tok from v)
select t.id as venue_id, t.name as stall, t.building_id, i.host, i.name, i.price, i.source_url, nullif(btrim(i.description), '') as description,
       'dsh-site-' || md5(t.id || '|' || lower(i.name) || '|' || i.price::text) as dish_id
from t join app_private.site_menu_items_crawl5 i on i.host = t.host
where length(t.tok) >= 4 and (t.nm like '%' || left(t.tok, 5) || '%' or t.nm like '%' || left(replace(t.tok, 'and', ''), 5) || '%')
union
-- stalls with no website of their own whose official site the search found
select v.id, v.name, v.building_id, i.host, i.name, i.price, i.source_url, nullif(btrim(i.description), ''),
       'dsh-site-' || md5(v.id || '|' || lower(i.name) || '|' || i.price::text)
from app_private.site_found_crawl5 f join venues v on v.id = f.venue_id
join app_private.site_menu_items_crawl5 i on i.host = f.host
where v.building_id is not null
  and not exists (select 1 from dishes d where d.venue_id = v.id and d.archived_at is null and d.price > 0);
\echo '== would add'
select count(*) dishes, count(description) with_description, count(distinct venue_id) stalls, count(distinct host) sites from app_private.site_menu_plan_crawl5;
\echo '== by site'
select host, count(distinct venue_id) stalls, count(*) dishes, (array_agg(distinct stall))[1:2] stall_examples
from app_private.site_menu_plan_crawl5 group by 1 order by 3 desc limit 40;
