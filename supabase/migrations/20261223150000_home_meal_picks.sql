-- no-rehearsal: staging lacks about 53 changes that live has, so the rehearsal cannot pass; owner (sh) approved on 2026-12-24 testing this one change on a copy of the live structure instead
-- smoke: supabase/smoke/home_meal_picks.sql
-- Home shows one dish per stall, and get_discovery_feed_by_location picks it without knowing what
-- the dish is: with no photos or ratings yet the dish id decides, so drinks, sides and desserts
-- appear at meal times. This adds the two things that pick needs:
-- 1. A label per dish (what it is, when people eat it, how everyday it is), read from its name
--    first, then its food type, then its course. Rules live in app_private.dish_label_rules;
--    app_private.dish_labels holds one small row per dish that a rule matched, kept in step by
--    triggers. public.dishes itself is not changed.
-- 2. public.get_home_meal_picks: real meals for the time of day around a point, at most two per
--    stall, mixing kinds of dish and reaching past the nearest stalls.
-- get_discovery_feed_by_location is untouched, so app builds already out there see no change.
set local lock_timeout = '5s';

create table app_private.dish_label_rules (
  priority smallint primary key,
  field text not null check (field in ('name', 'name_and_food_type', 'food_type', 'course')),
  pattern text not null,
  role text not null check (
    role in ('meal', 'shared', 'side', 'snack', 'drink', 'dessert', 'addon', 'party', 'placeholder')
  ),
  dish_type text not null,
  meals text[] not null check (meals <@ array['breakfast', 'lunch', 'tea', 'dinner', 'late']),
  everyday smallint not null check (everyday between 0 and 3)
);

comment on table app_private.dish_label_rules is
  'What a dish is, by its name. Lowest priority number that matches wins. After changing a rule run app_private.dish_labels_refresh().';

