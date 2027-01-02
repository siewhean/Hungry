-- Takes the halal label off dishes that name pork or alcohol, with the word rules of the Jan 1, 2027 halal check
-- (root beer, ginger beer, "no pork" and "alcohol free" are not caught). Never adds a label. Needs a publish to show.
-- Trial, keeps nothing: psql ... -v mode=trial -f fix.sql   Apply, only on its own yes and after a backup: -v mode=apply
\set ON_ERROR_STOP 1
\pset footer off
begin;
set local lock_timeout = '5s'; set local statement_timeout = '600s';
create table app_private.halal_words_fix_20270102 as
with h as (select id from public.dietary_flags where slug::text = 'halal'),
t as materialized (select d.id, d.venue_id, d.name, d.dietary_status,
    exists (select 1 from public.dish_dietary_flags f, h where f.dish_id = d.id and f.dietary_flag_id = h.id) as had_flag,
    lower(regexp_replace(d.name || ' ' || coalesce(d.description, ''), '[^A-Za-z0-9%& ]+', ' ', 'g')) as txt
  from public.dishes d where d.archived_at is null)
select id, venue_id, name, dietary_status as old_status, had_flag from t
where (had_flag or dietary_status->'flags'->>'halal' = 'yes') and (
  (txt ~ '\m(pork|lard|babi)\M' and txt !~ '\m(no|non|without|zero|free of)\s+(pork|lard)\M|\mpork\s+free\M|\mnon\s+pork\M')
  or (regexp_replace(txt, '\m(root|ginger)\s+beer\M|\m(wine|cider)\s+vinegar\M|\mrum\s*(&|and)?\s*raisin\M', ' ', 'g')
        ~ '\m(wine|beer|rum|liquor|liqueur|whisky|whiskey|brandy|vodka|gin|soju|cognac|baileys?|kahlua|shaoxing|hua ?tiao|guinness|cider|tequila|alcohol|alcoholic)\M'
      and txt !~ '\m(non|no|zero|free)\s*(alcohol|alcoholic)\M|\malcohol\s+free\M|\m0\s*%\s*alcohol'));
alter table app_private.halal_words_fix_20270102 add primary key (id);
alter table app_private.halal_words_fix_20270102 enable row level security;
\echo == dishes that lose the halal label
select count(*) as dishes, count(distinct venue_id) as stalls from app_private.halal_words_fix_20270102;
select x.id, x.name, v.name as stall from app_private.halal_words_fix_20270102 x join public.venues v on v.id = x.venue_id order by v.name, x.name limit 200;
delete from public.dish_dietary_flags f using app_private.halal_words_fix_20270102 x, public.dietary_flags h
where f.dish_id = x.id and h.id = f.dietary_flag_id and h.slug::text = 'halal';
update public.dishes d set dietary_status = jsonb_set(coalesce(d.dietary_status, '{}'), '{flags}', coalesce(d.dietary_status->'flags', '{}') || '{"halal":"no"}'), updated_at = now()
from app_private.halal_words_fix_20270102 x where x.id = d.id;
\echo == left with the label (must be 0)
select count(*) from app_private.halal_words_fix_20270102 x join public.dishes d on d.id = x.id where d.dietary_status->'flags'->>'halal' = 'yes'
  or exists (select 1 from public.dish_dietary_flags f join public.dietary_flags h on h.id = f.dietary_flag_id where f.dish_id = d.id and h.slug::text = 'halal');
\if :{?mode}
\else
\set mode trial
\endif
select :'mode' = 'apply' as keep \gset
\if :keep
commit;
\else
rollback;
\endif
