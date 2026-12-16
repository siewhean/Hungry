import { getDishSection, isStallsPick } from "@/features/merchant/menuSections";
import type { DishDetail } from "@/types/domain";

export const ALL_MENU_CATEGORY = "All";
export const ADD_ONS_CATEGORY = "Add-ons";
/** Pinned first: the stall's picks and must-order dishes, which also stay in their own section. */
export const POPULAR_SECTION = "Popular";
/** Dishes nothing else places: no owner section, no catalogue food type, no name match. */
export const OTHER_DISHES_SECTION = "Other dishes";
/** Popular is a short list to start from, not a second copy of the menu. */
export const POPULAR_SECTION_LIMIT = 10;

/** Name-based categories in section order. Owner sections sort before these, Add-ons last. */
export const MENU_CATEGORY_ORDER = [
  "Popular",
  "Rice",
  "Noodles",
  "Chicken",
  "Seafood",
  "Burgers",
  "Vegetarian",
  "Drinks",
  "Dessert",
  "Sets",
  "Sides",
];

/** Where a dish's section came from, which decides where the section sits on the page. */
export type MenuSectionSource = "owner" | "catalogue" | "name" | "other" | "add-ons";

/** Position of a category: the fixed list, then any other section, then Other dishes, Add-ons. */
export function menuCategoryRank(category: string): number {
  if (category === ADD_ONS_CATEGORY) return MENU_CATEGORY_ORDER.length + 2;
  if (category === OTHER_DISHES_SECTION) return MENU_CATEGORY_ORDER.length + 1;
  const index = MENU_CATEGORY_ORDER.indexOf(category);
  return index === -1 ? MENU_CATEGORY_ORDER.length : index;
}

export function compareMenuCategories(left: string, right: string): number {
  return menuCategoryRank(left) - menuCategoryRank(right) || left.localeCompare(right);
}

/** "Earle's Butter S$1", "Fudge or Fruit Topping", a "+2" price: extras, not dishes. */
function isAddOn(dish: DishDetail): boolean {
  if (dish.priceRange?.trim().startsWith("+")) return true;
  return (
    dish.price > 0 && dish.price < 2 && /\b(toppings?|add[- ]?ons?|extras?)\b/i.test(dish.name)
  );
}

/**
 * Catalogue food types that mean the same as a name-based section are folded into it, so one
 * stall never shows both "Chicken" and "Chicken Dishes".
 */
const FOOD_TYPE_ALIASES: Record<string, string> = {
  "rice dishes": "Rice",
  noodles: "Noodles",
  desserts: "Dessert",
  "chicken dishes": "Chicken",
  "seafood dishes": "Seafood",
  "set meals & bundles": "Sets",
  "sauces & add-ons": ADD_ONS_CATEGORY,
};

/**
 * The catalogue's food type as a section title: "Noodles (Other)" reads "Noodles", and the
 * catch-all types ("Other", "Unknown", blank) give no section at all.
 */
export function tidyFoodType(foodType: string | undefined): string | undefined {
  const cleaned = foodType
    ?.replace(/\s*\((other|others)\)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || /^(other|others|unknown|n\/?a|none|misc)$/i.test(cleaned)) return undefined;
  return FOOD_TYPE_ALIASES[cleaned.toLowerCase()] ?? cleaned;
}

/** Name rules for dishes the catalogue has not typed. Whole words only. */
function sectionFromName(dish: DishDetail): string | undefined {
  const name = dish.name.toLowerCase();
  // "Steak" is not tea, "Watercress soup" is not water.
  if (/\b(rice|nasi|biryani|donburi|porridge|congee)\b/.test(name)) return "Rice";
  if (/\b(noodles?|mee|hor fun|kway teow|ramen|pasta|spaghetti|bee hoon|udon|soba)\b/.test(name)) {
    return "Noodles";
  }
  if (/\b(chicken|ayam|wings?|drumsticks?)\b/.test(name)) return "Chicken";
  if (/\b(fish|prawns?|crabs?|seafood|squid|sotong|salmon)\b/.test(name)) return "Seafood";
  if (/\bburgers?\b/.test(name)) return "Burgers";
  if (/\b(vegetarian|vegan|tofu|mushrooms?|salad)\b/.test(name)) return "Vegetarian";
  if (/\b(coffee|tea|milo|juice|drinks?|latte|smoothie|water|soda|kopi|teh)\b/.test(name)) {
    return "Drinks";
  }
  if (/\b(cakes?|dessert|ice cream|pudding|waffles?|tarts?|muffins?)\b/.test(name)) {
    return "Dessert";
  }
  if (/\b(set|combo|meal|bundle|platter)\b/.test(name)) return "Sets";
  if (/\b(sides?|fries|snacks?|toast|bread)\b/.test(name)) return "Sides";
  if ((dish.dietaryFlags ?? []).some((label) => /vegetarian|vegan/i.test(label))) {
    return "Vegetarian";
  }
  // The dish search's course, when a read carried it: Drink, Dessert & bakery, Side.
  const course = dish.course?.toLowerCase() ?? "";
  if (course.startsWith("drink")) return "Drinks";
  if (course.startsWith("dessert")) return "Dessert";
  if (course.startsWith("side")) return "Sides";
  return undefined;
}

