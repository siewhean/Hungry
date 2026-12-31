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
    "Mango Sticky Rice",
    "Thai Mango-Sticky Rice",
    "Sticky Rice with Fresh Mango",
    "Durian Glutinous Rice",
    "芒果糯米饭",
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

test("A2: enforces all 12 Singapore meal regression cases (including auto_high_conf tea tin veto)", () => {
  // Exclusions (even if automated prediction says standalone breakfast at 0.93)
  assert.equal(
    isTopPickMeal(
      { dishName: "English Breakfast Tea Tin", venueName: "The Coffee Bean & Tea Leaf" },
      {
        ...dishes[0]!,
        name: "English Breakfast Tea Tin",
        isStandaloneMeal: true,
        isSharingBundle: false,
        mealSlots: ["breakfast"],
        mealClassificationSource: "auto_high_conf",
        mealClassificationConfidence: 0.93,
      },
      "breakfast",
    ),
    false,
  );
  for (const excluded of [
    "English Breakfast Tea Tin",
    "Chicken Rice Paste",
    "Frozen Laksa Kit",
    "Milo Dinosaur",
    "Family Feast for Six",
    "Additional Rice",
  ]) {
    assert.deepEqual(matches(excluded), [], `Expected excluded: ${excluded}`);
  }

  // Inclusions
  assert.equal(
    isTopPickMeal(
      { dishName: "Breakfast Tea with Toast Set", venueName: "Kopitiam" },
      undefined,
      "breakfast",
    ),
    true,
  );
  assert.deepEqual(matches("Chicken Rice with Chilli Paste"), ["lunch", "dinner"]);
  assert.deepEqual(matches("Laksa"), ["lunch", "dinner", "supper"]);
  assert.deepEqual(matches("Fishball Noodle Set with Drink"), ["lunch", "dinner", "supper"]);
  assert.deepEqual(matches("Individual Bento Set"), ["lunch", "dinner"]);
  assert.deepEqual(matches("Fried Rice"), ["lunch", "dinner", "supper"]);
});

test("A2: rejects null, NaN, and out-of-range auto_high_conf confidence and enforces hierarchy fields", () => {
  const baseDish = {
    ...dishes[0]!,
    name: "Chef Surprise",
    isStandaloneMeal: true,
    isSharingBundle: false,
    mealSlots: ["lunch"] as ("breakfast" | "lunch" | "dinner" | "supper")[],
    mealClassificationSource: "auto_high_conf" as const,
  };
  for (const badConf of [undefined, Number.NaN, -0.1, 1.5, 0.79]) {
    assert.equal(
      isTopPickMeal(
        { dishName: "Chef Surprise", venueName: "Test Stall" },
        { ...baseDish, mealClassificationConfidence: badConf },
        "lunch",
      ),
      false,
      `Expected bad conf rejected: ${String(badConf)}`,
    );
  }

  const verifiedDish = {
    ...dishes[0]!,
    name: "Laksa",
    isStandaloneMeal: true,
    isSharingBundle: false,
    mealSlots: ["lunch"] as ("breakfast" | "lunch" | "dinner" | "supper")[],
    mealClassificationSource: "manual" as const,
  };
  for (const override of [
    { classificationReviewStatus: "rejected" as const },
    { productType: "grocery" as const },
    { productType: "beverage" as const },
    { courseType: "side" as const },
    { servingType: "family" as const },
    { preparationState: "frozen" as const },
  ]) {
    assert.equal(
      isTopPickMeal(
        { dishName: "Laksa", venueName: "Test Stall" },
        { ...verifiedDish, ...override },
        "lunch",
      ),
      false,
      `Expected rejected by hierarchy: ${JSON.stringify(override)}`,
    );
  }
});

