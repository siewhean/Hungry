import { getFoodFamilyKey, classifyDishCourse } from "@/features/discover/dishCourse";
import type {
  CookingMethod,
  DishSummary,
  PortionType,
  TasteKey,
  TasteVector,
} from "@/types/domain";

// ─── Types ────────────────────────────────────────────────────────────────────

export type PreferenceAction = "love" | "like" | "save" | "dislike" | "snooze";

export type DislikeReason =
  | "too_expensive"
  | "too_far"
  | "not_hungry_for_this"
  | "already_eaten_recently"
  | "ingredient"
  | "cuisine"
  | "dish_style"
  | "dietary"
  | "too_spicy"
  | "too_sweet"
  | "too_rich"
  | "too_salty"
  | "too_sour"
  | "general";

export type AxisPenaltyKey = "too_spicy" | "too_sweet" | "too_rich" | "too_salty" | "too_sour";

export interface AvoidedTokenRecord {
  strength: number;
  label: string;
  at: number;
}

export interface PenalizedFamilyRecord {
  strength: number;
  label: string;
  at: number;
}

export interface DislikedDishRecord {
  reason: DislikeReason;
  at: number;
  dishName?: string;
  canonicalName?: string;
  foodFamily?: string;
}

export interface SlotCooldownRecord {
  slot: string;
  until: number;
  dishName?: string;
}

export interface PenaltyLedger {
  dislikedDishIds: Record<string, DislikedDishRecord>;
  avoidedTokens: Record<string, AvoidedTokenRecord>;
  penalizedFamilies: Record<string, PenalizedFamilyRecord>;
  axisPenalties: Partial<Record<AxisPenaltyKey, number>>;
  snoozedDishIds: Record<string, number>;
  slotCooldowns?: Record<string, SlotCooldownRecord>;
  eatenCooldowns?: Record<string, number>;
}

export interface PreferenceFeedbackEvent {
  dishId: string;
  dishName: string;
  action: PreferenceAction;
  reason?: DislikeReason;
  avoidTokens?: string[];
  slot?: string;
  at: number;
}

export interface PreferenceStateV3 {
  weights: Record<string, number>;
  precisions: Record<string, number>;
  penalties: PenaltyLedger;
  likedDishIds: string[];
  lovedDishIds: string[];
  history: PreferenceFeedbackEvent[];
  updateCount: number;
  slotBudgetCeilings?: Record<string, number>;
  preferredMaxDistanceMeters?: number;
  dietaryAvoidNotes?: string[];
  previousSnapshot?: Omit<PreferenceStateV3, "previousSnapshot">;
}

export interface PreferenceDishInput extends Pick<
  DishSummary,
  | "id"
  | "name"
  | "price"
  | "priceRange"
  | "distanceMeters"
  | "rating"
  | "reviewCount"
  | "tasteTags"
  | "tasteVector"
> {
  description?: string;
  venueId?: string;
  venueName?: string;
  buildingName?: string;
  tasteConfidence?: number;
  foodTypeTag?: string;
  cuisineTags?: string[];
  course?: string;
  cookingMethod?: CookingMethod;
  portionType?: PortionType;
}

export type MatchVerdict =
  | "Great match"
  | "Good match"
  | "Worth trying"
  | "Not your style"
  | "Avoided";

export interface DishScoreV3 {
  dishId: string;
  finalScore: number;
  matchPercent: number;
  rawProbability: number;
  verdict: MatchVerdict;
  positiveReasons: string[];
  penaltyReasons: string[];
  objectiveFlavourTags: string[];
  extractedTokens: string[];
  foodFamily: string;
}

export interface ScoreDishOptionsV3 {
  now?: number;
  enableDistanceTieBreak?: boolean;
  coursePolicy?: "foodFirst" | "neutral";
}

export interface RankDishesOptionsV3 extends ScoreDishOptionsV3 {
  limit?: number;
  maxPerVenue?: number;
  maxPerBrand?: number;
  maxPerCanonicalDish?: number;
  maxPerFamily?: number;
  maxPerBuilding?: number;
  /** Caps high-spice (spicy >= 7) dishes to keep multi-axis taste variety (e.g. 0.5 = max 50%). */
  maxHighSpicyRatio?: number;
}

export interface NaturalPreferenceSeed {
  likes?: string[];
  dislikes?: string[];
  avoidIngredients?: string[];
  axisPenalties?: AxisPenaltyKey[];
  spiceLevel?: "none" | "mild" | "medium" | "high";
}

// ─── Constants & Config ───────────────────────────────────────────────────────

const PRIOR_PRECISION = 0.9;
const LEARNING_RATE = 1.25;
const MAX_ABS_WEIGHT = 4.0;
const SNOOZE_MS = 24 * 60 * 60 * 1000;
const TASTE_AXES: readonly TasteKey[] = ["sweet", "spicy", "sour", "salty", "rich", "aromatic"];

const AXIS_PENALTY_TO_AXIS: Record<AxisPenaltyKey, TasteKey> = {
  too_spicy: "spicy",
  too_sweet: "sweet",
  too_rich: "rich",
  too_salty: "salty",
  too_sour: "sour",
};

const AXIS_PENALTY_LABELS: Record<AxisPenaltyKey, string> = {
  too_spicy: "Very spicy (above your preferred heat)",
  too_sweet: "Very sweet (above your sweetness preference)",
  too_rich: "Very rich or creamy",
  too_salty: "Very salty or heavy",
  too_sour: "Very sour or tangy",
};

/**
 * Curated Singapore culinary, ingredient, protein, and preparation patterns.
 * Order matters only for display; each pattern yields a canonical token key + human label.
 */