/**
 * The section a dish sits under, in priority order: the owner's own section, an add-on, the
 * catalogue's food type, a name rule, else "Other dishes". A free-text availability flag
 * ("Fresh Catch Daily") never becomes a section.
 */
export function dishMenuSection(dish: DishDetail): { title: string; source: MenuSectionSource } {
  const merchantSection = getDishSection(dish.availabilityFlags);
  if (merchantSection) return { title: merchantSection, source: "owner" };
  if (isAddOn(dish)) return { title: ADD_ONS_CATEGORY, source: "add-ons" };
  const foodType = tidyFoodType(dish.foodTypeTag);
  if (foodType === ADD_ONS_CATEGORY) return { title: ADD_ONS_CATEGORY, source: "add-ons" };
  if (foodType) return { title: foodType, source: "catalogue" };
  const fromName = sectionFromName(dish);
  if (fromName) return { title: fromName, source: "name" };
  return { title: OTHER_DISHES_SECTION, source: "other" };
}

/** The section title alone (the menu filter and analytics use it). */
export function inferDishCategory(dish: DishDetail): string {
  return dishMenuSection(dish).title;
}

/** A dish the stall wants seen first: its own pick (not sold out) or a must-order. */
export function isPopularDish(dish: DishDetail): boolean {
  return dish.mustOrder || isStallsPick(dish.availabilityFlags);
}

export interface MenuSection<T> {
  /** Stable and unique: the React key and the scroll target. */
  key: string;
  title: string;
  dishes: T[];
  /** Popular: its dishes also appear in their own sections, so row keys need the section key. */
  pinned: boolean;
}

/** A row key that stays unique when a Popular dish shows twice on the page. */
export function menuSectionRowKey(sectionKey: string, dishId: string): string {
  return `${sectionKey}:${dishId}`;
}

type GroupOptions<T> = {
  /** Order inside a section (and inside Popular). Input order when left out. */
  compareDishes?: (left: T, right: T) => number;
  isPopular?: (dish: T) => boolean;
};

const SOURCE_RANK: Record<MenuSectionSource, number> = {
  owner: 0,
  catalogue: 1,
  name: 1,
  other: 2,
  "add-ons": 3,
};

/**
 * The menu as sections, in page order: Popular, the owner's sections in the order they first
 * appear on the menu, then catalogue and name sections (the fixed order, then the biggest),
 * then "Other dishes", Add-ons last. Popular is only added when it is a part of the menu, not
 * all of it.
 */