test("Gate 2 & 4 fixes block bare rice, large sharing pizzas, side baskets, and bakery snacks while recovering sauces and SG mains", () => {
  const autoDish = (name: string, slots: ("breakfast" | "lunch" | "dinner" | "supper")[]) => ({
    ...dishes[0]!,
    name,
    isStandaloneMeal: true,
    isSharingBundle: false,
    mealSlots: slots,
    mealClassificationSource: "auto_high_conf" as const,
    mealClassificationConfidence: 0.88,
  });

  // FP guards (including auto_high_conf)
  assert.equal(
    isTopPickMeal(
      { dishName: "Rice", venueName: "TANYU 313@somerset" },
      autoDish("Rice", ["lunch", "dinner"]),
      "lunch",
    ),
    false,
  );
  assert.equal(
    isTopPickMeal(
      { dishName: 'Romano Margherita Pizza (Large 12")', venueName: "Domino's Pizza" },
      autoDish('Romano Margherita Pizza (Large 12")', ["lunch", "dinner"]),
      "dinner",
    ),
    false,
  );
  assert.equal(
    isTopPickMeal(
      { dishName: "Pork Siew Mai (4pcs)", venueName: "Nanyang Old Coffee" },
      autoDish("Pork Siew Mai (4pcs)", ["breakfast", "lunch", "dinner", "supper"]),
      "breakfast",
    ),
    false,
  );
  assert.equal(
    isTopPickMeal(
      { dishName: "Korean Kimchi Xiao Long Bao", venueName: "Paradise Dynasty" },
      autoDish("Korean Kimchi Xiao Long Bao", ["lunch", "dinner"]),
      "lunch",
    ),
    false,
  );
  assert.equal(
    isTopPickMeal(
      { dishName: "Pizza Hawaiian", venueName: "Pullman Bakery" },
      autoDish("Pizza Hawaiian", ["lunch", "dinner"]),
      "lunch",
    ),
    false,
  );
  assert.equal(
    isTopPickMeal({ dishName: "Chilli Sauce", venueName: "Stall" }, undefined, "lunch"),
    false,
  );

  // Recall fixes (real mains with sauces + SG/Asian/Western dishes)
  for (const name of [
    "Hainanese Cutlet w/ Sweet & Sour Sauce 海南酸甜扒饭",
    "Beef Steak with Garlic Butter Sauce",
    "Chicken Mushroom Aglio Olio",
    "Beef Biriyani (Basumathi Rice)",
    "Hand-Pulled Beef La Mian",
    "Rigatoni (7-8pcs meatballs)",
    "Fish Fillet Set",
    "Creamy Clam Chowder",
    "Half Spring Chicken (A-La Carte)",
  ]) {
    assert.equal(
      isTopPickMeal({ dishName: name, venueName: "Stall" }, undefined, "lunch"),
      true,
      `Expected lunch main: ${name}`,
    );
  }
  assert.equal(
    isTopPickMeal(
      { dishName: "Wild Mushrooms Omelette", venueName: "Cafe" },
      undefined,
      "breakfast",
    ),
    true,
  );
  // Zi-char communal sharing sizes vs individual staple sizes
  assert.equal(
    isTopPickMeal(
      { dishName: "Marmite Pork Chop 妈密酱煎猪扒 Small 小", venueName: "Pung Pung Kitchen" },
      undefined,
      "lunch",
    ),
    false,
  );
  assert.equal(
    isTopPickMeal(
      { dishName: "Fried Rice Small 小", venueName: "Pung Pung Kitchen" },
      undefined,
      "lunch",
    ),
    true,
  );
  // Heuristic vegan/main dishes (recovered 22/22 vegan lunch/dinner scenarios)
  const heuristicDish = (name: string) => ({
    ...dishes[0]!,
    name,
    isStandaloneMeal: true,
    isSharingBundle: false,
    mealSlots: ["lunch", "dinner"] as ("breakfast" | "lunch" | "dinner" | "supper")[],
    mealClassificationSource: "heuristic" as const,
  });
  assert.equal(
    isTopPickMeal(
      { dishName: "Plant-Based WHOPPER®", venueName: "Burger King" },
      heuristicDish("Plant-Based WHOPPER®"),
      "lunch",
    ),
    true,
  );
  assert.equal(
    isTopPickMeal(
      { dishName: "Plant-based Karubi Don", venueName: "Yakiniku Like" },
      heuristicDish("Plant-based Karubi Don"),
      "dinner",
    ),
    true,
  );
  assert.equal(
    isTopPickMeal({ dishName: "Zinger", venueName: "KFC" }, heuristicDish("Zinger"), "lunch"),
    true,
  );
  // Generalizable SG/Asian/Western meal patterns (Gate #2 recall)
  for (const name of [
    "Hotplate Prime Sirloin Steak w Garlic Butter Sauce",
    "Steam rice, 2Veg, Chicken masala, Rasam, Yogurt, Sweet, Appalam",
    "Sambar Rice",
    "Nasi Ikan Penyet",
    "Gyu Don",
    "Chicken Pepper Yakiudon",
    "Caesar Salad",
    "Famous Star Combo",
    "Thai Soup Set",
    "Argentina Gorina GF Ribeye 200gm",
    "江戸前スペシャル 寿司盛り合せ",
    "Chicken Leg and Egg with Sticky Rice",
    "Signature Thai Basil Chicken with Rice & Egg",
  ]) {
    assert.equal(
      isTopPickMeal({ dishName: name, venueName: "Stall" }, undefined, "lunch"),
      true,
      `Expected generalizable main: ${name}`,
    );
  }
  // Ensure negative guards still hold
  for (const excluded of [
    "Family Star Combo for 4",
    "Chicken Rice Paste",
    "Garlic Butter Sauce",
    "Extra Rice",
  ]) {
    assert.equal(
      isTopPickMeal({ dishName: excluded, venueName: "Stall" }, undefined, "lunch"),
      false,
      `Expected still excluded: ${excluded}`,
    );
  }
});