insert into app_private.dish_label_rules (priority, field, pattern, role, dish_type, meals, everyday) values
  -- Not one person's meal: party sets, bundles, add-ons, loose ingredients, shop goods.
  (10, 'name', '\m(for|serves?|feeds)\s*(two|three|four|[2-9]|1[0-9])\M|\m([2-9]|1[0-9])\s*(-\s*[0-9]+\s*)?(pax|persons?|people|ppl)\M|\m(bundles?|family|party|parties|buddy|sharing|catering|buffet|reunion|group)\M|\m(platters?|buckets?|feasts?)\M|party ?box|mini bento|\mwhole (chicken|duck|fish|cake)\M', 'party', 'Sharing set', '{}', 0),
  (15, 'name', '^(traditional )?signature dishes|^signature rice set$|^daily .*broth$|\mspecialt(y|ies) (&|and)|\m(classics|delights|signatures|assorted|miscellaneous)$|^(chef|today|daily)''?s? (special|recommend)', 'placeholder', 'Not one dish', '{}', 0),
  (20, 'name', 'ready[- ]to[- ]cook|\m(paste|premix)$|^(add|extra|additional|upsize|upgrade|top ?up|change|swap|side of)\M|add[- ]?ons?\M|\mtoppings?\M|\mrefills?\M|\mcutlery\M|\mvouchers?\M|gift ?(card|set|box)|tumbler|\mhampers?\M|\mfrozen (?!yog)|soup base|broth base|\m[0-9]+ ?(k?g|gm|grams?)\M.*(beans?|bag|powder)|coffee beans?|drip (bags?|coffee bag)|\mraw\M|^(?!.*\m(with|in|and|w)\M)(\S+\s+){0,3}(sauce|chilli|chili|mayo|dip|dressing|gravy|sambal|achar|ikan bilis|peanuts?|papadum|papadom|croutons?)$', 'addon', 'Add-on', '{}', 0),
  (21, 'name', '^(plain |white |steamed |brown |fragrant |jasmine |basmati |japanese |pearl |thai |multigrain |garlic |pumpkin |butter |olive |saffron |pilau |jeera |curd |coconut |nasi lemak |sushi )*(rice|noodles?|mee|bee hoon|kway teow|vermicelli|egg|eggs|omelette|tofu|bread|bun|naan|chapati|papad|fish ?balls?|meat ?balls?|dumplings?|wantons?|wontons?|seaweed|cheese|bacon|ham|luncheon meat|vegetables?|kang ?kong|kai lan|cabbage|bean ?sprouts?|tau ?geh|mushrooms?|corn|potato|potatoes)( \(.*\))?$', 'side', 'Plain side', '{}', 0),
  (22, 'name', '^[0-9x ]*(pcs?\.? ?)?(half|soft|hard)[- ]?boiled (\w+ )?eggs?( \(.*\))?$|^(fried|sunny side up|onsen|poached|braised|herbal|tea|salted|century|scrambled|marinated|ajitsuke|ajitama|lava)( \w+)? eggs?$', 'side', 'Eggs', '{}', 0),
  (23, 'name', '^(?!.*(\mwith\M|\mand\M|&|burger)).*\mloaded fries$|carrot cake (sticks?|fries)', 'side', 'Side', '{}', 0),

  -- Sweet things whose names hold a meal word ("rice", "ball", "toast").
  (30, 'name', 'tang ?yuan|glutinous (rice )?balls?|mango.*sticky rice|sticky rice.*mango|rice pudding|\mmochis?\M|rice ball dessert|chocolate rice roll|ice[- ]?cream|gelato|\msorbet\M|soft ?serve|froyo|frozen yog|pulut hitam|\mmua ?(chee|ji)\M|\mdaifuku\M|\mbingsu\M|\mchurros?\M|\mdo(ugh)?nuts?\M', 'dessert', 'Dessert', '{tea}', 0),
  (31, 'name', 'genmaicha|rice (tea|milk|wine)\M|\msake\M(?!.*(don|sushi|sashimi|maki))|\mshochu\M|\msoju\M|corn ?soup drink|\msoup of the day\M.*drink', 'drink', 'Drink', '{tea}', 0),
  (32, 'name', 'carrot cake.*(cream cheese|walnut|slice|frosting)|(cream cheese|walnut|moist).*carrot cake', 'dessert', 'Cake', '{tea}', 0),
  (33, 'name_and_food_type', 'carrot cake.*\|.*(cake.*tart|bak(e|ing)|pastr|coffee|dessert|bread)', 'dessert', 'Cake', '{tea}', 0),

  -- Breakfast.
  (40, 'name', '(kaya|toast).*\m(sets?|combo)\M(?! of)|\m(set|combo)\M.*(kaya|toast)|kopi.*kaya|traditional breakfast', 'meal', 'Kaya Toast Set', '{breakfast,tea}', 3),
  (41, 'name', 'kaya.*(toast|bread|bun)|(toast|bread).*kaya|\m(butter sugar|peanut butter|peanut|condensed milk|steamed bread|charcoal|thick|french) toast\M|roti (bakar|kaya)|toast.*kopi|kopi.*toast', 'meal', 'Toast', '{breakfast,tea}', 2),
  (42, 'name', '\mbreakfast\M(?! (tea|cup|latte|blend))|\mbrunch\M|eggs? (benedict|benny|florentine|royale)|scrambled eggs?.*(toast|sausage|bacon|muffin|bread|bun)|(sausage|bacon|pancakes?).*scrambled eggs?|mcmuffin|mcgriddles?|hot ?cakes?\M|muffin with egg|shakshuka|\mfry ?up\M|eggs? on toast|avocado toast|smashed avo', 'meal', 'Western Breakfast', '{breakfast}', 1),
  (43, 'name', 'chee ?cheong ?fun|cheong fun|(?<!chocolate |seaweed )\mrice rolls?\M|\mchwee ?kueh\M|\msoon kueh\M', 'meal', 'Chee Cheong Fun', '{breakfast}', 2),
  (44, 'name', '(chai|chye) ?tow|carrot cake|radish cake|turnip cake', 'meal', 'Carrot Cake', '{breakfast,dinner,late}', 2),
  (45, 'name', '\m(prata|paratha|thosai|dosai?|roti canai|roti john|murtabak|martabak|idl[iy]|vadai|appam|putu mayam|utt?h?app?am|poori|puri)\M', 'meal', 'Prata & Thosai', '{breakfast,dinner,late}', 2),
  (46, 'name', '\m(porridge|congee|bubur|muay|moey|juk)\M', 'meal', 'Porridge', '{breakfast,lunch,dinner,late}', 2),

  -- Meals by name, the dishes Singapore eats most first.
  (49, 'name', '(fried|yang ?chow|yang ?zhou|egg) ?rice\M|nasi goreng|炒饭', 'meal', 'Fried Rice', '{lunch,dinner,late}', 3),
  (50, 'name', 'chicken.*rice.*(burger|cracker)|rice burger', 'meal', 'Burgers', '{lunch,dinner,late}', 2),
  (51, 'name', 'nasi lemak', 'meal', 'Nasi Lemak', '{breakfast,lunch,dinner}', 3),
  (52, 'name', '(curry|katsu|cutlet|sambal|butter|black pepper|teriyaki|cheese|mala|kung pao|gong bao|sweet|lemon|thai|basil|popcorn|crispy|fried|salted egg|korean|spicy|minced|claypot|cereal|sesame|ginger).*chicken.*\mrice\M', 'meal', 'Chicken with Rice', '{lunch,dinner}', 2),
  (53, 'name', '(hainanese|steamed|roasted?|poached|white|soy ?a?(sauce)?|kampung|boneless|signature)?.*chicken ?rice\M|nasi ayam', 'meal', 'Chicken Rice', '{lunch,dinner}', 3),
  (54, 'name', '\mduck\M.*(rice|noodle|mee|kway)|duck ?rice', 'meal', 'Duck Rice', '{lunch,dinner}', 2),
  (55, 'name', '(char ?siew|char ?siu|siew ?yoke?|sio bak|roast(ed)? (pork|meat|duck)|roast).*(rice|noodles?|mee)\M|(rice|noodles?).*(char ?siew|roast)', 'meal', 'Roast Meat Rice', '{lunch,dinner}', 3),
  (56, 'name', '(economy|economic|economical|mixed|mix|chap|chup).*(rice|png|fan)\M|cai ?(png|fan)|nasi (padang|campur|rawon|ambeng)', 'meal', 'Mixed Rice', '{lunch,dinner}', 3),
  (57, 'name', '\m(briyani|biryani|beriani|briani|nasi kandar)\M', 'meal', 'Biryani', '{lunch,dinner}', 2),
  (58, 'name', 'ayam (penyet|bakar|goreng|geprek)|\mpenyet\M|nasi (ayam|rendang|goreng|kuning|sambal|merah|kerabu)|\mlontong\M|\mlemak\M.*nasi', 'meal', 'Malay Rice', '{lunch,dinner}', 2),
  (59, 'name', 'claypot.*rice|rice.*claypot', 'meal', 'Claypot Rice', '{lunch,dinner}', 2),
  (60, 'name', '\m(wraps?|quesadillas?|burritos?|tacos?|kebabs?|kebap|shawarma|doner|gyros?|nachos)\M(?!.*\mrice\M)', 'meal', 'Sandwiches & Wraps', '{lunch,dinner}', 1),
  (61, 'name', '\mlaksa\M', 'meal', 'Laksa', '{breakfast,lunch,dinner}', 3),
  (62, 'name', 'mee (siam|rebus|soto)|soto (ayam|mee)|\msoto\M', 'meal', 'Mee Siam & Mee Rebus', '{breakfast,lunch}', 2),
  (63, 'name', 'bak chor|minced (meat|pork) (noodle|mee|dry)|mee ?pok|fish ?ball.*(noodle|mee|kway)|(teochew|mushroom).*(noodles?|mee)\M|(noodle|mee).*fish ?ball', 'meal', 'Bak Chor Mee', '{breakfast,lunch,dinner}', 3),
  (64, 'name', '(wan|won) ?ton.*(mee|noodles?)|(noodles?|mee).*(wan|won) ?tons?|dumpling (noodle|mee)', 'meal', 'Wanton Mee', '{breakfast,lunch,dinner}', 3),
  (65, 'name', 'hokkien.*(mee|noodle)', 'meal', 'Hokkien Mee', '{lunch,dinner,late}', 3),
  (66, 'name', 'char ?(kway|kuay|kuey|koay) ?(teow|tiao)|\mckt\M|fried (kway|kuay|kuey) ?teow', 'meal', 'Char Kway Teow', '{lunch,dinner,late}', 3),
  (67, 'name', 'ban ?mian|\mpan ?mee\M|mee hoon kueh|you mian|la ?mian|hand ?made noodle|(sliced|knife|dao ?xiao).*noodle', 'meal', 'Ban Mian & La Mian', '{lunch,dinner}', 3),
  (68, 'name', '\mlor ?mee\M', 'meal', 'Lor Mee', '{breakfast,lunch}', 2),
  (69, 'name', '(prawn|\mhar\M|shrimp|lobster).*(mee|noodles?)\M', 'meal', 'Prawn Noodles', '{lunch,dinner}', 3),
  (70, 'name', 'fish ?head.*(bee ?hoon|soup|noodle)|\mfish\M.*(soup|bee ?hoon)|(soup|bee ?hoon).*\mfish\M', 'meal', 'Fish Soup', '{lunch,dinner}', 3),
  (71, 'name', 'beef (brisket )?(noodle|hor|kway)|beef.*(noodles?|hor ?fun|kway teow|ramen)|\mpho\M', 'meal', 'Beef Noodles', '{lunch,dinner}', 2),
  (72, 'name', 'bak ?kut ?(teh|the)', 'meal', 'Bak Kut Teh', '{lunch,dinner}', 3),
  (73, 'name', 'kway ?chap|kuay ?chap', 'meal', 'Kway Chap', '{breakfast,lunch}', 2),
  (74, 'name', 'yong ?tau ?(foo|fu)|\mytf\M|thunder tea|lei ?cha', 'meal', 'Yong Tau Foo', '{lunch,dinner}', 3),
  (75, 'name', '\m(hor|ho) ?fun\M|mui fan|\mee ?fu ?(mee|noodle)|sheng mian|crispy noodle', 'meal', 'Hor Fun', '{lunch,dinner}', 2),
  (76, 'name', '(economic|economy|fried|vegetarian|plain|dry|satay|sin ?chew|xing ?zhou).*(bee ?hoon|vermicelli)|\mbee ?hoon\M', 'meal', 'Bee Hoon', '{breakfast,lunch}', 2),
  (77, 'name', '\mmee goreng\M|maggi goreng|kway teow goreng|\mgoreng\M.*(mee|kway)', 'meal', 'Mee Goreng', '{lunch,dinner,late}', 2),
  (78, 'name', 'ma ?la.*(xiang ?guo|hot ?pot|tang|noodle|rice|bowl)|xiang ?guo|suan ?cai|酸菜|麻辣', 'meal', 'Mala', '{lunch,dinner,late}', 2),
  (79, 'name', '\m(ramen|tsukemen|tonkotsu|abura ?soba|mazesoba)\M', 'meal', 'Ramen', '{lunch,dinner}', 2),
  (80, 'name', '\m(udon|soba|yakisoba|somen)\M', 'meal', 'Udon & Soba', '{lunch,dinner}', 2),
  (81, 'name', '\m\w*(gyudon|katsudon|oyakodon|butadon|unadon|tendon|donburi|kaisendon|chirashi)\M|\mdon\M|rice ?bowls?\M|poke\M|grain bowl|\mbento\M|teishoku|gozen|\mzen\M set', 'meal', 'Rice Bowls', '{lunch,dinner}', 2),
  (82, 'name', 'curry.*\mrice\M|\mrice\M.*curry|omu ?rice|\momurice\M|katsu ?curry', 'meal', 'Curry Rice', '{lunch,dinner}', 2),
  (83, 'name', 'bibimbap|jjigae|\msundubu\M|\mramyeon\M|\mjapchae\M|jajang|jjajang|jjamp+ong|\mgimbap\M|\mkimbap\M|bulgogi|army stew|budae|\mgukbap\M|samgyetang|tteok|topokki|kimchi (stew|soup|fried)|dak ?galbi', 'meal', 'Korean Mains', '{lunch,dinner}', 2),
  (84, 'name', 'pad (thai|kra ?pao|see)|phad thai|kra ?pao|basil (pork|chicken|beef|rice)|boat noodle|tom ?yum.*(noodle|rice|soup|seafood)|green curry|thai.*(rice|noodle)', 'meal', 'Thai Mains', '{lunch,dinner}', 2),
  (85, 'name', '\m(pasta|spaghetti|spag|linguine|fettuccin[ei]|penne|carbonara|bolognese|aglio|alfredo|lasagna|lasagne|macaroni|mac (&|and|n) cheese|gnocchi|ravioli|tagliatelle|rigatoni|fusilli|vongole|risotto|marinara|arrabb?iata|pomodoro|gratin|doria)\M|baked rice|cheese baked', 'meal', 'Pasta & Baked Rice', '{lunch,dinner}', 2),
  (86, 'name', '\m(pizzas?|calzone|margherita|pepperoni)\M', 'meal', 'Pizza', '{lunch,dinner}', 2),
  (87, 'name', '\mburgers?\M|cheeseburger|hamburger|big mac|mcspicy|mcchicken|whopper|filet[- ]o[- ]fish|\mzinger\M|mcwings meal|quarter pounder|\mhot ?dogs?\M', 'meal', 'Burgers', '{lunch,dinner,late}', 2),
  (88, 'name', '(fish|dory|seafood) (&|and|n|''n) (chips|fries)|chicken ?chop|pork ?chop|lamb ?chop|(chicken|fish) cutlet|\msteaks?\M(?!.*sauce)|rib ?eye|sirloin|(bbq|barbe[cq]ue|baby back|smoked|beef) .*\mribs\M|schnitzel|grilled (chicken|salmon|fish|dory)|(pan[- ]seared|baked) (salmon|fish|chicken)|roast(ed)? (chicken|beef)(?! (croissant|sandwich|sushi|maki|roll))|mixed grill|chicken (parmigiana|maryland)', 'meal', 'Western Mains', '{lunch,dinner}', 2),
  (89, 'name', '\m(sandwich(es)?|subs?|panini|ciabatta|focaccia|bagels?|baguettes?|club|reuben|toasties?|croque|banh mi|pita)\M(?!.*(cream cheese only))', 'meal', 'Sandwiches & Wraps', '{breakfast,lunch}', 1),
  (90, 'name', '\m(salads?|grain|poke)\M(?!.*dressing)', 'meal', 'Salads', '{lunch}', 0),
  (91, 'name', '\mrojak\M|\mpopiah\M|\mgado|\mtauhu goreng\M', 'snack', 'Rojak & Popiah', '{tea}', 1),
  (92, 'name', '\m(steamboat|hot ?pot|shabu|sukiyaki)\M', 'meal', 'Hotpot', '{dinner}', 1),
  (93, 'name', '\m(dim ?sum|siew ?mai|shumai|har ?gow|xiao ?long|soup dumplings?|gyozas?|dumplings?|jiaozi|baos?|paus?|lo mai|loh mai|fung ?zao|wu gok|sheng ?jian)\M', 'snack', 'Dim Sum', '{breakfast}', 1),
  (94, 'name', '\m(satays?|otah|otak|yakitori|skewers?|chuan)\M', 'snack', 'Satay & Skewers', '{dinner,late}', 1),
  (95, 'name', '\m(sushi|sashimi|maki|nigiri|temaki|gunkan|uramaki|aburi)\M.*\m(set|zen|bento)\M', 'meal', 'Sushi Set', '{lunch,dinner}', 1),
  (96, 'name', '\m(sushi|sashimi|maki|nigiri|temaki|gunkan|uramaki|aburi)\M|(california|dragon|rainbow|avocado|futo|hand) roll', 'side', 'Sushi pieces', '{}', 0),
  (97, 'name', '\m(cakes?|cheesecakes?|cupcakes?|brownies?|tiramisu|muffins?|tarts?|tartlets?|pastry|pastries|croissants?|danish|pain au|cookies?|biscuits?|macarons?|eclairs?|puddings?|mousse|panna cotta|creme|parfait|sundae|mcflurry|cruffins?|madeleines?|financiers?|scones?|loaf|loaves|swiss rolls?|crepes?|waffles?|pancakes?|dorayaki|taiyaki|jelly|jellies|tau ?(huay|hua|suan)|bean ?curd (dessert|pudding)|soya? ?bean ?curd|chendol|cendol|kach?ang|kacang|cheng ?tng|bubur cha|bo ?bo|or ?nee|yam paste|sago|sweet soup|aiyu|acai|yogh?urt|kueh|kuih|ondeh|apom|gulab|kulfi|jalebi|halwa|honey ?comb|souffle|affogato|fruit (cup|bowl|platter))\M(?<!(fish|crab|rice|yam|potato|salmon|prawn|shrimp) cakes?)', 'dessert', 'Dessert', '{tea}', 0),

  -- Any other rice or noodle dish is still a meal.
  (110, 'name', '\m(rice|nasi|fan)\M(?!.*\m(cracker|cake|paper|ball)s?\M)|饭', 'meal', 'Other Rice', '{lunch,dinner}', 1),
  (111, 'name', '\m(noodles?|mee|mian|kway ?teow|vermicelli|bihun|mian ?xian|mee sua)\M|面', 'meal', 'Other Noodles', '{lunch,dinner}', 1),

  -- Drinks, once every meal that only comes with a drink is out of the way.
  (120, 'name', '\m(kopi|kopi-?\w*|teh|teh-?\w*|coffee|latte|espresso|cappuccino|americano|mocha|macchiato|flat white|long black|piccolo|cortado|ristretto|cold ?brew|nitro|frapp\w*|matcha|hojicha|houjicha|milo|horlicks|ovaltine|chocolate drink|hot chocolate|iced chocolate|juices?|smoothies?|shakes?|milk ?shakes?|soda|sodas|cola|coke|pepsi|sprite|fanta|7 ?up|root ?beer|ginger ?(ale|beer)|tonic|water|perrier|evian|lemonade|limeade|yuzu|barley|bandung|chrysanthemum|grass ?jelly|calamansi|ribena|yakult|kombucha|beers?|lagers?|stout|ale|ipa|cider|wines?|merlot|shiraz|cabernet|chardonnay|sauvignon|prosecco|champagne|cocktail|mocktail|mojito|martini|margarita|whisky|whiskey|vodka|gin|rum|highball|tea|teas|oolong|earl grey|green tea|milk ?tea|boba|pearls?|bubble|soy(a|bean)? ?(bean )?milk|fresh milk|lassi|slush\w*|cooler|float|sugar ?cane|coconut|drinks?|beverages?|can drink|bottled?)\M', 'drink', 'Drink', '{tea}', 0),

  -- Sides and snacks.
  (125, 'name', 'fish ?head (curry|steamboat)|curry fish ?head|sweet (&|and) sour|(gong|kung) (bao|pao)|salted egg|cereal prawn|chilli crab|\mcrabs?\M|\mlala\M|\mclams?\M|assam|claypot|stir[- ]?fried|wok[- ]?fried|hot ?plate|masala|tandoori|\mrendang\M|\mkorma\M|\mtikka\M|\mcurry\M', 'shared', 'Shared dish', '{dinner}', 0),
  (130, 'name', '\m(fries|wedges|hash ?browns?|onion rings?|nuggets?|coleslaw|mashed|truffle fries|tater|edamame|chawanmushi|miso soup|kimchi|pickles?|naan|chapati|roti|garlic bread|breadsticks?|spring rolls?|samosas?|curry ?puffs?|puffs?|tempura|croquettes?|korokke|karaage|takoyaki|okonomiyaki|calamari|squid|popcorn chicken|chicken (wings?|bites|tenders?|skin|pop)|wings?|drum(let|stick)s?|tenders?|ngoh ?hiang|you ?tiao|youtiao|dough ?fritters?|goreng pisang|fritters?|crackers?|chips|keropok|sausages?|mantou|buns?|bread|toasts?|rolls?|pretzels?|soup of the day|cream of|tofu|tau ?kwa|tau ?pok|beancurd|kang ?kong|kai ?lan|broccoli|spinach|cabbage|sprouts?|brinjal|eggplant|vegetables?|greens|asparagus|fish ?cakes?|meat ?balls?|omelettes?)\M', 'side', 'Side', '{}', 0),
  (131, 'name', '\msoups?\M|\mbroths?\M|\mtom ?yum\M|\mstews?\M', 'side', 'Soup', '{}', 0),

  -- A set with nothing else to go on.
  (140, 'name', '\m(set|meal|combo)\M(?! of)', 'meal', 'Set Meal', '{lunch,dinner}', 1),

  -- The name says nothing we know: fall back to the catalogue's own label, but never call a dish a
  -- meal of a named kind ("Chicken Rice") that its name does not mention.
  (200, 'food_type', 'coffee|kopi|\mteas?\M|\mteh\M|juice|smoothie|shake|drink|beverage|beer|wine|alcohol|macchiato|espresso|frapp|ice blended|mccafe|\mmilk\M|floats', 'drink', 'Drink', '{tea}', 0),
  (201, 'food_type', 'cake|tart|bak(ery|es)|pastr|cookie|donut|doughnut|ice cream|gelato|yog(h)?urt|dessert|kueh|waffle|crepe|pancake|wagashi|cruller|pon de ring|brownie|bread', 'dessert', 'Dessert', '{tea}', 0),
  (202, 'food_type', 'side|snack|finger|appeti|starter|puff|wings|nugget|tender|topping|soup base|hotpot|steamboat|yakitori|skewer|fritter|pretzel|tofu|vegetable', 'side', 'Side', '{}', 0),
  (203, 'food_type', '^burgers?|^pizza|steak|western grill|korean|donburi|bento|thai|mexican', 'meal', 'Other Mains', '{lunch,dinner}', 0),
  (204, 'food_type', 'zi char|tze char|seafood|indian curry|malay dishes|sichuan|hunan', 'shared', 'Shared dish', '{dinner}', 0),
  (210, 'course', '^drink$', 'drink', 'Drink', '{tea}', 0),
  (211, 'course', '^dessert', 'dessert', 'Dessert', '{tea}', 0),
  (212, 'course', '^side$', 'side', 'Side', '{}', 0)
