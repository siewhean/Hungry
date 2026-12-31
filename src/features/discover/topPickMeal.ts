import { classifyMealCourse } from "@/features/discover/dishCourse";
import {
  getCurrentMealSlot,
  mealSlotForSingaporeHour,
  type MealSlot,
  type UsualMealTimes,
} from "@/features/discover/mealTime";
import type { Bite } from "@/lib/services/types";
import type { DishDetail } from "@/types/domain";
import { getSingaporeHour } from "@/utils/operatingHours";

/** Calibrated against data/eval/sg_meal_classification_golden.json via phase_a2_threshold_calibration.mjs. */
export const AUTO_HIGH_CONF_THRESHOLD = 0.8;

/** Supper is a fixed overnight window. Daytime meals retain the user's usual-time adjustment. */
export function topPickMealSlot(now: Date, usualMealTimes: UsualMealTimes): MealSlot {
  const hour = getSingaporeHour(now);
  const clock = mealSlotForSingaporeHour(hour);
  if (clock === "supper" || hour === 5) return clock;
  const preferred = getCurrentMealSlot({ now, usualMealTimes });
  if (preferred === "supper") return clock;
  // A saved dinner at 05:15 must not override the switch to breakfast.
  if (clock === "breakfast" && preferred === "dinner") return clock;
  if (clock === "dinner" && preferred === "breakfast") return clock;
  return preferred;
}

type MealBite = Pick<
  Bite,
  "dishName" | "venueName" | "course" | "foodCategory" | "foodTypeTag" | "sectionTags"
>;

// Explicit exclusions win over food keywords in the name, including a main sold as a party pack.
const NON_MEAL_TAG =
  /\b(?:sides?|snacks?|desserts?|drinks?|beverages?|bakery|extras?|add[ -]?ons?|appeti[sz]ers?|toppings?)\b/i;
const SHARING =
  /\b(?:bundles?|family|sharing|party|platters?|catering|trays?|buffet|celebration|birthday|feast\s+for|for\s+(?:two|three|four|five|six|[2-9]|\d{2,})|(?:[2-9]|\d{2,})\s*(?:pax|servings?))\b|\b(?:large|xl|x-?large|extra\s+large|jumbo|1[2-9]\s*(?:"|''|inch(?:es)?))\b.*\bpizza\b|\bpizza\b.*\b(?:large|xl|x-?large|extra\s+large|jumbo|1[2-9]\s*(?:"|''|inch(?:es)?))\b|套餐分享|多人|派对/i;
const BARE_PLAIN_RICE =
  /^(?:(?:plain|white|steamed|fragrant|jasmine|brown|basmati|garlic|japanese|pearl|extra|add(?:itional)?)\s+){0,2}rice(?:\s*\([^)]*\))?$/i;
const STANDALONE_SIDE_BASKET =
  /^(?:(?:pork|chicken|shrimp|prawn|korean|kimchi|truffle|steamed|fried|crispy|bbq|salted\s+egg)\s+){0,3}(?:siew\s*mai|shao\s*mai|har\s*gow|xiao\s*long\s*bao|xlb|char\s*siew\s*(?:pau|bao)|liu\s*sha\s*bao|gyoza|spring\s*rolls?|popiah|otah|otak)(?:\s*\(\s*\d+\s*pcs?\s*\))?$/i;
const NON_MEAL =
  /\b(?:add[ -]?ons?|additional\s+rice|extra\s+rice|side dish|desserts?|bub(?:u|o)r? cha cha|pulut hitam|black glutinous rice|sweet potato soup|sambal only|gravy only|extra|toppings?|crackers?|cookies?|biscuits?|puffs?|ice cream|cakes?|pudding|mochi|waffles?|brownies?|chocolate|gelato|sundae|latte|milk tea|bubble tea|mocha|smoothie|milkshake|soy milk|soya milk|milo(?:\s+dinosaur)?|tea pouch|milk pouch|pouch|frozen|uncooked|instant|tea\s+tin|gift\s+tin|tea\s+leaves|coffee\s+beans|vouchers?|merchandise)\b|蛋糕|冰淇淋|奶茶|甜品|加料/i;