test("Phase C-Fix4: rejects multi-person sharing descriptions and accepts chicken leg / sweet & sour pork", () => {
  const autoPasta = {
    ...dishes[0]!,
    name: "Chilled Seaweed Pasta",
    description: "<p>For 2 portions.</p>",
    isStandaloneMeal: true,
    isSharingBundle: false,
    mealSlots: ["lunch", "dinner"] as ("breakfast" | "lunch" | "dinner" | "supper")[],
    mealClassificationSource: "auto_high_conf" as const,
    mealClassificationConfidence: 0.9,
  };
  assert.equal(
    isTopPickMeal({ dishName: "Chilled Seaweed Pasta", venueName: "Hotel" }, autoPasta, "lunch"),
    false,
  );
  // Fallback path rejects explicit sharing descriptions
  for (const desc of [
    "<p>For 2 portions.</p>",
    "Suitable for 5 pax. Comes with rice.",
    "Good for 3-4 persons",
    "Serves 2.",
  ]) {
    assert.equal(
      isTopPickMeal(
        { dishName: "Chicken Rice", venueName: "Stall" },
        { ...dishes[0]!, description: desc, mealClassificationSource: "heuristic" },
        "lunch",
      ),
      false,
      `Expected sharing description excluded: ${desc}`,
    );
  }
  // Single-person descriptions and manual override remain allowed
  for (const desc of ["For 1 pax.", "Serves 1", "Prepared fresh daily"]) {
    assert.equal(
      isTopPickMeal(
        { dishName: "Chicken Rice", venueName: "Stall" },
        { ...dishes[0]!, description: desc, mealClassificationSource: "heuristic" },
        "lunch",
      ),
      true,
      `Expected single-serving description allowed: ${desc}`,
    );
  }
  // Per 2026-12-29 audit: even manual/merchant/catalog_verified upstream labels cannot bypass
  // an explicit multi-person sharing description ("For 2 portions.").
  assert.equal(
    isTopPickMeal(
      { dishName: "Chilled Seaweed Pasta", venueName: "Hotel" },
      { ...autoPasta, mealClassificationSource: "manual" },
      "lunch",
    ),
    false,
  );
  // Truncated SG mains & Chinese sweet & sour pork qualify
  for (const name of [
    "8314D Chicken Leg and Egg with Sticky Ri",
    "Sweet & Sour Pork 咕噜肉",
    "Sweet and Sour Chicken",
  ]) {
    assert.equal(
      isTopPickMeal({ dishName: name, venueName: "Stall" }, undefined, "lunch"),
      true,
      `Expected SG main included: ${name}`,
    );
    assert.equal(
      isTopPickMeal({ dishName: name, venueName: "Stall" }, undefined, "dinner"),
      true,
      `Expected SG main included for dinner: ${name}`,
    );
  }
});

