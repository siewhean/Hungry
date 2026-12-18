-- Read only. Lists chains (3 or more outlets) where outlets have no logo or dishes have no photo,
-- with the chain's own website when an outlet lists one. Prints tab separated rows:
-- brand key, name, website host (may be empty), outlets, outlets without logo, dishes, dishes without photo, outlet ids.
\set ON_ERROR_STOP 1
\pset footer off
create temp table k as
select v.id, v.name, v.logo_url,
  regexp_replace(lower(split_part(split_part(coalesce(v.website_url, ''), '://', 2), '/', 1)), '^www\.', '') as host,
  btrim(split_part(split_part(split_part(split_part(split_part(v.name, ' - ', 1), ' @ ', 1), ' | ', 1), ' (', 1), ' – ', 1)) as head,
  btrim(substring(v.name from '^([^0-9]{5,}?)\s+#?[0-9]')) as num_head,
  regexp_replace(lower(translate(v.name, 'éèêëáàâäíìîïóòôöúùûüçñ’', 'eeeeaaaaiiiioooouuuucn''')), '[^a-z0-9]+', '', 'g') as full_key,
  regexp_replace(lower(coalesce(b.name, '')), '[^a-z0-9]+', '', 'g') as place_key
from venues v join buildings b on b.id = v.building_id;
alter table k add column q text, add column ckey text;
update k set full_key = regexp_replace(replace(replace(full_key, place_key, ''), 'singapore', ''), '(pteltd|sg)$', '') where length(place_key) >= 4;
update k set q = case when name ~ '( - | @ | \| | \(| – )' and length(head) >= 4 then head
                      when length(coalesce(num_head, '')) >= 4 then num_head else name end;
update k set ckey = case when name ~ '( - | @ | \| | \(| – )' and length(head) >= 4 or length(coalesce(num_head, '')) >= 4
                         then regexp_replace(lower(translate(q, 'éèêëáàâäíìîïóòôöúùûüçñ’', 'eeeeaaaaiiiioooouuuucn''')), '[^a-z0-9]+', '', 'g')
                         else full_key end;
delete from k where length(ckey) < 4
  or ckey ~ '^(sfalicensed|stall|foodstall|drinks?(stall)?|beverages?|mixedrice|economicrice|chickenrice|cookedfood|fruits?|juice|kopi|coffee|koufu|kopitiam|foodrepublic|foodjunction|foodopera|kimly|sghawker|feisiong|foodcourt|hawker|canteen|eatinghouse|coffeeshop|westernfood|zichar|tzechar|noodles?|fishsoup|duckrice|bakkutteh|yongtaufoo|nasilemak|prata|dimsum|bbq|seafood|vegetarian|indianfood|malayfood|chinesefood|thaifood|japanesefood|koreanfood|wantonmee|hokkienmee|laksa|satay|minced|porridge|desserts?|bakery|cafe|restaurant)';
create temp table site as
select distinct on (ckey) ckey, host from (
  select ckey, host, count(*) n,
         replace(regexp_replace(regexp_replace(host, '\.(com\.sg|com|sg|net|co|biz|org|com\.my|com\.cn|restaurant|website|app|coffee)$', ''), '^.*\.', ''), '-', '') tok
  from k where host <> '' and host !~ '(grab\.com|foodpanda|deliveroo|facebook|instagram|tiktok|linktr\.ee|google\.|burpple)' group by 1, 2) t
where length(tok) >= 4 and (ckey like '%' || left(tok, 5) || '%' or ckey like '%' || left(replace(tok, 'and', ''), 5) || '%')
order by ckey, n desc;
create temp table d as
select k.ckey, count(*) dishes, count(*) filter (where not (coalesce(x.media_approved_for_display, false) and nullif(x.image_url, '') is not null)) no_photo
from k join dishes x on x.venue_id = k.id and x.archived_at is null and x.price > 0 group by 1;
\copy (select k.ckey, min(k.q), coalesce(min(s.host), ''), count(*), count(*) filter (where nullif(k.logo_url, '') is null), coalesce(max(d.dishes), 0), coalesce(max(d.no_photo), 0), string_agg(k.id, ',' order by k.id) from k left join site s using (ckey) left join d using (ckey) group by k.ckey having count(*) >= 3 and (count(*) filter (where nullif(k.logo_url, '') is null) > 0 or coalesce(max(d.no_photo), 0) > 0) order by count(*) desc, k.ckey) to stdout with (format text)