const CULINARY_TOKEN_RULES: readonly { key: string; label: string; pattern: RegExp }[] = [
  {
    key: "organ",
    label: "organ meat / innards",
    pattern:
      /\b(organ|innard|intestine|liver|kidney|tripe|stomach|gizzard|blood\s*cube|kway\s*chap)\b/i,
  },
  { key: "bittergourd", label: "bittergourd", pattern: /\b(bitter\s*gourd|bittergourd|karela)\b/i },
  { key: "mala", label: "mala", pattern: /\b(mala|ma\s*la|numbing|sichuan\s*pepper)\b/i },
  { key: "durian", label: "durian", pattern: /\bdurian\b/i },
  {
    key: "laksa_coconut",
    label: "coconut / laksa gravy",
    pattern: /\b(laksa|coconut|lemak|curry\s*laksa|santan)\b/i,
  },
  { key: "salted_egg", label: "salted egg", pattern: /\bsalted\s*egg\b/i },
  { key: "cheese", label: "cheese", pattern: /\b(cheese|cheesy|mozzarella|cheddar|parmesan)\b/i },
  { key: "truffle", label: "truffle", pattern: /\btruffle\b/i },
  { key: "rendang", label: "rendang", pattern: /\brendang\b/i },
  { key: "curry", label: "curry", pattern: /\b(curry|masala|tikka|korma|gulai)\b/i },
  { key: "tom_yum", label: "tom yum", pattern: /\btom\s*yum\b/i },
  {
    key: "herbal",
    label: "herbal broth",
    pattern: /\b(herbal|bak\s*kut\s*teh|ginseng|angelica|dang\s*gui)\b/i,
  },
  { key: "black_pepper", label: "black pepper", pattern: /\bblack\s*pepper\b/i },
  { key: "sambal", label: "sambal", pattern: /\bsambal\b/i },
  {
    key: "chili",
    label: "chilli / spicy",
    pattern: /\b(chili|chilli|pedas|spicy|fiery|cili\s*padi)\b/i,
  },
  { key: "garlic", label: "garlic", pattern: /\bgarlic\b/i },
  { key: "ginger", label: "ginger", pattern: /\bginger\b/i },
  { key: "teriyaki", label: "teriyaki", pattern: /\bteriyaki\b/i },
  { key: "kimchi", label: "kimchi", pattern: /\bkimchi\b/i },
  { key: "matcha", label: "matcha", pattern: /\b(matcha|green\s*tea)\b/i },
  { key: "chocolate", label: "chocolate", pattern: /\b(chocolate|cocoa|milo|nutella|oreo)\b/i },
  { key: "peanut", label: "peanut", pattern: /\b(peanut|satay\s*sauce)\b/i },
  { key: "sesame", label: "sesame", pattern: /\bsesame\b/i },
  { key: "vinegar", label: "vinegar", pattern: /\bvinegar\b/i },
  {
    key: "fermented",
    label: "fermented / belacan",
    pattern: /\b(belacan|shrimp\s*paste|fermented|stinky\s*tofu|petai|taucu)\b/i,
  },
  { key: "chicken", label: "chicken", pattern: /\b(chicken|ayam|wing|drumstick|cutlet)\b/i },
  {
    key: "pork",
    label: "pork",
    pattern: /\b(pork|char\s*siu|sio\s*bak|roast\s*pork|bak\s*chor|bacon|ham|tonkotsu)\b/i,
  },
  {
    key: "beef",
    label: "beef",
    pattern: /\b(beef|steak|wagyu|ribeye|sirloin|brisket|rendang\s*daging)\b/i,
  },
  { key: "mutton", label: "mutton / lamb", pattern: /\b(mutton|lamb|kambing)\b/i },
  { key: "duck", label: "duck", pattern: /\bduck\b/i },
  {
    key: "fish",
    label: "fish",
    pattern: /\b(fish|salmon|dory|cod|batang|snapper|ikan|unagi|saba)\b/i,
  },
  { key: "prawn", label: "prawn / shrimp", pattern: /\b(prawn|shrimp|ebi|udang)\b/i },
  { key: "crab", label: "crab", pattern: /\bcrab\b/i },
  { key: "squid", label: "squid / sotong", pattern: /\b(squid|sotong|calamari|octopus)\b/i },
  {
    key: "seafood",
    label: "seafood",
    pattern:
      /\b(seafood|fish|salmon|prawn|shrimp|crab|squid|sotong|mussel|clam|lala|oyster|scallop)\b/i,
  },
  { key: "egg", label: "egg", pattern: /\b(egg|omelette|tamago)\b/i },
  { key: "tofu", label: "tofu / beancurd", pattern: /\b(tofu|tau\s*hu|beancurd|tau\s*pok)\b/i },
  {
    key: "crispy_fried",
    label: "crispy / fried",
    pattern: /\b(crispy|fried|cutlet|tempura|katsu|karaage|nugget|fries|goreng|penyet)\b/i,
  },
  {
    key: "grilled_bbq",
    label: "grilled / BBQ",
    pattern: /\b(grill|grilled|bbq|charcoal|satay|yakitori|bakar)\b/i,
  },
  { key: "roasted", label: "roasted", pattern: /\b(roast|roasted|char\s*siu|sio\s*bak)\b/i },
  { key: "braised", label: "braised", pattern: /\b(braised|lor|lu\s*rou|stewed)\b/i },
  { key: "steamed", label: "steamed", pattern: /\b(steam|steamed|hainanese)\b/i },
  {
    key: "soup_broth",
    label: "soup / broth",
    pattern: /\b(soup|broth|ramen|pho|mee\s*siam|soto|ban\s*mian|steamboat)\b/i,
  },
  {
    key: "dry_tossed",
    label: "dry / tossed",
    pattern: /\b(dry|tossed|kolo|wanton|bak\s*chor|aglio\s*olio)\b/i,
  },
  {
    key: "creamy_rich",
    label: "creamy / rich",
    pattern: /\b(cream|creamy|carbonara|butter|alfredo|mayo|mayonnaise|rich)\b/i,
  },
  {
    key: "noodles",
    label: "noodles",
    pattern:
      /\b(noodle|mee|kway\s*teow|bee\s*hoon|ramen|udon|pasta|spaghetti|linguine|laksa|hor\s*fun|ban\s*mian)\b/i,
  },
  {
    key: "rice",
    label: "rice",
    pattern: /\b(rice|nasi|biryani|briyani|donburi|don\b|risotto|porridge|congee)\b/i,
  },
  {
    key: "western",
    label: "western",
    pattern: /\b(steak|chop|cutlet|pasta|spaghetti|burger|lasagna|fish\s*&\s*chips|fries|aglio)\b/i,
  },
  {
    key: "dessert",
    label: "dessert / sweet",
    pattern:
      /\b(cake|tart|ice\s*cream|gelato|waffle|pancake|pudding|brownie|cookie|cheesecake|chendol|bingsu|dessert|pastry|croissant|muffin)\b/i,
  },
];

const TOKEN_LABEL_MAP = new Map(CULINARY_TOKEN_RULES.map((rule) => [rule.key, rule.label]));

const FAMILY_LABELS: Record<string, string> = {
  laksa: "Laksa",
  chicken_rice: "Chicken Rice",
  bak_chor_mee: "Bak Chor Mee",
  hokkien_mee: "Hokkien Mee",
  char_kway_teow: "Char Kway Teow",
  ban_mian: "Ban Mian",
  wanton_mee: "Wanton Mee",
  prawn_noodle: "Prawn Noodle",
  fish_soup: "Fish Soup",
  bak_kut_teh: "Bak Kut Teh",
  nasi_lemak: "Nasi Lemak",
  ayam_penyet: "Ayam Penyet",
  biryani: "Biryani",
  prata: "Prata",
  mixed_rice: "Mixed Rice",
  porridge: "Porridge",
  western_grill: "Western Grill & Chops",
  pasta: "Pasta",
  burger: "Burgers",
  ramen: "Ramen",
  donburi: "Japanese Rice Bowls",
  mala: "Mala",
  dim_sum: "Dim Sum / Bao",
  curry: "Curry",
  satay: "Satay",
  yong_tau_foo: "Yong Tau Foo",
  salad: "Salads",
  dessert: "Desserts",
  cake_pastry: "Cakes & Pastries",
  drink: "Drinks",
};

// ─── Utilities ────────────────────────────────────────────────────────────────

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function sigmoid(z: number): number {
  if (z >= 0) {
    return 1 / (1 + Math.exp(-z));
  }
  const ez = Math.exp(z);
  return ez / (1 + ez);
}

export function createInitialPreferenceStateV3(): PreferenceStateV3 {
  return {
    weights: {},
    precisions: {},
    penalties: {
      dislikedDishIds: {},
      avoidedTokens: {},
      penalizedFamilies: {},
      axisPenalties: {},
      snoozedDishIds: {},
      slotCooldowns: {},
      eatenCooldowns: {},
    },
    likedDishIds: [],
    lovedDishIds: [],
    history: [],
    updateCount: 0,
    slotBudgetCeilings: {},
    dietaryAvoidNotes: [],
  };
}

export function extractCookingMethod(
  dish: Pick<PreferenceDishInput, "name" | "description" | "cookingMethod" | "tasteTags">,
): CookingMethod | null {
  if (dish.cookingMethod) return dish.cookingMethod;
  const text =
    `${dish.name} ${dish.description ?? ""} ${(dish.tasteTags ?? []).join(" ")}`.toLowerCase();
  if (
    /\b(soup|broth|congee|porridge|bak\s*kut\s*teh|soto|laksa|ban\s*mian|ramen|pho)\b/.test(text)
  ) {
    return "soup";
  }
  if (/\b(steam|steamed|hainanese|chwee\s*kueh|chee\s*cheong\s*fun|dim\s*sum)\b/.test(text)) {
    return "steamed";
  }
  if (/\b(grill|grilled|bbq|charcoal|satay|yakitori|bakar)\b/.test(text)) {
    return "grilled";
  }
  if (/\b(roast|roasted|char\s*siu|sio\s*bak|duck)\b/.test(text)) {
    return "roasted";
  }
  if (/\b(braised|lor\s*mee|lu\s*rou|stewed|rendang)\b/.test(text)) {
    return "braised";
  }
  if (/\b(fried|crispy|cutlet|tempura|katsu|karaage|goreng|penyet|nugget|fries)\b/.test(text)) {
    return "fried";
  }
  if (/\b(stir[- ]?fry|wok|hor\s*fun|char\s*kway\s*teow|hokkien\s*mee|aglio)\b/.test(text)) {
    return "stir_fry";
  }
  return null;
}

