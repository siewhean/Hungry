// The food ranking rules, with no React: what each view of one food shows, and the words for it.

import type {
  Bite,
  FoodRankingAdvice,
  FoodRankingStyle,
  FoodRankingStyleValue,
  PortfolioDiaryEntry,
  RankedDish,
  RankedFood,
} from "@/lib/services/types";

/** Most dishes in one ranking (save_food_ranking refuses more). */
export const MAX_RANKED_DISHES = 50;
export const MAX_TIP_LENGTH = 80;
export const MAX_STYLES = 5;
export const MAX_STYLE_LABELS = 5;
export const MAX_STYLE_NAME_LENGTH = 30;
export const MAX_STYLE_LABEL_LENGTH = 20;
export const TOP_SCORE = 5;

export const BUILT_IN_VIEWS = [
  { id: "ranking", label: "Ranking" },
  { id: "recommended", label: "Recommended" },
  { id: "location", label: "By location" },
] as const;

export const ADVICE_OPTIONS: readonly { id: FoodRankingAdvice; label: string }[] = [
  { id: "must_try", label: "Must try" },
  { id: "worth_a_trip", label: "Worth a trip" },
  { id: "if_nearby", label: "Good if you're nearby" },
];

export function sameFood(a: string | undefined, b: string | undefined): boolean {
  return Boolean(a) && a?.trim().toLowerCase() === b?.trim().toLowerCase();
}

/** "chicken rice" in a sentence. */
export function foodWords(foodType: string): string {
  return foodType.trim().toLowerCase();
}

/** The whole name while it is short, else the first word: a header has one line. "Sarah L" is Sarah. */
export function shortName(name: string | undefined): string | undefined {
  const full = name?.trim().replace(/(\S)\s+\p{L}\.?$/u, "$1");
  if (!full) return undefined;
  return full.length <= 12 ? full : full.split(/\s+/)[0];
}

/** "Mei's" on someone's page, "My" on your own; undefined while the name is not known. */
export function ownerWords(name: string | undefined, isSelf: boolean): string | undefined {
  if (isSelf) return "My";
  const short = shortName(name);
  return short ? `${short}'s` : undefined;
}

/** "Mei's Food Portfolio" or "My Laksa", for links and screen readers. */
export function rankingTitle(
  name: string | undefined,
  isSelf: boolean,
  subject: string = "Food Portfolio",
): string {
  const owner = ownerWords(name, isSelf);
  return owner ? `${owner} ${subject}` : subject;
}

/** "9 foods ranked"; null when nothing is ranked. */
export function rankingSummary(foods: readonly RankedFood[]): string | null {
  if (foods.length === 0) return null;
  return `${foods.length} ${foods.length === 1 ? "food" : "foods"} ranked`;
}

/**
 * What a dish is called inside a ranking of its own food: the stall when the dish name only repeats
 * the food ("Laksa" in a laksa ranking), else the dish with its stall under it.
 */
export function rankedDishName(
  post: Pick<Bite, "dishName" | "venueName" | "buildingName">,
  foodType: string,
): { title: string; place?: string } {
  const dish = post.dishName?.trim();
  const stall = post.venueName?.trim();
  if (stall && (!dish || sameFood(dish, foodType))) {
    return { title: stall, place: post.buildingName?.trim() || undefined };
  }
  return { title: dish || "Dish", place: stall || undefined };
}

/** A food the owner has posted but not ranked, newest dish first. */
export interface UnrankedFood {
  foodType: string;
  entries: PortfolioDiaryEntry[];
}

/** Foods with a public dish and no ranking yet: most posted first, then by name. */
export function unrankedFoods(
  entries: readonly PortfolioDiaryEntry[],
  foods: readonly RankedFood[],
): UnrankedFood[] {
  const ranked = new Set(foods.map((food) => foodWords(food.foodType)));
  const byType = new Map<string, UnrankedFood>();
  for (const entry of entries) {
    const foodType = entry.dishFoodType?.trim();
    if (!foodType || entry.visibility !== "public" || ranked.has(foodWords(foodType))) continue;
    const group = byType.get(foodWords(foodType));
    if (group) group.entries.push(entry);
    else byType.set(foodWords(foodType), { foodType, entries: [entry] });
  }
  return [...byType.values()].sort(
    (a, b) => b.entries.length - a.entries.length || a.foodType.localeCompare(b.foodType),
  );
}

/** One heading and its dishes. `rank` is the dish's place inside this view, for its medal. */
export interface RankingGroup {
  id: string;
  title?: string;
  subtitle?: string;
  dishes: { dish: RankedDish; rank?: number }[];
}

/**
 * Must try, Worth a trip, Good if you're nearby. Dishes the owner gave no advice on: their medals
 * count as Must try (they are the owner's best), the rest are listed last.
 */
