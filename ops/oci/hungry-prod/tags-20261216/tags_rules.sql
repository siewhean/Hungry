-- The dish rules alone (section 3 of tags_body.sql). Creates temp tables dish_rules and veg_venues.
-- 3. What each dish contains, from its name and description.
--    A dish whose name says it is vegetarian, vegan or mock meat skips the meat rules.
create temp table dish_rules as
with x as (
  select d.id, d.venue_id, lower(d.name) as n,
         regexp_replace(lower(coalesce(d.name, '') || ' ' || coalesce(d.description, '')), '(川贝|红牛|squid ?game|oyster ?bay|pair(s|ing)? (well )?with [a-z ]*(seafood|fish)|perfect (for|with) [a-z ]*(seafood|fish))', ' ', 'g') as t,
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

