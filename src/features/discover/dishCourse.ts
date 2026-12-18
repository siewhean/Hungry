import type { MealSlot } from "@/features/discover/mealTime";
import type { Bite } from "@/lib/services/types";
import type { DishDetail } from "@/types/domain";

export type DishCourseCategory = "food" | "dessert" | "drink";
export type MealCourseBucket =
  | "main_meal"
  | "breakfast_staple"
  | "snack_bread"
  | "dessert"
  | "drink";
export type VenueTier = "hawker" | "restaurant";

const DRINK_FOOD_TYPES = new Set([
  "bubble tea, milk tea & teh",
  "bubble tea",
  "milk tea & teh",
  "milk tea",
  "refreshing fruit tea",
  "fruit tea",
  "coffee & kopi",
  "coffee",
  "juices, smoothies & shakes",
  "juices",
  "smoothies & shakes",
  "tea & herbal drinks",
  "tea",
  "soft drinks & water",
  "soft drinks",
  "beer, wine & alcohol",
  "cocktails & mocktails",
  "beverages",
  "drinks",
  // Dish types as labelled on 2026-12-15.
  "kopi & teh",
  "juices & smoothies",
  "milk & chocolate drinks",
  "alcoholic drinks",
]);

const DESSERT_FOOD_TYPES = new Set([
  "cakes & tarts",
  "cakes",
  "ice cream, gelato & froyo",
  "ice cream",
  "gelato & froyo",
  "local & asian desserts",
  "puddings, jellies & chilled desserts",
  "waffles & pancakes",
  "desserts & ice cream",
  "desserts",
  "dessert",
  "pastries & bakery",
  "bakery",
  "local kueh",
  "min jiang kueh & snacks",
  "signature puffs",
  "snacks",
  "cookies & brownies",
  // Dish types as labelled on 2026-12-15.
  "bread & pastries",
  "local desserts",
  "cookies & biscuits",
  "desserts (other)",
  "donuts & churros",
  "waffles & pancakes",
  "snacks & sides",
]);

/** Food groups as labelled on 2026-12-15 that are a treat or a light bite, not a meal. */
const TREAT_FOOD_CATEGORIES = new Set(["bakery & desserts", "snacks & sides"]);

/** Breads and buns: fine now and then, but not what most people eat for lunch or dinner. */
const BREAD_NAME_RE =
  /\b(bread|toast|buns?|baguettes?|loaf|loaves|croissants?|bagels?|brioche|focaccia|danish|scones?)\b|面包|吐司/i;

const DRINK_BRAND_RE =
  /\b(koi\s*th[eé]|liho|itea|chicha\s*san\s*chen|gong\s*cha|playmade|chagee|boost\s*juice|mixue|starbucks|luckin|zus\s*coffee|flash\s*coffee|kenangan|mr\s*coconut|each\s*a\s*cup|heytea|nayuki|r&b\s*tea|tiger\s*sugar|hollin)\b/i;

const DESSERT_BAKERY_BRAND_RE =
  /\b(bengawan\s*solo|polar\s*puffs|munchi\s*pancakes?|min\s*jiang\s*kueh|twelve\s*cupcakes|breadtalk|four\s*leaves|swee\s*heng|barcook|duke\s*bakery|llaollao|llao\s*llao|yole|baskin[- ]?robbins|h[aä]agen[- ]?dazs|krispy\s*kreme|dunkin|mr\s*bean|jollibean|old\s*chang\s*kee|tip\s*top|j\.co|famous\s*amos|chateraise|awfully\s*chocolate|lady\s*m|paris\s*baguette|udders|birds\s*of\s*paradise|nine\s*fresh|ah\s*chew|mei\s*heong\s*yuen)\b/i;

const SNACK_BREAD_BRAND_RE =
  /\b(munchi\s*pancakes?|min\s*jiang\s*kueh|breadtalk|four\s*leaves|swee\s*heng|barcook|duke\s*bakery|old\s*chang\s*kee|tip\s*top|polar\s*puffs|mr\s*bean|jollibean|krispy\s*kreme|dunkin|j\.co|famous\s*amos|paris\s*baguette)\b/i;

const BREAKFAST_STAPLE_RE =
  /\b(kaya\s*toast|butter\s*toast|french\s*toast|toast\s*set|soft[- ]?boiled\s*eggs?|half[- ]?boiled\s*eggs?|chee\s*cheong\s*fun|chwee\s*kueh|thosai|idli|putu\s*mayam|dim\s*sum|siew\s*mai|har\s*gow|char\s*siew\s*pau|pau|bao)\b/i;