test("structured sharing evidence vetoes a main even without a meal source", () => {
  const dish = dishes.find((d) => d.id === "dish-laksa")!;
  const bite = { dishName: dish.name, venueName: dish.venueName };
  assert.equal(isTopPickMeal(bite, dish, "lunch"), true);
  assert.equal(isTopPickMeal(bite, { ...dish, portionType: "sharing" }, "lunch"), false);
  assert.equal(isTopPickMeal(bite, { ...dish, isSharingBundle: true }, "lunch"), false);
});

test("upstream manual/merchant/catalog_verified classifications cannot bypass drink or sharing vetoes", () => {
  const baseDish = {
    ...dishes[0]!,
    isStandaloneMeal: true,
    isSharingBundle: false,
    mealSlots: ["lunch"] as ("breakfast" | "lunch" | "dinner" | "supper")[],
    mealClassificationConfidence: 1,
  };
  for (const source of ["manual", "merchant", "catalog_verified", "auto_high_conf"] as const) {
    assert.equal(
      isTopPickMeal(
        { dishName: "Mango Sticky Rice", venueName: "" },
        { ...baseDish, name: "Mango Sticky Rice", mealClassificationSource: source },
        "lunch",
      ),
      false,
    );
    assert.equal(
      isTopPickMeal(
        { dishName: "Bubble Tea", venueName: "KOI" },
        { ...baseDish, name: "Bubble Tea", mealClassificationSource: source },
        "lunch",
      ),
      false,
      `Expected Bubble Tea rejected for ${source}`,
    );
    assert.equal(
      isTopPickMeal(
        { dishName: "Family Feast for 4", venueName: "KFC" },
        {
          ...baseDish,
          name: "Family Feast for 4",
          description: "Feeds 4 people with sides and drinks",
          mealClassificationSource: source,
        },
        "lunch",
      ),
      false,
      `Expected Family Feast for 4 rejected for ${source}`,
    );
    assert.equal(
      isTopPickMeal(
        { dishName: "Signature Set", venueName: "Stall" },
        {
          ...baseDish,
          name: "Signature Set",
          description: "Great sharing set, serves 4.",
          mealClassificationSource: source,
        },
        "lunch",
      ),
      false,
      `Expected sharing-description item rejected for ${source}`,
    );
    // Legitimate meal with drink accompaniment still passes.
    assert.equal(
      isTopPickMeal(
        { dishName: "Fishball Noodle Set with Drink", venueName: "Hawker" },
        { ...baseDish, name: "Fishball Noodle Set with Drink", mealClassificationSource: source },
        "lunch",
      ),
      true,
      `Expected Fishball Noodle Set with Drink accepted for ${source}`,
    );
  }
});

