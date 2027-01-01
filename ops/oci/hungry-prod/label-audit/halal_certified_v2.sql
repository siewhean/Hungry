-- Hungry halal check, version 3 (Jan 1 2027, NOT run): whole chain rule added, see "whole chains" below;
-- tagged outlets of any brand with two or more Hungry outlets keep their tag until checked ("brand_kept").
-- Hungry halal check, version 2 (prepared Dec 31 2026, NOT run; corrected after the 13:51 SGT trial: a dish
-- already labelled "no" always stays "no", and outlets of big MUIS chains at an unmatched postal code are
-- certified only through a clear one to one pairing in their postal sector; see the chain rule below). Uses the combined MUIS list of Dec 21 2026
-- (muis_data_20261221_union.sql, 4,372 places, in this folder; run psql from this folder or with -f so \ir finds it).
-- Certified stall: a MUIS place at the same postal code with a strong name match (Dec 16 rules), or a known
--   other spelling at the same postal code (KFC, Popeyes, Eighteen Chefs = E18HTEENCHEFS, West Coz = WESTCO'Z CAFE).
--   A brand name alone never counts, so West Coz is certified only at 127371, where MUIS lists it.
-- Unclear stall: halal tagged, not certified, with a MUIS place at the same postal code whose name partly matches.
--   Its tag and its dishes' labels stay as they are, and it is listed for review.
-- Not certified stall: halal tag removed; its dishes that were labelled halal become "not_certified"
--   (the app shows "Halal not confirmed").
-- Every dish, at any stall: if its name or description mentions pork or alcohol it never keeps or gains a halal
--   label ("no"); if it mentions rum and raisin, wine or cider vinegar, sake (also Japanese for salmon) or mirin,
--   or a meat product such as ham, bacon, salami or chorizo at a stall that is not MUIS certified
--   without saying chicken, turkey or beef, the label is left off ("not_confirmed"). At a MUIS certified stall such
--   meat products cannot be pork, so they keep the label. A dish that says "no pork", ginger beer or root beer is not caught. A dish already marked "no" is never switched to halal.
-- Only rows whose label changes are written. Old values are kept in app_private.halal_fix2_*_20261231.
-- Trial (changes nothing): psql ... -v mode=trial -f halal_certified_v2.sql
-- Apply: -v mode=apply, then publish the catalog. Undo: halal_certified_v2_undo.sql, then publish.
\set ON_ERROR_STOP 1
set statement_timeout = '20min';
begin;
do $$ begin
  if to_regclass('app_private.halal_fix2_venues_20261231') is not null then
    raise exception 'app_private.halal_fix2_venues_20261231 already exists: this fix was applied before';
  end if;
end $$;

create temp table muis (n text, postal text, sub text) on commit drop;
\ir muis_data_20261221_union.sql
create index on muis (postal);

create temp table vnorm on commit drop as
select id, name, dietary_tags, 'halal' = any(coalesce(dietary_tags, '{}')) as tagged,
       lpad(regexp_replace(coalesce(postal_code, ''), '\D', '', 'g'), 6, '0') as postal,
       trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(lower(name), '\s@\s.*$', ''),
         '\(\s*(s|stall)\s*\d+[a-z]?\s*\)', ' ', 'g'),
         '\m(pte|ltd|private|limited|singapore|sg|the|restaurant|cafe|café)\M', '', 'g'),
         '[^a-z0-9& ]+', ' ', 'g')) as n
from public.venues;
update vnorm set n = trim(regexp_replace(n, '\s+', ' ', 'g'));
-- brand key: the name before any "@", "(" or " - " (outlet or mall part), cleaned the same way
alter table vnorm add column bkey text;
update vnorm set bkey = trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    lower(regexp_replace(name, '\s*(@|\(|\[|\s-\s|\s–\s).*$', '')),
    '\(\s*(s|stall)\s*\d+[a-z]?\s*\)', ' ', 'g'),
    '\m(pte|ltd|private|limited|singapore|sg|the|restaurant|cafe|café)\M', '', 'g'),
    '[^a-z0-9& ]+', ' ', 'g'), '\s+', ' ', 'g'), '^\s+|\s+$', '', 'g'));
create index on vnorm (bkey);
create index on vnorm (postal);
create index on vnorm (id);

