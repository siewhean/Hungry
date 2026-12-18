-- Read only. Keeps the never-read websites whose brand word appears in the name of at least one
-- empty stall that lists that website (the same rule the menu import uses), and leaves out
-- directories, hotels, petrol stations and shops that are not a stall's own menu site.
\set ON_ERROR_STOP 1
\pset footer off
create temp table tried (host text);
\copy tried from '/tmp/emptycheck_tried.txt'
create temp table e as
select v.id, v.name,
  regexp_replace(lower(split_part(split_part(v.website_url, '://', 2), '/', 1)), '^www\.', '') host,
  lower(regexp_replace(translate(v.name, 'éèêëáàâäíìîïóòôöúùûüçñ', 'eeeeaaaaiiiioooouuuucn'), '[^A-Za-z0-9]+', '', 'g')) nm
from venues v
where nullif(v.website_url, '') is not null
  and not exists (select 1 from dishes d where d.venue_id = v.id and d.archived_at is null and d.price > 0
                  and coalesce(d.menu_approved_for_display, true));
create temp table t as
select e.*, replace(regexp_replace(regexp_replace(host, '\.(com\.sg|com|sg|net|co|biz|org|com\.my|com\.cn|restaurant|website|app)$', ''), '^.*\.', ''), '-', '') tok
from e
where host not in (select host from tried)
  and host !~ '(facebook|instagram|grab|foodpanda|deliveroo|google|linktr|tiktok|wa\.me|whatsapp|happycow|sgpbusiness|whyq|take\.app|revu\.|wixsite|shell\.com|caltex|esso|spc\.com|7-eleven|mandai|panpacific|millenniumhotels|shangri-la|accor|marriott|hilton|hotel|tripadvisor|burpple|yelp|chope|quandoo|eatigo|oddle|qashier|beepit|storehub|square\.site|business\.site|wordpress\.com|blogspot|carousell|lazada|shopee|amazon|gov\.sg|edu\.sg)';
\echo '== sites worth reading'
select count(distinct host) sites, count(*) stalls from t
where length(tok) >= 4 and (nm like '%' || left(tok, 5) || '%' or nm like '%' || left(replace(tok, 'and', ''), 5) || '%');
\pset tuples_only on
\o /tmp/emptycheck_crawl_sites.txt
select host from t
where length(tok) >= 4 and (nm like '%' || left(tok, 5) || '%' or nm like '%' || left(replace(tok, 'and', ''), 5) || '%')
group by host order by count(*) desc, host;
\o
