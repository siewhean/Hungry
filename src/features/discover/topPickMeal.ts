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
  /\b(?:bundles?|family|sharing|party|platters?|catering|trays?|buffet|celebration|birthday|for\s+(?:two|three|four|[2-9]|\d{2,})|(?:[2-9]|\d{2,})\s*(?:pax|servings?))\b|套餐分享|多人|派对/i;
const NON_MEAL =
  /\b(?:add[ -]?ons?|side dish|sauces?|desserts?|bub(?:u|o)r? cha cha|pulut hitam|black glutinous rice|sweet potato soup|sambal only|gravy only|extra|toppings?|crackers?|cookies?|biscuits?|puffs?|ice cream|cakes?|pudding|mochi|waffles?|brownies?|chocolate|gelato|sundae|latte|milk tea|bubble tea|mocha|smoothie|milkshake|soy milk|soya milk|tea pouch|milk pouch|pouch|frozen|uncooked|instant|paste)\b|蛋糕|冰淇淋|奶茶|甜品|加料/i;
const SWEET_BAKERY_ROLL =
  /\b(?:chocolate|kaya|pandan|strawberry|vanilla|cream|butter|cheese|yam|matcha|oreo)\b.*\b(?:rice roll|roll|bun|puff|tart|cake|pastry)\b/i;
const BAKERY_DRINK_BRAND =
  /\b(?:polar puffs|mr\.? bean|breadtalk|four leaves|swee heng|barcook|bengawan solo|koi|liho|gong cha|chicha|boost juice|starbucks)\b/i;
const BAKERY_SAVORY_MEAL =
  /\b(?:laksa|chicken pie|mac (?:&|and|n) cheese|baked rice|porridge|congee|mee siam|nasi lemak)\b/i;

// Require the item itself to name a meal. Stall and cuisine tags alone are not
// evidence, and the shared course classifier defaults unknown food to main_meal.
const NAMED_MEAL: Record<MealSlot, RegExp> = {
  breakfast: /\bbreakfast\b|早餐/i,
  lunch: /\blunch\b|午餐/i,
  dinner: /\bdinner\b|晚餐/i,
  supper: /\b(?:supper|late night)\b|宵夜/i,
};
const MORNING =
  /\b(?:(?:kaya|butter|french|egg|avocado) toast|toast set|breakfast set|half boiled eggs?|soft boiled eggs?|chee cheong fun|chwee kueh|idli|thosai|dosa|putu mayam|mee siam|bee hoon|nasi lemak)\b|咖椰吐司|水粿|肠粉|椰浆饭/i;
const LIGHT_MEAL = /\b(?:prata|roti canai|porridge|congee|bubur|dim sum)\b|粥|印度煎饼|点心/i;
const NOODLES =
  /\b(?:noodles?|mee (?:pok|goreng|siam|soto|rebus|kia|sua)|(?:hokkien|prawn|wanton|wonton|lor|bak chor) mee|ban mian|ban mee|bee hoon|hor fun|kway (?:teow|chap)|laksa|ramen|udon|soba|pho|pad thai|maggi goreng)\b|面条|拉面|鱼圆面|肉脞面|云吞面|板面|虾面|米粉|河粉|粿条|叻沙/i;
const RICE =
  /\b(?:(?:chicken|duck|pork|beef|fish|fried|claypot|curry|economic|mixed veg) rice|rice bowl|nasi (?:lemak|goreng|padang|briyani|biryani|ayam|kandar)|ayam penyet|biryani|briyani|donburi|gyudon|oyakodon|katsudon|bibimbap|cai png)\b|鸡饭|鸭饭|炒饭|叉烧饭|烧肉饭|煲仔饭|杂菜饭/i;
const HAWKER =
  /\b(?:bak kut teh|(?:fish|seafood|beef|mutton) soup|yong tau foo|murtabak|mala (?:hotpot|xiang guo|tang)|fish head curry)\b|肉骨茶|鱼汤|酿豆腐|麻辣香锅/i;
const OTHER_MAINS =
  /\b(?:burgers?|big mac|mcspicy|mcchicken|filet o fish|pasta|spaghetti|carbonara|lasagna|mac (?:&|and|n) cheese|chicken pie|meat pie|baked rice|pizza|steak|chicken chop|fish (?:and|&) chips|bento|burrito|poke bowl|grain bowl|chicken salad|hotpot)\b|汉堡|意大利面|牛排/i;

export function isTopPickMeal(
  bite: MealBite,
  dish: DishDetail | undefined,
  slot: MealSlot,
): boolean {
  // 4-level precedence: manual -> catalog_verified -> auto_high_conf (>= 0.80) -> client regex fallback.
  // Never let client regex reject a dish verified by manual or structured DB evidence.
  const source = dish?.mealClassificationSource;
  const conf = dish?.mealClassificationConfidence;
  const authoritative =
    source === "manual" ||
    source === "catalog_verified" ||
    (source === "auto_high_conf" && (conf == null || conf >= 0.8));
  if (authoritative && dish?.isStandaloneMeal !== undefined) {
    if (!dish.isStandaloneMeal || dish.isSharingBundle) return false;
    return Boolean(dish.mealSlots?.includes(slot));
  }

  const name = bite.dishName
    .normalize("NFKC")
    .replace(/[-_\s]+/g, " ")
    .trim();
  const venue = bite.venueName
    .normalize("NFKC")
    .replace(/[-_\s]+/g, " ")
    .trim();
  if (!name || SHARING.test(name) || NON_MEAL.test(name) || SWEET_BAKERY_ROLL.test(name)) {
    return false;
  }
  if (BAKERY_DRINK_BRAND.test(venue) && !BAKERY_SAVORY_MEAL.test(name) && !MORNING.test(name)) {
    return false;
  }
  // Respect a stall's meal-specific offer even when the food itself fits several slots.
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
  if (course !== "main_meal" && course !== "breakfast_staple") return false;

  if (LIGHT_MEAL.test(name)) return true;
  if (slot === "breakfast") return MORNING.test(name);
  if (NOODLES.test(name) || HAWKER.test(name)) return true;
  if (slot === "supper") return /\b(?:fried rice|nasi goreng|burgers?)\b|炒饭|汉堡/i.test(name);
  return RICE.test(name) || OTHER_MAINS.test(name);
}
