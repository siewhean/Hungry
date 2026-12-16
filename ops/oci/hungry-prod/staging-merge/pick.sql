-- Choose the staging dishes to bring to live. Writes app_private.stg_import_ids. Changes nothing the app reads.
\set ON_ERROR_STOP 1
drop table if exists app_private.stg_import_ids;
create table app_private.stg_import_ids as
with cand as (
  select s.id, s.venue_id, s.name, s.price, src.source_type,
         replace(regexp_replace(regexp_replace(lower(split_part(split_part(src.menu_source_url, '://', 2), '/', 1)),
                 '\.(com\.sg|com|sg|net|co)$', ''), '^.*\.', ''), '-', '') as brand,
         lower(regexp_replace(translate(v.name, 'éèêëÉáàâäÁíìîïóòôöÓúùûüçñ', 'eeeeEaaaaAiiiiooooOuuuucn'), '[^A-Za-z0-9]+', '', 'g')) as stall
  from app_private.cmp_stg_dishes s
  join app_private.cmp_stg_dish_src src on src.id = s.id
  join venues v on v.id = s.venue_id
  where not s.archived and s.price > 0
    and not exists (select 1 from dishes l where l.id = s.id)
    and not exists (select 1 from dishes d where d.venue_id = v.id and d.archived_at is null and d.price > 0)
    and src.menu_rights_status in ('operator_owned', 'merchant_owned')
    and (src.source_type = 'spreadsheet'
         or (src.source_type in ('chain_menu_propagation', 'chain_brand_clone', 'chain_domain_clone', 'firecrawl_official')
             and nullif(src.menu_source_url, '') is not null
             and src.menu_source_url !~* '(grab\.com|foodpanda|deliveroo|deliveryhero|sgmenuprices|menuprices|burpple|tripadvisor)'))
    and s.name !~* '\m(delivery fee|service charge|packaging|takeaway charge|container|carrier bag|plastic bag|voucher|gift card|top ?up)\M'
), ok as (
  select * from cand
  where source_type = 'spreadsheet'
     or (length(brand) >= 3 and (stall like '%' || left(brand, 6) || '%'
                                 or stall like '%' || left(replace(brand, 'and', ''), 6) || '%'))
)
select id, venue_id, brand, source_type from (
  select ok.*, row_number() over (partition by venue_id, lower(regexp_replace(name, '[^A-Za-z0-9]+', '', 'g')), price order by id) rn
  from ok) x
where rn = 1;
create index on app_private.stg_import_ids (id);
select count(*) as dishes, count(distinct venue_id) as stalls from app_private.stg_import_ids;