const SNACK_BREAD_ITEM_RE =
  /\b(pancake|min\s*jiang\s*kueh|waffle|muffin|croissant|bun|loaf|bread|pastry|curry\s*puff|puff|ang\s*ku\s*kueh|kueh|ondeh|muah\s*chee|you\s*tiao|goreng\s*pisang|cookie|biscuit|donut|doughnut|pretzel|churro|scone|takoyaki|popcorn\s*chicken)\b|面包|吐司/i;

/** Savoury items that must stay "food" even if the stall is a tea house or mis-tagged in DB. */
const SAVOURY_MEAL_GUARD_RE =
  /\b(rice|noodle|pasta|spaghetti|burger|big\s*mac|mcchicken|mcspicy|filet[- ]o[- ]fish|pizza|sandwich|wrap|soup|salad|chicken|beef|pork|fish|salmon|kani|sushi|sashimi|curry|laksa|bak\s*kut\s*teh|satay|drumlet|wing|nugget|fries|gyoza|siew\s*mai|har\s*gow|herbal\s*egg|tea\s*egg|yong\s*tau\s*foo|beancurd\s*skin|braised\s*beancurd|fried\s*beancurd|tofu|brinjal|fish\s*cake|carrot\s*cake|radish\s*cake|turnip\s*cake|rice\s*cake|prawn\s*pancake|oyster\s*pancake|scallion\s*pancake|kimchi\s*pancake|set|meal|combo|platter|bowl)\b/i;

const FOOD_GUARD_RE =
  /\b(rice|noodle|pasta|burger|pizza|sandwich|wrap|soup|salad|chicken|beef|pork|fish|curry|laksa|bak\s*kut\s*teh|satay|tofu|brinjal|beancurd\s*skin|braised\s*beancurd|fish\s*cake|carrot\s*cake|radish\s*cake|set|meal|combo|platter|bowl|toast|bun|cake|tart|pie|ice\s*cream|gelato)\b/i;

const BAK_KUT_TEH_RE = /\bbak\s*kut\s*teh\b/i;
const isDrinkName = (name: string) => DRINK_NAME_RE.test(name) && !BAK_KUT_TEH_RE.test(name);

const DRINK_NAME_RE =
  /\b(latte|espresso|americano|cappuccino|mocha|macchiato|affogato|frappuccino|cold\s*brew|kopi|teh|milo|horlicks|ovaltine|juice|smoothie|milkshake|shake|frappe|soda|coke|coca[- ]cola|sprite|pepsi|7[- ]?up|fanta|mineral\s*water|sparkling\s*water|bottled\s*water|bubble\s*tea|milk\s*tea|fruit\s*tea|green\s*tea|oolong|jasmine\s*tea|earl\s*grey\s*tea|hojicha|matcha|chai\s*(?:tea|latte)|hibiscus|chamomile|chrysanthemum|barley|bandung|yakult|beer|lager|stout|red\s*wine|white\s*wine|sparkling\s*wine|sake|soju|cocktail|mocktail|lemonade|iced\s*tea|oat\s*milk|fresh\s*milk|soya\s*milk|soy\s*milk|brown\s*sugar\s*pearl|white\s*pearl|boba|grass\s*jelly|cincau|chin\s*chow|yuzu|lychee|wolf\s*berry|honey\s*lemon|calamansi|ice\s*lemon|taro\s*milk|coconut\s*shake|avocado\s*shake|longan|luo\s*han\s*guo|sugar\s*cane|sugarcane|water\s*chestnut|bird\s*nest|aloe\s*vera)\b/i;

const DESSERT_NAME_RE =
  /\b(cake|tart|cheesecake|brownie|tiramisu|pudding|gelato|ice\s*cream|sorbet|mcflurry|sundae|froyo|yogurt|acai|chendol|cendol|bingsu|tang\s*yuan|tau\s*huay|soy[a]?\s*beancurd|almond\s*beancurd|mousse|macaron|panna\s*cotta|churros|kueh|ondeh|mochi|parfait|munchi|pancake|waffle|muffin|croissant|donut|doughnut|cookie|scone|chiffon|pastry|puff|granola|egg\s*tart|polo\s*bun|bolo\s*bun|kaya\s*ball|muah\s*chee|putu\s*piring|ice\s*kachang|ais\s*kacang|sago|pulut\s*hitam|bo\s*bo\s*cha\s*cha|cheng\s*tng|or\s*nee|yam\s*paste|profiterole|eclair|crepe|dorayaki|taiyaki|castella)\b/i;

