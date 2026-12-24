-- LAB only. Fewest dish cards and table pages a plan that reads matching cards before grouping them must read for page 1, given that verification_status and
-- image_url are in no index: every card whose best possible score reaches the 25th shown score.
-- Best possible = word score + name bonus (both known from the name lists) + 0.25 (distance .15, reviews .04, rating .03, verified .02, photo .01).
\pset format aligned
create or replace function pg_temp.lb(q text) returns table(query text, matching_cards bigint, must_read_cards bigint, must_read_pages bigint, score_25 float8) language plpgsql as $f$
declare sl int[]; va text[]; we float8[]; n int; r25 float8; j jsonb; cur jsonb;
begin
  select array_agg(slot order by slot,variant), array_agg(variant order by slot,variant), array_agg(weight order by slot,variant), max(slot) into sl,va,we,n from app_private.catalog_search_terms(q);
  j := public.catalog_raw_dishes_page(p_query=>q,p_lat=>1.3404,p_lng=>103.709,p_sort=>'relevance',p_limit=>24);
  r25 := (convert_from(decode(j->>'next_cursor','base64'),'utf8')::jsonb->>'score')::float8; -- score of the 24th; the 25th is at most this
  return query
  with nm as (select x.name, x.food_type, (app_private.catalog_text_match(sl,va,we,n,x.name,x.food_type,null,null))[1] as s from catalog_dish_search_names x where x.release_id='22222222-2222-4222-8222-222222222222'),
  c as (select d.ctid as t, nm.s + case when lower(d.name)=lower(q) then .1 when d.name ilike '%'||q||'%' then .05 else 0 end + .25 as u
        from nm join catalog_raw_dish_cards d on d.release_id='22222222-2222-4222-8222-222222222222' and d.name=nm.name and d.food_type is not distinct from nm.food_type where nm.s > 0)
  select q, count(*), count(*) filter (where u >= r25), count(distinct (t::text::point)[0]) filter (where u >= r25), r25 from c;
end $f$;
select * from pg_temp.lb('chicken rice') union all select * from pg_temp.lb('fish soup') union all select * from pg_temp.lb('laksa') union all select * from pg_temp.lb('nasi lemak');
