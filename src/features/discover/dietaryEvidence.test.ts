import assert from "node:assert/strict";
import test from "node:test";
import type { DietaryFlag, DishDietaryClaim } from "@/types/domain";

import {
  detectDietaryContradictions,
  evaluateDietaryEvidenceStrict,
  evaluateDietaryRequirement,
  hasVerifiedDietaryEvidence,
} from "@/features/discover/dietaryEvidence";

function claim(requirement: DietaryFlag): DishDietaryClaim {
  return {
    requirement,
    scope: "dish",
    status: "verified",
    sourceReference: "test-source",
    sourceType: requirement === "halal" ? "certification" : "merchant_declaration",
    verifiedAt: "2020-01-01T00:00:00Z",
    expiresAt: "2099-01-01T00:00:00Z",
  };
}

// Exercise the ingredient parser with affirmative claims so a missing source
// cannot turn a broken contradiction check into a passing test.
function matchesDocumentedDish(
  dish: Parameters<typeof hasVerifiedDietaryEvidence>[0],
  required: DietaryFlag[],
) {
  return hasVerifiedDietaryEvidence(
    {
      ...dish,
      dietaryClaims: dish.dietaryFlags.map(claim),
      certificationStatus: dish.dietaryFlags.includes("halal") ? "muis_halal" : "none",
      allergens: [],
      possibleCrossContact: [],
    },
    required,
  );
}

test("allows superset flags when all required flags are verified and non-contradictory", () => {
  assert.equal(
    matchesDocumentedDish(
      { name: "Tofu Stir Fry", dietaryFlags: ["vegetarian", "vegan", "halal"] },
      ["vegetarian"],
    ),
    true,
  );
  assert.equal(
    matchesDocumentedDish(
      { name: "Ayam Penyet", dietaryFlags: ["halal", "pork_free", "beef_free"] },
      ["halal", "beef_free"],
    ),
    true,
  );
});