const WITH_ACCOMPANIMENT = /\b(?:with|in)\b|\bw\/(?=\s|$)|\bw\s+(?=[a-z])/i;
const ZICHAR_SHARING_SIZE =
  /\b(?:small|medium|large)\s*[(\[]?\s*[小中大]\s*[)\]]?|(?:^|\s)[小中大]\s*$/i;
const INDIVIDUAL_STAPLE_CUE =
  /\b(?:set|bowl|rice|noodles?|mee|porridge|congee|soup|bento|pasta|burger|sandwich)\b|饭|面|粥|粉/i;
// Standalone paste/kit/jar products (e.g. "Chicken Rice Paste", "Frozen Laksa Kit"),
// while permitting real meals that include a condiment ("Chicken Rice with Chilli Paste").
const PACKAGED_PRODUCT =
  /\b(?:tea\s+tin|coffee\s+tin|gift\s+tin|tin\b|tea\s+leaves|coffee\s+beans|pouch|voucher|merchandise|frozen\s+\w+\s+kit|diy\s+kit|cooking\s+kit|meal\s+kit|\bkit\b|instant\s+\w+\s+paste|\bjar\b|bottled\s+sauce)\b/i;
const STANDALONE_PASTE = /\bpaste\b/i;
const WITH_CONDIMENT_PHRASE = /\bwith\s+(?:[\w'/-]+\s+){0,2}paste\b/i;
const SWEET_BAKERY_ROLL =
  /\b(?:chocolate|kaya|pandan|strawberry|vanilla|cream|butter|cheese|yam|matcha|oreo)\b.*\b(?:rice roll|roll|bun|puff|tart|cake|pastry)\b/i;
const BAKERY_DRINK_BRAND =
  /\b(?:polar puffs|mr\.? bean|breadtalk|four leaves|swee heng|barcook|bengawan solo|bakery|koi|liho|gong cha|chicha|boost juice|starbucks)\b/i;
const BAKERY_SAVORY_MEAL =
  /\b(?:laksa|chicken pie|mac (?:&|and|n) cheese|baked rice|porridge|congee|mee siam|nasi lemak)\b/i;

// Obvious non-meal veto applied even to `auto_high_conf` items (never overrides `manual`).
const THALI_MEAL = /\bsteam(?:ed)?\s+rice,\s*\d*\s*veg\b|\brasam\b.*\bappalam\b/i;

const OBVIOUS_AUTO_NON_MEAL =
  /\b(?:additional\s+rice|extra\s+rice|add[ -]?on\s+rice|milo\s+dinosaur|iced\s+(?:milo|kopi|teh|latte|matcha)|family\s+feast|feast\s+for)\b/i;
const NAMED_MEAL: Record<MealSlot, RegExp> = {
  breakfast: /\bbreakfast\b|早餐/i,
  lunch: /\blunch\b|午餐/i,
  dinner: /\bdinner\b|晚餐/i,
  supper: /\b(?:supper|late night)\b|宵夜/i,
};
const MORNING =
  /\b(?:(?:kaya|butter|french|egg|avocado) toast|toast set|breakfast set|breakfast tea with toast|big\s+breakfast|breakfast\s+platter|eggs?\s+benedict|omelettes?|omelets?|club\s+sandwich|half boiled eggs?|soft boiled eggs?|chee cheong fun|chwee kueh|idli|thosai|dosa|putu mayam|mee siam|bee hoon|nasi lemak)\b|咖椰吐司|水粿|肠粉|椰浆饭/i;
const LIGHT_MEAL = /\b(?:prata|roti canai|porridge|congee|bubur|dim sum)\b|粥|印度煎饼|点心/i;
const NOODLES =
  /\b(?:noodles?|mee (?:pok|goreng|siam|soto|rebus|kia|sua|tai\s*mak)|bee\s*tai\s*bak|kolo\s*mee|(?:hokkien|prawn|wanton|wonton|lor|bak chor) mee|ban mian|ban mee|bee hoon|hor fun|kway (?:teow|chap)|la\s*mian|lamian|somen|vermicelli|tang\s*hoon|laksa|ramen|udon|yakiudon|yakisoba|soba|pho|pad thai|maggi goreng)\b|面条|拉面|鱼圆面|肉脞面|云吞面|板面|虾面|米粉|河粉|粿条|叻沙/i;
const RICE =
  /\b(?:(?:chicken|duck|pork|beef|fish|fried|claypot|curry|economic|mixed veg|sambar) rice|with\s+(?:steamed\s+|white\s+|fragrant\s+|garlic\s+|sticky\s+)?ric(?:e|\b)|steam(?:ed)?\s+rice,\s*\d*\s*veg\b|rice bowl|nasi (?:lemak|goreng|padang|briyani|biryani|biriyani|ayam|kandar)|(?:nasi\s+)?ikan\s+penyet|ayam (?:penyet|kukus|bakar|goreng|madu|masak|percik)|roti\s+john|biryani|briyani|biriyani|chahan|paella|risotto|teriyaki|unagi\s+don|katsu\s+don|karubi\s+don|hamburg\s+don|(?:gyu|buta|oyako)\s+don|tendon|chirashi|donburi|gyudon|oyakodon|katsudon|bibimbap|cai png)\b|\brasam\b.*\bappalam\b|鸡饭|鸭饭|炒饭|叉烧饭|烧肉饭|煲仔饭|杂菜饭|扒饭|盖饭|丼/i;
const HAWKER =
  /\b(?:bak kut teh|(?:fish|seafood|beef|mutton) soup|yong tau foo|murtabak|mala (?:hotpot|xiang guo|tang)|fish head curry)\b|肉骨茶|鱼汤|酿豆腐|麻辣香锅/i;
const OTHER_MAINS =
  /\b(?:burgers?|big mac|mcspicy|mcchicken|filet o fish|whopper|zinger|pasta|spaghetti|carbonara|lasagna|aglio\s+olio|bolognese|penne|fettuccine|rigatoni|ravioli|gnocchi|mac (?:&|and|n) cheese|chicken pie|meat pie|baked rice|pizza|steak|ribeye|sirloin|striploin|tenderloin|(?:fish|chicken|pork|beef|lamb)\s+(?:cutlet|chop|fillet|steak)|chicken\s+leg|sweet\s*(?:&|and)\s*sour\s+(?:pork|chicken|fish)|half\s+spring\s+chicken|chowder|daily\s+bowl|sushi\s+set|maki|kebab|quesadilla|tacos?|thali|set\s+meal|value\s+meal|(?:soup|burger|chicken|beef|fish|pork|egg|star)\s+(?:set|combo)|fillet\s+set|chicken chop|fish (?:and|&) chips|bento|burrito|poke bowl|grain bowl|(?:chicken|caesar|cobb|nicoise|salmon|tuna)\s+salad|hotpot)\b|汉堡|意大利面|牛排|咕噜肉|寿司盛り合せ/i;

const DESC_SHARING =
  /\b(?:for\s+(?:two|three|four|five|six|[2-9]|1[0-9])\s*(?:pax|persons?|people|portions?|servings?)|serves?\s+(?:[2-9]|1[0-9])\b|good\s+for\s+(?:[2-9]|1[0-9])\s*(?:pax|persons?|people|portions?|servings?|to\s+\d+|-\s*\d+)|sharing\s+(?:platter|portion|meal|set))\b/i;

function hasSharingDescription(description?: string): boolean {
  if (!description) return false;
  const plain = description
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return DESC_SHARING.test(plain);
}

function isObviousNonMealName(normalizedName: string): boolean {
  if (
    SHARING.test(normalizedName) ||
    PACKAGED_PRODUCT.test(normalizedName) ||
    BARE_PLAIN_RICE.test(normalizedName) ||
    STANDALONE_SIDE_BASKET.test(normalizedName)
  ) {
    return true;
  }
  if (ZICHAR_SHARING_SIZE.test(normalizedName) && !INDIVIDUAL_STAPLE_CUE.test(normalizedName)) {
    return true;
  }
  if (OBVIOUS_AUTO_NON_MEAL.test(normalizedName)) return true;
  if (STANDALONE_PASTE.test(normalizedName) && !WITH_CONDIMENT_PHRASE.test(normalizedName)) {
    return true;
  }
  return false;
}

function isStandaloneSauce(normalizedName: string): boolean {
  if (!/\bsauces?\b/i.test(normalizedName)) return false;
  return !WITH_ACCOMPANIMENT.test(normalizedName);
}

function failsStructuredHierarchy(dish: DishDetail | undefined): boolean {
  if (!dish) return false;
  if (dish.classificationReviewStatus === "rejected") return true;
  if (dish.productType && dish.productType !== "prepared_food" && dish.productType !== "unknown") {
    return true;
  }
  if (dish.courseType && dish.courseType !== "main") return true;
  if (dish.servingType && dish.servingType !== "individual") return true;
  if (dish.preparationState && dish.preparationState !== "ready_to_eat") return true;
  return false;
}

export function isTopPickMeal(
  bite: MealBite,
  dish: DishDetail | undefined,
  slot: MealSlot,
  options?: { autoConfidenceThreshold?: number },
): boolean {
  // Always honour structured negative hierarchy gates when populated.
  if (failsStructuredHierarchy(dish)) return false;

  const name = bite.dishName
    .normalize("NFKC")
    .replace(/[-_\s]+/g, " ")
    .trim();
  const venue = bite.venueName
    .normalize("NFKC")
    .replace(/[-_\s]+/g, " ")
    .trim();

  // Precedence: manual -> merchant -> catalog_verified -> auto_high_conf (strict valid confidence) -> regex fallback.
  const threshold = options?.autoConfidenceThreshold ?? AUTO_HIGH_CONF_THRESHOLD;
  const source = dish?.mealClassificationSource;
  const conf = dish?.mealClassificationConfidence;
  const validAutoConf =
    typeof conf === "number" && Number.isFinite(conf) && conf >= threshold && conf <= 1;

  if (
    (source === "manual" || source === "merchant" || source === "catalog_verified") &&
    dish?.isStandaloneMeal !== undefined
  ) {
    if (!dish.isStandaloneMeal || dish.isSharingBundle) return false;
    return Boolean(dish.mealSlots?.includes(slot));
  }

  if (source === "auto_high_conf" && validAutoConf && dish?.isStandaloneMeal !== undefined) {
    if (!dish.isStandaloneMeal || dish.isSharingBundle) return false;
    // Guard automated predictions against obvious packaged/grocery/beverage/add-on titles
    // (e.g., "English Breakfast Tea Tin" at 0.93 confidence), sharing descriptions, and bakery snacks.
    if (name && isObviousNonMealName(name)) return false;
    if (hasSharingDescription(dish?.description)) return false;
    if (BAKERY_DRINK_BRAND.test(venue) && !BAKERY_SAVORY_MEAL.test(name) && !MORNING.test(name)) {
      return false;
    }
    return Boolean(dish.mealSlots?.includes(slot));
  }

  if (
    !name ||
    isObviousNonMealName(name) ||
    hasSharingDescription(dish?.description) ||
    isStandaloneSauce(name) ||
    NON_MEAL.test(name) ||
    SWEET_BAKERY_ROLL.test(name)
  ) {
    return false;
  }
  if (BAKERY_DRINK_BRAND.test(venue) && !BAKERY_SAVORY_MEAL.test(name) && !MORNING.test(name)) {
    return false;
  }
  // Allow "Breakfast Tea with Toast Set" even though it mentions "breakfast" alongside "tea"
  const namedSlot = Object.values(NAMED_MEAL).some((pattern) => pattern.test(name));
  if (namedSlot && !NAMED_MEAL[slot].test(name)) return false;

  const tags = [
    bite.course,
    dish?.course,
    bite.foodCategory,
    dish?.foodCategory,
    bite.foodTypeTag,
    dish?.foodTypeTag,
    ...(bite.sectionTags ?? []),
  ];
  if (tags.some((tag) => tag && NON_MEAL_TAG.test(tag))) return false;
  const course = classifyMealCourse(bite, dish);
  if (course !== "main_meal" && course !== "breakfast_staple" && !THALI_MEAL.test(name)) {
    return false;
  }

  if (LIGHT_MEAL.test(name)) return true;
  if (slot === "breakfast") return MORNING.test(name);
  if (NOODLES.test(name) || HAWKER.test(name)) return true;
  if (slot === "supper") return /\b(?:fried rice|nasi goreng|burgers?)\b|炒饭|汉堡/i.test(name);
  return RICE.test(name) || OTHER_MAINS.test(name);
}
