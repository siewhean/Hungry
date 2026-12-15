import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  calculateSavingsPercent,
  DEFAULT_HUNGRY_PLUS_PLANS,
  formatMonthlyEquivalent,
  mapRevenueCatPackages,
} from "../hungryPlusCatalog";

describe("hungryPlusCatalog", () => {
  it("calculates annual savings percentage accurately against monthly billing", () => {
    assert.equal(calculateSavingsPercent(3.98, 29.98), 37);
    assert.equal(calculateSavingsPercent(2.99, 24.99), 30);
    assert.equal(calculateSavingsPercent(0, 29.98), 0);
    assert.equal(calculateSavingsPercent(2.0, 30.0), 0);
  });

  it("formats monthly equivalent cleanly with currency prefix", () => {
    assert.equal(formatMonthlyEquivalent(29.98, "S$"), "S$2.50 a month");
    assert.equal(formatMonthlyEquivalent(24.99, "$"), "$2.08 a month");
  });

  it("maps live RevenueCat packages while preserving tier structure and recomputing savings", () => {
    const mapped = mapRevenueCatPackages([
      {
        identifier: "$rc_monthly",
        product: { price: 4.98, priceString: "S$4.98", currencyCode: "SGD" },
      },
      {
        identifier: "$rc_annual",
        product: { price: 35.88, priceString: "S$35.88", currencyCode: "SGD" },
      },
      {
        identifier: "$rc_lifetime",
        product: { price: 118.98, priceString: "S$118.98", currencyCode: "SGD" },
      },
    ]);

    assert.equal(mapped.length, DEFAULT_HUNGRY_PLUS_PLANS.length);
    assert.equal(mapped[0].priceString, "S$4.98");
    assert.equal(mapped[1].priceString, "S$35.88");
    assert.equal(mapped[1].billingSubtitle, "S$2.99 a month");
    assert.equal(mapped[1].badgeText, "Save 40%");
    assert.equal(mapped[2].priceString, "S$118.98");
  });
});
