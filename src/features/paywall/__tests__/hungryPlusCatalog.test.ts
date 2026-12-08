import {
  calculateSavingsPercent,
  DEFAULT_HUNGRY_PLUS_PLANS,
  formatMonthlyEquivalent,
  mapRevenueCatPackages,
} from "../hungryPlusCatalog";

describe("hungryPlusCatalog", () => {
  it("calculates annual savings percentage accurately against monthly billing", () => {
    expect(calculateSavingsPercent(3.98, 29.98)).toBe(37);
    expect(calculateSavingsPercent(2.99, 24.99)).toBe(30);
    expect(calculateSavingsPercent(0, 29.98)).toBe(0);
    expect(calculateSavingsPercent(2.0, 30.0)).toBe(0);
  });

  it("formats monthly equivalent cleanly with currency prefix", () => {
    expect(formatMonthlyEquivalent(29.98, "S$")).toBe("S$2.50 a month");
    expect(formatMonthlyEquivalent(24.99, "$")).toBe("$2.08 a month");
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

    expect(mapped).toHaveLength(DEFAULT_HUNGRY_PLUS_PLANS.length);
    expect(mapped[0].priceString).toBe("S$4.98");
    expect(mapped[1].priceString).toBe("S$35.88");
    expect(mapped[1].billingSubtitle).toBe("S$2.99 a month");
    expect(mapped[1].badgeText).toBe("Save 40%");
    expect(mapped[2].priceString).toBe("S$118.98");
  });
});
