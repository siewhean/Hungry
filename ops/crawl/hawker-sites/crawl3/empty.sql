-- Read only. Counts live stalls with no priced dish and lists their websites that were never read.
\set ON_ERROR_STOP 1
\pset footer off
create temp table tried (host text);
\copy tried from '/tmp/emptycheck_tried.txt'
create temp table e as
select v.id, v.name, coalesce(b.building_type, 'none') btype,
  nullif(regexp_replace(lower(split_part(split_part(v.website_url, '://', 2), '/', 1)), '^www\.', ''), '') host
from venues v left join buildings b on b.id = v.building_id
where not exists (select 1 from dishes d where d.venue_id = v.id and d.archived_at is null and d.price > 0
                  and coalesce(d.menu_approved_for_display, true));
\echo '== stalls with no priced menu, by kind of place'
select btype, count(*) stalls, count(host) with_website,
       count(host) filter (where host in (select host from tried)) website_already_read
from e group by 1 order by 2 desc;
\echo '== websites never read (top 40 by stalls)'
select host, count(*) stalls, min(name) example from e
where host is not null and host not in (select host from tried)
  and host !~ '(facebook|instagram|grab|foodpanda|deliveroo|google|linktr|tiktok|wa\.me|whatsapp)'
group by 1 order by 2 desc limit 40;
\echo '== totals'
select count(*) empty_stalls, count(host) with_website,
       count(distinct host) filter (where host not in (select host from tried)
         and host !~ '(facebook|instagram|grab|foodpanda|deliveroo|google|linktr|tiktok|wa\.me|whatsapp)') new_sites
from e;
\pset tuples_only on
\o /tmp/emptycheck_new_sites.txt
select distinct host from e where host is not null and host not in (select host from tried)
  and host !~ '(facebook|instagram|grab|foodpanda|deliveroo|google|linktr|tiktok|wa\.me|whatsapp)' order by 1;
\o
