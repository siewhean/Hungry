import { getDishSection } from "@/features/merchant/menuSections";
import type { DishDetail } from "@/types/domain";

export const ALL_MENU_CATEGORY = "All";
export const OTHER_MENU_SECTION = "Other";
export const ADD_ONS_CATEGORY = "Add-ons";

/**
 * Returns the actual menu section header on a dish (`section:<Name>` in `availabilityFlags`),
 * or undefined when the dish has no extracted/merchant menu section.
 */
export function getMenuSection(dish: DishDetail): string | undefined {
  return getDishSection(dish.availabilityFlags);
}

/**
 * Compatibility helper: returns the dish's actual menu section header, never guessing
 * preset categories like "Chicken", "Seafood", or "Rice" from the dish name.
 */
export function inferDishCategory(dish: DishDetail): string {
  return getMenuSection(dish) ?? "";
}

const MENU_SECTION_RANK_RULES: readonly { rank: number; pattern: RegExp }[] = [
  {
    rank: 0,
    pattern:
      /\b(signature|special|popular|must[- ]?order|recommended|chef|best[- ]?seller|favourite|favorite|house[- ]?special|featured|top[- ]?pick)\b/i,
  },
  {
    rank: 1,
    pattern: /\b(set|sets|meal|meals|combo|combos|bento|value|platter for \d|bundle|course)\b/i,
  },
  {
    rank: 2,
    pattern:
      /\b(main|mains|main course|rice|noodle|noodles|pasta|western|grill|grilled|roast|roasted|bbq|chicken|beef|pork|lamb|mutton|seafood|fish|prawn|crab|curry|soup|soups|porridge|congee|burger|burgers|pizza|donburi|sushi|ramen|udon|laksa|prata|briyani|biryani|mee|kway teow|bee hoon|hor fun|claypot|fried|entree|bowl|bowls|wrap|wraps|sandwich|sandwiches|taco|tacos)\b/i,
  },
  {
    rank: 3,
    pattern:
      /\b(vegetable|vegetables|veg|veggie|greens|tofu|sharing|platter|platters|family|salad|salads)\b/i,
  },
  {
    rank: 4,
    pattern:
      /\b(starter|starters|appetizer|appetiser|dim sum|bao|pau|snack|snacks|side|sides|small bite|bites|add[- ]?on|add[- ]?ons|extra|extras|topping|toppings|sauce|sauces|dip|dips)\b/i,
  },
  {
    rank: 5,
    pattern:
      /\b(dessert|desserts|sweet|sweets|cake|cakes|pastry|pastries|bakery|bread|bun|buns|tart|tarts|waffle|waffles|ice cream|gelato|pudding|kueh|toast|pancake)\b/i,
  },
  {
    rank: 6,
    pattern:
      /\b(drink|drinks|beverage|beverages|coffee|kopi|tea|teh|juice|juices|shake|shakes|smoothie|soda|water|beer|wine|mocktail|cocktail|bubble tea|milk tea|iced)\b/i,
  },
];

/**
 * Returns the natural restaurant menu flow rank for a section header:
 * 0 Signatures -> 1 Sets/Combos -> 2 Mains -> 3 Veg/Sharing -> 4 Starters/Sides/Add-ons
 * -> 5 Desserts/Bakery -> 6 Drinks -> 50 Custom (preserve menu order) -> 99 Other.
 */
export function getMenuSectionSortRank(sectionName: string): number {
  const trimmed = sectionName.trim();
  if (!trimmed || trimmed === OTHER_MENU_SECTION) return 99;
  for (const rule of MENU_SECTION_RANK_RULES) {
    if (rule.pattern.test(trimmed)) return rule.rank;
  }
  return 50;
}

/**
 * Orders menu sections by natural menu flow first, then original appearance order
 * (never A–Z when the sections follow real menu order), keeping "Other" last.
 */
export function compareMenuCategories(
  left: string,
  right: string,
  sectionOrder?: readonly string[],
): number {
  if (left === right) return 0;
  if (left === OTHER_MENU_SECTION) return 1;
  if (right === OTHER_MENU_SECTION) return -1;
  const leftRank = getMenuSectionSortRank(left);
  const rightRank = getMenuSectionSortRank(right);
  if (leftRank !== rightRank) return leftRank - rightRank;
  if (sectionOrder && sectionOrder.length > 0) {
    const leftIdx = sectionOrder.indexOf(left);
    const rightIdx = sectionOrder.indexOf(right);
    if (leftIdx !== -1 && rightIdx !== -1) return leftIdx - rightIdx;
    if (leftIdx !== -1) return -1;
    if (rightIdx !== -1) return 1;
  }
  return left.localeCompare(right);
}

export interface ExtractedMenuSections {
  /** Unique actual menu sections ordered by natural menu flow (+ "Other" last if mixed). */
  sections: string[];
  /** Maps dish.id -> section title (or undefined when the menu has no sections at all). */
  sectionByDishId: Record<string, string | undefined>;
  /** True when at least one dish carries an actual menu section header. */
  hasSections: boolean;
}

/**
 * Extracts actual menu sections from the stall's dishes without inventing preset
 * categories. Orders them by natural restaurant menu flow (preserving appearance order
 * for ties). When at least one dish has a real `section:<Name>` header, unsectioned
 * dishes on that same menu are grouped under "Other".
 */
export function extractMenuSections(dishes: readonly DishDetail[]): ExtractedMenuSections {
  const seen = new Map<string, string>();
  const rawByDishId: Record<string, string | undefined> = {};
  let hasAnySection = false;
  let hasUnsectioned = false;

  for (const dish of dishes) {
    const section = getMenuSection(dish);
    if (section) {
      hasAnySection = true;
      const key = section.toLowerCase();
      const canonical = seen.get(key) ?? section;
      if (!seen.has(key)) seen.set(key, section);
      rawByDishId[dish.id] = canonical;
    } else {
      hasUnsectioned = true;
    }
  }

  if (!hasAnySection) {
    return {
      sections: [],
      sectionByDishId: {},
      hasSections: false,
    };
  }

  const rawOrder = Array.from(seen.values());
  const sections = [...rawOrder].sort((a, b) => {
    const rankDiff = getMenuSectionSortRank(a) - getMenuSectionSortRank(b);
    if (rankDiff !== 0) return rankDiff;
    return rawOrder.indexOf(a) - rawOrder.indexOf(b);
  });
  const sectionByDishId: Record<string, string | undefined> = {};
  for (const dish of dishes) {
    sectionByDishId[dish.id] = rawByDishId[dish.id] ?? OTHER_MENU_SECTION;
  }
  if (hasUnsectioned) {
    sections.push(OTHER_MENU_SECTION);
  }

  return {
    sections,
    sectionByDishId,
    hasSections: true,
  };
}
