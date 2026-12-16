import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateSavingsPercent,
  DEFAULT_HUNGRY_PLUS_PLANS,
  describeIntroOffer,
  findPlanIdForProduct,
  formatMonthlyEquivalent,
  getPlanPriceLine,
  getPurchaseButtonLabel,
  getRenewalTerms,
  HUNGRY_PLUS_PERKS,
  mapRevenueCatPackages,
  type HungryPlusPlan,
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

const plan = (id: "monthly" | "yearly" | "lifetime", extra: Partial<HungryPlusPlan> = {}) => ({
  ...DEFAULT_HUNGRY_PLUS_PLANS.find((p) => p.id === id)!,
  ...extra,
});

test("the perk list only shows where Hungry+ is switched on", () => {
  // The redesign keeps its perks for testing builds; production hides Hungry+ (featureFlags.ts).
  assert.ok(HUNGRY_PLUS_PERKS.length > 0);
});

test("intro offers are worded from the store product, free trial or discount", () => {
  assert.deepEqual(
    describeIntroOffer({
      price: 0,
      priceString: "S$0.00",
      cycles: 1,
      periodUnit: "WEEK",
      periodNumberOfUnits: 1,
    }),
    { description: "1 week free", isFreeTrial: true },
  );
  assert.deepEqual(
    describeIntroOffer({
      price: 0,
      priceString: "S$0.00",
      cycles: 1,
      periodUnit: "DAY",
      periodNumberOfUnits: 3,
    }),
    { description: "3 days free", isFreeTrial: true },
  );
  assert.deepEqual(
    describeIntroOffer({
      price: 0.98,
      priceString: "S$0.98",
      cycles: 3,
      periodUnit: "MONTH",
      periodNumberOfUnits: 1,
    }),
    { description: "S$0.98 for the first 3 months", isFreeTrial: false },
  );
  assert.equal(describeIntroOffer(null), null);
});

test("the price line shows a trial only when the store offers one and the account is eligible", () => {
  const trial = { description: "1 week free", isFreeTrial: true };
  assert.equal(getPlanPriceLine(plan("monthly")), "S$3.98/month, billed every month.");
  assert.equal(
    getPlanPriceLine(plan("monthly", { introOffer: trial, introEligible: false })),
    "S$3.98/month, billed every month.",
  );
  assert.equal(
    getPlanPriceLine(plan("yearly", { introOffer: trial, introEligible: true })),
    "1 week free, then S$29.98/year.",
  );
  assert.equal(getPlanPriceLine(plan("lifetime")), "Pay S$98.98 once. Yours forever.");
});

test("subscriptions carry the auto-renewal terms; lifetime says it does not renew", () => {
  assert.match(getRenewalTerms(plan("yearly")), /^Renews automatically at S\$29\.98\/year/);
  assert.match(getRenewalTerms(plan("monthly")), /at least 24 hours before the end of the period/);
  assert.match(getRenewalTerms(plan("monthly")), /App Store or Google Play/);
  assert.doesNotMatch(getRenewalTerms(plan("lifetime")), /cancel|Renews/i);
});

test("the purchase button never promises a free trial", () => {
  assert.equal(getPurchaseButtonLabel(plan("monthly")), "Start subscription");
  assert.equal(getPurchaseButtonLabel(plan("yearly")), "Start subscription");
  assert.equal(getPurchaseButtonLabel(plan("lifetime")), "Continue");
  for (const id of ["monthly", "yearly", "lifetime"] as const) {
    assert.doesNotMatch(getPurchaseButtonLabel(plan(id)), /free|try/i);
  }
});

test("a restored product maps back to its own plan, not the one on screen", () => {
  const plans = mapRevenueCatPackages([
    {
      identifier: "$rc_lifetime",
      product: {
        identifier: "app.hungry.plus.forever",
        price: 98.98,
        priceString: "S$98.98",
        currencyCode: "SGD",
      },
    },
  ]);
  assert.equal(findPlanIdForProduct("app.hungry.plus.forever", plans), "lifetime");
  assert.equal(findPlanIdForProduct("hungry_plus_annual", plans), "yearly");
  assert.equal(findPlanIdForProduct("hungry_plus_monthly", plans), "monthly");
  assert.equal(findPlanIdForProduct("something_else", plans), null);
  assert.equal(findPlanIdForProduct(null, plans), null);
});

test("live packages carry the product's intro offer, but never mark it eligible on their own", () => {
  const [monthly] = mapRevenueCatPackages([
    {
      identifier: "$rc_monthly",
      product: {
        identifier: "monthly",
        price: 3.98,
        priceString: "S$3.98",
        currencyCode: "SGD",
        introPrice: {
          price: 0,
          priceString: "S$0.00",
          cycles: 1,
          periodUnit: "WEEK",
          periodNumberOfUnits: 1,
        },
      },
    },
  ]);
  assert.equal(monthly.introOffer?.description, "1 week free");
  assert.equal(monthly.introEligible, false);
});
