import { classifyDishCourse } from "@/features/discover/dishCourse";
import {
  CATALOG_FIRST_LETTER_MAX_CHARS,
  type CatalogFirstLetterAnswer,
  type CatalogRawDishCard,
  type CatalogRawVenueCard,
} from "@/lib/services/catalog";

/**
 * One or two typed letters are answered by catalog_first_letter_search (names that start with
 * them, ranked by the diner's palate or by what is popular); from three letters the full dish and
 * stall searches answer (useTypeaheadMatches, the results page).
 */
export const FIRST_LETTER_MAX_CHARS = CATALOG_FIRST_LETTER_MAX_CHARS;
/**
 * Shorter than the full searches' pause (TYPEAHEAD_DEBOUNCE_MS): this is one small read, and an
 * answer already on the phone shows at once without any wait.
 */
export const FIRST_LETTER_DEBOUNCE_MS = 200;
/** Meals first; after this many meals one drink, dessert, bread or snack may follow. */
export const FIRST_LETTER_TREAT_EVERY = 6;

/** Whether this text is answered by the first-letter read (one or two letters). */
export function readsFirstLetter(text: string): boolean {
  const length = text.trim().length;
  return length >= 1 && length <= FIRST_LETTER_MAX_CHARS;
}

/** The course of a card, by the app's own classifier (dishCourse.ts, commit 93c6a20b). */
function isMeal(card: CatalogRawDishCard): boolean {
  return (
    classifyDishCourse({
      dishName: card.name,
      venueName: card.venueName,
      foodTypeTag: card.foodType,
      foodCategory: card.foodCategory,
      cuisineTags: card.cuisineTags,
      sectionTags: card.sectionTags,
    }) === "food"
  );
}

/**
 * Lunch and dinner dishes first, keeping the order they came in (the server's personal or
 * popular order); breads, snacks, desserts and drinks only now and then: one after every
 * `treatEvery` meals, and the rest after the last meal.
 */
export function orderMealsFirst<T extends CatalogRawDishCard>(
  cards: readonly T[],
  treatEvery = FIRST_LETTER_TREAT_EVERY,
): T[] {
  const meals: T[] = [];
  const treats: T[] = [];
  for (const card of cards) (isMeal(card) ? meals : treats).push(card);
  const ordered: T[] = [];
  let mealsSinceTreat = 0;
  for (const meal of meals) {
    ordered.push(meal);
    mealsSinceTreat += 1;
    if (mealsSinceTreat >= treatEvery && treats.length > 0) {
      ordered.push(treats.shift() as T);
      mealsSinceTreat = 0;
    }
  }
  return [...ordered, ...treats];
}

/**
 * The part of an answer that still fits longer text ("ch" from the answer for "c"), so the rows
 * stay up while the new answer loads.
 */
export function narrowFirstLetter(
  answer: Pick<CatalogFirstLetterAnswer, "dishes" | "stalls">,
  text: string,
): { dishes: CatalogRawDishCard[]; stalls: CatalogRawVenueCard[] } {
  const start = text.trim().toLowerCase();
  const fits = (name: string) => name.toLowerCase().startsWith(start);
  return {
    dishes: answer.dishes.filter((dish) => fits(dish.name)),
    stalls: answer.stalls.filter((stall) => fits(stall.name)),
  };
}