-- known other spellings: Hungry name (start) -> MUIS name (start), same postal code only
create temp table alias (vn text, mn text) on commit drop;
insert into alias values
 ('kfc', 'kentucky fried chicken'), ('kentucky fried chicken', 'kentucky fried chicken'),
 ('popeyes', 'popeyes'), ('eighteen chefs', 'e18hteenchefs'), ('18 chefs', 'e18hteenchefs'),
 ('west coz', 'westco z'), ('westco z', 'westco z');

create temp table pairs on commit drop as
select m.n as mn, m.postal, v.id as venue_id, v.n as vn, extensions.similarity(m.n, v.n) as sim,
       m.n ~ '^(chicken rice|korean cuisine|western cuisine|western food|malay cuisine|thai cuisine|kiosk|halal section|staff canteen|canteen|cafeteria|carrot cake|mala hot pot|nasi padang|ready to eat corner|pastry counter|atrium|selera|spices|beverages|drinks|fruits|economic rice|mixed rice|food station|indian muslim food|vietnam food|korean food|japanese food|western|malay food|indian food|chinese food|bakery|noodles|prata)$' as generic
from muis m join vnorm v on v.postal = m.postal;

create temp table certified on commit drop as
select distinct venue_id from pairs
where vn !~ '^(koufu|kopitiam|food republic|foodfare|food junction|food court|kopi ?tiam|makan|hawker|canteen|coffee ?shop|eating house|market|food ?centre|cafeteria)( |$)'
  and ((not generic and (sim >= 0.45 or (least(length(vn), length(mn)) >= 6
         and least(length(vn), length(mn))::numeric / greatest(length(vn), length(mn)) >= 0.5
         and (mn like '%' || vn || '%' or vn like '%' || mn || '%'))))
   or (generic and sim >= 0.9))
union
select p.venue_id from pairs p join alias a
  on (p.vn = a.vn or p.vn like a.vn || ' %') and (p.mn = a.mn or p.mn like a.mn || ' %');
create index on certified (venue_id);

-- chains that MUIS lists at 10 or more outlets. A Hungry outlet of such a chain whose postal code is not
-- on the MUIS list is certified only through a clear one to one pairing: in its postal sector (first two
-- digits) the chain has exactly one MUIS outlet that no Hungry outlet of the chain sits at, and exactly
-- one Hungry outlet of the chain that isn't matched. Any other unmatched chain outlet is not certified,
-- because a missing tag is safer than a wrong one. Every pairing is printed for a spot check.
create temp table chain on commit drop as
select n as mn, count(*) as outlets from muis
where n !~ '^(ready to eat corner|halal section|kiosk|canteen|staff canteen|cafeteria|western food|chicken rice|indian muslim food|nasi padang|malay food|indian food)$'
group by n having count(*) >= 10;

create temp table chain_outlet on commit drop as
select distinct v.id as venue_id, v.postal, c.mn from vnorm v join chain c
  on least(length(v.n), length(c.mn)) >= 5
 and (v.n = c.mn or v.n like c.mn || ' %' or c.mn like v.n || ' %');

create temp table chain_free_muis on commit drop as
select m.n as mn, m.postal from muis m join chain c on c.mn = m.n
where not exists (select 1 from chain_outlet o where o.mn = m.n and o.postal = m.postal);

create temp table chain_unmatched on commit drop as
select o.* from chain_outlet o
where o.venue_id not in (select venue_id from certified)
  and not exists (select 1 from muis m where m.n = o.mn and m.postal = o.postal);

create temp table chain_paired on commit drop as
select u.venue_id, u.mn, u.postal as hungry_postal, f.postal as muis_postal
from chain_unmatched u join chain_free_muis f on f.mn = u.mn and left(f.postal, 2) = left(u.postal, 2)
where (select count(*) from chain_free_muis f2 where f2.mn = u.mn and left(f2.postal, 2) = left(u.postal, 2)) = 1
  and (select count(*) from chain_unmatched u2 where u2.mn = u.mn and left(u2.postal, 2) = left(u.postal, 2)) = 1;

insert into certified select venue_id from chain_paired where venue_id not in (select venue_id from certified);

