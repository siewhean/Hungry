-- Builds merge_plan: for each 6-digit postal code saved as more than one place, which records fold
-- into which one. Same postal code means the same building in Singapore. A record folds in when it
-- has the same name, an address-style name ("Singapore 310184 MR4", "184 Toa Payoh Central"), fewer
-- than 3 stalls (too few to show as its own card), or when the kept record has an address-style name.
-- Two differently named places with 3 or more stalls each (say a mall and a food court in it) stay apart.
-- A place in the launch zone list is always the one kept; a postal code with two of them is skipped.
create temp table bld on commit drop as
select b.id, b.name, coalesce(b.building_type, 'other') building_type, b.postal_code,
       (select count(*) from public.venues v where v.building_id = b.id) n,
       exists (select 1 from public.launch_zone_places l where l.building_id = b.id) lz,
       lower(regexp_replace(coalesce(b.name, ''), '[^a-zA-Z0-9]', '', 'g')) nn,
       (coalesce(b.name, '') ~* '^(singapore\s|postal code|blk\s|block\s|\d)'
        or coalesce(b.name, '') ~* '(\smr\d|\ylevel\y|\ystorey\y|#\d)'
        or nullif(trim(b.name), '') is null) addr_like
from public.buildings b
where b.postal_code ~ '^\d{6}$';

create temp table ranked on commit drop as
select b.*, row_number() over (partition by b.postal_code order by b.lz desc, (b.n >= 3) desc, b.addr_like,
         b.n desc,
         case b.building_type when 'hawker_centre' then 0 when 'food_court' then 1 when 'kopitiam' then 2
                              when 'mall' then 3 else 4 end,
         b.id) rk
from bld b
where b.postal_code in (select postal_code from bld group by postal_code
                        having count(*) > 1 and count(*) filter (where lz) <= 1);

create temp table merge_plan on commit drop as
select d.id dup_id, c.id canonical_id, d.postal_code, d.n dup_stalls, c.n kept_stalls, c.name kept_name, d.name dup_name,
       case when d.nn = c.nn then 'same_name' when d.addr_like then 'address_name'
            when d.n < 3 then 'few_stalls' else 'kept_has_address_name' end reason
from ranked d join ranked c on c.postal_code = d.postal_code and c.rk = 1
where d.rk > 1 and (d.nn = c.nn or d.addr_like or d.n < 3 or c.addr_like);
