-- Show brand website photos on the dishes added from staging on Dec 17 (app_private.stg_import_added_20261217).
-- A photo is shown only when its web address is on the same brand site the dish's menu came from
-- (or, for spreadsheet dishes, a known brand site that matches the stall's name). Delivery apps,
-- Google, Unsplash and shared image hosts are never shown. Backup app_private.photo_rights_backup_20261218;
-- undo with unmark_new_dish_photos.sql. Does not republish.
\set ON_ERROR_STOP 1
begin;
create table if not exists app_private.photo_rights_backup_20261218 (
  tbl text not null, row_id text not null, old_status text, old_approved boolean,
  marked_at timestamptz not null default now(), primary key (tbl, row_id));

create temp table hostinfo on commit drop as
select d.id, d.venue_id, d.image_url, d.menu_source_url, d.source_type, v.name as stall,
  lower(split_part(split_part(d.image_url, '://', 2), '/', 1)) as img_host,
  replace(regexp_replace(regexp_replace(lower(split_part(split_part(d.image_url, '://', 2), '/', 1)),
          '\.(com\.sg|com|sg|net|co)$', ''), '^.*\.', ''), '-', '') as img_brand,
  replace(regexp_replace(regexp_replace(lower(split_part(split_part(d.menu_source_url, '://', 2), '/', 1)),
          '\.(com\.sg|com|sg|net|co)$', ''), '^.*\.', ''), '-', '') as menu_brand
from public.dishes d
join app_private.stg_import_added_20261217 a on a.id = d.id
join public.venues v on v.id = d.venue_id
where d.archived_at is null
  and d.media_rights_status = 'unverified'
  and nullif(trim(d.image_url), '') is not null
  and lower(d.image_url) like 'https://%';

create temp table brand_hosts (host_pattern text, name_pattern text) on commit drop;
insert into brand_hosts values
 ('(subway\.com|subwayisfresh)','subway'),('starbucks','starbucks'),('polarpuffs','polar puff'),
 ('parisbaguette','paris baguette'),('breadtalk\.com\.sg','breadtalk'),('toastbox\.com\.sg','toast box'),
 ('yakun\.com','ya kun'),('mcdonalds\.com','mcdonald'),('luckin','luckin'),('koithe','koi'),
 ('sukiya','sukiya'),('yoshinoya','yoshinoya'),('fragrance\.com\.sg','fragrance'),('wokhey','wok hey');

create temp table mark_rows on commit drop as
select 'dishes'::text tbl, d.id row_id, d.media_rights_status old_status, d.media_approved_for_display old_approved,
       coalesce(nullif(h.menu_brand, ''), 'spreadsheet') as brand
from hostinfo h
join public.dishes d on d.id = h.id
where not public.catalog_url_is_delivery_app(concat_ws(' ', h.image_url, d.media_source_url))
  and h.img_host !~ '(unsplash|googleusercontent|gstatic|google\.|grab\.com|foodpanda|deliveryhero|dhmedia|deliveroo|r2\.dev|amazonaws|cloudfront|wixstatic|shopify|squarespace|ucarecdn|imgix|cloudinary|fbcdn|cdninstagram|pinimg)'
  and (
    (length(h.menu_brand) >= 3 and h.img_brand = h.menu_brand)
    or (h.source_type = 'spreadsheet' and exists (
          select 1 from brand_hosts b where h.img_host ~ b.host_pattern and lower(h.stall) like '%' || b.name_pattern || '%'))
  );

insert into app_private.photo_rights_backup_20261218 (tbl, row_id, old_status, old_approved)
select tbl, row_id, old_status, old_approved from mark_rows
on conflict (tbl, row_id) do nothing;

update public.dishes d set media_rights_status = 'brand_official', media_approved_for_display = true, updated_at = now()
from mark_rows m where m.row_id = d.id;

\echo '== photos shown, by brand'
select brand, count(*) as dishes from mark_rows group by 1 order by 2 desc limit 25;
\echo '== new dishes with a photo link that stays hidden, by where the photo is kept'
select h.img_host, count(*) as dishes from hostinfo h where h.id not in (select row_id from mark_rows) group by 1 order by 2 desc limit 12;
\echo '== totals'
select (select count(*) from mark_rows) as photos_shown,
       (select count(*) from hostinfo) - (select count(*) from mark_rows) as photos_still_hidden;
commit;