export function recommendedGroups(dishes: readonly RankedDish[]): RankingGroup[] {
  const adviceFor = (dish: RankedDish) =>
    dish.advice ?? (dish.place <= 3 ? ("must_try" as const) : undefined);
  const groups: RankingGroup[] = ADVICE_OPTIONS.map(({ id, label }) => ({
    id,
    title: label,
    dishes: dishes
      .filter((dish) => adviceFor(dish) === id)
      .map((dish) => ({ dish, rank: dish.place })),
  }));
  groups.push({
    id: "also",
    title: "Also ranked",
    dishes: dishes.filter((dish) => !adviceFor(dish)).map((dish) => ({ dish, rank: dish.place })),
  });
  return groups.filter((group) => group.dishes.length > 0);
}

/**
 * Dishes by area, each area with its own medals. Nearest area first when the viewer's distance is
 * known, else the area of the best dish first.
 */
export function locationGroups(
  dishes: readonly RankedDish[],
  distanceOf: (dish: RankedDish) => number | undefined,
): RankingGroup[] {
  const areas = new Map<string, { title: string; dishes: RankedDish[]; nearest: number }>();
  for (const dish of dishes) {
    const title = dish.area?.trim() || dish.post.buildingName?.trim() || "Other places";
    const area = areas.get(title.toLowerCase()) ?? { title, dishes: [], nearest: Infinity };
    area.dishes.push(dish);
    area.nearest = Math.min(area.nearest, distanceOf(dish) ?? Infinity);
    areas.set(title.toLowerCase(), area);
  }
  const sorted = [...areas.entries()].sort(([, a], [, b]) =>
    // Both unknown is 0, never Infinity - Infinity.
    a.nearest === b.nearest ? 0 : a.nearest - b.nearest,
  );
  return sorted.map(([id, area], index) => ({
    id,
    title: area.title,
    subtitle: index === 0 && Number.isFinite(area.nearest) ? "Nearest to you" : undefined,
    dishes: area.dishes.map((dish, place) => ({ dish, rank: place + 1 })),
  }));
}

export function styleValueOf(dish: RankedDish, styleId: string): FoodRankingStyleValue | undefined {
  return dish.styleValues.find((value) => value.styleId === styleId);
}

/** The mean of the labels that have a score; a 0 is a label added after the dish was scored. */
export function meanScore(scores: readonly number[] | undefined): number | undefined {
  const given = (scores ?? []).filter((score) => score > 0);
  if (given.length === 0) return undefined;
  return given.reduce((sum, score) => sum + score, 0) / given.length;
}

/** One of the owner's own styles: placed, scored (best first) or grouped, then what is left over. */
export function styleGroups(
  dishes: readonly RankedDish[],
  style: FoodRankingStyle,
): RankingGroup[] {
  const valueOf = (dish: RankedDish) => styleValueOf(dish, style.id);
  if (style.method === "groups") {
    const groups: RankingGroup[] = style.labels.map((label, index) => ({
      id: `group-${index}`,
      title: label,
      dishes: dishes.filter((dish) => valueOf(dish)?.group === index).map((dish) => ({ dish })),
    }));
    groups.push({
      id: "left",
      title: "Not sorted yet",
      // Also a group its style no longer has, read before the style was changed.
      dishes: dishes
        .filter((dish) => style.labels[valueOf(dish)?.group ?? -1] === undefined)
        .map((dish) => ({ dish })),
    });
    return groups.filter((group) => group.dishes.length > 0);
  }
  const keyOf = (dish: RankedDish) => {
    if (style.method === "order") return valueOf(dish)?.position;
    const score = meanScore(valueOf(dish)?.scores);
    return score === undefined ? undefined : -score;
  };
  const placed = dishes
    .filter((dish) => keyOf(dish) !== undefined)
    .sort((a, b) => (keyOf(a) ?? 0) - (keyOf(b) ?? 0) || a.place - b.place);
  const left = dishes.filter((dish) => keyOf(dish) === undefined);
  return [
    {
      id: "placed",
      // Places come from the server, so a dish hidden from this viewer keeps its place.
      dishes: placed.map((dish, index) => ({
        dish,
        rank: style.method === "order" ? valueOf(dish)?.position : index + 1,
      })),
    },
    {
      id: "left",
      title: style.method === "score" ? "Not scored yet" : "Not placed yet",
      dishes: left.map((dish) => ({ dish })),
    },
  ].filter((group) => group.dishes.length > 0);
}

/** "Scored on Heat, Flavour and Value" */
export function styleLine(style: FoodRankingStyle): string {
  if (style.method === "order") return "Placed by hand";
  const labels =
    style.labels.length > 1
      ? `${style.labels.slice(0, -1).join(", ")} and ${style.labels.at(-1)}`
      : style.labels[0];
  return style.method === "score" ? `Scored on ${labels}` : `Sorted into ${labels}`;
}

/** Tapping dishes in order: a new one goes last, a chosen one comes off and the rest move up. */
export function toggleInOrder(order: readonly string[], id: string): string[] {
  return order.includes(id) ? order.filter((item) => item !== id) : [...order, id];
}

/** Moves one dish a place up or down; unchanged at either end. */
export function moveInOrder(order: readonly string[], id: string, step: -1 | 1): string[] {
  const from = order.indexOf(id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= order.length) return [...order];
  const next = [...order];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