;

create table app_private.dish_labels (
  dish_id text primary key references public.dishes (id) on delete cascade,
  venue_id text not null,
  rule smallint not null references app_private.dish_label_rules (priority)
);

comment on table app_private.dish_labels is
  'The label rule each dish matched. Maintained by triggers on dishes; rebuild with app_private.dish_labels_refresh().';

-- Stalls whose whole menu is a list also found at ten or more unrelated stalls (a "Cai Fan" at an
-- ice cream shop): the dishes are probably not what the stall sells, so they are picked last.
create table app_private.copied_menu_venues (
  venue_id text primary key references public.venues (id) on delete cascade
);

comment on table app_private.copied_menu_venues is
  'Stalls showing a menu shared by many unrelated stalls. Worked out by app_private.copied_menus_refresh(), so run that after a bulk menu import; editing a stall''s dishes takes it off.';

-- app_private is not exposed through the API. get_home_meal_picks runs as the caller, so the caller
-- roles may read these tables (rule text and ids only), as with app_private.catalog_excluded_venues.
revoke all on table app_private.dish_label_rules, app_private.dish_labels, app_private.copied_menu_venues from public, anon, authenticated;
grant all on table app_private.dish_label_rules, app_private.dish_labels, app_private.copied_menu_venues to service_role;

