-- Hungry tag check (Dec 16, 2026): halal from the MUIS list, and pork, beef, shellfish, fish and
-- vegetarian from what each dish is called and described. Run through tags_trial.sql or tags_apply.sql,
-- never alone, because those open and close the transaction.

-- 1. MUIS halal certified eating places (MUIS list of Nov 19, 2026, names cleaned).
create temp table muis (n text, postal text, sub text);
\ir muis_data.sql

-- 2. Hungry stalls with cleaned names, matched to MUIS by postal code and name.
create temp table vnorm as
select id, name, dietary_tags,
       lpad(regexp_replace(coalesce(postal_code, ''), '\D', '', 'g'), 6, '0') as postal,
       trim(regexp_replace(regexp_replace(regexp_replace(lower(name), '\s@\s.*$', ''),
         '\m(pte|ltd|private|limited|singapore|sg|the|restaurant|cafe|café)\M', '', 'g'),
         '[^a-z0-9& ]+', ' ', 'g')) as n
from public.venues;
create index on vnorm (postal);

create temp table muis_match as
with pairs as (
  select m.n as mn, m.postal, v.id as venue_id, v.name, v.n as vn,
         extensions.similarity(m.n, v.n) as sim,
         -- A plain food name such as "chicken rice" must match almost exactly, or it lands on the wrong stall.
         m.n ~ '^(chicken rice|korean cuisine|western cuisine|western food|malay cuisine|thai cuisine|kiosk|halal section|staff canteen|canteen|cafeteria|carrot cake|mala hot pot|nasi padang|ready to eat corner|pastry counter|atrium|selera|spices|beverages|drinks|fruits|economic rice|mixed rice|food station|indian muslim food|vietnam food|korean food|japanese food|western|malay food|indian food|chinese food|bakery|noodles|prata)$' as generic
  from muis m join vnorm v on v.postal = m.postal
)
select distinct on (venue_id) mn, postal, venue_id, name, sim
from pairs
where vn !~ '^(koufu|kopitiam|food republic|foodfare|food junction|food court|kopi ?tiam|makan|hawker|canteen|coffee ?shop|eating house|market|food ?centre|cafeteria)( |$)'
  and ((not generic and (sim >= 0.45 or (least(length(vn), length(mn)) >= 6
         and least(length(vn), length(mn))::numeric / greatest(length(vn), length(mn)) >= 0.5
         and (mn like '%' || vn || '%' or vn like '%' || mn || '%'))))
   or (generic and sim >= 0.9))
order by venue_id, sim desc;

