import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyDishCourse,
  classifyVenueTier,
  coursePriorityRank,
  getFoodFamilyKey,
} from "@/features/discover/dishCourse";

test("classifyDishCourse classifies food, dessert, and drink from structured metadata", () => {
  assert.equal(classifyDishCourse({ dishName: "Iced Latte", course: "drink" }), "drink");
  assert.equal(
    classifyDishCourse({ dishName: "Mango Pomelo Sago", course: "dessert & bakery" }),
    "dessert",
  );
  assert.equal(classifyDishCourse({ dishName: "Hainanese Chicken Rice", course: "main" }), "food");
  assert.equal(
    classifyDishCourse({ dishName: "Signature BBT", foodTypeTag: "Bubble Tea, Milk Tea & Teh" }),
    "drink",
  );
  assert.equal(
    classifyDishCourse({ dishName: "Chicken Rice Set", foodTypeTag: "Coffee & Kopi" }),
    "food",
  );
});

test("classifyDishCourse repairs mis-tagged chain drinks, desserts, and savoury dishes", () => {
  // Comma-split DB tags
  assert.equal(
    classifyDishCourse({
      dishName: "M-Yuzu Green Milk Tea",
      venueName: "KOI Thé Jurong Point",
      cuisineTags: ["Bubble Tea", "Milk Tea & Teh"],
    }),
    "drink",
  );
  // Mis-tagged drink at LiHO TEA (tagged as Local Kueh in staging)
  assert.equal(
    classifyDishCourse({
      dishName: "Fresh Milk C with Grass Jelly",
      venueName: "LiHO TEA Jurong Point",
      cuisineTags: ["Local Kueh", "Min Jiang Kueh & Snacks"],
    }),
    "drink",
  );
  // Mis-tagged dessert at Munchi Pancakes & Polar Puffs (tagged as Breakfast & Brunch)
  assert.equal(
    classifyDishCourse({
      dishName: "Homemade Peanut",
      venueName: "Munchi Pancakes Jurong West Hawker Centre",
      cuisineTags: ["Breakfast & Brunch"],
    }),
    "dessert",
  );
  assert.equal(
    classifyDishCourse({
      dishName: "Hello Kitty - Mini (HK2_Mini_05)",
      venueName: "Polar Puffs & Cakes",
      cuisineTags: ["Cakes & Tarts"],
    }),
    "dessert",
  );
  // Savoury overrides: must remain "food" even with wrong DB tags
  assert.equal(
    classifyDishCourse({
      dishName: "R09) Herbal Egg",
      venueName: "Tang Tea House Jurong West",
      cuisineTags: ["Tea & Herbal Drinks"],
    }),
    "food",
  );
  assert.equal(
    classifyDishCourse({
      dishName: "Big Mac",
      venueName: "McDonald's Pioneer Mall",
      cuisineTags: ["Bread", "Toast & Sandwiches"],
    }),
    "food",
  );
  assert.equal(
    classifyDishCourse({
      dishName: "Beancurd Skin 腐竹",
      venueName: "BAK KUT TEH",
    }),
    "food",
  );
  assert.equal(
    classifyDishCourse({
      dishName: "Long Fish Cake",
      venueName: "JIA LE ECONOMY RICE",
    }),
    "food",
  );
});

test("classifyDishCourse falls back to dishName heuristics when metadata is missing", () => {
  assert.equal(classifyDishCourse({ dishName: "Kopi O Kosong" }), "drink");
  assert.equal(classifyDishCourse({ dishName: "Matcha Burnt Cheesecake" }), "dessert");
  assert.equal(classifyDishCourse({ dishName: "Katong Laksa" }), "food");
  assert.equal(coursePriorityRank("food"), 0);
  assert.equal(coursePriorityRank("dessert"), 1);
  assert.equal(coursePriorityRank("drink"), 2);
});

test("classifyVenueTier distinguishes hawker/coffeeshop/food-court stalls from restaurants", () => {
  assert.equal(
    classifyVenueTier({ buildingType: "hawker_centre", venueName: "Ah Hock" }),
    "hawker",
  );
  assert.equal(classifyVenueTier({ buildingType: "coffeeshop", venueName: "Kimly" }), "hawker");
  assert.equal(
    classifyVenueTier({ buildingType: "mall", venueName: "KOI Thé Jurong Point" }),
    "restaurant",
  );
  assert.equal(
    classifyVenueTier({ buildingType: "other", venueName: "Munchi Jurong West Hawker Centre" }),
    "hawker",
  );
});

test("getFoodFamilyKey groups similar dishes together and repairs mis-tagged chains", () => {
  assert.equal(getFoodFamilyKey({ dishName: "Tian Tian Hainanese Chicken Rice" }), "chicken rice");
  assert.equal(getFoodFamilyKey({ dishName: "328 Katong Laksa" }), "laksa");
  assert.equal(getFoodFamilyKey({ dishName: "Big Mac", cuisineTags: ["Bread"] }), "burger");
  assert.equal(
    getFoodFamilyKey({ dishName: "Kani Black Pepper", cuisineTags: ["Zi Char & Seafood"] }),
    "sushi",
  );
  assert.equal(
    getFoodFamilyKey({ dishName: "Special", foodTypeTag: "Mala Xiang Guo" }),
    "mala xiang guo",
  );
});

test("classifyDishCourse reads the Dec 2026 food groups and keeps bread and snacks behind meals", () => {
  assert.equal(
    classifyDishCourse({ dishName: "DC Signature Bundle", foodCategory: "Bakery & Desserts" }),
    "dessert",
  );
  assert.equal(
    classifyDishCourse({ dishName: "Crispy Spring Roll", foodCategory: "Snacks & Sides" }),
    "dessert",
  );
  assert.equal(classifyDishCourse({ dishName: "Iced Lemon Tea", foodCategory: "Drinks" }), "drink");
  assert.equal(classifyDishCourse({ dishName: "Butter Sugar Bread" }), "dessert");
  assert.equal(classifyDishCourse({ dishName: "Kaya Toast" }), "dessert");
  assert.equal(classifyDishCourse({ dishName: "Kaya Toast Set" }), "food");
  assert.equal(
    classifyDishCourse({ dishName: "Hainanese Chicken Rice", foodCategory: "Rice" }),
    "food",
  );
  assert.equal(
    classifyDishCourse({ dishName: "Fried Carrot Cake", foodCategory: "Snacks & Sides" }),
    "food",
  );
  assert.equal(
    classifyDishCourse({ dishName: "Cocoa Bun", foodTypeTag: "Bread & Pastries" }),
    "dessert",
  );
  assert.equal(classifyDishCourse({ dishName: "Teh Peng", foodTypeTag: "Kopi & Teh" }), "drink");
});

test("classifyDishCourse keeps toast and buns as food at breakfast", () => {
  assert.equal(
    classifyDishCourse({ dishName: "Kaya Toast" }, undefined, { breadIsMeal: true }),
    "food",
  );
});
