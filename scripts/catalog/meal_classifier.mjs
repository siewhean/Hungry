// Layered deterministic Singapore meal-slot & standalone-meal classifier.
// Used for Phase 2 golden evaluation and DB backfill (never overwrites `manual` rows).

const SHARING_RE =
  /\b(bundles?|family|sharing|party|platters?|catering|trays?|buffet|buckets?|buddy\s*meals?|celebration|birthday|feast|for\s+(?:two|three|four|five|six|[2-9]|\d{2,})|([2-9]|\d{2,})\s*(pax|servings?|pizzas?|mains?|bowls?)|[6-9]\s*pcs?|\d{2,}\s*pcs?)\b|套餐分享|多人|派对/i;

const MULTI_ITEM_SUM_RE = /\b[2-9]\s+[a-z]+\s*\+\s*[2-9]\s+[a-z]+/i;

const NON_MEAL_RE =
  /\b(add[- ]?ons?|side dish|sauces?|sambal only|gravy only|extra|toppings?|crackers?|cookies?|biscuits?|puffs?|ice cream|gelato|sundae|bingsu|cakes?|cheesecakes?|cupcakes?|brownies?|pudding|mochi|waffles?|muffins?|croissants?|donuts?|doughnuts?|macarons?|tarts?|latte|milk tea|bubble tea|espresso|americano|cappuccino|mocha|kopi|teh|tea\s*o|black\s*tea|green\s*tea|milo|horlicks|smoothie|milkshake|juice|soda|coca[- ]?cola|pepsi|sprite|sour\s*plum|iced\s+coconut|water|frozen|uncooked|instant|paste|charcoal|yoghurt|yogurt|fresh\s+(?:thai\s+)?coconut|muruku|kaya\s*balls|tsukemono|\d{2,}\s*(?:g|gm|ml|kg))\b|蛋糕|冰淇淋|奶茶|甜品|加料/i;

const SAVOURY_CAKE_RE =
  /\b(carrot|fish|radish|yam|turnip|chai tow|prawn|oyster|scallion|kimchi)\s*(cake|pancake)s?\b|萝卜糕|菜头粿|鱼饼/i;

const BAKERY_DESSERT_BRAND_RE =
  /\b(polar\s*puffs|mr\.?\s*bean|bengawan\s*solo|breadtalk|four\s*leaves|swee\s*heng|barcook|duke\s*bakery|old\s*chang\s*kee|tip\s*top|llaollao|llao\s*llao|yole|baskin|haagen|krispy\s*kreme|dunkin|j\.co|famous\s*amos|chateraise|lady\s*m|paris\s*baguette|udders|birds\s*of\s*paradise|nine\s*fresh|ah\s*chew|mei\s*heong\s*yuen|koi\s*th[eé]|liho|chicha|gong\s*cha|playmade|chagee|mixue|boost\s*juice|starbucks|luckin|zus\s*coffee|mr\s*coconut|heytea)\b/i;

const SWEET_BAKERY_OR_POUCH_RE =
  /\b(chocolate|kaya|pandan|strawberry|vanilla|cream|butter|cheese|yam|matcha|oreo)\b.*\b(rice\s*roll|roll|bun|puff|tart|cake|pastry)\b|\b(soy\s*milk|soya\s*milk|tea\s*pouch|milk\s*pouch|pouch)\b/i;

const STRONG_BAKERY_SAVORY_RE =
  /\b(laksa|chicken\s*pie|mac\s*(?:&|and|n)\s*cheese|baked\s*rice|rice\s*bowl|porridge|congee|mee\s*siam|nasi\s*lemak)\b/i;

const BREAKFAST_STAPLE_RE =
  /\b((kaya|butter|french|egg|avocado)\s*toast|toast\s*set|breakfast\s*set|half[- ]?boiled\s*eggs?|soft[- ]?boiled\s*eggs?|chee\s*cheong\s*fun|chwee\s*kueh|idli|thosai|dosai|dosa|putu\s*mayam|egg\s*mcmuffin|sausage\s*mcmuffin|breakfast\s*wrap|breakfast\s*deluxe|hash\s*brown|bee\s*hoon|nasi\s*lemak|mee\s*siam|kway\s*teow\s*soup)\b|咖椰吐司|水粿|肠粉|椰浆饭/i;