export function groupMenuSections<T extends DishDetail>(
  dishes: readonly T[],
  { compareDishes, isPopular = isPopularDish }: GroupOptions<T> = {},
): MenuSection<T>[] {
  if (dishes.length === 0) return [];
  const groups = new Map<
    string,
    { title: string; source: MenuSectionSource; firstIndex: number; dishes: T[] }
  >();
  dishes.forEach((dish, index) => {
    const { title, source } = dishMenuSection(dish);
    const id = title.toLowerCase();
    const existing = groups.get(id);
    if (!existing) {
      groups.set(id, { title, source, firstIndex: index, dishes: [dish] });
      return;
    }
    existing.dishes.push(dish);
    // An owner's section keeps its place even when a catalogue section had the same name first.
    if (SOURCE_RANK[source] < SOURCE_RANK[existing.source]) existing.source = source;
  });

  const ordered = Array.from(groups.entries()).sort(([, left], [, right]) => {
    const bySource = SOURCE_RANK[left.source] - SOURCE_RANK[right.source];
    if (bySource !== 0) return bySource;
    if (left.source === "owner") return left.firstIndex - right.firstIndex;
    return (
      menuCategoryRank(left.title) - menuCategoryRank(right.title) ||
      right.dishes.length - left.dishes.length ||
      left.title.localeCompare(right.title)
    );
  });

  const sortDishes = (list: T[]) => (compareDishes ? [...list].sort(compareDishes) : list);
  const sections: MenuSection<T>[] = ordered.map(([id, group]) => ({
    key: `section:${id}`,
    title: group.title,
    dishes: sortDishes(group.dishes),
    pinned: false,
  }));

  const popular = sortDishes(dishes.filter(isPopular)).slice(0, POPULAR_SECTION_LIMIT);
  // An owner section called "Popular" already is the pinned list.
  const ownerHasPopular = groups.has(POPULAR_SECTION.toLowerCase());
  if (!ownerHasPopular && popular.length > 0 && popular.length < dishes.length) {
    sections.unshift({ key: "popular", title: POPULAR_SECTION, dishes: popular, pinned: true });
  }
  return sections;
}

/** Headers and the section bar only help once there is more than one section. */
export function shouldShowMenuSections(sections: readonly MenuSection<unknown>[]): boolean {
  return sections.length >= 2;
}

/**
 * The first `limit` rows of the sectioned menu, for drawing the page a batch at a time.
 * Sections past the limit are left out; the last one may be cut short.
 */
export function sliceMenuSections<T>(
  sections: readonly MenuSection<T>[],
  limit: number,
): MenuSection<T>[] {
  const shown: MenuSection<T>[] = [];
  let remaining = limit;
  for (const section of sections) {
    if (remaining <= 0) break;
    shown.push(
      section.dishes.length <= remaining
        ? section
        : { ...section, dishes: section.dishes.slice(0, remaining) },
    );
    remaining -= section.dishes.length;
  }
  return shown;
}

/** Rows up to and including the end of a section: how many to draw before jumping to it. */
export function rowsThroughSection(sections: readonly MenuSection<unknown>[], key: string): number {
  let rows = 0;
  for (const section of sections) {
    rows += section.dishes.length;
    if (section.key === key) return rows;
  }
  return rows;
}

/** Total rows the sectioned menu draws (Popular dishes count twice). */
export function countMenuSectionRows(sections: readonly MenuSection<unknown>[]): number {
  return sections.reduce((total, section) => total + section.dishes.length, 0);
}

/**
 * Which section is under the header: the last one whose top has scrolled up to the line.
 * Tops are offsets in the scroll content, in page order; -1 before the first.
 */
export function activeSectionIndex(tops: readonly number[], scrollLine: number): number {
  "worklet";
  let active = -1;
  for (let index = 0; index < tops.length; index += 1) {
    if (tops[index] <= scrollLine + 1) active = index;
    else break;
  }
  return active;
}

const DRINK_WORDS =
  /\b(drinks?|coffee|kopi|teh|tea|juices?|smoothies?|soft drinks|water|bubble tea|milo|latte)\b/i;

/** A drink, by its section or its name: drinks do not tell us whether the food is halal. */
function isDrink(dish: DishDetail): boolean {
  return DRINK_WORDS.test(dishMenuSection(dish).title) || DRINK_WORDS.test(dish.name);
}

/**
 * The softer, dish-based halal note: only once the whole menu has loaded and at least three
 * food dishes are listed, every one of them marked halal. It never stands in for the stall's
 * own MUIS certification.
 */
export function allListedFoodHalal(dishes: readonly DishDetail[], menuComplete: boolean): boolean {
  if (!menuComplete) return false;
  const food = dishes.filter((dish) => !isDrink(dish));
  return food.length >= 3 && food.every((dish) => (dish.dietaryFlags ?? []).includes("halal"));
}

/** The stall's own tag: MUIS certified, from the stall row, never guessed from dishes. */
export function isHalalCertifiedStall(dietaryTags: readonly string[] | undefined): boolean {
  return (dietaryTags ?? []).some((tag) => tag.trim().toLowerCase() === "halal");
}
