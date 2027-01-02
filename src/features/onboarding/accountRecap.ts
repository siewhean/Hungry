import { MEAL_KEYS, MEAL_LABELS, type MealTimes } from "./mealTimes";

/** The most diets named one by one; more than this becomes a count, so the recap stays short. */
const MAX_NAMED_DIETS = 2;

/**
 * What the account step is about to keep, in the person's own answers ("Jurong West", "Halal",
 * "3 dishes you like"). Only real answers are listed: a step they skipped adds nothing.
 */
export function accountRecap(answers: {
  areaNames: readonly string[];
  dietLabels: readonly string[];
  likedCount: number;
  mealTimes: MealTimes;
}): string[] {
  const { areaNames, dietLabels, likedCount, mealTimes } = answers;
  const items: string[] = [];
  if (areaNames.length > 0) {
    items.push(areaNames.length > 1 ? `${areaNames[0]} +${areaNames.length - 1}` : areaNames[0]!);
  }
  if (dietLabels.length > MAX_NAMED_DIETS) items.push(`${dietLabels.length} dietary needs`);
  else items.push(...dietLabels);
  if (likedCount > 0)
    items.push(likedCount === 1 ? "1 dish you like" : `${likedCount} dishes you like`);
  const meals = MEAL_KEYS.filter((meal) => mealTimes[meal]).map((meal) => MEAL_LABELS[meal]);
  if (meals.length > 0) items.push(meals.join(", "));
  return items;
}
