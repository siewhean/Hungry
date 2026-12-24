import assert from "node:assert/strict";
import test from "node:test";

import { hasMealPicks, keepMealDishes, MIN_MEAL_PICKS } from "./mealPicks";

type Item = { name: string; course?: string; mealScore?: number };
const read = (item: Item) => item;
const names = (items: Item[]) => items.map((item) => item.name);
const picks = (count: number): Item[] =>
  Array.from({ length: count }, (_, index) => ({
    name: `Meal ${index + 1}`,
    course: "Main",
    mealScore: 0.5,
  }));
const kopi: Item = { name: "Iced Kopi" };
const laksa: Item = { name: "Katong Laksa" };

test("with enough meal picks, only they are shown", () => {
  const items = [kopi, laksa, ...picks(MIN_MEAL_PICKS)];
  assert.deepEqual(names(keepMealDishes(items, read)), names(picks(MIN_MEAL_PICKS)));
  assert.equal(hasMealPicks(items), true);
});

test("a few picks lead, then the other main dishes, never the drinks", () => {
  const items = [kopi, laksa, ...picks(2)];
  assert.deepEqual(names(keepMealDishes(items, read)), ["Meal 1", "Meal 2", "Katong Laksa"]);
  assert.equal(hasMealPicks(items), false);
});

test("without picks (an older database) the main dishes stay", () => {
  assert.deepEqual(names(keepMealDishes([kopi, laksa], read)), ["Katong Laksa"]);
});

test("a Dessert or Drinks chip keeps every dish", () => {
  const items = [kopi, laksa, ...picks(MIN_MEAL_PICKS)];
  assert.equal(keepMealDishes(items, read, true).length, items.length);
});
