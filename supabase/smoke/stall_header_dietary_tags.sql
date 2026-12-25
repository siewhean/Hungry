-- A halal stall's header carries 'halal' in dietary_tags.
select 'halal' = any(h.dietary_tags) as halal_shown
from (select id from public.venues where 'halal' = any(dietary_tags) limit 1) v,
     lateral public.get_stall_header(v.id) h;
