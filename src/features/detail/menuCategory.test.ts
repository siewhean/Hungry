import assert from "node:assert/strict";
import test from "node:test";

import {
  ADD_ONS_CATEGORY,
  activeSectionIndex,
  allListedFoodHalal,
  compareMenuCategories,
  countMenuSectionRows,
  groupMenuSections,
  inferDishCategory,
  isHalalCertifiedStall,
  menuSectionRowKey,
  OTHER_DISHES_SECTION,
  POPULAR_SECTION,
  rowsThroughSection,
  shouldShowMenuSections,
  sliceMenuSections,
  tidyFoodType,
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

test("R4-STALL-11: a free-text availability flag does not create a category", () => {
  assert.equal(
    inferDishCategory(dishOf({ availabilityFlags: ["Fresh Catch Daily"] })),
    OTHER_DISHES_SECTION,
  );
  assert.equal(
    inferDishCategory(dishOf({ availabilityFlags: ["seasonal", "sold_out"] })),
    OTHER_DISHES_SECTION,
  );
});

test("an owner's section still wins, then name-based categories", () => {
  assert.equal(
    inferDishCategory(dishOf({ name: "Chicken Rice", availabilityFlags: ["section:Mains"] })),
    "Mains",
  );
  assert.equal(inferDishCategory(dishOf({ name: "Chicken Rice" })), "Rice");
  // Must-order no longer moves a dish out of its own section: Popular is pinned on top instead.
  assert.equal(inferDishCategory(dishOf({ name: "Kopi", mustOrder: true })), "Drinks");
});

test("R4-STALL-18: toppings and '+' priced extras are Add-ons, listed last", () => {
  assert.equal(
    inferDishCategory(dishOf({ name: "Fudge or Fruit Topping", price: 1 })),
    ADD_ONS_CATEGORY,
  );
  assert.equal(
    inferDishCategory(dishOf({ name: "Earle's Butter", priceRange: "+1" })),
    ADD_ONS_CATEGORY,
  );
  // A real dish with "extra" in its name and a real price is not an add-on.
  assert.equal(
    inferDishCategory(dishOf({ name: "Extra Large Laksa", price: 8 })),
    OTHER_DISHES_SECTION,
  );
  const sorted = [ADD_ONS_CATEGORY, "Mains", "Drinks", "Rice"].sort(compareMenuCategories);
  assert.deepEqual(sorted, ["Rice", "Drinks", "Mains", ADD_ONS_CATEGORY]);
});

test("the catalogue food type places a dish before any name rule, tidied", () => {
  assert.equal(
    inferDishCategory(dishOf({ name: "Kopi O", foodTypeTag: "Kopi & Teh" })),
    "Kopi & Teh",
  );
  assert.equal(
    inferDishCategory(dishOf({ name: "Chicken Pie", foodTypeTag: "Bread & Pastries" })),
    "Bread & Pastries",
  );
  // "(Other)" is dropped and types that mean a name section fold into it.
  assert.equal(tidyFoodType("Noodles (Other)"), "Noodles");
  assert.equal(tidyFoodType("Rice Dishes (Other)"), "Rice");
  assert.equal(tidyFoodType("Chicken Dishes"), "Chicken");
  assert.equal(tidyFoodType("  Kaya   Toast "), "Kaya Toast");
  // Catch-all types give no section, so the name rules decide.
  for (const empty of ["", "Other", "Unknown", undefined])
    assert.equal(tidyFoodType(empty), undefined);
  assert.equal(inferDishCategory(dishOf({ name: "Fried Rice", foodTypeTag: "Other" })), "Rice");
  // The owner's own section still wins over the catalogue.
  assert.equal(
    inferDishCategory(dishOf({ foodTypeTag: "Coffee", availabilityFlags: ["section:Hot drinks"] })),
    "Hot drinks",
  );
  assert.equal(inferDishCategory(dishOf({ foodTypeTag: "Sauces & Add-ons" })), ADD_ONS_CATEGORY);
});

test("sections: Popular, owner sections in menu order, catalogue then name sections, Add-ons last", () => {
  const dishes = [
    dishOf({ id: "a", name: "Teh Tarik", foodTypeTag: "Kopi & Teh" }),
    dishOf({ id: "b", name: "Signature Laksa", availabilityFlags: ["section:House specials"] }),
    dishOf({ id: "c", name: "Kaya Toast Set", foodTypeTag: "Kaya Toast", mustOrder: true }),
    dishOf({ id: "d", name: "Kopi C", foodTypeTag: "Kopi & Teh" }),
    dishOf({ id: "e", name: "Egg", priceRange: "+1" }),
    dishOf({ id: "f", name: "Mee Goreng" }),
    dishOf({ id: "g", name: "Mystery", availabilityFlags: ["section:Breakfast"] }),
    dishOf({ id: "h", name: "Something" }),
  ];
  const sections = groupMenuSections(dishes);
  assert.deepEqual(
    sections.map((section) => section.title),
    [
      POPULAR_SECTION,
      "House specials",
      "Breakfast",
      "Noodles",
      "Kopi & Teh",
      "Kaya Toast",
      OTHER_DISHES_SECTION,
      ADD_ONS_CATEGORY,
    ],
  );
  assert.deepEqual(
    sections[0].dishes.map((dish) => dish.id),
    ["c"],
  );
  assert.equal(sections[0].pinned, true);
  // The popular dish also stays in its own section, and its row keys never collide.
  const keys = sections.flatMap((section) =>
    section.dishes.map((dish) => menuSectionRowKey(section.key, dish.id)),
  );
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(countMenuSectionRows(sections), dishes.length + 1);
  assert.equal(shouldShowMenuSections(sections), true);
});

test("dishes keep the caller's order inside a section", () => {
  const sections = groupMenuSections(
    [
      dishOf({ id: "2", name: "Kopi", foodTypeTag: "Kopi & Teh" }),
      dishOf({ id: "1", name: "Bandung", foodTypeTag: "Kopi & Teh" }),
    ],
    { compareDishes: (left, right) => left.name.localeCompare(right.name) },
  );
  assert.deepEqual(
    sections[0].dishes.map((dish) => dish.id),
    ["1", "2"],
  );
});

test("an empty menu has no sections, and one section shows no bar or headers", () => {
  assert.deepEqual(groupMenuSections([]), []);
  const single = groupMenuSections([
    dishOf({ id: "1", name: "Kopi", foodTypeTag: "Kopi & Teh" }),
    dishOf({ id: "2", name: "Teh", foodTypeTag: "Kopi & Teh" }),
  ]);
  assert.equal(single.length, 1);
  assert.equal(shouldShowMenuSections(single), false);
  // A menu that is all must-order gets no Popular copy of itself.
  const allPopular = groupMenuSections([
    dishOf({ id: "1", name: "Kopi", mustOrder: true }),
    dishOf({ id: "2", name: "Teh", mustOrder: true }),
  ]);
  assert.deepEqual(
    allPopular.map((section) => section.title),
    ["Drinks"],
  );
});

test("a sold-out stall's pick is not popular; an owner section called Popular is not doubled", () => {
  const sections = groupMenuSections([
    dishOf({ id: "1", name: "Laksa", availabilityFlags: ["featured", "sold_out"] }),
    dishOf({ id: "2", name: "Kopi", availabilityFlags: ["featured"] }),
    dishOf({ id: "3", name: "Mee" }),
  ]);
  assert.deepEqual(
    sections[0].dishes.map((dish) => dish.id),
    ["2"],
  );
  const owned = groupMenuSections([
    dishOf({ id: "1", name: "Laksa", mustOrder: true, availabilityFlags: ["section:Popular"] }),
    dishOf({ id: "2", name: "Mee" }),
  ]);
  assert.deepEqual(
    owned.map((section) => section.title),
    ["Popular", "Noodles"],
  );
});

test("the page draws sections a batch at a time and can draw through a section to jump", () => {
  const sections = groupMenuSections([
    dishOf({ id: "1", name: "Fried Rice" }),
    dishOf({ id: "2", name: "Nasi Lemak" }),
    dishOf({ id: "3", name: "Mee Pok" }),
    dishOf({ id: "4", name: "Kopi" }),
  ]);
  const shown = sliceMenuSections(sections, 3);
  assert.deepEqual(
    shown.map((section) => [section.title, section.dishes.length]),
    [
      ["Rice", 2],
      ["Noodles", 1],
    ],
  );
  assert.equal(rowsThroughSection(sections, "section:drinks"), 4);
  assert.equal(rowsThroughSection(sections, "section:rice"), 2);
});

test("the active section is the last one scrolled up to the header", () => {
  assert.equal(activeSectionIndex([100, 400, 900], 50), -1);
  assert.equal(activeSectionIndex([100, 400, 900], 100), 0);
  assert.equal(activeSectionIndex([100, 400, 900], 650), 1);
  assert.equal(activeSectionIndex([100, 400, 900], 5000), 2);
});

test("halal: the green tag needs the stall's own tag; the dish note needs a complete menu", () => {
  assert.equal(isHalalCertifiedStall(["halal"]), true);
  assert.equal(isHalalCertifiedStall(["Halal "]), true);
  assert.equal(isHalalCertifiedStall(undefined), false);
  const food = [
    dishOf({ id: "1", name: "Nasi Lemak", dietaryFlags: ["halal"] }),
    dishOf({ id: "2", name: "Mee Rebus", dietaryFlags: ["halal"] }),
    dishOf({ id: "3", name: "Satay", dietaryFlags: ["halal"] }),
    dishOf({ id: "4", name: "Teh Tarik", dietaryFlags: [] }),
  ];
  assert.equal(allListedFoodHalal(food, true), true);
  assert.equal(allListedFoodHalal(food, false), false);
  assert.equal(allListedFoodHalal(food.slice(0, 2), true), false);
  assert.equal(
    allListedFoodHalal([...food, dishOf({ id: "5", name: "Char Siew", dietaryFlags: [] })], true),
    false,
  );
});