-- whole chains (user's rule of Jan 1 2027: "If one chain stall is halal, the rest of the stalls should be also
-- halal", applied where the chain itself states that every Singapore outlet is MUIS certified):
--   McDonald's: mcdonalds.com.sg help page "all McDonald's restaurants in Singapore are" certified (read Jan 1 2027)
--   KFC: KFC Singapore's own post, "always 100% Halal" (read Jan 1 2027, post undated)
--   Burger King: burgerking.com.sg news page of Apr 10 2025, "all Burger King products are 100% certified Halal"
-- Every Hungry outlet of these chains is certified, whatever its postal code.
create temp table full_chain (hn text) on commit drop;
insert into full_chain values ('mcdonald s'), ('mcdonalds'), ('kfc'), ('kentucky fried chicken'), ('burger king');
create temp table full_chain_outlet on commit drop as
select v.id as venue_id, f.hn from vnorm v join full_chain f on v.n = f.hn or v.n like f.hn || ' %';
insert into certified select venue_id from full_chain_outlet where venue_id not in (select venue_id from certified);

-- any brand with two or more outlets in Hungry (same cleaned name) counts as a chain: a tagged outlet that
-- isn't certified keeps its tag until checked. Generic names (chicken rice, nasi padang, coffee shop, food
-- court and the like) and food court operators are left out. This rule never adds a tag.
create temp table brand_kept on commit drop as
select v.id as venue_id, v.bkey as n from vnorm v
where v.tagged and length(replace(v.bkey, ' ', '')) >= 3
  and v.id not in (select venue_id from certified)
  and v.bkey !~ '^(koufu|kopitiam|food republic|foodfare|food junction|food court|kopi ?tiam|hawker|canteen|coffee ?shop|eating house|food ?centre|cafeteria)( |$)'
  and v.bkey !~ '^(makan|market|food|makan place|market place)$'
  and v.bkey !~ '^((the|a|and|&|of|n|s)\s+|(chicken|rice|nasi|padang|lemak|briyani|biryani|indian|muslim|malay|chinese|western|eastern|food|foods|cuisine|stall|stalls|coffee|shop|drinks?|beverages?|economic|economical|mixed|mix|vegetables?|veg|noodles?|mee|mian|prata|roti|fish|soup|yong|tau|foo|bak|chor|kway|teow|char|duck|roasted|roast|delights?|fruits?|juices?|japanese|korean|thai|vietnam|vietnamese|halal|corner|kitchen|express|house|cafe|canteen|hawker|seafood|zi|tze|cooked|hainanese|teochew|cantonese|hakka|dessert|desserts|bakery|snacks?|kiosk|station|dim|sum|porridge|congee|satay|ban|wanton|wonton|curry|hot|pot|mala|bbq|grill|grilled|western|muslim|nasi|ayam|penyet|goreng|lontong|mee|soto|bakso|pau|bun|buns|toast|kopi|teh|tea|milk|bubble|sugarcane|coconut|traditional|famous|original|best|good|new|old|stall|no|\d+)(\s+|$))+$'
  and (select count(*) from vnorm v2 where v2.bkey = v.bkey) >= 2;

create temp table unclear on commit drop as
select distinct p.venue_id from pairs p join vnorm v on v.id = p.venue_id
where v.tagged and p.sim >= 0.25 and p.venue_id not in (select venue_id from certified)
union
-- other chains: an outlet that isn't matched keeps the tag it has until checked (user's agreement of Jan 1)
select venue_id from chain_unmatched where venue_id not in (select venue_id from certified)
union
select venue_id from brand_kept;
create index on unclear (venue_id);

create temp table stall on commit drop as
select v.id, v.tagged,
  case when c.venue_id is not null then 'certified' when u.venue_id is not null then 'unclear' else 'not_certified' end as status
from vnorm v left join certified c on c.venue_id = v.id left join unclear u on u.venue_id = v.id;
create index on stall (id);

create temp table hflag on commit drop as select id from public.dietary_flags where slug = 'halal';

create temp table dish on commit drop as
select d.id, s.status, d.dietary_status->'flags'->>'halal' as cur,
       exists (select 1 from public.dish_dietary_flags f where f.dish_id = d.id and f.dietary_flag_id in (select id from hflag)) as has_flag,
       lower(regexp_replace(d.name || ' ' || coalesce(d.description, ''), '[^A-Za-z0-9%& ]+', ' ', 'g')) as txt
from public.dishes d join stall s on s.id = d.venue_id
where d.archived_at is null;