const ALL_DAY_LIGHT_RE =
  /\b(prata|roti\s*canai|porridge|congee|bubur|dim\s*sum|siew\s*mai|har\s*gow|char\s*siew\s*bao|pau|bao)\b|粥|印度煎饼|点心/i;

const SUPPER_FRIENDLY_RE =
  /\b(prata|murtabak|porridge|congee|bubur|bak\s*kut\s*teh|bak\s*chor\s*mee|wanton\s*mee|wonton\s*mee|ban\s*mian|fish\s*soup|seafood\s*soup|laksa|mee\s*goreng|nasi\s*goreng|fried\s*rice|yong\s*tau\s*foo|dim\s*sum|ramen|burger|mcspicy|mcchicken|big\s*mac|filet[- ]o[- ]fish|kway\s*chap|hor\s*fun|char\s*kway\s*teow|hokkien\s*mee|mala)\b|粥|肉骨茶|鱼汤|肉脞面|云吞面|炒饭|汉堡/i;

const NAMED_SLOT_RE = {
  breakfast: /\bbreakfast\b|早餐/i,
  lunch: /\blunch\b|午餐/i,
  dinner: /\bdinner\b|晚餐/i,
  supper: /\b(supper|late[- ]?night)\b|宵夜/i,
};

const HEARTY_MAIN_RE =
  /\b(rice|noodles?|mee|bee\s*hoon|hor\s*fun|kway\s*teow|kway\s*chap|laksa|ramen|udon|soba|pho|pad\s*thai|pasta|spaghetti|carbonara|aglio|lasagna|mac\s*n\s*cheese|pizza|burger|big\s*mac|mcspicy|mcchicken|filet[- ]o[- ]fish|wrap|sandwich|bento|donburi|gyudon|oyakodon|katsudon|yakiniku|bibimbap|curry|rendang|ayam\s*penyet|biryani|briyani|nasi|bak\s*kut\s*teh|yong\s*tau\s*foo|(?:sliced\s+)?fish\s*soup|fish\s*sliced\s*soup|seafood\s*soup|meatball\s*soup|porridge|congee|prata|murtabak|thosai|dosai|kebab|shawarma|chicken\s*chop|steak|stew|chowder|lobster\s*roll|salad\s*roll|fish\s*(and|&)\s*chips|mala|hotpot|set\s*meal|value\s*meal|chicken\s*meal|tenders?.*meal|salad\s*bowl|poke\s*bowl|grain\s*bowl|fish\s*maw\s*(?:soup|bisque))\b|鸡饭|鸭饭|炒饭|叉烧饭|烧肉饭|煲仔饭|杂菜饭|肉骨茶|鱼汤|鱼片汤|肉圆汤|酿豆腐|麻辣香锅|拉面|云吞面|肉脞面|板面|虾面|叻沙|鱼鳔羹/i;

const SINGLE_SNACK_OR_SIDE_RE =
  /\b(spring\s*chicken|half\s*spring\s*chicken|hot\s*&\s*crispy\s*chicken|original\s*recipe\s*chicken|chicken\s*wings?|nuggets?|fries|french\s*fries|onion\s*rings|coleslaw|mashed\s*potato|garlic\s*bread|curry\s*puff|otah|satay\s*\(\d+\s*sticks?\)|edamame|gyoza\s*\(\d+\s*pcs?\)|takoyaki|miso\s*soup|plain\s*rice|steamed\s*rice|min\s*jiang\s*kueh|munchi|handroll|maki|crabstick)\b/i;

const EXCLUDED_FOOD_CATEGORIES = new Set([
  "Drinks",
  "Drinks/Desserts",
  "Bakery & Desserts",
  "Snacks & Sides",
]);
const EXCLUDED_FOOD_TYPES = new Set([
  "Kueh",
  "Snacks",
  "Hot Dogs & Sausages",
  "Bread & Pastries",
  "Cakes & Tarts",
  "Soft Drinks & Water",
]);

/**
 * Classifies one catalog dish into structured meal metadata.
 */
