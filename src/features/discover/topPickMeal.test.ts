import assert from "node:assert/strict";
import test from "node:test";

import type { MealSlot } from "@/features/discover/mealTime";
import { isTopPickMeal, topPickMealSlot } from "@/features/discover/topPickMeal";
import { dishes } from "@/lib/services/mock/data";

const at = (time: string) => new Date(`2026-12-24T${time}:00+08:00`);
const slots: MealSlot[] = ["breakfast", "lunch", "dinner", "supper"];
const matches = (dishName: string) =>
  slots.filter((slot) => isTopPickMeal({ dishName, venueName: "" }, undefined, slot));

test("Top 3 switches at Singapore boundaries and keeps the overnight window fixed", () => {
  for (const [time, expected] of Object.entries({
    "04:59": "supper",
    "05:00": "breakfast",
    "10:59": "breakfast",
    "11:00": "lunch",
    "16:59": "lunch",
    "17:00": "dinner",
    "21:59": "dinner",
    "22:00": "supper",
    "23:59": "supper",
    "00:00": "supper",
  })) {
    assert.equal(topPickMealSlot(at(time), {}), expected, time);
  }
  assert.equal(topPickMealSlot(at("22:00"), { dinner: "21:45" }), "supper");
  assert.equal(topPickMealSlot(at("04:59"), { breakfast: "05:00" }), "supper");
  assert.equal(topPickMealSlot(at("05:00"), { supper: "04:55" }), "breakfast");
  assert.equal(topPickMealSlot(at("05:00"), { lunch: "05:10" }), "breakfast");
  assert.equal(topPickMealSlot(at("16:30"), { dinner: "17:00" }), "dinner");
  assert.equal(topPickMealSlot(at("21:59"), { supper: "22:00" }), "dinner");
});

test("recognises named Singapore meals, including bilingual and late-night staples", () => {
  assert.deepEqual(matches("Kaya Toast with Eggs"), ["breakfast"]);
  assert.deepEqual(matches("Chwee Kueh"), ["breakfast"]);
  assert.deepEqual(matches("Hainanese Chicken Rice"), ["lunch", "dinner"]);
  assert.deepEqual(matches("Lunch Chicken Rice (1 pax)"), ["lunch"]);
  assert.deepEqual(matches("Dinner Laksa"), ["dinner"]);
  assert.deepEqual(matches("Supper Prata"), ["supper"]);
  assert.deepEqual(matches("烧肉饭"), ["lunch", "dinner"]);
  assert.deepEqual(matches("Sliced Fish Soup"), ["lunch", "dinner", "supper"]);
  assert.deepEqual(matches("Bak Kut Teh"), ["lunch", "dinner", "supper"]);
  assert.deepEqual(matches("Minced Pork Noodles"), ["lunch", "dinner", "supper"]);
  assert.deepEqual(matches("Egg Prata"), slots);
  assert.deepEqual(matches("Fish Porridge"), slots);
});

test("never promotes drinks, sides, treats, party items or unclassified names to fill a slot", () => {
  for (const name of [
    "Golden Bubble Milk Tea",
    "Bubur Cha Cha",
    "Black Glutinous Rice Porridge",
    "Kaya Toast Latte",
    "Mixed Floss Combo",
    "Sassy Sam (Value Bundle)",
    "Korean Rice Cake",
    "Nasi Lemak Birthday Cake",
    "Salted Egg Prata Ice Cream",
    "Chicken Rice Family Set",
    "Laksa for Two",
    "Fried Rice (4 pax)",
    "Chicken Rice Chilli Sauce",
    "Add-on Noodles",
    "Plain Rice",
    "Premium Special",
    "Soup",
    "Rice",
    "鸡饭蛋糕",
    "",
  ])
    assert.deepEqual(matches(name), [], name);
});