test("excludes dishes missing any required flag (never infers compatibility)", () => {
  assert.equal(matchesDocumentedDish({ name: "Steamed Rice", dietaryFlags: [] }, ["halal"]), false);
  assert.equal(
    matchesDocumentedDish({ name: "Chicken Rice", dietaryFlags: ["pork_free"] }, [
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
    matchesDocumentedDish({ name: "Char Siew Rice", dietaryFlags: ["pork_free"] }, ["pork_free"]),
    false,
  );
  assert.equal(
    matchesDocumentedDish({ name: "Prawn Mee", dietaryFlags: ["shellfish_free"] }, [
      "shellfish_free",
    ]),
    false,
  );
  // Safe exceptions do not trigger false contradictions
  assert.equal(
    matchesDocumentedDish(
      { name: "Plant-Based Beef Rendang", dietaryFlags: ["beef_free", "vegetarian"] },
      ["beef_free", "vegetarian"],
    ),
    true,
  );
  assert.equal(
    matchesDocumentedDish({ name: "Chicken Rendang", dietaryFlags: ["beef_free", "halal"] }, [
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
    assert.equal(matchesDocumentedDish({ name, dietaryFlags: [flag] }, [flag]), false, name);
  }
  assert.equal(
    matchesDocumentedDish(
      { name: "Plant-based", description: "Pork and rice", dietaryFlags: ["pork_free"] },
      ["pork_free"],
    ),
    false,
  );
});

test("ingredient replacements retain evidence for other restrictions", () => {
  assert.equal(
    matchesDocumentedDish({ name: "Almond milk", dietaryFlags: ["dairy_free"] }, ["dairy_free"]),
    true,
  );
  assert.equal(
    matchesDocumentedDish({ name: "Almond milk", dietaryFlags: ["nut_free"] }, ["nut_free"]),
    false,
  );
  assert.equal(
    matchesDocumentedDish({ name: "Beef bacon", dietaryFlags: ["pork_free"] }, ["pork_free"]),
    true,
  );
  assert.equal(
    matchesDocumentedDish({ name: "Beef bacon", dietaryFlags: ["beef_free"] }, ["beef_free"]),
    false,
  );
});

test("allows qualified plant-based rendang while preserving meat, seafood, soy, and unqualified vetoes", () => {
  assert.equal(
    matchesDocumentedDish(
      {
        name: "Signature Lion Mane Mushroom Rendang Bento",
        dietaryFlags: ["vegetarian", "beef_free"],
      },
      ["vegetarian", "beef_free"],
    ),
    true,
  );
  assert.equal(
    matchesDocumentedDish({ name: "Tofu Rendang Rice", dietaryFlags: ["vegetarian", "soy_free"] }, [
      "vegetarian",
    ]),
    true,
  );
  assert.equal(
    matchesDocumentedDish({ name: "Tofu Rendang Rice", dietaryFlags: ["vegetarian", "soy_free"] }, [
      "soy_free",
    ]),
    false,
  );
  assert.equal(
    matchesDocumentedDish(
      { name: "Mushroom Rendang with Beef", dietaryFlags: ["vegetarian", "beef_free"] },
      ["vegetarian", "beef_free"],
    ),
    false,
  );
  assert.equal(
    matchesDocumentedDish(
      { name: "Jackfruit Rendang with Chicken", dietaryFlags: ["vegetarian"] },
      ["vegetarian"],
    ),
    false,
  );
  assert.equal(
    matchesDocumentedDish(
      {
        name: "Vegetarian Rendang with Shrimp Paste",
        dietaryFlags: ["vegetarian", "shellfish_free"],
      },
      ["vegetarian", "shellfish_free"],
    ),
    false,
  );
  assert.equal(
    matchesDocumentedDish({ name: "Rendang Rice", dietaryFlags: ["vegetarian", "beef_free"] }, [
      "vegetarian",
      "beef_free",
    ]),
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
    dietaryClaims: [claim("pork_free")],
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
    dietaryClaims: [claim("vegetarian")],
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
    dietaryClaims: [claim("shellfish_free")],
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
        ...claim("vegetarian"),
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

test("catalogue tags and partial ingredients alone never verify a dietary requirement", () => {
  for (const flag of [
    "vegan",
    "vegetarian",
    "pork_free",
    "beef_free",
    "shellfish_free",
    "halal",
  ] as const) {
    const dish = { name: "Rice", dietaryFlags: [flag] };
    assert.equal(hasVerifiedDietaryEvidence(dish, [flag]), false, flag);
    assert.equal(
      hasVerifiedDietaryEvidence(
        {
          ...dish,
          ingredients: ["rice"],
          allergens: [],
          dietaryEvidenceLevel: "verified",
          possibleCrossContact: [],
        },
        [flag],
      ),
      false,
      flag,
    );
    assert.equal(hasVerifiedDietaryEvidence(dish, []), true);
  }
});

test("halal requires an in-scope, auditable, current certificate and rejects ownership", () => {
  const nowMs = Date.parse("2026-12-26T12:00:00Z");
  const certificate = { ...claim("halal"), scope: "outlet" as const };
  const dish = {
    name: "Rice",
    dietaryFlags: ["halal" as const],
    certificationStatus: "muis_halal" as const,
    certificationScope: "outlet" as const,
    dietaryClaims: [certificate],
  };
  const verified = (d: Parameters<typeof hasVerifiedDietaryEvidence>[0]) =>
    hasVerifiedDietaryEvidence(d, ["halal"], { nowMs });
  assert.equal(verified(dish), true);
  for (const certificationStatus of [
    undefined,
    "muslim_owned",
    "self_declared_halal",
    "none",
  ] as const) {
    assert.equal(verified({ ...dish, certificationStatus }), false);
    assert.equal(verified({ ...dish, certificationStatus, dietaryClaims: [] }), false);
  }
  for (const patch of [
    { expiresAt: undefined },
    { expiresAt: "not-a-date" },
    { expiresAt: "2027-02-30" },
    { expiresAt: "2026-12-26T12:00:00Z" },
    { verifiedAt: undefined },
    { verifiedAt: "2030-01-01T00:00:00Z" },
    { sourceReference: "   " },
    { scope: "brand" },
    { scope: "unknown" },
    { scope: "dish" },
    { sourceType: "merchant_declaration" },
    { sourceType: "catalog_tag" },
  ] satisfies Partial<DishDietaryClaim>[]) {
    assert.equal(
      verified({ ...dish, dietaryClaims: [{ ...certificate, ...patch }] }),
      false,
      JSON.stringify(patch),
    );
  }
  assert.equal(
    verified({ ...dish, dietaryClaims: [certificate, { ...certificate, status: "contradicted" }] }),
    false,
  );
  assert.equal(verified({ ...dish, certificationExpiryDate: "2026-12-01" }), false);
});

test("allergen claims need both assessed allergen and cross-contact records", () => {
  const dish = {
    name: "Rice",
    dietaryFlags: ["shellfish_free" as const],
    dietaryClaims: [claim("shellfish_free")],
    allergens: [],
    possibleCrossContact: [],
  };
  for (const key of ["allergens", "possibleCrossContact"] as const) {
    assert.equal(
      hasVerifiedDietaryEvidence({ ...dish, [key]: undefined }, ["shellfish_free"]),
      false,
    );
    assert.equal(
      hasVerifiedDietaryEvidence({ ...dish, [key]: ["shrimp"] }, ["shellfish_free"]),
      false,
    );
  }
  assert.equal(hasVerifiedDietaryEvidence(dish, ["shellfish_free"]), true);
});

test("declared allergens contradict vegan, vegetarian, pescatarian, halal, beef_free, and pork_free claims", () => {
  const veganWithDairyEgg = {
    name: "House Pasta",
    dietaryFlags: ["vegan" as const],
    dietaryClaims: [claim("vegan")],
    allergens: ["milk", "egg"],
  };
  assert.equal(evaluateDietaryRequirement(veganWithDairyEgg, "vegan").status, "contradicted");
  assert.equal(hasVerifiedDietaryEvidence(veganWithDairyEgg, ["vegan"]), false);

  const vegWithFish = {
    name: "Noodle Soup",
    dietaryFlags: ["vegetarian" as const],
    dietaryClaims: [claim("vegetarian")],
    allergens: ["fish"],
  };
  assert.equal(evaluateDietaryRequirement(vegWithFish, "vegetarian").status, "contradicted");
  assert.equal(hasVerifiedDietaryEvidence(vegWithFish, ["vegetarian"]), false);

  const vegWithSeafoodParent = {
    name: "Broth Bowl",
    dietaryFlags: ["vegetarian" as const],
    dietaryClaims: [claim("vegetarian")],
    allergens: ["seafood"],
  };
  assert.equal(
    evaluateDietaryRequirement(vegWithSeafoodParent, "vegetarian").status,
    "contradicted",
  );

  const nutFreeWithTreeNut = {
    name: "House Cake",
    dietaryFlags: ["nut_free" as const],
    dietaryClaims: [claim("nut_free")],
    allergens: ["tree_nut"],
    possibleCrossContact: [],
  };
  assert.equal(evaluateDietaryRequirement(nutFreeWithTreeNut, "nut_free").status, "contradicted");

  // Cross-contact remains scoped to explicit allergen-free requirements (does not auto-reject vegan).
  const veganCrossContactOnly = {
    name: "Plain Steamed Rice",
    dietaryFlags: ["vegan" as const],
    dietaryClaims: [claim("vegan")],
    allergens: [],
    possibleCrossContact: ["milk"],
  };
  assert.equal(evaluateDietaryRequirement(veganCrossContactOnly, "vegan").status, "verified");
});

test("structured parent allergen tags veto contradictory claims without substring matches", () => {
  for (const [flag, allergen] of [
    ["vegetarian", "crustacean"],
    ["vegetarian", "fishcake"],
    ["soy_free", "soybeans"],
    ["vegan", "contains_seafood"],
    ["vegetarian", "molluscs"],
    ["vegan", "shellfish"],
    ["vegan", "dairy"],
    ["pescatarian", "poultry"],
    ["shellfish_free", "crustaceans"],
    ["mollusc_free", "mollusks"],
    ["halal", "pork_stock"],
    ["pork_free", "lard"],
    ["beef_free", "beef_broth"],
  ] as const) {
    const dish = {
      name: "Rice",
      dietaryFlags: [flag],
      dietaryClaims: [claim(flag)],
      allergens: [allergen],
    };
    assert.equal(evaluateDietaryRequirement(dish, flag).status, "contradicted", allergen);
  }
  for (const [flag, allergen] of [
    ["nut_free", "coconut"],
    ["egg_free", "eggplant"],
    ["fish_free", "shellfish"],
  ] as const) {
    assert.deepEqual(
      detectDietaryContradictions({ name: "Rice", dietaryFlags: [flag], allergens: [allergen] }, [
        flag,
      ]),
      [],
    );
  }
});

test("Singapore ingredient aliases apply independently of nearby qualifiers", () => {
  for (const [flag, ingredient] of [
    ["vegetarian", "ikan_bilis"],
    ["fish_free", "鱼露"],
    ["vegan", "虾米"],
    ["shellfish_free", "hae bee hiam"],
    ["shellfish_free", "sambal belacan"],
    ["dairy_free", "whey powder"],
    ["pork_free", "minyak babi"],
    ["beef_free", "daging lembu"],
    ["soy_free", "tau kwa"],
    ["vegan", "susu pekat"],
  ] as const) {
    const dish = {
      name: "Mock chicken rice",
      dietaryFlags: [flag],
      ingredients: ["coconut milk", ingredient],
    };
    assert.equal(matchesDocumentedDish(dish, [flag]), false, ingredient);
  }
  assert.equal(
    matchesDocumentedDish(
      {
        name: "Meat-free noodles",
        dietaryFlags: ["vegetarian"],
        ingredients: ["vegetarian oyster sauce", "mock duck"],
      },
      ["vegetarian"],
    ),
    true,
  );
  assert.equal(
    matchesDocumentedDish(
      { name: "Vegetarian oyster sauce with prawns", dietaryFlags: ["vegetarian"] },
      ["vegetarian"],
    ),
    false,
  );
});

test("verified claims do not override multilingual meat, fish, egg or milk declarations", () => {
  for (const [flag, name, allergens] of [
    ["vegetarian", "海南鸡饭", []],
    ["vegetarian", "鱼片汤", []],
    ["vegetarian", "Rice", ["sardines"]],
    ["vegan", "Rice", ["蛋"]],
    ["vegan", "Rice", ["sodium caseinate"]],
    ["vegan", "Rice", ["casein"]],
    ["vegetarian", "素鸭饭配鸡汤", []],
  ] as const) {
    assert.equal(
      evaluateDietaryRequirement(
        { name, dietaryFlags: [flag], dietaryClaims: [claim(flag)], allergens: [...allergens] },
        flag,
      ).status,
      "contradicted",
      name,
    );
  }
  for (const name of ["素肉丸豆腐", "素鸡饭", "素魚片湯"]) {
    assert.equal(
      evaluateDietaryRequirement(
        { name, dietaryFlags: ["vegetarian"], dietaryClaims: [claim("vegetarian")] },
        "vegetarian",
      ).status,
      "verified",
      name,
    );
  }
});

test("keep each ingredient independent of qualifiers and neighbouring fields", () => {
  for (const [flag, name, ingredients, status] of [
    ["vegetarian", "饭", [" 鸡 "], "contradicted"],
    ["vegan", "饭", ["蛋"], "contradicted"],
    ["vegan", "煎蛋饭", [], "contradicted"],
    ["egg_free", "Omelette Rice", [], "contradicted"],
    ["egg_free", "蛋包饭", [], "contradicted"],
    ["egg_free", "Telur Dadar", [], "contradicted"],
    ["egg_free", "蛋挞", [], "contradicted"],
    ["vegetarian", "Beefball Noodles", [], "contradicted"],
    ["vegetarian", "Mock Beefball Noodles", [], "verified"],
    ["vegetarian", "Seafood Fried Rice", [], "contradicted"],
    ["vegetarian", "烧鸡", [], "contradicted"],
    ["vegetarian", "三文鱼饭", [], "contradicted"],
    ["vegan", "Meat Balls", [], "contradicted"],
    ["fish_free", "Ikan Goreng", [], "contradicted"],
    ["fish_free", "Fishhead Curry", [], "contradicted"],
    ["gluten_free", "Rice", ["小麦"], "contradicted"],
    ["dairy_free", "奶油鸡", [], "contradicted"],
    ["vegetarian", "Mock Meat Balls", [], "verified"],
    ["vegetarian", "素烧鸡", [], "verified"],
    ["vegetarian", "Mock Seafood Rice", ["fish stock"], "contradicted"],
    ["vegetarian", "肉骨茶", [], "contradicted"],
    ["beef_free", "牛腩面", [], "contradicted"],
    ["vegetarian", "素肉骨茶", ["素牛腩"], "verified"],
    ["vegetarian", "素肉骨茶", ["鸡汤"], "contradicted"],
    ["vegetarian", "素肉丸豆腐", [], "verified"],
    ["vegetarian", "Rice", ["mock", "chicken"], "contradicted"],
  ] as const) {
    assert.equal(
      evaluateDietaryRequirement(
        { name, dietaryFlags: [flag], dietaryClaims: [claim(flag)], ingredients: [...ingredients] },
        flag,
      ).status,
      status,
      name,
    );
  }
});