test("individual meal checks run before every source can admit a lunch", () => {
  for (const source of [
    "manual",
    "merchant",
    "catalog_verified",
    "auto_high_conf",
    "heuristic",
  ] as const) {
    function lunch(name: string, description = "Serves 1") {
      return isTopPickMeal(
        { dishName: name, venueName: "Stall" },
        {
          ...dishes[0]!,
          name,
          description,
          mealSlots: ["lunch"],
          isStandaloneMeal: true,
          isSharingBundle: false,
          mealClassificationSource: source,
          mealClassificationConfidence: 1,
        },
        "lunch",
      );
    }
    for (const name of [
      "",
      "Coffee",
      "English Breakfast Tea",
      "Kopi O",
      "Teh C",
      "Cappuccino",
      "Orange Juice",
      "Frozen Chicken Rice",
      "Chilli Sauce",
      "Iced Water",
      "Extra Chicken",
      "French Fries",
      "French Fries with Iced Tea",
      "Chicken Rice (Serves 2)",
      "Chicken Rice 2 person set",
      "Chicken Rice 2人份",
      '12" Pizza',
      "Pizza 12”",
      "Iced Chocolate",
      "Iced Cocoa",
      "Chocolate Milk",
      "Plain Fries",
      "Chicken Rice 2-3人",
      "Coffee Jelly",
      "Extra Sambal",
      "Fried Rice Set Dinner",
    ]) {
      assert.equal(lunch(name), false, source + ": " + name);
    }
    for (const desc of [
      "Feeds 4 people",
      "2 pax",
      "适合两人享用",
      "Good for 3-4",
      "Serves two",
      "For 2–3 pax",
      "Serves <b>20</b> people",
    ]) {
      assert.equal(lunch("Chicken Rice", desc), false, source + ": " + desc);
    }
    for (const name of [
      "Chicken Rice",
      "Chicken Rice with Chilli Sauce",
      "Bak Kut Teh",
      "Soy Sauce Chicken Rice",
      "Chicken Rice with Iced Tea",
    ]) {
      assert.equal(lunch(name), true, source + ": " + name);
    }
  }
});

test("individual mains retain their identity while drinks, shared sets and loaded fries stay out", () => {
  for (const name of [
    "Hamburger",
    "Spicy Cheeseburger",
    "Chicken Tenders Meal",
    "BBQ Pulled Beef Bowl",
  ]) {
    assert.deepEqual(matches(name), ["lunch", "dinner"], name);
  }
  for (const name of ["Chicken Kebab Fries", "Group Meal Chicken Rice", "Stacker"]) {
    assert.deepEqual(matches(name), [], name);
  }
  const bite = {
    dishName: "Original Recipe Stacker",
    venueName: "",
    foodCategory: "Burgers/Wraps",
  };
  assert.equal(isTopPickMeal(bite, undefined, "lunch"), true);
  assert.equal(isTopPickMeal({ ...bite, dishName: "Chef Special" }, undefined, "lunch"), false);
  const meal = {
    ...dishes[0]!,
    mealSlots: ["lunch" as const],
    isStandaloneMeal: true,
    mealClassificationSource: "manual" as const,
  };
  for (const course of ["Drink", "Dessert", "Side"]) {
    assert.equal(isTopPickMeal({ ...bite, course }, meal, "lunch"), false, course);
  }
  assert.equal(
    isTopPickMeal({ ...bite, dishName: "Chicken Burger with Fries" }, meal, "lunch"),
    true,
  );
});

test("legacy breakfast labels cannot override structured course exclusions", () => {
  const bite = { dishName: "Chwee Kueh (4 pcs)", venueName: "", course: "Side" };
  const dish = {
    ...dishes[0]!,
    mealSlots: ["breakfast" as const],
    isStandaloneMeal: true,
    mealClassificationSource: "merchant" as const,
  };
  assert.equal(isTopPickMeal(bite, dish, "breakfast"), true);
  assert.equal(isTopPickMeal(bite, { ...dish, courseType: "side" }, "breakfast"), false);
  assert.equal(isTopPickMeal({ ...bite, course: "Drink" }, dish, "breakfast"), false);
  assert.equal(isTopPickMeal(bite, undefined, "breakfast"), false);
});