alter table dish add column risk text;
-- pork: the word pork, lard or babi (not "no pork"); always off halal.
-- meat product: char siew, bak kwa, salami, chorizo, ham, bacon, sausage and the like without "chicken",
--   "turkey" or "beef" before it. At a MUIS certified stall these cannot be pork, so the label stays;
--   anywhere else the label is left off ("not_confirmed").
-- alcohol: always off halal. unclear flavour words: rum and raisin, wine or cider vinegar, sake (also
--   Japanese for salmon), mirin; the label is left off everywhere.
update dish set risk = case
  when txt ~ '\m(pork|lard|babi)\M'
       and txt !~ '\m(no|non|without|zero|free of)\s+(pork|lard)\M|\mpork\s+free\M|\mnon\s+pork\M' then 'pork'
  when txt ~ '\mrum\s*(&|and)?\s*raisin\M|\m(wine|cider)\s+vinegar\M|\msake\M|\mmirin\M' then 'unclear'
  when txt ~ '\m(wine|beer|rum|liquor|liqueur|whisky|whiskey|brandy|vodka|gin|soju|cognac|baileys?|kahlua|shaoxing|hua ?tiao|guinness|cider|tequila|alcohol|alcoholic)\M'
       and txt !~ '\m(non|no|zero|free)\s*(alcohol|alcoholic)\M|\malcohol\s+free\M|\m0\s*%\s*alcohol|\mginger\s+beer\M|\mroot\s+beer\M' then 'alcohol'
  when txt ~ '\m(char ?siew|char ?siu|cha ?shu|chashu|siew ?yuk|bak ?kwa|lap ?cheong|prosciutto|pancetta|chorizo|salami|jamon|serrano|parma|ham|bacon|pepperoni|sausages?|hot ?dogs?|luncheon ?meat|spam)\M'
       and txt !~ '\m(chicken|turkey|beef|veal|duck|lamb|halal)\s+(char ?siew|char ?siu|chashu|bak ?kwa|lap ?cheong|prosciutto|pancetta|chorizo|salami|jamon|ham|bacon|pepperoni|sausages?|hot ?dogs?|luncheon ?meat)\M|\m(ham|bacon|salami|chorizo|pepperoni)\s*(chicken|turkey|beef)\M'
       then case when status = 'certified' then 'meat product, certified stall' else 'unclear' end
end;

-- what each dish should be labelled now
alter table dish add column want text;
update dish set want = case
  when risk in ('pork', 'alcohol') then 'no'
  when cur = 'no' then 'no'
  when risk = 'unclear' then 'not_confirmed'
  when risk = 'meat product, certified stall' then (case when cur = 'no' then 'no' else 'yes' end)
  when status = 'unclear' then cur
  when cur = 'no' then 'no'
  when status = 'certified' then 'yes'
  when cur = 'yes' or has_flag then 'not_certified'
  else cur end;
create temp table change on commit drop as
select id, cur, want, has_flag, (want = 'yes') as flag_wanted from dish
where want is distinct from cur or has_flag <> (want = 'yes');
create index on change (id);

-- Backups (only rows that change)
create table app_private.halal_fix2_venues_20261231 as
select v.id, v.dietary_tags from public.venues v join stall s on s.id = v.id
where (s.status = 'certified' and not s.tagged) or (s.status = 'not_certified' and s.tagged);
create table app_private.halal_fix2_dishes_20261231 as
select d.id, d.dietary_status from public.dishes d join change c on c.id = d.id;
create table app_private.halal_fix2_flags_removed_20261231 as
select f.* from public.dish_dietary_flags f limit 0;
insert into app_private.halal_fix2_flags_removed_20261231
select f.* from public.dish_dietary_flags f join change c on c.id = f.dish_id
where f.dietary_flag_id in (select id from hflag) and not c.flag_wanted;
create table app_private.halal_fix2_flags_added_20261231 as
select c.id as dish_id, h.id as dietary_flag_id from change c cross join hflag h where c.flag_wanted and not c.has_flag;

\echo == stalls
select status, count(*) as stalls, count(*) filter (where tagged) as tagged_now,
       count(*) filter (where status = 'certified' and not tagged) as tag_added,
       count(*) filter (where status = 'not_certified' and tagged) as tag_removed
