-- Read only. Lists the brands of stalls that still have no priced menu and no website of their own,
-- one line per brand, so the Mac can look for each brand's official website. Generic hawker names
-- and stalls whose chain already has a menu are left out. Prints tab separated rows:
-- brand key, name to search, a place, number of outlets, stall ids.
\set ON_ERROR_STOP 1
\pset footer off
create temp table k as
select v.id, v.name, b.name as place, v.building_id,
  coalesce(v.website_url, '') ~* '(grab\.com|foodpanda|deliveroo|facebook\.com|instagram\.com|tiktok\.com|linktr\.ee|google\.|burpple|wa\.me|whatsapp)' or nullif(btrim(coalesce(v.website_url, '')), '') is null as no_site,
  regexp_replace(lower(translate(v.name, 'éèêëáàâäíìîïóòôöúùûüçñ’', 'eeeeaaaaiiiioooouuuucn''')), '[^a-z0-9]+', '', 'g') as full_key,
  btrim(split_part(split_part(split_part(split_part(split_part(v.name, ' - ', 1), ' @ ', 1), ' | ', 1), ' (', 1), ' – ', 1)) as head,
  regexp_replace(lower(coalesce(b.name, '')), '[^a-z0-9]+', '', 'g') as place_key,
  btrim(substring(v.name from '^([^0-9]{5,}?)\s+#?[0-9]')) as num_head
from venues v join buildings b on b.id = v.building_id
where not exists (select 1 from dishes d where d.venue_id = v.id and d.archived_at is null and d.price > 0);
alter table k add column ckey text, add column q text;
update k set full_key = regexp_replace(replace(replace(full_key, place_key, ''), 'singapore', ''), '(pteltd|sg)$', '') where length(place_key) >= 4;
update k set q = case when name ~ '( - | @ | \| | \(| – )' and length(head) >= 4 then head
                      when length(coalesce(num_head, '')) >= 4 then num_head else name end;
update k set ckey = regexp_replace(lower(translate(q, 'éèêëáàâäíìîïóòôöúùûüçñ’', 'eeeeaaaaiiiioooouuuucn''')), '[^a-z0-9]+', '', 'g');
update k set ckey = full_key, q = name where length(ckey) < 4;
delete from k where not no_site or length(ckey) < 5
  or ckey ~ '^(sfalicensed|stall|foodstall|drinks?(stall)?|beverages?|mixedrice|economicrice|chickenrice|cookedfood|fruits?|juice|kopi|coffee|koufu|kopitiam|foodrepublic|foodjunction|foodopera|kimly|sghawker|feisiong|foodcourt|hawker|canteen|eatinghouse|coffeeshop|westernfood|zichar|tzechar|noodles?|fishsoup|duckrice|bakkutteh|yongtaufoo|nasilemak|prata|dimsum|bbq|seafood|vegetarian|indianfood|malayfood|chinesefood|thaifood|japanesefood|koreanfood|wantonmee|hokkienmee|laksa|satay|minced|porridge|desserts?|bakery|cafe|restaurant|block|blk|unit|shop|snackbar|caifan|vegetables?)'
  or ckey ~ '^[0-9]+$';
\copy (select ckey, min(q), min(place), count(*), string_agg(id, ',' order by id) from k group by ckey order by count(*) desc, ckey) to stdout with (format text)