const HAWKER_NAME_RE =
  /\b(hawker\s*centre|food\s*centre|market\s*&\s*food|coffeeshop|coffee\s*shop|kopitiam|koufu|food\s*republic|food\s*junction|food\s*opera|cantin[ae]|kimly|chang\s*cheng|kpt|badminton\s*hall|blk\s*\d+)\b/i;

const FOOD_FAMILY_PATTERNS: readonly [RegExp, string][] = [
  [/\bchicken\s*rice\b/i, "chicken rice"],
  [/\bnasi\s*lemak\b/i, "nasi lemak"],
  [/\bchar\s*kway\s*teow\b/i, "char kway teow"],
  [/\bbak\s*kut\s*teh\b/i, "bak kut teh"],
  [/\bhokkien\s*mee\b/i, "hokkien mee"],
  [/\bbak\s*chor\s*mee\b/i, "bak chor mee"],
  [/\bwanton\s*mee|wonton\s*mee|wanton\s*noodle/i, "wanton mee"],
  [/\bfishball\s*noodle|fish\s*ball\s*noodle/i, "fishball noodles"],
  [/\bfish\s*soup\b/i, "fish soup"],
  [/\byong\s*tau\s*foo\b/i, "yong tau foo"],
  [/\bban\s*mian\b/i, "ban mian"],
  [/\bprawn\s*mee|prawn\s*noodle/i, "prawn noodles"],
  [/\blor\s*mee\b/i, "lor mee"],
  [/\bkway\s*chap\b/i, "kway chap"],
  [/\bmee\s*(rebus|siam|pok|goreng|soto)\b/i, "noodles"],
  [/\blaksa\b/i, "laksa"],
  [/\bnasi\s*padang\b/i, "nasi padang"],
  [/\beconomy\s*rice|cai\s*png|mixed\s*veg/i, "economy rice"],
  [/\bcurry\s*rice\b/i, "curry rice"],
  [/\bcurry\b/i, "curry"],
  [/\bprata\b/i, "prata"],
  [/\bmurtabak\b/i, "murtabak"],
  [/\bbriyani|biryani\b/i, "briyani"],
  [/\bclaypot\s*rice\b/i, "claypot rice"],
  [/\bsushi|sashimi|kani|nigiri|maki\b/i, "sushi"],
  [/\bramen|udon|soba\b/i, "ramen"],
  [/\bdonburi|gyudon|oyakodon\b/i, "donburi"],
  [/\bdim\s*sum|dumpling|gyoza|xiao\s*long\s*bao|siew\s*mai|har\s*gow\b/i, "dim sum"],
  [/\bsatay\b/i, "satay"],
  [/\bbig\s*mac|mcchicken|mcspicy|burger\b/i, "burger"],
  [/\bdrumlet|fried\s*chicken|nugget\b/i, "fried chicken"],
  [/\bpizza\b/i, "pizza"],
  [/\bpasta|spaghetti|carbonara|aglio\b/i, "pasta"],
  [/\bsalad\b/i, "salad"],
  [/\bporridge|congee\b/i, "porridge"],
  [/\bnoodle|bee\s*hoon|hor\s*fun|kway\s*teow\b/i, "noodles"],
  [/\brice|bibimbap|risotto\b/i, "rice"],
  [/\bsoup\b/i, "soup"],
  [/\btoast|kaya\b/i, "toast"],
  [/\bbubble\s*tea|milk\s*tea|boba|hojicha|matcha|oolong|green\s*tea|teh\b/i, "bubble tea"],
  [/\bkopi|coffee|latte|espresso|americano|cappuccino\b/i, "coffee"],
  [/\bcake|tart|brownie|cheesecake|kueh|ondeh|munchi|pancake\b/i, "cake"],
  [/\bice\s*cream|gelato|sorbet|bingsu|cendol|chendol|sundae\b/i, "frozen dessert"],
];

