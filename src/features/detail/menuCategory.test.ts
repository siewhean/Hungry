import assert from "node:assert/strict";
import test from "node:test";

import {
  OTHER_MENU_SECTION,
  compareMenuCategories,
  extractMenuSections,
  getMenuSection,
  inferDishCategory,
} from "@/features/detail/menuCategory";
import type { DishDetail } from "@/types/domain";

const dishOf = (overrides: Partial<DishDetail>) =>
  ({
    id: "d",
    name: "Dish",
    price: 5,
    priceRange: "",
    availabilityFlags: [],
    dietaryFlags: [],
    mustOrder: false,
    ...overrides,
  }) as unknown as DishDetail;

test("R4-STALL-11: free-text availability flags and dish names never fabricate preset categories", () => {
  assert.equal(getMenuSection(dishOf({ availabilityFlags: ["Fresh Catch Daily"] })), undefined);
  assert.equal(getMenuSection(dishOf({ availabilityFlags: ["seasonal", "sold_out"] })), undefined);
  assert.equal(inferDishCategory(dishOf({ name: "Chicken Rice" })), "");
  assert.equal(inferDishCategory(dishOf({ name: "Seafood Hor Fun" })), "");
  assert.equal(inferDishCategory(dishOf({ name: "Kopi", mustOrder: true })), "");
});

test("extractMenuSections preserves actual menu section headers in order and places unsectioned dishes under Other", () => {
  const dishes = [
    dishOf({ id: "1", name: "Laksa", availabilityFlags: ["section:Signature Noodles"] }),
    dishOf({ id: "2", name: "Iced Teh", availabilityFlags: ["section:Beverages"] }),
    dishOf({ id: "3", name: "Mee Siam", availabilityFlags: ["section:signature noodles"] }),
    dishOf({ id: "4", name: "Kaya Toast", availabilityFlags: [] }),
  ];

  const extracted = extractMenuSections(dishes);
  assert.equal(extracted.hasSections, true);
  assert.deepEqual(extracted.sections, ["Signature Noodles", "Beverages", OTHER_MENU_SECTION]);
  assert.deepEqual(extracted.sectionByDishId, {
    "1": "Signature Noodles",
    "2": "Beverages",
    "3": "Signature Noodles",
    "4": "Other",
  });
});

test("extractMenuSections returns empty sections when no dish has an extracted section", () => {
  const dishes = [
    dishOf({ id: "1", name: "Chicken Rice" }),
    dishOf({ id: "2", name: "Seafood Soup" }),
  ];
  const extracted = extractMenuSections(dishes);
  assert.equal(extracted.hasSections, false);
  assert.deepEqual(extracted.sections, []);
  assert.deepEqual(extracted.sectionByDishId, {});
});

test("compareMenuCategories sorts by natural menu order with Other last", () => {
  const order = ["Mains", "Beverages", "Desserts"];
  const sorted = [OTHER_MENU_SECTION, "Beverages", "Desserts", "Mains"].sort((a, b) =>
    compareMenuCategories(a, b, order),
  );
  assert.deepEqual(sorted, ["Mains", "Desserts", "Beverages", OTHER_MENU_SECTION]);
});

test("sections of the same kind keep the menu's own order, and unknown ones come before Other", () => {
  const order = ["Noodles", "Rice"];
  assert.ok(compareMenuCategories("Noodles", "Rice", order) < 0);
  assert.ok(compareMenuCategories("Rice", "Noodles", order) > 0);
  assert.ok(compareMenuCategories("Rice", "Curry", order) < 0, "a listed section leads");
  assert.ok(compareMenuCategories("Curry", "Rice", order) > 0);
  assert.ok(compareMenuCategories("Curry", "Rice") < 0, "without an order it is by name");
  assert.equal(compareMenuCategories("Rice", "Rice", order), 0);
  assert.ok(compareMenuCategories("Uncle's Corner", OTHER_MENU_SECTION) < 0);
  assert.ok(compareMenuCategories(OTHER_MENU_SECTION, "Uncle's Corner") > 0);
  assert.ok(compareMenuCategories("Drinks", "Uncle's Corner") < 0);
});
