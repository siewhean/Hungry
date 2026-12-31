import assert from "node:assert/strict";
import test from "node:test";

import {
  detectDietaryContradictions,
  evaluateDietaryEvidenceStrict,
  evaluateDietaryRequirement,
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

test("A3: enforces requirement-specific standards (halal vs pork_free, vegetarian vs vegan)", () => {
  const nowMs = Date.parse("2026-12-27T00:00:00+08:00");
  // Pork-free dish with verified ingredients & NO halal certification passes pork_free, fails strict halal.
  const porkFreeOnly = {
    name: "Garlic Chicken Rice",
    dietaryFlags: ["pork_free" as const, "halal" as const],
    ingredients: ["chicken", "rice", "garlic"],
    certificationStatus: "none" as const,
  };
  assert.equal(
    hasVerifiedDietaryEvidence(porkFreeOnly, ["pork_free"], { strictProvenance: true, nowMs }),
    true,
  );
  assert.equal(
    hasVerifiedDietaryEvidence(porkFreeOnly, ["halal"], { strictProvenance: true, nowMs }),
    false,
  );

  // Vegetarian dish with verified ingredients & NO halal cert passes strict vegetarian.
  const vegDish = {
    name: "Tofu Vegetable Stir Fry",
    dietaryFlags: ["vegetarian" as const],
    ingredients: ["tofu", "bok choy", "egg"],
    certificationStatus: "none" as const,
  };
  assert.equal(
    hasVerifiedDietaryEvidence(vegDish, ["vegetarian"], { strictProvenance: true, nowMs }),
    true,
  );
  assert.equal(
    hasVerifiedDietaryEvidence(vegDish, ["vegan"], { strictProvenance: true, nowMs }),
    false,
  );
});

test("A3: rejects expired halal certs, shellfish cross-contact, and evaluates multi-claim dishes accurately", () => {
  const nowMs = Date.parse("2026-12-27T00:00:00+08:00");
  const expiredHalal = {
    name: "Nasi Lemak",
    dietaryFlags: ["halal" as const],
    certificationStatus: "muis_halal" as const,
    certificationScope: "outlet" as const,
    certificationExpiryDate: "2026-01-01T00:00:00Z",
  };
  assert.equal(hasVerifiedDietaryEvidence(expiredHalal, ["halal"], { nowMs }), false);
  assert.equal(evaluateDietaryRequirement(expiredHalal, "halal", nowMs).status, "expired");

  const crossContact = {
    name: "Vegetable Fried Noodles",
    dietaryFlags: ["shellfish_free" as const],
    ingredients: ["noodles", "cabbage"],
    allergens: [],
    possibleCrossContact: ["shellfish"],
  };
  assert.equal(hasVerifiedDietaryEvidence(crossContact, ["shellfish_free"], { nowMs }), false);

  // Multi-claim dish: verified vegetarian, unknown vegan, no halal cert, shellfish cross-contact warning.
  const multiClaim = {
    name: "Wok Fried Noodles with Tofu",
    dietaryFlags: ["vegetarian" as const, "vegan" as const, "shellfish_free" as const],
    certificationStatus: "none" as const,
    possibleCrossContact: ["prawn"],
    dietaryClaims: [
      {
        requirement: "vegetarian" as const,
        status: "verified" as const,
        sourceType: "merchant_declaration" as const,
        scope: "dish" as const,
      },
      {
        requirement: "vegan" as const,
        status: "unknown" as const,
        sourceType: "catalog_tag" as const,
      },
    ],
  };
  const assessment = evaluateDietaryEvidenceStrict(
    multiClaim,
    ["vegetarian", "vegan", "halal", "shellfish_free"],
    nowMs,
  );
  assert.equal(assessment.passed, false);
  const byFlag = Object.fromEntries(assessment.assessments.map((a) => [a.flag, a.status]));
  assert.equal(byFlag.vegetarian, "verified");
  assert.equal(byFlag.vegan, "unverified");
  assert.equal(byFlag.halal, "unverified");
  assert.equal(byFlag.shellfish_free, "contradicted");

  // P1 audit regression: undefined certificationScope must NOT pass strict halal;
  // generic ingredients or halal-only auth level must NOT pass strict vegetarian/vegan without flag.
  assert.equal(
    hasVerifiedDietaryEvidence(
      {
        name: "Chicken Rice",
        dietaryFlags: ["halal"],
        certificationStatus: "muis_halal",
      },
      ["halal"],
      { strictProvenance: true, nowMs },
    ),
    false,
    "missing certificationScope must fail strict halal",
  );
  assert.equal(
    hasVerifiedDietaryEvidence(
      {
        name: "Noodle Soup",
        dietaryFlags: ["halal"],
        dietaryEvidenceLevel: "verified",
        ingredients: ["noodles", "soup"],
      },
      ["vegetarian"],
      { strictProvenance: true, nowMs },
    ),
    false,
    "verified halal dish with generic ingredients must NOT pass strict vegetarian without flag",
  );
  assert.equal(
    hasVerifiedDietaryEvidence(
      {
        name: "Noodle Soup",
        dietaryFlags: ["halal"],
        dietaryEvidenceLevel: "verified",
        ingredients: ["noodles", "soup"],
      },
      ["vegan"],
      { strictProvenance: true, nowMs },
    ),
    false,
    "verified halal dish with generic ingredients must NOT pass strict vegan without flag",
  );
});