-- The text the name rules read: lower case, single spaces, no leading menu code ("A12. ").
create function app_private.dish_label_name(p_name text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select regexp_replace(
    regexp_replace(lower(btrim(coalesce(p_name, ''))), '\s+', ' ', 'g'),
    '^[a-z]{0,2}-?[0-9]{1,4}[a-z]?[.):]\s*', ''
  )
$$;

-- Labels the given dishes, or every dish when p_ids is null. Distinct names are matched one rule at
-- a time, dropping the matched ones as it goes: Postgres caches only 32 compiled patterns, so
-- testing every rule against each name in turn recompiles them all for every row.
create function app_private.dish_labels_refresh(p_ids text[] default null)
returns void
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  r record;
  -- Names still without a label, and the labelled ones, as parallel arrays.
  v_name text[];
  v_food text[];
  v_course text[];
  v_hit_name text[];
  v_hit_food text[];
  v_hit_course text[];
  v_done_name text[] := '{}';
  v_done_food text[] := '{}';
  v_done_course text[] := '{}';
  v_done_rule smallint[] := '{}';
begin
  select array_agg(k.name), array_agg(k.food), array_agg(k.course)
  into v_name, v_food, v_course
  from (
    select distinct
      app_private.dish_label_name(d.name) as name,
      lower(coalesce(d.food_type, '')) as food,
      lower(coalesce(d.course, '')) as course
    from public.dishes d
    where p_ids is null or d.id in (select unnest(p_ids))
  ) k;

  for r in select priority, field, pattern from app_private.dish_label_rules order by priority loop
    exit when v_name is null;
    select
      array_agg(m.name) filter (where m.hit), array_agg(m.food) filter (where m.hit),
      array_agg(m.course) filter (where m.hit),
      array_agg(m.name) filter (where not m.hit), array_agg(m.food) filter (where not m.hit),
      array_agg(m.course) filter (where not m.hit)
    into v_hit_name, v_hit_food, v_hit_course, v_name, v_food, v_course
    from (
      select k.*, case r.field
        when 'name' then k.name
        when 'name_and_food_type' then k.name || '|' || k.food
        when 'food_type' then k.food
        else k.course
      end ~ r.pattern as hit
      from unnest(v_name, v_food, v_course) as k (name, food, course)
    ) m;
    if v_hit_name is not null then
      v_done_name := v_done_name || v_hit_name;
      v_done_food := v_done_food || v_hit_food;
      v_done_course := v_done_course || v_hit_course;
      v_done_rule := v_done_rule || array_fill(r.priority, array[cardinality(v_hit_name)]);
    end if;
  end loop;

  with wanted as materialized (
    select d.id, d.venue_id, m.rule
    from public.dishes d
    left join unnest(v_done_name, v_done_food, v_done_course, v_done_rule)
      as m (name, food, course, rule)
      on m.name = app_private.dish_label_name(d.name)
      and m.food = lower(coalesce(d.food_type, ''))
      and m.course = lower(coalesce(d.course, ''))
    where p_ids is null or d.id in (select unnest(p_ids))
  ),
  unlabelled as (
    delete from app_private.dish_labels l
    using wanted w
    where l.dish_id = w.id and w.rule is null
  )
  insert into app_private.dish_labels as l (dish_id, venue_id, rule)
  select w.id, w.venue_id, w.rule from wanted w where w.rule is not null
  on conflict (dish_id) do update set venue_id = excluded.venue_id, rule = excluded.rule
  where (l.venue_id, l.rule) is distinct from (excluded.venue_id, excluded.rule);
end;
$$;

-- Two menus are the same list when they hold the same dish names. Stalls whose names start alike
-- (the outlets of a chain) count once, so a chain's own menu is never taken for a copy.
create function app_private.copied_menus_refresh()
returns void
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app_private
as $$
begin
  -- race-ok: the lock below serialises refreshes.
  lock table app_private.copied_menu_venues in share row exclusive mode;
  delete from app_private.copied_menu_venues;
  insert into app_private.copied_menu_venues (venue_id)
  with menus as (
    select n.venue_id, md5(string_agg(n.name, '|' order by n.name)) as list
    from (
      select distinct d.venue_id, app_private.dish_label_name(d.name) as name
      from public.dishes d
      where d.archived_at is null
    ) n
    group by n.venue_id
    having count(*) >= 3
  ),
  copied as (
    select m.list
    from menus m
    join public.venues v on v.id = m.venue_id
    group by m.list
    having count(distinct left(regexp_replace(lower(v.name), '[^a-z0-9]', '', 'g'), 5)) >= 10
  )
  select m.venue_id from menus m join copied c on c.list = m.list;
end;
$$;

-- Statement-level, so an import that writes many dishes in one statement makes one refresh call.
create function app_private.dish_labels_after_dish_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  v_ids text[];
begin
  if tg_op = 'INSERT' then
    v_ids := array(select n.id from new_rows n);
  else
    -- EXCEPT, not a join: transition tables have no statistics, and a nested loop is quadratic.
    v_ids := array(
      select c.id from (
        select n.id, n.venue_id, n.name, n.food_type, n.course from new_rows n
        except
        select o.id, o.venue_id, o.name, o.food_type, o.course from old_rows o
      ) c
    );
  end if;
  if cardinality(v_ids) > 0 then
    perform app_private.dish_labels_refresh(v_ids);
    delete from app_private.copied_menu_venues c
    using public.dishes d
    where d.id in (select unnest(v_ids)) and c.venue_id = d.venue_id;
  end if;
  return null;
end;
$$;

revoke all on function app_private.dish_label_name(text) from public, anon, authenticated;
revoke all on function app_private.dish_labels_refresh(text[]) from public, anon, authenticated;
revoke all on function app_private.copied_menus_refresh() from public, anon, authenticated;
revoke all on function app_private.dish_labels_after_dish_write() from public, anon, authenticated;

create trigger trg_dish_labels_after_dish_insert
  after insert on public.dishes
  referencing new table as new_rows
  for each statement execute function app_private.dish_labels_after_dish_write();

create trigger trg_dish_labels_after_dish_update
  after update on public.dishes
  referencing old table as old_rows new table as new_rows
  for each statement execute function app_private.dish_labels_after_dish_write();

select app_private.dish_labels_refresh();
select app_private.copied_menus_refresh();

create index idx_dish_labels_venue_rule on app_private.dish_labels (venue_id, rule);
analyze app_private.dish_label_rules;
analyze app_private.dish_labels;
analyze app_private.copied_menu_venues;

-- Volatile, not stable: the request rate limit writes a counter.
create function public.get_home_meal_picks(
  p_area_name text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default 3000,
  p_slot text default null,
  p_limit integer default 60,
  p_building_id text default null
)
returns table (
  venue_id text, venue_name text, venue_logo_url text, building_id text, building_name text,
  planning_area text, is_open boolean, operating_hours text, distance_meters integer,
  top_dish_id text, top_dish_name text, top_dish_image text, top_dish_rating numeric,
  top_dish_review_count integer, top_dish_price numeric, top_dish_price_basis text,
  cuisine_tags text[], dish_type text, rank_score double precision
)
language plpgsql
volatile
security definer
set search_path = ''
set plan_cache_mode = 'force_custom_plan'
as $$
declare
  v_hour integer := extract(hour from now() at time zone 'Asia/Singapore');
  -- The same parts of the day as mealPeriodForHour in the app.
  v_slot text := coalesce(
    case when p_slot in ('breakfast', 'lunch', 'tea', 'dinner', 'late') then p_slot end,
    case
      when v_hour >= 5 and v_hour < 11 then 'breakfast'
      when v_hour >= 11 and v_hour < 15 then 'lunch'
      when v_hour >= 15 and v_hour < 17 then 'tea'
      when v_hour >= 17 and v_hour < 22 then 'dinner'
      else 'late'
    end
  );
  -- Mid-afternoon has few meals of its own (toast sets), so lunch dishes count too.
  v_meals text[] := case when v_slot = 'tea' then array['tea', 'lunch'] else array[v_slot] end;
  v_min_price numeric := case when v_slot in ('breakfast', 'tea') then 1.5 else 2.5 end;
  v_lat double precision := case when p_lat between -90 and 90 then p_lat end;
  v_lng double precision := case when p_lng between -180 and 180 then p_lng end;
  v_radius double precision := least(greatest(coalesce(p_radius_meters, 3000), 1), 50000);
  v_limit integer := least(greatest(coalesce(p_limit, 60), 1), 100);
  v_area record;
  v_point public.geography;
begin
  -- A named area is read around its centre, as get_discovery_feed_by_location does.
  if nullif(btrim(coalesce(p_area_name, '')), '') is not null then
    select a.center_lat, a.center_lng into v_area
    from public.areas a
    where a.name_normalized = lower(btrim(p_area_name));
    if found then
      v_lat := coalesce(v_area.center_lat, v_lat);
      v_lng := coalesce(v_area.center_lng, v_lng);
    end if;
  end if;
  if v_lat is null or v_lng is null then
    return;
  end if;
  v_point := public.st_setsrid(public.st_makepoint(v_lng, v_lat), 4326)::public.geography;

  return query
  with near as materialized (
    select v.id, v.building_id, public.st_distance(v.location, v_point)::integer as meters
    from public.venues v
    where public.st_dwithin(v.location, v_point, v_radius)
      -- Runs as the owner, like get_discovery_feed_by_location, so the publication rules are spelled
      -- out: stalls here, dishes in stall_best.
      and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
      and not exists (select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id)
      and not exists (
        select 1 from public.catalog_item_publication_holds h
        where h.active and h.hold_scope = 'whole_item' and h.entity_type = 'venue' and h.entity_id = v.id
      )
    order by v.location operator(public.<->) v_point
    limit 2000
  ),
  serving as materialized (
    select n.id, n.building_id, n.meters, best.everyday,
      exists (select 1 from app_private.copied_menu_venues c where c.venue_id = n.id) as copied,
      -- The diner's own building, a short walk, a longer walk, then the rest of the area.
      case
        when n.building_id = p_building_id then 0
        when n.meters <= 400 then 1
        when n.meters <= 1000 then 2
        else 3
      end as ring
    from near n
    cross join lateral (
      select max(r.everyday) as everyday
      from app_private.dish_labels l
      join app_private.dish_label_rules r on r.priority = l.rule
      where l.venue_id = n.id and r.role = 'meal' and r.meals && v_meals
    ) best
    where best.everyday is not null
  ),
  -- Up to 50 stalls from each ring, so a food centre next door cannot use up every place.
  pool as materialized (
    select s.id, s.building_id, s.meters, s.copied
    from (
      select serving.*, row_number() over (
        partition by serving.ring
        order by
          serving.copied,
          case when serving.ring >= 2 then -serving.everyday else 0 end,
          serving.meters,
          serving.id
      ) as ring_rank
      from serving
    ) s
    where s.ring_rank <= 50
  ),
  meals as materialized (
    select
      p.id as venue_id, p.building_id, p.meters, d.id as dish_id, d.name as dish_name, d.rating_avg,
      d.review_count, d.price, d.price_confidence, r.dish_type, photo.url as photo,
      d.archived_at, d.merchant_draft, d.menu_approved_for_display, d.menu_rights_status,
      d.menu_source_url, d.canonical_dish_id, d.variant_id, d.image_sha256,
      (
        0.45 * r.everyday / 3
        + 0.20 * (1 - least(p.meters, 3000) / 3000.0)
        + case when photo.url is not null then 0.15 else 0 end
        + case when d.must_order or d.is_featured then 0.10 else 0 end
        + 0.10 * least(d.review_count, 10) / 10.0 * d.rating_avg / 5
        - case when d.price > 12 then 0.10 else 0 end
        - case when p.copied then 0.30 else 0 end
      )::double precision as score
    from pool p
    join app_private.dish_labels l on l.venue_id = p.id
    join app_private.dish_label_rules r on r.priority = l.rule
    join public.dishes d on d.id = l.dish_id
    left join lateral (
      select coalesce(
        (
          select public.catalog_display_image_url(
            di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
          )
          from public.dish_images di
          where di.dish_id = d.id
            and public.catalog_display_image_url(
              di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
            ) is not null
          order by di.sort_order, di.id
          limit 1
        ),
        public.catalog_display_image_url(
          d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
        )
      ) as url
    ) photo on true
    where r.role = 'meal'
      and r.meals && v_meals
      and d.archived_at is null
      and not d.merchant_draft
      and d.price between v_min_price and 25
      and public.catalog_menu_is_displayable(
        d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
      )
      and not exists (
        select 1
        from unnest(coalesce(d.availability_flags, '{}'::text[])) f
        where public.merchant_normalize_availability_flag(f) = 'sold_out'
      )
  ),
  -- A stall's best dish of each kind, then its best two kinds that may be published. That check is
  -- several lookups per dish, so it stops at the second dish that passes.
  stall_kinds as (
    select distinct on (m.venue_id, m.dish_type) m.*
    from meals m
    order by m.venue_id, m.dish_type, m.score desc, m.price, m.dish_id
  ),
  stall_best as (
    select best.*,
      row_number() over (partition by best.venue_id order by best.score desc, best.price, best.dish_id) as stall_rank
    from (select distinct sk.venue_id from stall_kinds sk) stall
    cross join lateral (
      select o.*
      from (
        select k.*
        from stall_kinds k
        where k.venue_id = stall.venue_id
        order by k.score desc, k.price, k.dish_id
        offset 0
      ) o
      where public.dish_is_consumer_publishable_r32(
        o.dish_id, o.venue_id, o.archived_at, o.merchant_draft,
        o.menu_approved_for_display, o.menu_rights_status, o.menu_source_url,
        o.canonical_dish_id, o.variant_id, o.image_sha256
      )
      limit 2
    ) best
  ),
  -- Later dishes of the same kind, building or name step down, so the first screen is a mix.
  spread as (
    select b.*,
      row_number() over (partition by b.dish_type order by b.score desc, b.dish_id) as kind_rank,
      row_number() over (partition by b.building_id order by b.score desc, b.dish_id) as building_rank,
      row_number() over (partition by lower(b.dish_name) order by b.score desc, b.dish_id) as name_rank
    from stall_best b
  ),
  picks as (
    select s.*,
      s.score
        - 0.05 * least(s.kind_rank - 1, 6)
        - 0.03 * least(s.building_rank - 1, 6)
        - 0.05 * (s.stall_rank - 1) as final_score
    from spread s
    where s.name_rank <= 2
    order by final_score desc, s.dish_id
    limit v_limit
  )
  select
    v.id, v.name, nullif(btrim(v.logo_url), ''), v.building_id, b.name,
    coalesce(v.planning_area, b.planning_area), v.is_open, nullif(btrim(v.operating_hours), ''),
    k.meters, k.dish_id, k.dish_name,
    coalesce(
      k.photo,
      public.catalog_display_image_url(
        v.image_url, v.media_approved_for_display, v.media_rights_status, v.media_source_url
      ),
      public.catalog_display_image_url(
        b.image_url, b.media_approved_for_display, b.media_rights_status, b.media_source_url
      )
    ),
    k.rating_avg, k.review_count, k.price,
    case k.price_confidence
      when 'counter_price' then 'counter'
      when 'listed_price' then 'menu'
      when 'delivery_price' then 'delivery'
    end,
    coalesce(v.cuisine_tags, '{}'::text[]), k.dish_type, k.final_score::double precision
  from picks k
  join public.venues v on v.id = k.venue_id
  join public.buildings b on b.id = v.building_id
  order by k.final_score desc, k.dish_id;
end;
$$;

revoke all on function public.get_home_meal_picks(text, double precision, double precision, integer, text, integer, text) from public;
grant execute on function public.get_home_meal_picks(text, double precision, double precision, integer, text, integer, text)
  to anon, authenticated, service_role;

-- Read beside get_discovery_feed_by_location, so it gets the same caps.
insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/get_home_meal_picks', 60, 90, 'Home meal picks, read once beside the discovery feed')
on conflict (route) do nothing;