from stall group by 1 order by 1;
\echo == dishes whose label changes (old label -> new label)
select coalesce(cur, '(none)') as old_label, want as new_label, count(*) from change group by 1, 2 order by 3 desc;
\echo == dishes kept off halal because of their words
select risk, count(*) as dishes, count(*) filter (where cur = 'yes' or has_flag) as had_halal_label from dish where risk is not null group by 1 order by 1;
\echo == halal tag removed: every brand key with two or more stalls losing it
select v.bkey as brand, count(*) as outlets, min(v.name) as example_name from vnorm v join stall s on s.id = v.id
where s.status = 'not_certified' and s.tagged group by 1 having count(*) >= 2 order by 2 desc, 1;
\echo == halal tag removed: stalls losing it that are the only one of their name
select count(*) as single_stalls from vnorm v join stall s on s.id = v.id
where s.status = 'not_certified' and s.tagged and (select count(*) from vnorm v2 where v2.bkey = v.bkey) < 2;
\echo == halal tag added: biggest names
select v.name, count(*) as outlets from vnorm v join stall s on s.id = v.id
where s.status = 'certified' and not s.tagged group by 1 order by 2 desc limit 30;
\echo == chain outlets certified through a one to one postal code pairing (please spot check)
select p.mn as muis_chain, v.name, p.hungry_postal, p.muis_postal from chain_paired p join vnorm v on v.id = p.venue_id order by 1, 3;
\echo == whole chains certified at every outlet (from the chains own statement)
select f.hn as chain, count(*) as outlets, count(*) filter (where not v.tagged) as tag_added
from full_chain_outlet f join vnorm v on v.id = f.venue_id group by 1 order by 2 desc;
\echo == outlets of other brands with two or more Hungry outlets: current tag kept until checked
select b.n as brand, count(*) as outlets_kept from brand_kept b group by 1 order by 2 desc, 1 limit 60;
\echo == total outlets kept by the chain and brand rules
select count(distinct venue_id) as outlets_kept from (select venue_id from brand_kept union select venue_id from chain_unmatched
  where venue_id not in (select venue_id from certified)) k join vnorm v on v.id = k.venue_id where v.tagged;
\echo == other chain outlets not matched on MUIS: current tag kept until checked
select u.mn as muis_chain, count(*) as outlets, count(*) filter (where v.tagged) as tagged_now
from chain_unmatched u join vnorm v on v.id = u.venue_id where u.venue_id not in (select venue_id from certified)
group by 1 order by 3 desc, 2 desc limit 40;
\echo == why each removed tag goes (stalls)
select case
  when exists (select 1 from pairs p where p.venue_id = s.id) then 'MUIS place at this postal code, name too different'
  when exists (select 1 from muis m join vnorm v2 on v2.id = s.id where m.n = v2.n) then 'same name on MUIS at another postal code'
  else 'name and postal code not on MUIS' end as reason, count(*) as stalls
from stall s where s.status = 'not_certified' and s.tagged group by 1 order by 2 desc;
\echo == known other spellings, outlets certified through them
select a.vn as hungry_name, count(distinct p.venue_id) as outlets from pairs p join alias a
  on (p.vn = a.vn or p.vn like a.vn || ' %') and (p.mn = a.mn or p.mn like a.mn || ' %') group by 1 order by 1;

-- Changes
update public.venues v set dietary_tags = array_append(coalesce(v.dietary_tags, '{}'), 'halal')
from stall s where s.id = v.id and s.status = 'certified' and not s.tagged;
update public.venues v set dietary_tags = array_remove(v.dietary_tags, 'halal')
from stall s where s.id = v.id and s.status = 'not_certified' and s.tagged;
delete from public.dish_dietary_flags f using app_private.halal_fix2_flags_removed_20261231 r
where f.dish_id = r.dish_id and f.dietary_flag_id = r.dietary_flag_id;
insert into public.dish_dietary_flags (dish_id, dietary_flag_id)
select dish_id, dietary_flag_id from app_private.halal_fix2_flags_added_20261231 on conflict do nothing;
update public.dishes x set dietary_status = jsonb_set(coalesce(x.dietary_status, '{}'::jsonb), '{flags}',
    coalesce(x.dietary_status->'flags', '{}'::jsonb) || jsonb_build_object('halal', c.want, 'halal_checked', 'muis_2026-12-21')),
  updated_at = now()
from change c where c.id = x.id and c.want is distinct from c.cur;

\echo == check: halal labelled dishes that mention pork or alcohol (must be 0)
select count(*) from public.dishes d join dish s on s.id = d.id
where s.risk in ('pork', 'alcohol') and (d.dietary_status->'flags'->>'halal' = 'yes'
  or exists (select 1 from public.dish_dietary_flags f where f.dish_id = d.id and f.dietary_flag_id in (select id from hflag)));
\echo == dishes by halal label after the change
select coalesce(dietary_status->'flags'->>'halal', '(none)') as halal, count(*) from public.dishes where archived_at is null group by 1 order by 2 desc;

\if :{?mode}
\else
\set mode trial
\endif
select :'mode' = 'apply' as keep \gset
\if :keep
commit;
\echo == applied. Publish the catalog to show it in the app.
\else
rollback;
\echo == trial only: nothing was changed.
\endif
