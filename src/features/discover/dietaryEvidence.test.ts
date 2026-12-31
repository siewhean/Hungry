import assert from "node:assert/strict";
import test from "node:test";

import {
  detectDietaryContradictions,
  hasVerifiedDietaryEvidence,
} from "@/features/discover/dietaryEvidence";

test("allows superset flags when all required flags are verified and non-contradictory", () => {
  assert.equal(
    hasVerifiedDietaryEvidence(
      { name: "Tofu Stir Fry", dietaryFlags: ["vegetarian", "vegan", "halal"] },
      ["vegetarian"],
    ),
    true,
  );
  assert.equal(
    hasVerifiedDietaryEvidence(
      { name: "Ayam Penyet", dietaryFlags: ["halal", "pork_free", "beef_free"] },
      ["halal", "beef_free"],
    ),
    true,
  );
});

test("excludes dishes missing any required flag (never infers compatibility)", () => {
  assert.equal(
    hasVerifiedDietaryEvidence({ name: "Steamed Rice", dietaryFlags: [] }, ["halal"]),
    false,
  );
  assert.equal(
    hasVerifiedDietaryEvidence({ name: "Chicken Rice", dietaryFlags: ["pork_free"] }, [
      "pork_free",
      "halal",
    ]),
    false,
  );
});

test("excludes contradictory dietary labels pending review", () => {
  assert.deepEqual(
    detectDietaryContradictions({ name: "Beef Rendang", dietaryFlags: ["beef_free", "halal"] }, [
      "beef_free",
    ]),
    ["beef_free"],
  );
  assert.equal(
    hasVerifiedDietaryEvidence({ name: "Char Siew Rice", dietaryFlags: ["pork_free"] }, [
      "pork_free",
    ]),
    false,
  );
  assert.equal(
    hasVerifiedDietaryEvidence({ name: "Prawn Mee", dietaryFlags: ["shellfish_free"] }, [
      "shellfish_free",
    ]),
    false,
  );
  // Safe exceptions do not trigger false contradictions
  assert.equal(
    hasVerifiedDietaryEvidence(
      { name: "Plant-Based Beef Rendang", dietaryFlags: ["beef_free", "vegetarian"] },
      ["beef_free", "vegetarian"],
    ),
    true,
  );
  assert.equal(
    hasVerifiedDietaryEvidence({ name: "Chicken Rendang", dietaryFlags: ["beef_free", "halal"] }, [
      "beef_free",
      "halal",
    ]),
    true,
  );
});

test("exceptions cannot override contradictory ingredients elsewhere", () => {
  for (const [name, flag] of [
    ["Halal Pork Rice", "halal"],
    ["Vegan rice with egg", "vegan"],
    ["Plant-based tofu with pork", "vegetarian"],
    ["Chicken rendang and beef", "beef_free"],
    ["Oat milk and cheese", "dairy_free"],
    ["Chicken rice with peanuts", "peanut_free"],
    ["Egg-free noodles with egg", "egg_free"],
    ["Peanut-free noodles with cashews", "nut_free"],
    ["Vegan chicken with prawns", "shellfish_free"],
    ["Steamed rice with tofu", "soy_free"],
    ["叉烧饭", "pork_free"],
    ["Coconut milk with sesame", "sesame_free"],
  ] as const) {
    assert.equal(hasVerifiedDietaryEvidence({ name, dietaryFlags: [flag] }, [flag]), false, name);
  }
  assert.equal(
    hasVerifiedDietaryEvidence(
      { name: "Plant-based", description: "Pork and rice", dietaryFlags: ["pork_free"] },
      ["pork_free"],
    ),
    false,
  );
});

test("ingredient replacements retain evidence for other restrictions", () => {
  assert.equal(
    hasVerifiedDietaryEvidence({ name: "Almond milk", dietaryFlags: ["dairy_free"] }, [
      "dairy_free",
    ]),
    true,
  );
  assert.equal(
    hasVerifiedDietaryEvidence({ name: "Almond milk", dietaryFlags: ["nut_free"] }, ["nut_free"]),
    false,
  );
  assert.equal(
    hasVerifiedDietaryEvidence({ name: "Beef bacon", dietaryFlags: ["pork_free"] }, ["pork_free"]),
    true,
  );
  assert.equal(
    hasVerifiedDietaryEvidence({ name: "Beef bacon", dietaryFlags: ["beef_free"] }, ["beef_free"]),
    false,
  );
});

test("allows qualified plant-based rendang while preserving meat, seafood, soy, and unqualified vetoes", () => {
  assert.equal(
    hasVerifiedDietaryEvidence(
      {
        name: "Signature Lion Mane Mushroom Rendang Bento",
        dietaryFlags: ["vegetarian", "beef_free"],
      },
      ["vegetarian", "beef_free"],
    ),
    true,
  );
  assert.equal(
    hasVerifiedDietaryEvidence(
      { name: "Tofu Rendang Rice", dietaryFlags: ["vegetarian", "soy_free"] },
      ["vegetarian"],
    ),
    true,
  );
  assert.equal(
    hasVerifiedDietaryEvidence(
      { name: "Tofu Rendang Rice", dietaryFlags: ["vegetarian", "soy_free"] },
      ["soy_free"],
    ),
    false,
  );
  assert.equal(
    hasVerifiedDietaryEvidence(
      { name: "Mushroom Rendang with Beef", dietaryFlags: ["vegetarian", "beef_free"] },
      ["vegetarian", "beef_free"],
    ),
    false,
  );
  assert.equal(
    hasVerifiedDietaryEvidence(
      { name: "Jackfruit Rendang with Chicken", dietaryFlags: ["vegetarian"] },
      ["vegetarian"],
    ),
    false,
  );
  assert.equal(
    hasVerifiedDietaryEvidence(
      {
        name: "Vegetarian Rendang with Shrimp Paste",
        dietaryFlags: ["vegetarian", "shellfish_free"],
      },
      ["vegetarian", "shellfish_free"],
    ),
    false,
  );
  assert.equal(
    hasVerifiedDietaryEvidence(
      { name: "Rendang Rice", dietaryFlags: ["vegetarian", "beef_free"] },
      ["vegetarian", "beef_free"],
    ),
    false,
  );
});
