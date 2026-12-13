import assert from "node:assert/strict";
import test from "node:test";
import {
  inferDishCategory,
  compareMenuCategories,
  ALL_MENU_CATEGORY,
} from "@/features/detail/menuCategory";
import type { DishDetail } from "@/types/domain";

test("dishes without explicit merchant flags are accurately sectioned into primary courses", () => {
  const dishes = [
    { id: "1", name: "Roasted Pepper Burger", course: "Main", availabilityFlags: [] },
    { id: "2", name: "Iced Latte", course: "Drink", availabilityFlags: [] },
    { id: "3", name: "Chocolate Lava Cake", course: "Dessert & bakery", availabilityFlags: [] },
    { id: "4", name: "Truffle Fries", course: "Side", availabilityFlags: [] },
    { id: "5", name: "Seafood Hor Fun", course: "Main", availabilityFlags: [] },
    { id: "6", name: "Hainanese Chicken Rice", course: "Main", availabilityFlags: [] },
  ] as unknown as DishDetail[];

  const categories = dishes.map((d) => inferDishCategory(d));
  assert.equal(categories[0], "Burgers");
  assert.equal(categories[1], "Drinks");
  assert.equal(categories[2], "Dessert");
  assert.equal(categories[3], "Sides");
  assert.equal(categories[4], "Noodles");
  assert.equal(categories[5], "Rice");
});