export function inferPortionType(
  dish: Pick<PreferenceDishInput, "name" | "price" | "portionType" | "course">,
): PortionType {
  if (dish.portionType) return dish.portionType;
  const name = dish.name.toLowerCase();
  if (
    /\b(bundle|family|sharing|party|platter|catering|tray|buffet|bucket|for\s+(?:two|three|four|[2-9]))\b/.test(
      name,
    ) ||
    (dish.price >= 28 && /\b(combo|bundle|set|box|bucket|pot)\b/.test(name))
  ) {
    return "sharing";
  }
  if (
    /\b(porridge|congee|toast|half[- ]?boiled|chee\s*cheong\s*fun|chwee\s*kueh|idli|thosai|dim\s*sum|bao|pau|side\s*salad)\b/.test(
      name,
    )
  ) {
    return "light";
  }
  return "regular";
}

function encodeAxisSplines(axis: TasteKey, rawVal: number): Record<string, number> {
  const v = clamp(rawVal, 0, 10);
  return {
    [`axis:${axis}:low`]: Math.max(0, 1 - v / 5),
    [`axis:${axis}:mid`]: Math.max(0, 1 - Math.abs(v - 5) / 5),
    [`axis:${axis}:high`]: Math.max(0, (v - 5) / 5),
  };
}

export function extractCulinaryTokens(
  dish: Pick<
    PreferenceDishInput,
    "name" | "description" | "tasteTags" | "cuisineTags" | "foodTypeTag"
  >,
): string[] {
  const haystack = [
    dish.name,
    dish.description ?? "",
    dish.foodTypeTag ?? "",
    ...(dish.cuisineTags ?? []),
    ...(dish.tasteTags ?? []),
  ]
    .join(" ")
    .toLowerCase();

  const tokens: string[] = [];
  for (const rule of CULINARY_TOKEN_RULES) {
    if (rule.pattern.test(haystack)) {
      tokens.push(rule.key);
    }
  }
  return tokens;
}

const STANDALONE_SIDE_VEG_RE =
  /\b(morning\s*glory|kang\s*kong|kai\s*lan|bok\s*choy|choy\s*sum|xiao\s*bai\s*cai|nai\s*bai|broccoli|spinach|cabbage|bean\s*sprout|beansprout|french\s*fries|cheese\s*fries|coleslaw|garlic\s*toast|garlic\s*bread|edamame|mushroom\s*soup|kimchi\s*slaw|seaweed\s*salad|side\s*salad|chicken\s*nugget|spring\s*chicken|popcorn\s*chicken|chicken\s*wing|chicken\s*wings|chicken\s*sausage|chicken\s*sausages|fried\s*squid)\b/i;

const MAIN_MEAL_ANCHOR_RE =
  /\b(rice|noodle|mee|pasta|spaghetti|burger|bento|set|meal|combo|platter|bowl|ramen|laksa|curry|steak|chop|cutlet|porridge|soup\s*stock)\b/i;

/** True when a dish is a standalone vegetable, sharing item, or side rather than a main meal. */
export function isStandaloneSideDish(dish: Pick<PreferenceDishInput, "name" | "course">): boolean {
  const course = (dish.course ?? "").trim().toLowerCase();
  if (course === "side" || course === "appetizer" || course === "starter") return true;
  if (STANDALONE_SIDE_VEG_RE.test(dish.name) && !MAIN_MEAL_ANCHOR_RE.test(dish.name)) {
    return true;
  }
  return false;
}