test("explicit side, bakery and drink evidence overrides savoury keywords", () => {
  const bite = { dishName: "Chicken Rice", venueName: "Chicken Rice" };
  assert.equal(isTopPickMeal({ ...bite, course: "Side" }, undefined, "lunch"), false);
  assert.equal(
    isTopPickMeal({ ...bite, foodCategory: "Bakery & Desserts" }, undefined, "lunch"),
    false,
  );
  assert.equal(isTopPickMeal(bite, { ...dishes[0]!, course: "Drink" }, "lunch"), false);
  assert.equal(
    isTopPickMeal(
      { ...bite, dishName: "House Special", foodTypeTag: "Chicken Rice" },
      undefined,
      "lunch",
    ),
    false,
  );
});

test("Pioneer meal sets qualify at lunch and dinner without admitting bundles or drinks", () => {
  assert.deepEqual(matches("Signature Ayam Penyet Set"), ["lunch", "dinner"]);
  assert.deepEqual(matches("Ayam Penyet Family Bundle"), []);
  assert.deepEqual(matches("ICED SOY LATTE 豆浆拿铁 (冰)"), []);
  assert.deepEqual(matches("Ayam Penyet Sauce"), []);
});

test("structured DB classification precedence overrides client regex fallback", () => {
  const quirkyDish = {
    ...dishes[0]!,
    name: "House Special",
    mealSlots: ["lunch", "dinner"] as ("breakfast" | "lunch" | "dinner" | "supper")[],
    isStandaloneMeal: true,
    isSharingBundle: false,
    mealClassificationSource: "manual" as const,
    mealClassificationConfidence: 1,
  };
  assert.equal(
    isTopPickMeal({ dishName: "House Special", venueName: "Test Stall" }, quirkyDish, "lunch"),
    true,
  );
  assert.equal(
    isTopPickMeal({ dishName: "House Special", venueName: "Test Stall" }, quirkyDish, "breakfast"),
    false,
  );

  // Manual exclusion overrides savoury regex match.
  const excludedChickenRice = {
    ...dishes[0]!,
    name: "Chicken Rice",
    mealSlots: ["lunch", "dinner"] as ("breakfast" | "lunch" | "dinner" | "supper")[],
    isStandaloneMeal: false,
    isSharingBundle: false,
    mealClassificationSource: "manual" as const,
  };
  assert.equal(
    isTopPickMeal({ dishName: "Chicken Rice", venueName: "Stall" }, excludedChickenRice, "lunch"),
    false,
  );

  // catalog_verified and auto_high_conf (>= 0.80) are authoritative; low-conf falls back to regex.
  assert.equal(
    isTopPickMeal(
      { dishName: "Chef Surprise", venueName: "Stall" },
      { ...quirkyDish, mealClassificationSource: "catalog_verified" },
      "dinner",
    ),
    true,
  );
  assert.equal(
    isTopPickMeal(
      { dishName: "Chef Surprise", venueName: "Stall" },
      {
        ...quirkyDish,
        mealClassificationSource: "auto_high_conf",
        mealClassificationConfidence: 0.85,
      },
      "dinner",
    ),
    true,
  );
  assert.equal(
    isTopPickMeal(
      { dishName: "Chef Surprise", venueName: "Stall" },
      { ...quirkyDish, mealClassificationSource: "heuristic", mealClassificationConfidence: 0.6 },
      "dinner",
    ),
    false,
  );
});

test("excludes bakery sweet rice rolls, drink pouches, and non-savory items from treat chains", () => {
  for (const slot of slots) {
    assert.equal(
      isTopPickMeal(
        { dishName: "Chocolate Rice Roll", venueName: "Polar Puffs & Cakes", foodTypeTag: "Rice" },
        undefined,
        slot,
      ),
      false,
    );
    assert.equal(
      isTopPickMeal(
        { dishName: "Thai Tea Soy Milk Pouch", venueName: "Mr Bean", foodTypeTag: "Thai" },
        undefined,
        slot,
      ),
      false,
    );
  }
  assert.equal(
    isTopPickMeal(
      { dishName: "Kaya Pandan Roll", venueName: "Four Leaves", course: "Main" },
      undefined,
      "lunch",
    ),
    false,
  );
  // Genuine savoury meal at a bakery chain remains eligible.
  assert.equal(
    isTopPickMeal(
      { dishName: "Chicken Pie", venueName: "Polar Puffs & Cakes", course: "Main" },
      undefined,
      "lunch",
    ),
    true,
  );
});