const STOP_WORDS = new Set([
  "with",
  "and",
  "the",
  "set",
  "meal",
  "combo",
  "special",
  "signature",
  "house",
  "homemade",
  "traditional",
  "classic",
  "original",
  "spicy",
  "crispy",
  "grilled",
  "fried",
  "steamed",
  "roasted",
  "braised",
  "baked",
  "hot",
  "iced",
  "cold",
  "fresh",
  "mini",
  "large",
  "small",
  "regular",
]);

/**
 * GrabFood/foodpanda-style 4-layer course classifier:
 * 1) Explicit savoury override (prevents mis-tagged tea-house/cafe mains from becoming drinks)
 * 2) Venue-brand course detection (e.g. KOI/LiHO -> drink, Polar/Bengawan Solo -> dessert)
 * 3) Structured course + comma-split cuisine/foodType tags
 * 4) Dish-name keyword fallback
 */
export function classifyDishCourse(
  bite: Pick<Bite, "dishName"> &
    Partial<
      Pick<
        Bite,
        "venueName" | "course" | "foodTypeTag" | "foodCategory" | "cuisineTags" | "sectionTags"
      >
    >,
  dish?: Partial<Pick<DishDetail, "course" | "foodTypeTag" | "foodCategory" | "availabilityFlags">>,
  /** At breakfast a toast or a bun is the meal, so bread stays "food" then. */
  options?: { breadIsMeal?: boolean },
): DishCourseCategory {
  const name = bite.dishName;
  const venue = bite.venueName ?? "";

  if (
    SAVOURY_MEAL_GUARD_RE.test(name) &&
    (!DESSERT_NAME_RE.test(name) ||
      /\b(fish\s*cake|carrot\s*cake|radish\s*cake|turnip\s*cake|rice\s*cake|prawn\s*pancake|oyster\s*pancake)\b/i.test(
        name,
      )) &&
    !isDrinkName(name)
  ) {
    return "food";
  }

  if (
    DRINK_BRAND_RE.test(venue) &&
    !SAVOURY_MEAL_GUARD_RE.test(name) &&
    !DESSERT_NAME_RE.test(name)
  ) {
    return "drink";
  }

  if (
    DESSERT_BAKERY_BRAND_RE.test(venue) &&
    !SAVOURY_MEAL_GUARD_RE.test(name) &&
    !isDrinkName(name)
  ) {
    return "dessert";
  }

  const course = (dish?.course ?? bite.course)?.trim().toLowerCase();
  if (course === "drink") return "drink";
  if (course === "dessert & bakery") return "dessert";
  if (course === "main" || course === "side") return "food";

  // The labelled food group: cakes, breads and snacks rank as treats, drinks as drinks.
  const category = bite.foodCategory?.trim().toLowerCase();
  if (category === "drinks") return FOOD_GUARD_RE.test(name) ? "food" : "drink";
  if (category && TREAT_FOOD_CATEGORIES.has(category)) return "dessert";

  if (DESSERT_NAME_RE.test(name) && !/\b(set|meal|combo)\b/i.test(name)) {
    return "dessert";
  }
  // Bread, buns and toast are a light bite rather than lunch or dinner, unless part of a set.
  if (
    !options?.breadIsMeal &&
    BREAD_NAME_RE.test(name) &&
    !/\b(set|meal|combo|burger|sandwich)\b/i.test(name)
  ) {
    return "dessert";
  }
  if (isDrinkName(name) && !FOOD_GUARD_RE.test(name)) {
    return "drink";
  }

  const foodType = (dish?.foodTypeTag ?? bite.foodTypeTag)?.trim().toLowerCase();
  if (foodType && DRINK_FOOD_TYPES.has(foodType)) {
    return FOOD_GUARD_RE.test(name) ? "food" : "drink";
  }
  if (foodType && DESSERT_FOOD_TYPES.has(foodType)) {
    return "dessert";
  }

  for (const tag of [...(bite.sectionTags ?? []), ...(bite.cuisineTags ?? [])]) {
    const normalized = tag.trim().toLowerCase();
    if (!normalized) continue;
    if (DRINK_FOOD_TYPES.has(normalized)) {
      return FOOD_GUARD_RE.test(name) ? "food" : "drink";
    }
    if (DESSERT_FOOD_TYPES.has(normalized)) {
      return FOOD_GUARD_RE.test(name) && !DESSERT_NAME_RE.test(name) ? "food" : "dessert";
    }
  }

  return "food";
}

export function coursePriorityRank(category: DishCourseCategory): 0 | 1 | 2 {
  if (category === "food") return 0;
  if (category === "dessert") return 1;
  return 2;
}

