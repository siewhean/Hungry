import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateSavingsPercent,
  DEFAULT_HUNGRY_PLUS_PLANS,
  formatMonthlyEquivalent,
  mapRevenueCatPackages,
} from "../hungryPlusCatalog";

test("calculateSavingsPercent computes annual savings accurately against monthly billing", () => {
  assert.equal(calculateSavingsPercent(3.98, 29.98), 37);
  assert.equal(calculateSavingsPercent(2.99, 24.99), 30);
  assert.equal(calculateSavingsPercent(0, 29.98), 0);
  assert.equal(calculateSavingsPercent(2.0, 30.0), 0);
});

test("formatMonthlyEquivalent formats cleanly with currency prefix", () => {
  assert.equal(formatMonthlyEquivalent(29.98, "S$"), "S$2.50 a month");
  assert.equal(formatMonthlyEquivalent(24.99, "$"), "$2.08 a month");
});

test("mapRevenueCatPackages preserves tier structure and recomputes savings", () => {
  const mapped = mapRevenueCatPackages([
    {
      identifier: "$rc_monthly",
      product: { price: 4.98, priceString: "S$4.98", currencyCode: "SGD" },
    },
    {
      identifier: "$rc_annual",
      product: { price: 35.88, priceString: "S$35.88", currencyCode: "SGD" },
    },
  ]);

  assert.equal(mapped.length, DEFAULT_HUNGRY_PLUS_PLANS.length);
  const monthly = mapped.find((p) => p.id === "monthly");
  const yearly = mapped.find((p) => p.id === "yearly");
  assert.equal(monthly?.priceString, "S$4.98");
  assert.equal(yearly?.priceString, "S$35.88");
  assert.equal(yearly?.badgeText, "Save 40%");
  assert.deepEqual(mapRevenueCatPackages([]), DEFAULT_HUNGRY_PLUS_PLANS);
});
