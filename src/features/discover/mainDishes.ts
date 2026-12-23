/**
 * Home leads with proper dishes (Chicken Rice, Nasi Lemak), not sides, desserts or drinks. A dish
 * is read by its `course` label when it has one (Main, Side, Drink, Dessert & bakery). Most of the
 * catalogue has no label yet, so an unlabelled dish is read by its name: it is left out only when
 * the name clearly says a drink, a dessert or a side, and a name that also says a meal ("Chicken
 * Rice Set with Iced Tea") stays. Anything unclear stays in, so Home never empties itself.
 * Pure: no service reads.
 */

export type DishKindInput = {
  name: string;
  /** Main, Side, Drink or Dessert & bakery, when the dish is labelled. */
  course?: string | null;
};

/** The Home chips that ask for what Home otherwise leaves out. */
export const NON_MAIN_CHIP_IDS: readonly string[] = ["dessert", "drinks"];

const DRINK_WORDS = [
  "kopi",
  "teh",
  "coffee",
  "latte",
  "cappuccino",
  "americano",
  "espresso",
  "mocha",
  "milo",
  "juice",
  "iced tea",
  "ice tea",
  "lemon tea",
  "milk tea",
  "green tea",
  "bubble tea",
  "boba",
  "smoothie",
  "soft drink",
  "soda",
  "coke",
  "sprite",
  "cola",
  "barley",
  "sugar cane",
  "soya milk",
  "soy milk",
  "soybean milk",
  "mineral water",
  "beer",
  "lemonade",
];

const DESSERT_WORDS = [
  "ice cream",
  "gelato",
  "sorbet",
  "sundae",
  "ice kachang",
  "ice kacang",
  "chendol",
  "cendol",
  "bingsu",
  "cake",
  "cheesecake",
  "pudding",
  "brownie",
  "cookie",
  "cookies",
  "donut",
  "doughnut",
  "muffin",
  "pastry",
  "croissant",
  "egg tart",
  "tart",
  "kueh",
  "kuih",
  "tau huay",
  "tau suan",
  "mochi",
  "dessert",
];

/** A word that says the dish is a meal, so a drink or dessert word beside it is only a pairing. */
const MEAL_WORDS = [
  "rice",
  "noodle",
  "noodles",
  "mee",
  "mian",
  "hoon",
  "kway teow",
  "laksa",
  "bak kut teh",
  "prata",
  "curry",
  "soup",
  "porridge",
  "congee",
  "burger",
  "pasta",
  "pizza",
  "steak",
  "set meal",
  // Savoury "cakes" and kueh that are meals, not desserts.
  "carrot cake",
  "radish cake",
  "yam cake",
  "chai tow kway",
  "chwee kueh",
  "kueh pie tee",
  "combo",
  "sandwich",
  "chicken",
  "pork",
  "beef",
  "fish",
  "prawn",
];

const SIDE_PATTERNS: readonly RegExp[] = [
  /^(extra|add[- ]?on|side)\b/,
  /\bside (dish|order)\b/,
  /\b(fries|coleslaw)\b/,
  /^(plain|white|steamed) rice$/,
];

function escapeForRegex(word: string) {
  return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wordsPattern(words: readonly string[]) {
  return new RegExp(`\\b(${words.map(escapeForRegex).join("|")})\\b`);
}

const DRINK_PATTERN = wordsPattern(DRINK_WORDS);
const DESSERT_PATTERN = wordsPattern(DESSERT_WORDS);
const MEAL_PATTERN = wordsPattern(MEAL_WORDS);

/** False for a dish that is clearly a side, dessert or drink; true for a main and for anything unclear. */
export function isMainDish({ name, course }: DishKindInput): boolean {
  if (course) return course === "Main";
  const text = name.toLowerCase().trim();
  if (!text) return true;
  if (SIDE_PATTERNS.some((pattern) => pattern.test(text))) return false;
  if (MEAL_PATTERN.test(text)) return true;
  return !(DRINK_PATTERN.test(text) || DESSERT_PATTERN.test(text));
}

/** True when a Home chip is on that asks for desserts or drinks, so they are not left out. */
export function chipsAskForNonMains(activeChipIds: readonly string[]): boolean {
  return activeChipIds.some((id) => NON_MAIN_CHIP_IDS.includes(id));
}

/**
 * Keeps the main dishes. With `keepAll` (a dessert or drinks chip is on) nothing is left out.
 * If no dish would be left, the list is returned as it is rather than leaving a rail empty.
 */
export function keepMainDishes<T>(
  items: readonly T[],
  read: (item: T) => DishKindInput,
  keepAll = false,
): T[] {
  if (keepAll) return [...items];
  const mains = items.filter((item) => isMainDish(read(item)));
  return mains.length ? mains : [...items];
}