export function classifyCatalogDish(dish) {
  const rawName = String(dish.name ?? "")
    .normalize("NFKC")
    .replace(/([a-z])(?:Popular|Best Seller|Chef'?s Pick|Must Try)\b/g, "$1")
    .replace(/[-_\s]+/g, " ")
    .trim();
  const venue = String(dish.venue_name ?? "").trim();
  const course = String(dish.course ?? "").trim();
  const foodCategory = String(dish.food_category ?? "").trim();
  const foodType = String(dish.food_type ?? "").trim();
  const price = typeof dish.price === "number" ? dish.price : Number(dish.price ?? 0);

  if (!rawName) {
    return {
      meal_slots: [],
      is_standalone_meal: false,
      is_sharing_bundle: false,
      meal_classification_source: "auto_high_conf",
      meal_classification_confidence: 0.95,
    };
  }

  const isSharing =
    SHARING_RE.test(rawName) ||
    MULTI_ITEM_SUM_RE.test(rawName) ||
    (price >= 28 && /\b(combo|bundle|set|box|bucket|pot)\b/i.test(rawName));

  if (isSharing) {
    return {
      meal_slots: [],
      is_standalone_meal: false,
      is_sharing_bundle: true,
      meal_classification_source: "auto_high_conf",
      meal_classification_confidence: 0.94,
    };
  }

  if (course === "Drink" || course === "Side" || course === "Dessert & bakery") {
    if (
      course !== "Drink" &&
      BREAKFAST_STAPLE_RE.test(rawName) &&
      !NON_MEAL_RE.test(rawName) &&
      !/\b(munchi|pancake|waffle|cake)\b/i.test(rawName)
    ) {
      return {
        meal_slots: ["breakfast"],
        is_standalone_meal: true,
        is_sharing_bundle: false,
        meal_classification_source: "catalog_verified",
        meal_classification_confidence: 0.88,
      };
    }
    return {
      meal_slots: [],
      is_standalone_meal: false,
      is_sharing_bundle: false,
      meal_classification_source: "catalog_verified",
      meal_classification_confidence: 0.96,
    };
  }

  if (EXCLUDED_FOOD_CATEGORIES.has(foodCategory) || EXCLUDED_FOOD_TYPES.has(foodType)) {
    if (
      foodCategory !== "Drinks" &&
      foodCategory !== "Drinks/Desserts" &&
      BREAKFAST_STAPLE_RE.test(rawName) &&
      !NON_MEAL_RE.test(rawName) &&
      !/\b(munchi|pancake|waffle|cake)\b/i.test(rawName)
    ) {
      return {
        meal_slots: ["breakfast"],
        is_standalone_meal: true,
        is_sharing_bundle: false,
        meal_classification_source: "catalog_verified",
        meal_classification_confidence: 0.86,
      };
    }
    return {
      meal_slots: [],
      is_standalone_meal: false,
      is_sharing_bundle: false,
      meal_classification_source: "catalog_verified",
      meal_classification_confidence: 0.94,
    };
  }

  const isSavouryCake = SAVOURY_CAKE_RE.test(rawName);
  const isSweetBakeryOrPouch = SWEET_BAKERY_OR_POUCH_RE.test(rawName);
  const isHeartyNamedMain =
    HEARTY_MAIN_RE.test(rawName) && !/\b(plain|steamed)\s*rice\b/i.test(rawName);
  if (
    isSweetBakeryOrPouch ||
    (NON_MEAL_RE.test(rawName) && !isSavouryCake && !/\b(set|meal)\b/i.test(rawName)) ||
    (SINGLE_SNACK_OR_SIDE_RE.test(rawName) &&
      !isHeartyNamedMain &&
      !/\b(meal|box|set|bowl|bento)\b/i.test(rawName)) ||
    (/\bsushi\b/i.test(rawName) && !/\b(meal|box|set|bowl|bento|platter|don)\b/i.test(rawName)) ||
    (BAKERY_DESSERT_BRAND_RE.test(venue) &&
      !STRONG_BAKERY_SAVORY_RE.test(rawName) &&
      !BREAKFAST_STAPLE_RE.test(rawName))
  ) {
    return {
      meal_slots: [],
      is_standalone_meal: false,
      is_sharing_bundle: false,
      meal_classification_source: "auto_high_conf",
      meal_classification_confidence: 0.9,
    };
  }

  const explicitSlots = Object.entries(NAMED_SLOT_RE)
    .filter(([, re]) => re.test(rawName))
    .map(([slot]) => slot);
  if (explicitSlots.length > 0) {
    return {
      meal_slots: explicitSlots,
      is_standalone_meal: true,
      is_sharing_bundle: false,
      meal_classification_source: "auto_high_conf",
      meal_classification_confidence: 0.93,
    };
  }

  const slots = new Set();
  const isMorning = BREAKFAST_STAPLE_RE.test(rawName);
  const isAllDayLight = ALL_DAY_LIGHT_RE.test(rawName);
  const isHearty =
    HEARTY_MAIN_RE.test(rawName) ||
    isSavouryCake ||
    (course === "Main" && Boolean(foodCategory || foodType));

  if (isMorning) slots.add("breakfast");
  if (isAllDayLight || isSavouryCake) {
    slots.add("breakfast");
    slots.add("lunch");
    slots.add("dinner");
    slots.add("supper");
  }
  if (isHearty && !isMorning) {
    slots.add("lunch");
    slots.add("dinner");
  } else if (isMorning && /\b(nasi\s*lemak|bee\s*hoon|mee\s*siam)\b/i.test(rawName)) {
    slots.add("lunch");
    slots.add("dinner");
  }
  if (SUPPER_FRIENDLY_RE.test(rawName)) {
    slots.add("supper");
  }

  if (slots.size === 0) {
    if (course === "Main" && HEARTY_MAIN_RE.test(`${rawName} ${foodType}`)) {
      slots.add("lunch");
      slots.add("dinner");
      return {
        meal_slots: Array.from(slots),
        is_standalone_meal: true,
        is_sharing_bundle: false,
        meal_classification_source: "auto_high_conf",
        meal_classification_confidence: 0.82,
      };
    }
    return {
      meal_slots: [],
      is_standalone_meal: false,
      is_sharing_bundle: false,
      meal_classification_source: "heuristic",
      meal_classification_confidence: 0.6,
    };
  }

  const orderedSlots = ["breakfast", "lunch", "dinner", "supper"].filter((s) => slots.has(s));
  const highConf =
    course === "Main" &&
    (HEARTY_MAIN_RE.test(rawName) || isMorning || isAllDayLight || isSavouryCake);

  return {
    meal_slots: orderedSlots,
    is_standalone_meal: true,
    is_sharing_bundle: false,
    meal_classification_source: highConf ? "auto_high_conf" : "heuristic",
    meal_classification_confidence: highConf ? 0.88 : 0.72,
  };
}

/**
 * Structured product hierarchy for catalog dishes (Phase 2).
 */
export function classifyStructuredDish(dish) {
  const base = classifyCatalogDish(dish);
  const rawName = String(dish.name ?? "")
    .normalize("NFKC")
    .trim();
  const course = String(dish.course ?? "")
    .trim()
    .toLowerCase();
  const foodCategory = String(dish.food_category ?? "")
    .trim()
    .toLowerCase();

  const product_type =
    course === "drink" || foodCategory === "drinks"
      ? "beverage"
      : /\b(tea\s+tin|coffee\s+tin|gift\s+tin|voucher|merchandise)\b/i.test(rawName)
        ? "merchandise"
        : /\b(paste|jar|bottled\s+sauce|cooking\s+kit|diy\s+kit|meal\s+kit)\b/i.test(rawName) &&
            !base.is_standalone_meal
          ? "grocery"
          : "prepared_food";

  const course_type = base.is_standalone_meal
    ? "main"
    : course === "drink" || product_type === "beverage"
      ? "snack"
      : course === "dessert & bakery"
        ? "dessert"
        : "side";

  const serving_type = base.is_sharing_bundle ? "sharing" : "individual";
  const preparation_state = /\b(frozen|uncooked|instant)\b/i.test(rawName)
    ? "frozen"
    : "ready_to_eat";

  return {
    product_type,
    course_type,
    serving_type,
    preparation_state,
    ...base,
  };
}