/** Normalizes a venue name to its chain/brand so multi-outlet chains don't repeat in Top 10. */
export function canonicalVenueBrand(venueName?: string): string {
  if (!venueName) return "";
  return venueName
    .toLowerCase()
    .replace(/[®™'+]/g, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/@.*$/g, " ")
    .replace(
      /\b(jurong\s*point(\s*\d+)?|pioneer\s*mall|boon\s*lay(\s*\d+)?|taman\s*jurong|nanyang\s*cc|community\s*(club|centre)|shopping\s*centre|jurong\s*west|gek\s*poh|hong\s*kah|lakeside|mrt\s*station|caltex|spc)\b/g,
      " ",
    )
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Normalizes dish variations/sizes across outlets so "Double McSpicy" and "McSpicy with Cheese" collapse. */
export function canonicalDishKey(dishName: string): string {
  return dishName
    .toLowerCase()
    .replace(/[®™]/g, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(
      /\b(\d+\s*pc|double|triple|single|regular|large|upsize|half|full|ala\s*carte|with\s*cheese|extra\s*spicy|value\s*meal|meal|set|combo|box)\b/g,
      " ",
    )
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
function inferFoodFamily(dish: PreferenceDishInput): string {
  const text = `${dish.name} ${dish.foodTypeTag ?? ""}`.toLowerCase();
  if (/\blaksa\b/.test(text)) return "laksa";
  if (/\bchicken\s*rice\b/.test(text)) return "chicken_rice";
  if (/\bbak\s*chor\s*mee\b|\bminced\s*meat\s*noodle\b/.test(text)) return "bak_chor_mee";
  if (/\bhokkien\s*mee\b/.test(text)) return "hokkien_mee";
  if (/\bchar\s*kway\s*teow\b/.test(text)) return "char_kway_teow";
  if (/\bban\s*mian\b|\bu\s*mian\b/.test(text)) return "ban_mian";
  if (/\bwanton\b|\bwonton\b/.test(text)) return "wanton_mee";
  if (/\bprawn\s*(mee|noodle)\b/.test(text)) return "prawn_noodle";
  if (/\bfish\s*soup\b/.test(text)) return "fish_soup";
  if (/\bbak\s*kut\s*teh\b/.test(text)) return "bak_kut_teh";
  if (/\bnasi\s*lemak\b/.test(text)) return "nasi_lemak";
  if (/\bayam\s*penyet\b/.test(text)) return "ayam_penyet";
  if (/\bbiryani\b|\bbriyani\b/.test(text)) return "biryani";
  if (/\bprata\b/.test(text)) return "prata";
  if (/\bmixed\s*rice\b|\beconomy\s*rice\b|\bcai\s*fan\b/.test(text)) return "mixed_rice";
  if (/\bporridge\b|\bcongee\b/.test(text)) return "porridge";
  if (
    /\bpasta\b|\bspaghetti\b|\bliguine\b|\blinguine\b|\bcarbonara\b|\baglio\b|\blasagna\b/.test(
      text,
    )
  )
    return "pasta";
  if (/\bburger\b/.test(text)) return "burger";
  if (
    /\b(chicken\s*chop|chicken\s*cutlet|lamb\s*chop|beef\s*steak|fish\s*&\s*chips|fish\s*steak|spring\s*chicken|western)\b/.test(
      text,
    )
  )
    return "western_grill";
  if (/\bramen\b/.test(text)) return "ramen";
  if (/\bdonburi\b|\b(katsu|unagi|teriyaki|gyudon|oyako)\s*don\b/.test(text)) return "donburi";
  if (/\bmala\b/.test(text)) return "mala";
  if (/\b(dim\s*sum|bao|siew\s*mai|har\s*gow|char\s*siu\s*pao)\b/.test(text)) return "dim_sum";
  if (/\bcurry\b/.test(text)) return "curry";
  if (/\bsatay\b/.test(text)) return "satay";
  if (/\byong\s*tau\s*foo\b/.test(text)) return "yong_tau_foo";
  if (/\bsalad\b/.test(text)) return "salad";
  return getFoodFamilyKey({ dishName: dish.name, foodTypeTag: dish.foodTypeTag });
}

export interface ExtractedPreferenceFeatures {
  features: Record<string, number>;
  tokens: string[];
  foodFamily: string;
}

export function extractPreferenceFeatures(dish: PreferenceDishInput): ExtractedPreferenceFeatures {
  const features: Record<string, number> = { bias: 1.0 };
  const conf = clamp(dish.tasteConfidence ?? 0.6, 0.25, 1.0);

  // 1. 6-axis triangular splines (captures non-monotonic "sweet spot" taste preferences)
  for (const axis of TASTE_AXES) {
    const splines = encodeAxisSplines(axis, dish.tasteVector?.[axis] ?? 5);
    for (const [k, val] of Object.entries(splines)) {
      if (val > 0.001) {
        features[k] = val * conf * 0.55;
      }
    }
  }

  // 2. Structural food family & type
  const foodFamily = inferFoodFamily(dish);
  if (foodFamily) {
    features[`family:${foodFamily}`] = 1.0;
  }
  if (dish.foodTypeTag) {
    const ft = dish.foodTypeTag.trim().toLowerCase();
    if (ft) features[`type:${ft}`] = 0.85;
  }

  // 3. Cuisine tags
  const uniqueCuisines = [
    ...new Set((dish.cuisineTags ?? []).map((c) => c.trim().toLowerCase()).filter(Boolean)),
  ];
  const cuisineScale = uniqueCuisines.length > 0 ? 1 / Math.sqrt(uniqueCuisines.length) : 1;
  for (const cuisine of uniqueCuisines) {
    features[`cuisine:${cuisine}`] = 0.75 * cuisineScale;
  }

  // 4. Culinary / ingredient / prep tokens
  const tokens = extractCulinaryTokens(dish);
  const tokenScale = tokens.length > 0 ? 1 / Math.sqrt(tokens.length) : 1;
  for (const tok of tokens) {
    features[`tok:${tok}`] = 0.9 * tokenScale;
  }

  // 5. Catalog taste tags
  const uniqueTags = [
    ...new Set((dish.tasteTags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)),
  ];
  const tagScale = uniqueTags.length > 0 ? 1 / Math.sqrt(uniqueTags.length) : 1;
  for (const tag of uniqueTags) {
    features[`tag:${tag}`] = 0.55 * tagScale;
  }

  // 6. Cooking method & price tier
  const cookMethod = extractCookingMethod(dish);
  if (cookMethod) {
    features[`cook:${cookMethod}`] = 0.85;
  }
  if (dish.price > 0) {
    const bucket = dish.price <= 6 ? "budget" : dish.price <= 14 ? "mid" : "treat";
    features[`price:${bucket}`] = 0.25;
  }

  return { features, tokens, foodFamily };
}

// ─── Online Bayesian Learning & Reason-Scoped Penalties ───────────────────────

function applyBayesianStep(
  weights: Record<string, number>,
  precisions: Record<string, number>,
  featuresSubset: Record<string, number>,
  rawProb: number,
  targetY: 0 | 1,
  obsWeight: number,
): void {
  const curvature = Math.max(0.05, rawProb * (1 - rawProb));
  const error = targetY - rawProb;

  for (const [key, x] of Object.entries(featuresSubset)) {
    // Keep global bias damped so repeated likes don't saturate all dishes at 95%+
    if (key === "bias") {
      if (targetY === 0) continue;
      const oldBias = weights[key] ?? 0;
      weights[key] = clamp(oldBias + 0.08 * error, -0.5, 0.35);
      continue;
    }
    const oldW = weights[key] ?? 0;
    const oldQ = precisions[key] ?? PRIOR_PRECISION;
    const newQ = oldQ + obsWeight * curvature * x * x;
    const step = (LEARNING_RATE * obsWeight * error * x) / newQ;
    precisions[key] = newQ;
    weights[key] = clamp(oldW + step, -MAX_ABS_WEIGHT, MAX_ABS_WEIGHT);
  }
}

function rawLogit(weights: Record<string, number>, features: Record<string, number>): number {
  let z = 0;
  for (const [key, x] of Object.entries(features)) {
    z += (weights[key] ?? 0) * x;
  }
  return z;
}

function normalizeTokenKey(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  for (const rule of CULINARY_TOKEN_RULES) {
    if (rule.key === trimmed || rule.pattern.test(trimmed)) {
      return rule.key;
    }
  }
  return trimmed.replace(/\s+/g, "_");
}

const SLOT_COOLDOWN_MS = 6 * 60 * 60 * 1000;

function makeSnapshot(state: PreferenceStateV3): Omit<PreferenceStateV3, "previousSnapshot"> {
  const { previousSnapshot: _omit, ...rest } = state;
  return JSON.parse(JSON.stringify(rest)) as Omit<PreferenceStateV3, "previousSnapshot">;
}

export function undoLastFeedback(state: PreferenceStateV3): PreferenceStateV3 {
  if (!state.previousSnapshot) return state;
  return {
    ...state.previousSnapshot,
  };
}

export function clearTemporaryCooldowns(state: PreferenceStateV3): PreferenceStateV3 {
  return {
    ...state,
    penalties: {
      ...state.penalties,
      snoozedDishIds: {},
      slotCooldowns: {},
      eatenCooldowns: {},
    },
    slotBudgetCeilings: {},
    preferredMaxDistanceMeters: undefined,
  };
}

export function applyPreferenceFeedback(
  state: PreferenceStateV3,
  dish: PreferenceDishInput,
  feedback: {
    action: PreferenceAction;
    reason?: DislikeReason;
    avoidTokens?: string[];
    slot?: string;
    now?: number;
  },
): PreferenceStateV3 {
  const now = feedback.now ?? Date.now();
  const snapshot = makeSnapshot(state);
  const nextWeights = { ...state.weights };
  const nextPrecisions = { ...state.precisions };
  const nextPenalties: PenaltyLedger = {
    dislikedDishIds: { ...state.penalties.dislikedDishIds },
    avoidedTokens: { ...state.penalties.avoidedTokens },
    penalizedFamilies: { ...state.penalties.penalizedFamilies },
    axisPenalties: { ...state.penalties.axisPenalties },
    snoozedDishIds: { ...state.penalties.snoozedDishIds },
    slotCooldowns: { ...(state.penalties.slotCooldowns ?? {}) },
    eatenCooldowns: { ...(state.penalties.eatenCooldowns ?? {}) },
  };
  const nextSlotBudgets = { ...(state.slotBudgetCeilings ?? {}) };
  let nextMaxDist = state.preferredMaxDistanceMeters;
  const nextDietaryNotes = [...(state.dietaryAvoidNotes ?? [])];

  const event: PreferenceFeedbackEvent = {
    dishId: dish.id,
    dishName: dish.name,
    action: feedback.action,
    ...(feedback.reason ? { reason: feedback.reason } : {}),
    ...(feedback.avoidTokens?.length ? { avoidTokens: feedback.avoidTokens } : {}),
    ...(feedback.slot ? { slot: feedback.slot } : {}),
    at: now,
  };

  if (feedback.action === "snooze") {
    nextPenalties.snoozedDishIds[dish.id] = now + SNOOZE_MS;
    return {
      ...state,
      penalties: nextPenalties,
      history: [...state.history, event],
      previousSnapshot: snapshot,
    };
  }

  const { features, tokens, foodFamily } = extractPreferenceFeatures(dish);
  const rawProb = sigmoid(rawLogit(nextWeights, features));

  if (feedback.action === "love" || feedback.action === "like" || feedback.action === "save") {
    if (feedback.action !== "save") {
      delete nextPenalties.dislikedDishIds[dish.id];
      delete nextPenalties.snoozedDishIds[dish.id];
      delete nextPenalties.slotCooldowns?.[dish.id];
    }
    if (feedback.action === "love" && foodFamily && nextPenalties.penalizedFamilies[foodFamily]) {
      delete nextPenalties.penalizedFamilies[foodFamily];
    }

    const obsWeight = feedback.action === "love" ? 2.2 : feedback.action === "save" ? 0.45 : 1.0;
    applyBayesianStep(nextWeights, nextPrecisions, features, rawProb, 1, obsWeight);

    return {
      ...state,
      weights: nextWeights,
      precisions: nextPrecisions,
      penalties: nextPenalties,
      likedDishIds:
        feedback.action === "save" || state.likedDishIds.includes(dish.id)
          ? state.likedDishIds
          : [...state.likedDishIds, dish.id],
      lovedDishIds:
        feedback.action === "love" && !state.lovedDishIds.includes(dish.id)
          ? [...state.lovedDishIds, dish.id]
          : state.lovedDishIds,
      history: [...state.history, event],
      updateCount: state.updateCount + 1,
      previousSnapshot: snapshot,
    };
  }

  // feedback.action === "dislike"
  const reason: DislikeReason = feedback.reason ?? "general";

  // Temporary / contextual rejections — NEVER permanently blacklist the dish or cuisine!
  if (reason === "too_expensive") {
    const slotKey = feedback.slot ?? "all";
    if (dish.price > 0) {
      const cap = Math.max(4, Number((dish.price * 0.85).toFixed(2)));
      nextSlotBudgets[slotKey] =
        typeof nextSlotBudgets[slotKey] === "number"
          ? Math.min(nextSlotBudgets[slotKey], cap)
          : cap;
    }
    nextPenalties.snoozedDishIds[dish.id] = now + SNOOZE_MS;
    return {
      ...state,
      penalties: nextPenalties,
      slotBudgetCeilings: nextSlotBudgets,
      history: [...state.history, event],
      updateCount: state.updateCount + 1,
      previousSnapshot: snapshot,
    };
  }

  if (reason === "too_far") {
    if (dish.distanceMeters > 0) {
      const cap = Math.max(250, Math.round(dish.distanceMeters * 0.8));
      nextMaxDist = typeof nextMaxDist === "number" ? Math.min(nextMaxDist, cap) : cap;
    }
    nextPenalties.snoozedDishIds[dish.id] = now + SNOOZE_MS;
    return {
      ...state,
      penalties: nextPenalties,
      preferredMaxDistanceMeters: nextMaxDist,
      history: [...state.history, event],
      updateCount: state.updateCount + 1,
      previousSnapshot: snapshot,
    };
  }

  if (reason === "not_hungry_for_this") {
    const slotKey = feedback.slot ?? "current";
    nextPenalties.slotCooldowns![dish.id] = {
      slot: slotKey,
      until: now + SLOT_COOLDOWN_MS,
      dishName: dish.name,
    };
    return {
      ...state,
      penalties: nextPenalties,
      history: [...state.history, event],
      updateCount: state.updateCount + 1,
      previousSnapshot: snapshot,
    };
  }

  if (reason === "already_eaten_recently") {
    nextPenalties.eatenCooldowns![dish.id] = now;
    return {
      ...state,
      penalties: nextPenalties,
      history: [...state.history, event],
      updateCount: state.updateCount + 1,
      previousSnapshot: snapshot,
    };
  }

  // Permanent / explicit rejections
  nextPenalties.dislikedDishIds[dish.id] = {
    reason,
    at: now,
    dishName: dish.name,
    canonicalName: canonicalDishKey(dish.name),
    foodFamily: foodFamily ?? undefined,
  };

  if (reason === "ingredient") {
    const explicit = (feedback.avoidTokens ?? []).map(normalizeTokenKey).filter(Boolean);
    const specific = tokens.filter(
      (t) => !["noodles", "rice", "western", "soup_broth", "dry_tossed"].includes(t),
    );
    const chosen =
      explicit.length > 0
        ? explicit
        : specific.length > 0
          ? specific.slice(0, 3)
          : tokens.slice(0, 2);
    const scopedFeatures: Record<string, number> = {};
    for (const tok of chosen) {
      const label = TOKEN_LABEL_MAP.get(tok) ?? tok.replace(/_/g, " ");
      nextPenalties.avoidedTokens[tok] = {
        strength: clamp((nextPenalties.avoidedTokens[tok]?.strength ?? 0) + 1.0, 1.0, 2.0),
        label,
        at: now,
      };
      scopedFeatures[`tok:${tok}`] = features[`tok:${tok}`] ?? 0.9;
    }
    applyBayesianStep(nextWeights, nextPrecisions, scopedFeatures, rawProb, 0, 1.6);
  } else if (reason === "dish_style" || reason === "cuisine") {
    if (foodFamily) {
      nextPenalties.penalizedFamilies[foodFamily] = {
        strength: clamp(
          (nextPenalties.penalizedFamilies[foodFamily]?.strength ?? 0) + 1.0,
          1.0,
          2.0,
        ),
        label: FAMILY_LABELS[foodFamily] ?? foodFamily.replace(/_/g, " "),
        at: now,
      };
    }
    const scopedFeatures: Record<string, number> = {};
    for (const [k, v] of Object.entries(features)) {
      if (k.startsWith("family:") || k.startsWith("type:") || k.startsWith("cuisine:")) {
        scopedFeatures[k] = v;
      }
    }
    applyBayesianStep(nextWeights, nextPrecisions, scopedFeatures, rawProb, 0, 1.5);
  } else if (reason === "dietary") {
    if (!nextDietaryNotes.includes(dish.name)) {
      nextDietaryNotes.push(dish.name);
    }
    applyBayesianStep(nextWeights, nextPrecisions, features, rawProb, 0, 1.6);
  } else if (reason in AXIS_PENALTY_TO_AXIS) {
    const axisPenaltyKey = reason as AxisPenaltyKey;
    const axis = AXIS_PENALTY_TO_AXIS[axisPenaltyKey];
    nextPenalties.axisPenalties[axisPenaltyKey] = clamp(
      (nextPenalties.axisPenalties[axisPenaltyKey] ?? 0) + 1.0,
      1.0,
      2.0,
    );
    const highKey = `axis:${axis}:high`;
    applyBayesianStep(
      nextWeights,
      nextPrecisions,
      { [highKey]: features[highKey] ?? 0.55 },
      rawProb,
      0,
      1.8,
    );
  } else {
    if (foodFamily && foodFamily in FAMILY_LABELS) {
      nextPenalties.penalizedFamilies[foodFamily] = {
        strength: clamp(
          (nextPenalties.penalizedFamilies[foodFamily]?.strength ?? 0) + 1.0,
          1.0,
          2.0,
        ),
        label: FAMILY_LABELS[foodFamily],
        at: now,
      };
    }
    applyBayesianStep(nextWeights, nextPrecisions, features, rawProb, 0, 1.1);
  }

  return {
    ...state,
    weights: nextWeights,
    precisions: nextPrecisions,
    penalties: nextPenalties,
    slotBudgetCeilings: nextSlotBudgets,
    preferredMaxDistanceMeters: nextMaxDist,
    dietaryAvoidNotes: nextDietaryNotes,
    likedDishIds: state.likedDishIds.filter((id) => id !== dish.id),
    lovedDishIds: state.lovedDishIds.filter((id) => id !== dish.id),
    history: [...state.history, event],
    updateCount: state.updateCount + 1,
    previousSnapshot: snapshot,
  };
}

/**
 * Seeds the v3 preference model directly from natural-language likes, dislikes,
 * avoided ingredients, and spice level (used by the interactive trial & future onboarding).
 */
export function seedPreferencesFromInput(
  state: PreferenceStateV3,
  input: NaturalPreferenceSeed,
  now = Date.now(),
): PreferenceStateV3 {
  const nextWeights = { ...state.weights };
  const nextPrecisions = { ...state.precisions };
  const nextPenalties: PenaltyLedger = {
    dislikedDishIds: { ...state.penalties.dislikedDishIds },
    avoidedTokens: { ...state.penalties.avoidedTokens },
    penalizedFamilies: { ...state.penalties.penalizedFamilies },
    axisPenalties: { ...state.penalties.axisPenalties },
    snoozedDishIds: { ...state.penalties.snoozedDishIds },
  };

  const applyPhrase = (phrase: string, positive: boolean) => {
    const clean = phrase.trim();
    if (!clean) return;
    const synthDish: PreferenceDishInput = {
      id: `seed:${clean.toLowerCase()}`,
      name: clean,
      price: 7,
      priceRange: "$$",
      distanceMeters: 0,
      rating: 4.5,
      reviewCount: 10,
      tasteTags: [clean.toLowerCase()],
      cuisineTags: [],
      tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
      tasteConfidence: 0.3,
    };
    const { features, tokens, foodFamily } = extractPreferenceFeatures(synthDish);
    for (const tok of tokens) {
      const k = `tok:${tok}`;
      if (positive) {
        nextWeights[k] = clamp((nextWeights[k] ?? 0) + 1.4, -MAX_ABS_WEIGHT, MAX_ABS_WEIGHT);
      } else {
        nextWeights[k] = clamp((nextWeights[k] ?? 0) - 1.8, -MAX_ABS_WEIGHT, MAX_ABS_WEIGHT);
        if (tokens.length <= 2) {
          nextPenalties.avoidedTokens[tok] = {
            strength: 1.0,
            label: TOKEN_LABEL_MAP.get(tok) ?? tok.replace(/_/g, " "),
            at: now,
          };
        }
      }
      nextPrecisions[k] = (nextPrecisions[k] ?? PRIOR_PRECISION) + 1.0;
    }
    if (foodFamily && foodFamily !== clean.toLowerCase().replace(/[^a-z0-9]+/g, "_")) {
      const fk = `family:${foodFamily}`;
      if (positive) {
        nextWeights[fk] = clamp((nextWeights[fk] ?? 0) + 1.8, -MAX_ABS_WEIGHT, MAX_ABS_WEIGHT);
      } else {
        nextWeights[fk] = clamp((nextWeights[fk] ?? 0) - 2.0, -MAX_ABS_WEIGHT, MAX_ABS_WEIGHT);
        nextPenalties.penalizedFamilies[foodFamily] = {
          strength: 1.0,
          label: FAMILY_LABELS[foodFamily] ?? foodFamily.replace(/_/g, " "),
          at: now,
        };
      }
      nextPrecisions[fk] = (nextPrecisions[fk] ?? PRIOR_PRECISION) + 1.0;
    } else if (!positive && tokens.length === 0) {
      // Fallback exact keyword avoid when phrase doesn't hit a standard rule (e.g., "cilantro", "celery")
      const tokKey = clean.toLowerCase().replace(/\s+/g, "_");
      nextPenalties.avoidedTokens[tokKey] = { strength: 1.0, label: clean.toLowerCase(), at: now };
    }
  };

  for (const like of input.likes ?? []) applyPhrase(like, true);
  for (const dislike of input.dislikes ?? []) applyPhrase(dislike, false);
  for (const avoid of input.avoidIngredients ?? []) {
    const key = normalizeTokenKey(avoid);
    if (!key) continue;
    nextPenalties.avoidedTokens[key] = {
      strength: 1.2,
      label: TOKEN_LABEL_MAP.get(key) ?? avoid.trim().toLowerCase(),
      at: now,
    };
    nextWeights[`tok:${key}`] = clamp(
      (nextWeights[`tok:${key}`] ?? 0) - 2.2,
      -MAX_ABS_WEIGHT,
      MAX_ABS_WEIGHT,
    );
  }
  for (const axisPen of input.axisPenalties ?? []) {
    nextPenalties.axisPenalties[axisPen] = 1.0;
    const axis = AXIS_PENALTY_TO_AXIS[axisPen];
    nextWeights[`axis:${axis}:high`] = clamp(
      (nextWeights[`axis:${axis}:high`] ?? 0) - 2.0,
      -MAX_ABS_WEIGHT,
      MAX_ABS_WEIGHT,
    );
  }
  if (input.spiceLevel === "none") {
    nextWeights["axis:spicy:low"] = 1.4;
    nextWeights["axis:spicy:mid"] = -0.8;
    nextWeights["axis:spicy:high"] = -2.4;
    nextPenalties.axisPenalties.too_spicy = 1.2;
  } else if (input.spiceLevel === "mild") {
    nextWeights["axis:spicy:low"] = 1.0;
    nextWeights["axis:spicy:mid"] = 0.8;
    nextWeights["axis:spicy:high"] = -1.6;
    nextPenalties.axisPenalties.too_spicy = 1.0;
  } else if (input.spiceLevel === "medium") {
    nextWeights["axis:spicy:mid"] = 1.2;
  } else if (input.spiceLevel === "high") {
    // High spice comfort means open to spicy, not exclusively spicy
    nextWeights["axis:spicy:high"] = 0.75;
    nextWeights["axis:spicy:mid"] = 0.55;
  }

  return {
    ...state,
    weights: nextWeights,
    precisions: nextPrecisions,
    penalties: nextPenalties,
    updateCount: state.updateCount + 1,
  };
}

// ─── Scoring, Ranking & Honest Explanations ───────────────────────────────────

function buildObjectiveFlavourTags(dish: PreferenceDishInput): string[] {
  const vec = dish.tasteVector;
  if (!vec) return [];
  const labels: Record<TasteKey, string> = {
    sweet: "Sweet",
    spicy: "Spicy",
    sour: "Tangy",
    salty: "Savoury",
    rich: "Rich",
    aromatic: "Aromatic",
  };
  return TASTE_AXES.map((axis) => ({ axis, val: vec[axis] ?? 0 }))
    .filter((entry) => entry.val >= 6.0)
    .sort((a, b) => b.val - a.val)
    .slice(0, 3)
    .map((entry) => `${entry.val >= 8 ? "Strong" : "Mild"} ${labels[entry.axis].toLowerCase()}`);
}

export function scoreDishV3(
  state: PreferenceStateV3,
  dish: PreferenceDishInput,
  options: ScoreDishOptionsV3 = {},
): DishScoreV3 {
  const now = options.now ?? Date.now();
  const { features, tokens, foodFamily } = extractPreferenceFeatures(dish);
  const rawProb = sigmoid(rawLogit(state.weights, features) / 1.65);
  let score = rawProb * 100;

  const positiveReasons: string[] = [];
  const penaltyReasons: string[] = [];

  // Positive feature contributions for explanation (prioritize concrete food/flavour over "low axis")
  const positiveContributors: { key: string; contrib: number; priority: number }[] = [];
  for (const [key, x] of Object.entries(features)) {
    if (key === "bias" || key.startsWith("price:")) continue;
    const w = state.weights[key] ?? 0;
    const contrib = w * x;
    if (contrib > 0.18) {
      const isLowAxis = key.endsWith(":low");
      const priority = isLowAxis ? 0 : key.startsWith("axis:") ? 1 : 2;
      positiveContributors.push({ key, contrib, priority });
    }
  }
  positiveContributors.sort((a, b) =>
    b.priority !== a.priority ? b.priority - a.priority : b.contrib - a.contrib,
  );
  for (const { key } of positiveContributors.slice(0, 3)) {
    if (key.startsWith("family:")) {
      const fam = key.slice("family:".length);
      positiveReasons.push(
        `Matches your taste for ${FAMILY_LABELS[fam] ?? fam.replace(/_/g, " ")}`,
      );
    } else if (key.startsWith("tok:")) {
      const tok = key.slice("tok:".length);
      positiveReasons.push(
        `Features ${TOKEN_LABEL_MAP.get(tok) ?? tok.replace(/_/g, " ")} you enjoy`,
      );
    } else if (key.startsWith("cuisine:")) {
      positiveReasons.push(`Matches ${key.slice("cuisine:".length)} cuisine you like`);
    } else if (key.startsWith("axis:")) {
      const [, axis, band] = key.split(":");
      if (band === "high") positiveReasons.push(`Rich in ${axis} flavours you prefer`);
      else if (band === "mid") positiveReasons.push(`Balanced ${axis} level for your palate`);
      else if (band === "low" && positiveReasons.length === 0) {
        positiveReasons.push(`Gentle ${axis} level you prefer`);
      }
    }
  }

  // Structured Penalties (#2 Guardrails)
  let totalPenalty = 0;
  let hardAvoided = false;

  if (state.penalties.dislikedDishIds[dish.id]) {
    totalPenalty += 75;
    hardAvoided = true;
    penaltyReasons.push("You marked this dish as Not for me");
  }

  const dishHaystack =
    `${dish.name} ${dish.description ?? ""} ${(dish.tasteTags ?? []).join(" ")}`.toLowerCase();
  let tokenPenaltySum = 0;
  for (const [tokKey, record] of Object.entries(state.penalties.avoidedTokens)) {
    const matched =
      tokens.includes(tokKey) ||
      dishHaystack.includes(tokKey.replace(/_/g, " ")) ||
      dishHaystack.includes(record.label.toLowerCase());
    if (matched) {
      tokenPenaltySum += 45 * record.strength;
      hardAvoided = true;
      penaltyReasons.push(`Contains ${record.label} (avoided)`);
    }
  }
  totalPenalty += Math.min(70, tokenPenaltySum);

  const familyPen = foodFamily ? state.penalties.penalizedFamilies[foodFamily] : undefined;
  if (familyPen) {
    totalPenalty += 32 * familyPen.strength;
    hardAvoided = true;
    penaltyReasons.push(`${familyPen.label} is marked Not your style`);
  }

  for (const [axisPenKey, strength] of Object.entries(state.penalties.axisPenalties) as [
    AxisPenaltyKey,
    number,
  ][]) {
    if (!strength) continue;
    const axis = AXIS_PENALTY_TO_AXIS[axisPenKey];
    const level = dish.tasteVector?.[axis] ?? 5;
    if (level >= 7.5) {
      totalPenalty += 28 * strength;
      penaltyReasons.push(AXIS_PENALTY_LABELS[axisPenKey]);
    }
  }

  const snoozeUntil = state.penalties.snoozedDishIds[dish.id];
  if (typeof snoozeUntil === "number" && snoozeUntil > now) {
    totalPenalty += 35;
    penaltyReasons.push("Snoozed for today");
  }

  // Quality & gentle distance tie-break (preference stays dominant)
  const qualityLift =
    dish.reviewCount >= 3 && dish.rating > 0 ? clamp(((dish.rating - 3.5) / 1.5) * 6, -3, 6) : 0;
  const distanceTieBreak =
    options.enableDistanceTieBreak !== false && dish.distanceMeters >= 0
      ? clamp((1 - Math.min(dish.distanceMeters, 3000) / 3000) * 1.5, 0, 1.5)
      : 0;

  // Course policy: keep main meals ahead of standalone vegetable sides, drinks, and desserts
  let courseAdjust = 0;
  if ((options.coursePolicy ?? "foodFirst") === "foodFirst") {
    const course = classifyDishCourse(
      { dishName: dish.name, foodTypeTag: dish.foodTypeTag },
      dish as never,
    );
    if (isStandaloneSideDish(dish)) {
      courseAdjust = -24;
    } else if (course === "dessert" && (state.weights["tok:dessert"] ?? 0) <= 0.5) {
      courseAdjust = -16;
    } else if (course === "drink") {
      courseAdjust = -24;
    }
  }

  const finalScore = clamp(
    score - totalPenalty + qualityLift + distanceTieBreak + courseAdjust,
    0,
    100,
  );
  const matchPercent = Math.round(clamp(score - totalPenalty, 0, 100));

  let verdict: MatchVerdict;
  if (hardAvoided || totalPenalty >= 40) verdict = "Avoided";
  else if (matchPercent >= 74) verdict = "Great match";
  else if (matchPercent >= 58) verdict = "Good match";
  else if (matchPercent >= 42) verdict = "Worth trying";
  else verdict = "Not your style";

  return {
    dishId: dish.id,
    finalScore,
    matchPercent,
    rawProbability: rawProb,
    verdict,
    positiveReasons: [...new Set(positiveReasons)].slice(0, 3),
    penaltyReasons: [...new Set(penaltyReasons)].slice(0, 3),
    objectiveFlavourTags: buildObjectiveFlavourTags(dish),
    extractedTokens: tokens,
    foodFamily,
  };
}

export function rankDishesV3<T extends PreferenceDishInput>(
  state: PreferenceStateV3,
  dishes: readonly T[],
  options: RankDishesOptionsV3 = {},
): { dish: T; result: DishScoreV3 }[] {
  const scored = dishes
    .map((dish) => ({ dish, result: scoreDishV3(state, dish, options) }))
    .sort((a, b) => b.result.finalScore - a.result.finalScore);

  const maxPerVenue = options.maxPerVenue ?? 2;
  const maxPerBrand = options.maxPerBrand ?? Number.POSITIVE_INFINITY;
  const maxPerCanonicalDish = options.maxPerCanonicalDish ?? Number.POSITIVE_INFINITY;
  const maxPerFamily = options.maxPerFamily ?? 2;
  const maxPerBuilding = options.maxPerBuilding ?? Number.POSITIVE_INFINITY;
  const limit = options.limit ?? scored.length;
  const maxHighSpicy =
    typeof options.maxHighSpicyRatio === "number" && limit < Number.POSITIVE_INFINITY
      ? Math.max(1, Math.floor(limit * options.maxHighSpicyRatio))
      : Number.POSITIVE_INFINITY;

  const picked: { dish: T; result: DishScoreV3 }[] = [];
  const overflow: { dish: T; result: DishScoreV3 }[] = [];
  const venueCounts = new Map<string, number>();
  const brandCounts = new Map<string, number>();
  const canonicalDishCounts = new Map<string, number>();
  const familyCounts = new Map<string, number>();
  const buildingCounts = new Map<string, number>();
  let highSpicyCount = 0;

  for (const item of scored) {
    const venueKey = item.dish.venueId ?? item.dish.venueName ?? item.dish.id;
    const brandKey = canonicalVenueBrand(item.dish.venueName) || venueKey;
    const dishKey = canonicalDishKey(item.dish.name) || item.dish.id;
    const famKey = item.result.foodFamily || item.dish.id;
    const bldKey = item.dish.buildingName || item.dish.venueId || item.dish.id;
    const isHighSpicy = (item.dish.tasteVector?.spicy ?? 0) >= 7;

    const vc = venueCounts.get(venueKey) ?? 0;
    const brc = brandCounts.get(brandKey) ?? 0;
    const dc = canonicalDishCounts.get(dishKey) ?? 0;
    const fc = familyCounts.get(famKey) ?? 0;
    const bc = buildingCounts.get(bldKey) ?? 0;

    const fitsDiversity =
      vc < maxPerVenue &&
      brc < maxPerBrand &&
      dc < maxPerCanonicalDish &&
      fc < maxPerFamily &&
      bc < maxPerBuilding &&
      (!isHighSpicy || highSpicyCount < maxHighSpicy);

    if (fitsDiversity && picked.length < limit) {
      picked.push(item);
      venueCounts.set(venueKey, vc + 1);
      brandCounts.set(brandKey, brc + 1);
      canonicalDishCounts.set(dishKey, dc + 1);
      familyCounts.set(famKey, fc + 1);
      buildingCounts.set(bldKey, bc + 1);
      if (isHighSpicy) highSpicyCount += 1;
    } else {
      overflow.push(item);
    }
  }

  for (const item of overflow) {
    if (picked.length >= limit) break;
    // Even in overflow, never repeat the exact same canonical dish name or brand when avoidable
    const dishKey = canonicalDishKey(item.dish.name) || item.dish.id;
    if ((canonicalDishCounts.get(dishKey) ?? 0) >= maxPerCanonicalDish) continue;
    canonicalDishCounts.set(dishKey, (canonicalDishCounts.get(dishKey) ?? 0) + 1);
    picked.push(item);
  }

  return picked;
}

export function summarizePreferenceStateV3(
  state: PreferenceStateV3,
  now = Date.now(),
): {
  topLikes: { feature: string; weight: number }[];
  topDislikes: { feature: string; weight: number }[];
  avoidedIngredients: string[];
  avoidedTokenEntries: { key: string; label: string }[];
  penalizedStyles: string[];
  penalizedFamilyEntries: { key: string; label: string }[];
  axisCeilings: string[];
  axisCeilingEntries: { key: AxisPenaltyKey; label: string }[];
  dislikedDishEntries: { id: string; label: string }[];
  temporaryCooldownEntries: { id: string; label: string; kind: "snooze" | "slot" | "eaten" }[];
  slotBudgetEntries: { slot: string; maxPrice: number }[];
} {
  const entries = Object.entries(state.weights)
    .filter(([k]) => k !== "bias" && !k.startsWith("price:"))
    .map(([feature, weight]) => ({ feature, weight }));

  const topLikes = entries
    .filter((e) => e.weight > 0.25)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 8);
  const topDislikes = entries
    .filter((e) => e.weight < -0.25)
    .sort((a, b) => a.weight - b.weight)
    .slice(0, 8);

  const avoidedTokenEntries = Object.entries(state.penalties.avoidedTokens).map(([key, t]) => ({
    key,
    label: t.label,
  }));
  const penalizedFamilyEntries = Object.entries(state.penalties.penalizedFamilies).map(
    ([key, f]) => ({
      key,
      label: f.label,
    }),
  );
  const axisCeilingEntries = Object.keys(state.penalties.axisPenalties).map((k) => ({
    key: k as AxisPenaltyKey,
    label: AXIS_PENALTY_LABELS[k as AxisPenaltyKey],
  }));
  const dislikedDishEntries = Object.entries(state.penalties.dislikedDishIds).map(([id, rec]) => ({
    id,
    label: rec.dishName?.trim() || id,
  }));

  const temporaryCooldownEntries: {
    id: string;
    label: string;
    kind: "snooze" | "slot" | "eaten";
  }[] = [];
  for (const [id, until] of Object.entries(state.penalties.snoozedDishIds)) {
    if (typeof until === "number" && until > now) {
      temporaryCooldownEntries.push({ id, label: id, kind: "snooze" });
    }
  }
  for (const [id, rec] of Object.entries(state.penalties.slotCooldowns ?? {})) {
    if (rec.until > now) {
      temporaryCooldownEntries.push({
        id,
        label: rec.dishName?.trim() || id,
        kind: "slot",
      });
    }
  }
  const slotBudgetEntries = Object.entries(state.slotBudgetCeilings ?? {})
    .filter(([, maxPrice]) => typeof maxPrice === "number" && maxPrice > 0)
    .map(([slot, maxPrice]) => ({ slot, maxPrice }));

  return {
    topLikes,
    topDislikes,
    avoidedIngredients: avoidedTokenEntries.map((t) => t.label),
    avoidedTokenEntries,
    penalizedStyles: penalizedFamilyEntries.map((f) => f.label),
    penalizedFamilyEntries,
    axisCeilings: axisCeilingEntries.map((a) => a.label),
    axisCeilingEntries,
    dislikedDishEntries,
    temporaryCooldownEntries,
    slotBudgetEntries,
  };
}

export function hasActivePreferenceSignals(state: PreferenceStateV3): boolean {
  if (state.updateCount > 0) return true;
  if (Object.keys(state.penalties.dislikedDishIds).length > 0) return true;
  if (Object.keys(state.penalties.avoidedTokens).length > 0) return true;
  if (Object.keys(state.penalties.penalizedFamilies).length > 0) return true;
  if (Object.keys(state.penalties.axisPenalties).length > 0) return true;
  if (Object.keys(state.penalties.slotCooldowns ?? {}).length > 0) return true;
  if (Object.keys(state.slotBudgetCeilings ?? {}).length > 0) return true;
  return false;
}

export function getDishFeedbackStatus(
  state: PreferenceStateV3,
  dishId: string,
  now = Date.now(),
): PreferenceAction | null {
  if (state.lovedDishIds.includes(dishId)) return "love";
  if (state.likedDishIds.includes(dishId)) return "like";
  if (state.penalties.dislikedDishIds[dishId]) return "dislike";
  const snooze = state.penalties.snoozedDishIds[dishId];
  if (typeof snooze === "number" && snooze > now) return "snooze";
  return null;
}

const GENERIC_TOKENS = new Set([
  "noodles",
  "rice",
  "western",
  "soup_broth",
  "dry_tossed",
  "steamed",
  "roasted",
  "braised",
  "grilled_bbq",
  "crispy_fried",
]);

export function getSelectableDishAvoidTokens(
  dish: Pick<
    PreferenceDishInput,
    "name" | "description" | "tasteTags" | "cuisineTags" | "foodTypeTag"
  >,
): { key: string; label: string }[] {
  const tokens = extractCulinaryTokens(dish);
  const specific = tokens.filter((t) => !GENERIC_TOKENS.has(t));
  const ordered = [...specific, ...tokens.filter((t) => GENERIC_TOKENS.has(t))];
  return ordered.slice(0, 6).map((key) => ({
    key,
    label: TOKEN_LABEL_MAP.get(key) ?? key.replace(/_/g, " "),
  }));
}

export function removeAvoidedToken(state: PreferenceStateV3, tokenKey: string): PreferenceStateV3 {
  const nextTokens = { ...state.penalties.avoidedTokens };
  delete nextTokens[tokenKey];
  const nextWeights = { ...state.weights };
  delete nextWeights[`tok:${tokenKey}`];
  return {
    ...state,
    weights: nextWeights,
    penalties: { ...state.penalties, avoidedTokens: nextTokens },
  };
}

export function removePenalizedFamily(
  state: PreferenceStateV3,
  familyKey: string,
): PreferenceStateV3 {
  const nextFamilies = { ...state.penalties.penalizedFamilies };
  delete nextFamilies[familyKey];
  const nextWeights = { ...state.weights };
  delete nextWeights[`family:${familyKey}`];
  return {
    ...state,
    weights: nextWeights,
    penalties: { ...state.penalties, penalizedFamilies: nextFamilies },
  };
}

export function removeAxisPenalty(
  state: PreferenceStateV3,
  axisKey: AxisPenaltyKey,
): PreferenceStateV3 {
  const nextAxis = { ...state.penalties.axisPenalties };
  delete nextAxis[axisKey];
  const nextWeights = { ...state.weights };
  const axis = AXIS_PENALTY_TO_AXIS[axisKey];
  delete nextWeights[`axis:${axis}:high`];
  return {
    ...state,
    weights: nextWeights,
    penalties: { ...state.penalties, axisPenalties: nextAxis },
  };
}

export function clearDislikedDish(state: PreferenceStateV3, dishId: string): PreferenceStateV3 {
  const nextDisliked = { ...state.penalties.dislikedDishIds };
  delete nextDisliked[dishId];
  const nextSnoozed = { ...state.penalties.snoozedDishIds };
  delete nextSnoozed[dishId];
  return {
    ...state,
    penalties: {
      ...state.penalties,
      dislikedDishIds: nextDisliked,
      snoozedDishIds: nextSnoozed,
    },
  };
}

/**
 * True when a dish should be hidden from recommendations (Home rails, Top Picks, Decide for me)
 * because the user disliked it, an identical canonical dish, its food style/ingredients, or its
 * axis intensity limit — while still allowing the user to find it via explicit Search.
 */
export function isDishSuppressedByPreferenceV3(
  state: PreferenceStateV3,
  dish: PreferenceDishInput,
  now = Date.now(),
  slot?: string,
): boolean {
  if (!hasActivePreferenceSignals(state)) return false;
  if (state.penalties.dislikedDishIds[dish.id]) return true;

  const snoozeUntil = state.penalties.snoozedDishIds[dish.id];
  if (typeof snoozeUntil === "number" && snoozeUntil > now) return true;

  const slotCooldown = state.penalties.slotCooldowns?.[dish.id];
  if (
    slotCooldown &&
    slotCooldown.until > now &&
    (!slot || slotCooldown.slot === "current" || slotCooldown.slot === slot)
  ) {
    return true;
  }

  const dishCanon = canonicalDishKey(dish.name);
  if (dishCanon.length > 0) {
    for (const rec of Object.values(state.penalties.dislikedDishIds)) {
      if (rec.canonicalName && rec.canonicalName === dishCanon) {
        return true;
      }
    }
  }

  for (const [axisPenKey, strength] of Object.entries(state.penalties.axisPenalties) as [
    AxisPenaltyKey,
    number,
  ][]) {
    if (!strength) continue;
    const axis = AXIS_PENALTY_TO_AXIS[axisPenKey];
    if ((dish.tasteVector?.[axis] ?? 5) >= 7.5) {
      return true;
    }
  }

  return scoreDishV3(state, dish, { now }).verdict === "Avoided";
}
