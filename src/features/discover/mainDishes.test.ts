import assert from "node:assert/strict";
import test from "node:test";

import { readRepoFile } from "@/test/sourceContracts";

import { chipsAskForNonMains, isMainDish, keepMainDishes } from "./mainDishes";

test("proper dishes are mains", () => {
  for (const name of [
    "Chicken Rice",
    "Nasi Lemak",
    "Char Kway Teow",
    "Laksa",
    "Roti Prata",
    "Sweet and Sour Pork",
    "Hokkien Mee",
    "Bak Chor Mee",
    "Carrot Cake",
    "Fried Carrot Cake (Black)",
    "Chai Tow Kway",
    "Radish Cake",
    "Chwee Kueh",
  ]) {
    assert.equal(isMainDish({ name }), true, name);
  }
});

test("unlabelled drinks, desserts and sides are not mains", () => {
  for (const name of [
    "Kopi O",
    "Iced Milo",
    "Teh Tarik",
    "Sugar Cane Juice",
    "Bubble Tea",
    "Chendol",
    "Ice Kachang",
    "Chocolate Cake",
    "Egg Tart",
    "Ice Cream",
    "French Fries",
    "Extra Egg",
    "Plain Rice",
    "Add-on Sausage",
  ]) {
    assert.equal(isMainDish({ name }), false, name);
  }
});

test("a meal with a drink or dessert word in its name stays a main", () => {
  for (const name of [
    "Chicken Rice Set with Iced Tea",
    "Coffee Pork Ribs",
    "Combo with Coke",
    "Bak Kut Teh",
  ]) {
    assert.equal(isMainDish({ name }), true, name);
  }
});

test("a course label wins over the name", () => {
  assert.equal(isMainDish({ name: "Chicken Rice", course: "Side" }), false);
  assert.equal(isMainDish({ name: "Kopi O", course: "Main" }), true);
  assert.equal(isMainDish({ name: "Ice Cream", course: "Dessert & bakery" }), false);
  assert.equal(isMainDish({ name: "Teh", course: "Drink" }), false);
});

test("an empty name stays in", () => {
  assert.equal(isMainDish({ name: "  " }), true);
});

test("keepMainDishes drops non-mains and keeps order", () => {
  const items = [{ name: "Kopi" }, { name: "Nasi Lemak" }, { name: "Chendol" }, { name: "Laksa" }];
  assert.deepEqual(
    keepMainDishes(items, (item) => item).map((item) => item.name),
    ["Nasi Lemak", "Laksa"],
  );
});

test("keepMainDishes keeps everything when a dessert or drinks chip is on", () => {
  const items = [{ name: "Kopi" }, { name: "Nasi Lemak" }];
  assert.equal(keepMainDishes(items, (item) => item, true).length, 2);
});

test("keepMainDishes never leaves a list empty", () => {
  const items = [{ name: "Kopi" }, { name: "Chendol" }];
  assert.equal(keepMainDishes(items, (item) => item).length, 2);
});

test("only the dessert and drinks chips ask for non-mains", () => {
  assert.equal(chipsAskForNonMains(["dessert"]), true);
  assert.equal(chipsAskForNonMains(["spicy", "drinks"]), true);
  assert.equal(chipsAskForNonMains(["spicy", "halal", "noodles"]), false);
  assert.equal(chipsAskForNonMains([]), false);
});

test("Home filters its dish rows and catalogue pages through the main-dish rules", () => {
  const source = readRepoFile("src/app/screens/discover/DiscoverHomeScreen.tsx");
  assert.match(source, /chipsAskForNonMains\(deferredDiscoverChipIds\)/);
  assert.match(source, /keepMainDishes\(\s*supabaseDiscoverBites\.filter\(inArea\)/);
  // Every food-first catalogue rail goes through appendRankedPagesTail, which drops non-mains.
  assert.match(source, /coursePolicy === "foodFirst" && !showsNonMains/);
  assert.match(source, /rawPage\.filter\(\(bite\) => isMainDish\(\{ name: bite\.dishName \}\)\)/);
});