-- Chains that MUIS certifies outlet by outlet: when at least 3 outlets and 60% of a chain's Hungry
-- stalls matched, every stall of that chain counts as certified (McDonald's, Subway and the like).
create temp table muis_brands as
with b as (select mn from muis_match where length(mn) >= 4 group by mn having count(*) >= 3)
select b.mn,
       count(*) filter (where mm.venue_id is not null) as matched, count(*) as outlets
from b join vnorm v on v.n = b.mn or v.n like b.mn || ' %'
left join muis_match mm on mm.venue_id = v.id
group by b.mn
having count(*) filter (where mm.venue_id is not null)::numeric / count(*) >= 0.6;

create temp table muis_all as
select venue_id from muis_match
union
select v.id from vnorm v join muis_brands b on v.n = b.mn or v.n like b.mn || ' %';

-- 3. What each dish contains, from its name and description.
--    A dish whose name says it is vegetarian, vegan or mock meat skips the meat rules.
create temp table dish_rules as
with x as (
  select d.id, d.venue_id, lower(d.name) as n,
         regexp_replace(lower(coalesce(d.name, '') || ' ' || coalesce(d.description, '')), '(川贝|红牛)', ' ', 'g') as t,
         coalesce(d.food_category, '') as cat
  from public.dishes d
), x2 as (
  select x.*,
    regexp_replace(regexp_replace(t, '\m(lup|lap) ?cheong[- ]style\M', ' ', 'g'),
      '\m(chicken|turkey|beef|halal|mock|vegetarian|vegan|plant[- ]?based) ?(chinese ?)?(ham|bacon|sausages?|pepperoni|salami|chorizo|char ?si[eu]w|luncheon ?meat|bak ?kwa|lup ?cheong|lap ?cheong)\M', ' ', 'g') as tp,
    regexp_replace(t, '(牛奶|牛油果|牛油|牛蒡|奶牛|牛乳)', ' ', 'g') as tb,
    regexp_replace(regexp_replace(t, '\m(coconut ?meat|crab ?meat|meat[- ]?free|no meat|without meat)\M', ' ', 'g'), '(椰肉|果肉|肉桂)', ' ', 'g') as tm
  from x
)
select id, venue_id, cat,
  (n ~ '\m(vegetarian|vegan|veggie|mock|faux|plant[- ]?based|meat[- ]?free|meatless|beyond|impossible|omni ?meat|omnipork|tofu ?ham|soya ?(nugget|chicken|mutton))\M' or n ~ '(素|斋)') as mock,
  ((tp ~ '\m(pork|bacon|hams?|prosciutto|pancetta|salami|pepperoni|chorizo|char ?si[eu]w|cha ?shu|chashu|bak ?kut ?teh|bak ?chor|lard|babi|tonkatsu|tonkotsu|luncheon ?meat|spam|siew ?yoke|sio ?bak|lup ?cheong|lap ?cheong|bak ?kwa|kway ?chap|trotters?|pork ?ribs?|spare ?ribs?|pai ?kuat|buta|kurobuta|iberico)\M'
     or tp ~ '(猪|叉烧|肉骨茶|培根|火腿|腊肠|烧肉|卤肉)' or tp ~ '\mchinese ?sausage' or (tp ~ '\mmeatball' and tp ~ '\m(pork|swedish)\M'))
   and n !~ '\m(pork[- ]?free|no pork|without pork|chicken ?ham|turkey ?ham|beef ?bacon|turkey ?bacon|chicken ?bacon|beef ?pepperoni|chicken ?pepperoni|chicken ?char ?si[eu]w|chicken ?sausage|chicken ?luncheon|chicken ?chorizo|beef ?chorizo|chicken ?salami|beef ?salami)\M') as pork,
  ((t ~ '\m(beef|wagyu|brisket|sirloin|ribeye|rib ?eye|striploin|tenderloin|veal|oxtail|bulgogi|gyudon|gyukatsu|gyu ?don|daging|lembu|sapi|pastrami|angus|big ?mac|quarter ?pounder|bo ?kho|pho ?bo)\M' or tb ~ '牛'
     or (t ~ '\mwhopper' and t !~ '\m(chicken|fish|plant|veggie|vegetarian) ?whopper')
     or (t ~ '\msteaks?\M' and t !~ '\m(chicken|fish|salmon|pork|tuna|cauliflower|tofu|mushroom|lamb|duck|cod|turkey|swordfish|tempeh|eggplant|portobello) ?steaks?\M'))
   and n !~ '\m(beef[- ]?free|no beef|(chicken|pork|spicy pork|tofu|mushroom|vegetarian) bulgogi)\M') as beef,
  ((t ~ '\m(prawns?|shrimps?|crabs?|lobsters?|crayfish|langoustine|scallops?|oysters?|clams?|mussels?|lala|cockles?|sotong|squid|calamari|octopus|tako|ebi|udang|kerang|abalone|seafood|har ?g[ao]w|hae ?(mee|bee|cho|ko)|belacan|belachan|chilli ?crab|rojak|laksa|hokkien ?mee|xo ?sauce|surimi|kani|tobiko|ebiko|cuttlefish|whelk|bamboo ?clam)\M' or t ~ '(虾|蟹|蚝|蚬|鱿|贝|海鲜|龙虾)')
   and n !~ '\m(no (prawns?|shrimps?|seafood)|seafood[- ]?free|shellfish[- ]?free)\M') as shellfish,
  ((t ~ '\m(fish|salmon|tuna|cod|dory|snapper|seabass|sea ?bass|mackerel|saba|unagi|eel|anchov[a-z]*|ikan|otah|otak|sardines?|trout|tilapia|grouper|pomfret|threadfin|batang|bawal|kembung|tenggiri|fishballs?|fishcakes?|sashimi|bonito|katsuobushi|nasi ?lemak|yong ?tau ?foo|fillet-o-fish|filet-o-fish|caviar|mentaiko|ikura|hamachi|yellowtail|halibut|barramundi|seabream|sea ?bream|herring|swordfish|kingfish|maguro)\M' or t ~ '(鱼|鲑|三文鱼|金枪)')
   and n !~ '\m(fish[- ]?free|no fish)\M') as fish,
  (tm ~ '\m(chicken|ayam|mutton|lamb|kambing|duck|goose|turkey|venison|rabbit|quail|frog|meat|keema|kebab|satay|gyoza|dumplings? with (chicken|pork|beef))\M' or tm ~ '(鸡|鸭|羊|肉)') as other_meat
from x2;

update dish_rules set pork = false, beef = false, shellfish = false, fish = false, other_meat = false where mock;

-- Stalls that serve only vegetarian food, by their own name or a known vegetarian chain.
create temp table veg_venues as
select id, (lower(name) ~ '\mvegan\M' or lower(name) ~ '\m(loving hut|veganburg|afterglow)\M') as vegan
from public.venues
where lower(name) ~ '\m(vegetarian|vegan|greendot|ananda bhavan|komala vilas|saravanaa bhavan|murugan idli|gokul|loving hut|veganburg|real food|afterglow|whole earth|herbivore|joie)\M'
   or name ~ '(素食|斋)';

-- A vegetarian stall's "sotong" or "chicken" is mock meat.
update dish_rules set pork = false, beef = false, shellfish = false, fish = false, other_meat = false
where venue_id in (select id from veg_venues);

-- 4. Backups of everything this script changes.
create table if not exists app_private.venue_tags_backup_20261216 as select id, dietary_tags from public.venues;
create table if not exists app_private.dish_tags_backup_20261216 as select id, dietary_status from public.dishes;
create table if not exists app_private.dish_flags_backup_20261216 as
  select ddf.* from public.dish_dietary_flags ddf join public.dietary_flags df on df.id = ddf.dietary_flag_id
  where df.slug in ('halal', 'vegetarian', 'vegan', 'pescatarian', 'pork_free', 'beef_free', 'shellfish_free', 'fish_free');

-- 5. Decide each dish's tags.
create temp table decided as
select r.id, r.venue_id, r.pork, r.beef, r.shellfish, r.fish, r.other_meat,
       (mm.venue_id is not null) as muis,
       (vv.id is not null and not (r.pork or r.beef or r.shellfish or r.fish or r.other_meat)) as veg_stall,
       (vv.vegan is true and not (r.pork or r.beef or r.shellfish or r.fish or r.other_meat)) as vegan_stall,
       r.cat
from dish_rules r
left join muis_all mm on mm.venue_id = r.venue_id
left join veg_venues vv on vv.id = r.venue_id;
-- A MUIS certified outlet serves no pork, so a "ham" or "pepperoni" there is chicken, turkey or beef.
update decided set pork = false where muis;

create temp table changes (kind text, dish_id text);

-- 6. Stall tags: add halal to MUIS certified stalls that lack it.
insert into changes select 'stall_halal_added', id::text from public.venues v
where v.id in (select venue_id from muis_all) and not ('halal' = any(coalesce(v.dietary_tags, '{}')));
update public.venues v set dietary_tags = array_append(coalesce(v.dietary_tags, '{}'), 'halal')
where v.id in (select venue_id from muis_all) and not ('halal' = any(coalesce(v.dietary_tags, '{}')));

-- 7. Dish flags the app filters on.
create temp table flag_ids as select slug::text as slug, id from public.dietary_flags;

-- 7a. Remove flags that the dish contradicts.
with gone as (
  delete from public.dish_dietary_flags ddf
  using decided d, flag_ids f
  where ddf.dish_id = d.id and ddf.dietary_flag_id = f.id and (
       (f.slug = 'pork_free' and d.pork)
    or (f.slug = 'halal' and d.pork)
    or (f.slug = 'beef_free' and d.beef)
    or (f.slug = 'shellfish_free' and d.shellfish)
    or (f.slug = 'fish_free' and d.fish)
    or (f.slug in ('vegetarian', 'vegan') and (d.pork or d.beef or d.shellfish or d.fish or d.other_meat))
    or (f.slug = 'pescatarian' and (d.pork or d.beef or d.other_meat)))
  returning f.slug, ddf.dish_id)
insert into changes select 'removed_' || slug, dish_id from gone;

-- 7b. Add flags we are sure of.
with added as (
  insert into public.dish_dietary_flags (dish_id, dietary_flag_id)
  select d.id, f.id from decided d join flag_ids f on
       (f.slug in ('halal', 'pork_free') and d.muis)
    or (f.slug = 'vegetarian' and d.veg_stall and d.cat <> 'Drinks')
    or (f.slug = 'vegan' and d.vegan_stall and d.cat <> 'Drinks')
  where not exists (select 1 from public.dish_dietary_flags x where x.dish_id = d.id and x.dietary_flag_id = f.id)
  returning dish_id, dietary_flag_id)
insert into changes select 'added_' || f.slug, a.dish_id from added a join flag_ids f on f.id = a.dietary_flag_id;

-- 8. The dish's own label record, kept in step with the flags.
update public.dishes x set
  dietary_status = jsonb_set(jsonb_set(
      coalesce(x.dietary_status, '{"flags":{},"contains":{}}'::jsonb)
      || jsonb_build_object('flags', coalesce(x.dietary_status->'flags', '{}'::jsonb)
           || case when d.muis then '{"halal":"yes","pork_free":"yes"}'::jsonb
                   when d.pork then '{"halal":"no","pork_free":"no"}'::jsonb else '{}'::jsonb end
           || case when d.pork or d.beef or d.shellfish or d.fish or d.other_meat then '{"vegetarian":"no","vegan":"no"}'::jsonb
                   when d.vegan_stall and d.cat <> 'Drinks' then '{"vegetarian":"yes","vegan":"yes"}'::jsonb
                   when d.veg_stall and d.cat <> 'Drinks' then '{"vegetarian":"yes"}'::jsonb else '{}'::jsonb end),
      '{contains}', coalesce(x.dietary_status->'contains', '{}'::jsonb)
           || case when d.pork then '{"pork":"yes"}'::jsonb when d.muis then '{"pork":"no"}'::jsonb else '{}'::jsonb end
           || case when d.beef then '{"beef":"yes"}'::jsonb else '{}'::jsonb end
           || case when d.shellfish then '{"crustaceans":"yes"}'::jsonb else '{}'::jsonb end
           || case when d.fish then '{"fish":"yes"}'::jsonb else '{}'::jsonb end),
      '{tags_checked_at}', to_jsonb('2026-12-16'::text)),
  updated_at = now()
from decided d
where d.id = x.id and (d.muis or d.pork or d.beef or d.shellfish or d.fish or d.other_meat or d.veg_stall);

-- 9. What changed.
\echo '== MUIS matching'
select (select count(*) from muis) as muis_places, (select count(*) from muis_match) as stalls_matched,
       (select count(*) from muis_brands) as certified_chains, (select count(*) from muis_all) as certified_stalls,
       (select count(*) from public.venues where 'halal' = any(dietary_tags) and id not in (select venue_id from muis_all)) as halal_stalls_not_on_muis_list;
select mn as chain, matched, outlets from muis_brands order by outlets desc limit 15;
\echo '== Changes by kind'
select kind, count(*) from changes group by 1 order by 1;
\echo '== Samples (5 per kind)'
select kind, name from (
  select c.kind, coalesce(d.name, v.name) || ' | ' || coalesce(vv.name, '') as name,
         row_number() over (partition by c.kind order by random()) as rn
  from changes c left join public.dishes d on d.id = c.dish_id
  left join public.venues vv on vv.id = d.venue_id
  left join public.venues v on v.id::text = c.dish_id) s
where rn <= 5 order by kind;
\echo '== Changes by kind (again)'
select kind, count(*) from changes group by 1 order by 1;