/**
 * 5-bucket classifier separating hearty main meals from breakfast staples, snacks/breads,
 * desserts, and drinks so Lunch/Dinner surfaces real meals over pancakes/pastries/desserts.
 */
export function classifyMealCourse(
  bite: Pick<Bite, "dishName"> &
    Partial<
      Pick<
        Bite,
        "venueName" | "course" | "foodTypeTag" | "foodCategory" | "cuisineTags" | "sectionTags"
      >
    >,
  dish?: Partial<Pick<DishDetail, "course" | "foodTypeTag" | "foodCategory" | "availabilityFlags">>,
): MealCourseBucket {
  const name = bite.dishName ?? "";
  const venue = bite.venueName ?? "";

  // Explicit savoury mains stay main_meal (unless clearly breakfast-specific staple).
  if (
    SAVOURY_MEAL_GUARD_RE.test(name) &&
    (!DESSERT_NAME_RE.test(name) ||
      /\b(fish\s*cake|carrot\s*cake|radish\s*cake|turnip\s*cake|prawn\s*pancake|oyster\s*pancake|scallion\s*pancake|kimchi\s*pancake)\b/i.test(
        name,
      )) &&
    !isDrinkName(name)
  ) {
    if (
      BREAKFAST_STAPLE_RE.test(name) &&
      !/\b(rice|noodle|laksa|curry|set|meal|combo)\b/i.test(name)
    ) {
      return "breakfast_staple";
    }
    return "main_meal";
  }

  if (BREAKFAST_STAPLE_RE.test(name) && !isDrinkName(name)) {
    return "breakfast_staple";
  }

  if (
    DRINK_BRAND_RE.test(venue) &&
    !SAVOURY_MEAL_GUARD_RE.test(name) &&
    !DESSERT_NAME_RE.test(name) &&
    !SNACK_BREAD_ITEM_RE.test(name)
  ) {
    return "drink";
  }

  if (SNACK_BREAD_BRAND_RE.test(venue) && !SAVOURY_MEAL_GUARD_RE.test(name) && !isDrinkName(name)) {
    return "snack_bread";
  }

  if (
    DESSERT_BAKERY_BRAND_RE.test(venue) &&
    !SAVOURY_MEAL_GUARD_RE.test(name) &&
    !isDrinkName(name)
  ) {
    return "dessert";
  }

  const course = (dish?.course ?? bite.course)?.trim().toLowerCase();
  if (course === "drink") return "drink";
  if (course === "dessert & bakery") {
    return SNACK_BREAD_ITEM_RE.test(name) || BREAD_NAME_RE.test(name) ? "snack_bread" : "dessert";
  }

  const category = bite.foodCategory?.trim().toLowerCase();
  if (category === "drinks") return FOOD_GUARD_RE.test(name) ? "main_meal" : "drink";
  if (category === "snacks & sides") return "snack_bread";
  if (category === "bakery & desserts") {
    return SNACK_BREAD_ITEM_RE.test(name) || BREAD_NAME_RE.test(name) ? "snack_bread" : "dessert";
  }

  if (SNACK_BREAD_ITEM_RE.test(name) && !/\b(set|meal|combo|burger|sandwich)\b/i.test(name)) {
    return "snack_bread";
  }
  if (DESSERT_NAME_RE.test(name) && !/\b(set|meal|combo)\b/i.test(name)) {
    return "dessert";
  }
  if (BREAD_NAME_RE.test(name) && !/\b(set|meal|combo|burger|sandwich)\b/i.test(name)) {
    return "snack_bread";
  }
  if (isDrinkName(name) && !FOOD_GUARD_RE.test(name)) {
    return "drink";
  }

  const foodType = (dish?.foodTypeTag ?? bite.foodTypeTag)?.trim().toLowerCase();
  if (foodType && DRINK_FOOD_TYPES.has(foodType)) {
    return FOOD_GUARD_RE.test(name) ? "main_meal" : "drink";
  }
  if (foodType && DESSERT_FOOD_TYPES.has(foodType)) {
    return foodType.includes("snack") || foodType.includes("bread") || foodType.includes("kueh")
      ? "snack_bread"
      : "dessert";
  }

  const base = classifyDishCourse(bite, dish, { breadIsMeal: false });
  if (base === "drink") return "drink";
  if (base === "dessert") return "dessert";
  return "main_meal";
}

