-- Read only (Dec 30 2026; makes one temporary view, then reads only): sorts shown dishes that carry a halal label and whose name or description
-- mentions ham, bacon, pork, other pork products or alcohol. Changes nothing.
-- Run: psql ... -X -q -v ON_ERROR_STOP=1 -f halal_meat_check.sql > halal_meat_check.txt
-- The summary comes first, then every dish as CSV (class, words, dish, stall, dish id).
\set ON_ERROR_STOP 1
set statement_timeout = '10min';
create temp view hm as
with halal as (
  select d.id from dishes d where d.archived_at is null and d.dietary_status->'flags'->>'halal' = 'yes'
  union
  select ddf.dish_id from dish_dietary_flags ddf join dietary_flags df on df.id = ddf.dietary_flag_id
  join dishes d on d.id = ddf.dish_id where df.slug = 'halal' and d.archived_at is null
), t as (
  select d.id, d.name, v.name as stall,
         lower(regexp_replace(d.name || ' ' || coalesce(d.description, ''), '[^A-Za-z0-9%& ]+', ' ', 'g')) as txt
  from halal h join dishes d on d.id = h.id join venues v on v.id = d.venue_id
)
select t.*,
  case
    when txt ~ '\m(pork|lard|babi|char ?siew|char ?siu|cha ?shu|chashu|bak ?kwa|lap ?cheong|prosciutto|pancetta|chorizo|salami|jamon|serrano|parma)\M'
         and txt !~ '\m(no|non|without|zero|free of)\s+(pork|lard)\M|\mpork\s+free\M|\mchicken\s+(char ?siew|char ?siu|chashu|bak ?kwa)\M'
      then 'pork'
    when txt ~ '\m(wine|beer|rum|sake|mirin|liquor|liqueur|whisky|whiskey|brandy|vodka|gin|soju|cognac|baileys?|kahlua|shaoxing|hua ?tiao|guinness|cider|tequila|alcohol)\M'
         and txt !~ '\m(non|no|zero|free)\s*(alcohol|alcoholic)\M|\malcohol\s+free\M|\m0\s*%\s*alcohol|\mrum\s*(&|and)\s*raisin\M|\mginger\M.*\mbeer\M|\mroot\s*beer\M|\mwine\s+vinegar\M'
      then 'alcohol'
    when txt ~ '\m(chicken|turkey|beef|veal|duck|halal)\s+(ham|bacon|pepperoni|sausage|salami|char ?siew|chashu)\M'
         or txt ~ '\m(ham|bacon)\s*(chicken|turkey|beef)\M'
      then 'chicken, turkey or beef'
    when txt ~ '\m(no|non|without|zero)\s+(pork|lard)\M|\mpork\s+free\M|\m(non|no|zero)\s*alcohol'
      then 'says no pork or no alcohol'
    when txt ~ '\m(ham|bacon|pepperoni|sausages?|hot ?dogs?|luncheon ?meat|spam)\M'
      then 'unclear'
  end as class,
  array_to_string(array(select distinct m[1] from regexp_matches(txt,
    '\m(pork|lard|babi|char ?siew|char ?siu|chashu|bak ?kwa|lap ?cheong|ham|bacon|pepperoni|sausages?|luncheon ?meat|spam|salami|chorizo|wine|beer|rum|sake|mirin|liquor|liqueur|whisky|whiskey|brandy|vodka|gin|soju|baileys?|kahlua|shaoxing|cider|alcohol|chicken|turkey|beef)\M', 'g') m), ' ') as words
from t
where txt ~ '\m(pork|lard|babi|char ?siew|char ?siu|cha ?shu|chashu|bak ?kwa|lap ?cheong|prosciutto|pancetta|chorizo|salami|ham|bacon|pepperoni|luncheon ?meat|spam|wine|beer|rum|sake|mirin|liquor|liqueur|whisky|whiskey|brandy|vodka|gin|soju|cognac|baileys?|kahlua|shaoxing|hua ?tiao|guinness|cider|tequila|alcohol)\M';
set default_transaction_read_only = on;
\echo == halal labelled dishes that mention pork, ham, bacon or alcohol, by class
select coalesce(class, 'likely fine (ginger beer, rum and raisin flavour, wine vinegar)') as class, count(*) as dishes, count(distinct stall) as stalls from hm group by 1 order by 2 desc;
\echo == pork and alcohol: biggest stalls
select class, stall, count(*) from hm where class in ('pork', 'alcohol') group by 1, 2 order by 3 desc limit 40;
\echo == every dish (CSV)
\copy (select coalesce(class, 'likely fine (ginger beer, rum and raisin flavour, wine vinegar)') as class, words, name as dish, stall, id from hm order by 1, stall, name) to stdout with csv header
