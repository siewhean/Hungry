/**
 * Home's dishes for the time of day. The server marks real meals that suit the hour with a
 * `mealScore` (get_home_meal_picks); this puts them ahead of everything else. Pure: no service reads.
 */
import { isMainDish, keepMainDishes, type DishKindInput } from "@/features/discover/mainDishes";

export type HomeDishInput = DishKindInput & { mealScore?: number };

/** With at least this many meal picks, Home shows only them. */
export const MIN_MEAL_PICKS = 6;

export function hasMealPicks(dishes: readonly HomeDishInput[]): boolean {
  return dishes.filter((dish) => dish.mealScore !== undefined).length >= MIN_MEAL_PICKS;
}

/**
 * The dishes Home's rows are built from: the meal picks when there are enough of them; with only a
 * few, those first and then the other main dishes; with none (an older database, a failed read),
 * the main dishes. With `keepAll` (a Dessert or Drinks chip is on) nothing is left out.
 */
export function keepMealDishes<T>(
  items: readonly T[],
  read: (item: T) => HomeDishInput,
  keepAll = false,
): T[] {
  if (keepAll) return [...items];
  const picks = items.filter((item) => read(item).mealScore !== undefined);
  if (picks.length === 0) return keepMainDishes(items, read);
  if (picks.length >= MIN_MEAL_PICKS) return picks;
  return [
    ...picks,
    ...items.filter((item) => read(item).mealScore === undefined && isMainDish(read(item))),
  ];
}