export function mealCourseScoreAdjustment(bucket: MealCourseBucket, slot: MealSlot): number {
  switch (slot) {
    case "breakfast":
      if (bucket === "breakfast_staple") return 18;
      if (bucket === "main_meal") return 6;
      if (bucket === "snack_bread") return -12;
      if (bucket === "drink") return -10;
      return -38; // dessert
    case "supper":
      if (bucket === "main_meal") return 14;
      if (bucket === "breakfast_staple") return 6;
      if (bucket === "snack_bread") return -25;
      if (bucket === "dessert") return -35;
      return -45; // drink
    case "lunch":
    case "dinner":
    default:
      if (bucket === "main_meal") return 16;
      if (bucket === "breakfast_staple") return -18;
      if (bucket === "snack_bread") return -38;
      if (bucket === "dessert") return -45;
      return -50; // drink
  }
}

/**
 * Strictly prioritizes `main_meal` items for Lunch & Dinner (backfilling only when fewer than
 * `minCount` real main meals exist in the pool).
 */
export function preferMainMealsForSlot<
  T extends Pick<Bite, "dishName"> &
    Partial<
      Pick<
        Bite,
        | "dishId"
        | "venueName"
        | "course"
        | "foodTypeTag"
        | "foodCategory"
        | "cuisineTags"
        | "sectionTags"
      >
    >,
>(
  items: readonly T[],
  dishById: ReadonlyMap<string, DishDetail> | undefined,
  slot: MealSlot,
  minCount = 3,
): T[] {
  const getDish = (item: T) => (item.dishId ? dishById?.get(item.dishId) : undefined);

  if (slot === "lunch" || slot === "dinner") {
    const mains = items.filter((item) => classifyMealCourse(item, getDish(item)) === "main_meal");
    if (mains.length >= minCount) return mains;
    const backfill = items.filter((item) => {
      const b = classifyMealCourse(item, getDish(item));
      return b === "breakfast_staple" || b === "snack_bread";
    });
    return [...mains, ...backfill].slice(0, Math.max(mains.length, minCount));
  }

  if (slot === "supper") {
    const supperMeals = items.filter((item) => {
      const b = classifyMealCourse(item, getDish(item));
      return b === "main_meal" || b === "breakfast_staple";
    });
    return supperMeals.length >= minCount ? supperMeals : [...items];
  }

  // Breakfast: breakfast staples + main meals (porridge, nasi lemak, bee hoon) ahead of treats.
  const breakfastFoods = items.filter((item) => {
    const b = classifyMealCourse(item, getDish(item));
    return b === "breakfast_staple" || b === "main_meal";
  });
  return breakfastFoods.length >= minCount ? breakfastFoods : [...items];
}

/**
 * Classifies whether a dish comes from a hawker/coffeeshop/food-court stall or a restaurant/chain.
 */
export function classifyVenueTier(
  bite: Partial<Pick<Bite, "buildingType" | "buildingName" | "venueName">>,
  venue?: { buildingType?: string },
): VenueTier {
  const bType = (venue?.buildingType ?? bite.buildingType)?.trim().toLowerCase();
  if (bType === "hawker_centre" || bType === "coffeeshop" || bType === "food_court") {
    return "hawker";
  }
  if (HAWKER_NAME_RE.test(bite.buildingName ?? "") || HAWKER_NAME_RE.test(bite.venueName ?? "")) {
    return "hawker";
  }
  return "restaurant";
}

/**
 * Extracts a normalized food-family key, matching canonical dish-name patterns first
 * so mis-tagged DB cuisine tags (e.g. Big Mac -> Bread, Kani -> Zi Char) still group accurately.
 */
export function getFoodFamilyKey(
  bite: Pick<Bite, "dishName" | "foodTypeTag" | "cuisineTags" | "sectionTags">,
  dish?: Pick<DishDetail, "foodTypeTag">,
): string {
  const name = bite.dishName.trim().toLowerCase();
  for (const [pattern, family] of FOOD_FAMILY_PATTERNS) {
    if (pattern.test(name)) return family;
  }

  const foodType = (dish?.foodTypeTag ?? bite.foodTypeTag)?.trim().toLowerCase();
  if (foodType) return foodType;

  const tag = bite.cuisineTags?.[0]?.trim().toLowerCase();
  if (tag) return tag;

  const words = name
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
  if (words.length >= 2) return `${words[0]} ${words[1]}`;
  return words[0] ?? "other";
}
