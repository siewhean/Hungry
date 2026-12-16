export type PlanId = "monthly" | "yearly" | "lifetime";

/** The billing period of a subscription plan; null for a one-time (lifetime) purchase. */
export type PlanPeriod = "month" | "year" | null;

/** A store introductory offer (free trial or discounted first periods), already worded. */
export interface PlanIntroOffer {
  /** For example "1 week free" or "S$0.98 for the first month". */
  description: string;
  isFreeTrial: boolean;
}

export interface HungryPlusPlan {
  id: PlanId;
  label: string;
  priceString: string;
  priceAmount: number;
  currencyCode: string;
  billingSubtitle: string;
  badgeText?: string;
  isRecommended?: boolean;
  /** RevenueCat package identifier (e.g. "$rc_monthly", "$rc_annual", "$rc_lifetime") */
  rcPackageId: string;
  period: PlanPeriod;
  /** Store product identifier, known once live offerings load. */
  productIdentifier?: string;
  /** The store's intro offer for this product, if it has one. */
  introOffer: PlanIntroOffer | null;
  /** True only when the store says this account can still take the intro offer. */
  introEligible: boolean;
}

export interface PaywallPerk {
  id: string;
  icon: string;
  title: string;
}

export const HUNGRY_PLUS_ENTITLEMENT_ID = "hungry_plus";

export const DEFAULT_HUNGRY_PLUS_PLANS: readonly HungryPlusPlan[] = [
  {
    id: "monthly",
    label: "Monthly",
    priceString: "S$3.98",
    priceAmount: 3.98,
    currencyCode: "SGD",
    billingSubtitle: "a month",
    rcPackageId: "$rc_monthly",
    period: "month",
    introOffer: null,
    introEligible: false,
  },
  {
    id: "yearly",
    label: "Yearly",
    priceString: "S$29.98",
    priceAmount: 29.98,
    currencyCode: "SGD",
    billingSubtitle: "S$2.50 a month",
    badgeText: "Save 37%",
    isRecommended: true,
    rcPackageId: "$rc_annual",
    period: "year",
    introOffer: null,
    introEligible: false,
  },
  {
    id: "lifetime",
    label: "Lifetime",
    priceString: "S$98.98",
    priceAmount: 98.98,
    currencyCode: "SGD",
    billingSubtitle: "pay once",
    badgeText: "Forever",
    rcPackageId: "$rc_lifetime",
    period: null,
    introOffer: null,
    introEligible: false,
  },
];

/**
 * What a Hungry+ member gets. Empty on purpose: no Hungry+ perk ships yet, and the paywall must not
 * advertise one that does not exist (App Store rule 2.3.1, Play policy on misleading claims).
 * Add a perk here only in the release that ships it. Munchy costumes are never a Hungry+ perk:
 * they are earned by trying dishes (costumeUnlocks.ts).
 */
export const HUNGRY_PLUS_PERKS: readonly PaywallPerk[] = [];

export function calculateSavingsPercent(monthlyPrice: number, yearlyPrice: number): number {
  if (monthlyPrice <= 0 || yearlyPrice <= 0) {
    return 0;
  }
  const annualized = monthlyPrice * 12;
  if (yearlyPrice >= annualized) {
    return 0;
  }
  return Math.round(((annualized - yearlyPrice) / annualized) * 100);
}

export function formatMonthlyEquivalent(yearlyPrice: number, currencyPrefix = "S$"): string {
  const perMonth = yearlyPrice / 12;
  return `${currencyPrefix}${perMonth.toFixed(2)} a month`;
}

export interface RevenueCatIntroPriceLike {
  price: number;
  priceString: string;
  cycles: number;
  periodUnit: string;
  periodNumberOfUnits: number;
}

export interface RevenueCatPackageLike {
  identifier: string;
  product: {
    identifier?: string;
    price: number;
    priceString: string;
    currencyCode: string;
    introPrice?: RevenueCatIntroPriceLike | null;
  };
}

function unitWord(unit: string, count: number): string {
  const base =
    unit === "DAY" ? "day" : unit === "WEEK" ? "week" : unit === "MONTH" ? "month" : "year";
  return count === 1 ? base : `${base}s`;
}

/** Words a store intro offer, for example "1 week free" or "S$0.98 for the first 3 months". */
export function describeIntroOffer(
  intro: RevenueCatIntroPriceLike | null | undefined,
): PlanIntroOffer | null {
  if (!intro || intro.periodNumberOfUnits <= 0) return null;
  const cycles = Math.max(1, intro.cycles);
  const units = intro.periodNumberOfUnits * cycles;
  const span = `${units} ${unitWord(intro.periodUnit, units)}`;
  if (intro.price <= 0) {
    return { description: `${span} free`, isFreeTrial: true };
  }
  const first = units === 1 ? `the first ${unitWord(intro.periodUnit, 1)}` : `the first ${span}`;
  return { description: `${intro.priceString} for ${first}`, isFreeTrial: false };
}

/** The line under the plans: what is charged, and when. Never promises a trial the store denies. */
export function getPlanPriceLine(plan: HungryPlusPlan): string {
  if (plan.period === null) {
    return `Pay ${plan.priceString} once. Yours forever.`;
  }
  const recurring = `${plan.priceString}/${plan.period}`;
  if (plan.introOffer && plan.introEligible) {
    return `${plan.introOffer.description}, then ${recurring}.`;
  }
  return `${recurring}, billed every ${plan.period}.`;
}

/** The standard auto-renewal disclosure shown next to the purchase button. */
export function getRenewalTerms(plan: HungryPlusPlan): string {
  if (plan.period === null) {
    return "One-time purchase. This is not a subscription and does not renew.";
  }
  return (
    `Renews automatically at ${plan.priceString}/${plan.period} unless cancelled at least ` +
    "24 hours before the end of the period. Manage it in your App Store or Google Play account settings."
  );
}

/** The purchase button never says "free": the price line and renewal terms say what is charged. */
export function getPurchaseButtonLabel(plan: HungryPlusPlan): string {
  return plan.period === null ? "Continue" : "Start subscription";
}

/** Finds the plan a store product belongs to, for example after a restore. */
export function findPlanIdForProduct(
  productIdentifier: string | null | undefined,
  plans: readonly HungryPlusPlan[],
): PlanId | null {
  if (!productIdentifier) return null;
  const exact = plans.find((plan) => plan.productIdentifier === productIdentifier);
  if (exact) return exact.id;
  const lower = productIdentifier.toLowerCase();
  if (/lifetime/.test(lower)) return "lifetime";
  if (/(annual|year)/.test(lower)) return "yearly";
  if (/month/.test(lower)) return "monthly";
  return null;
}

/** Words shown to people when the store fails. Raw SDK messages go to reportError only. */
export const HUNGRY_PLUS_STORE_COPY = {
  unavailable: "Purchases aren't available on this device right now.",
  loadFailed: "We couldn't load the plans. Check your connection, then try again.",
  purchaseFailed: "The purchase didn't go through, and you weren't charged. Please try again.",
  purchasePending:
    "Your purchase is waiting for approval. Hungry+ starts as soon as the store confirms it.",
  restoreFailed: "We couldn't reach the store to restore purchases. Please try again.",
  restoreNone: "We couldn't find an active Hungry+ purchase for this store account.",
} as const;

/**
 * Merges live RevenueCat offering packages onto the default Hungry+ tier catalog
 * so localized App Store / Play Store prices replace fallback SGD strings automatically.
 */
export function mapRevenueCatPackages(
  packages: readonly RevenueCatPackageLike[],
): HungryPlusPlan[] {
  const byId = new Map(packages.map((pkg) => [pkg.identifier, pkg]));

  const monthlyPkg = byId.get("$rc_monthly");
  const yearlyPkg = byId.get("$rc_annual");

  const liveMonthlyPrice = monthlyPkg?.product.price ?? DEFAULT_HUNGRY_PLUS_PLANS[0].priceAmount;
  const liveYearlyPrice = yearlyPkg?.product.price ?? DEFAULT_HUNGRY_PLUS_PLANS[1].priceAmount;

  const savingsPct = calculateSavingsPercent(liveMonthlyPrice, liveYearlyPrice);

  return DEFAULT_HUNGRY_PLUS_PLANS.map((fallback) => {
    const match = byId.get(fallback.rcPackageId);
    if (!match) {
      return { ...fallback };
    }

    const currencySymbol =
      match.product.priceString.replace(/[\d.,\s]+/g, "") || `${match.product.currencyCode} `;

    const live = {
      ...fallback,
      priceString: match.product.priceString,
      priceAmount: match.product.price,
      currencyCode: match.product.currencyCode,
      productIdentifier: match.product.identifier,
      // A lifetime product has no trial; eligibility is filled in later from the store.
      introOffer: fallback.period === null ? null : describeIntroOffer(match.product.introPrice),
      introEligible: false,
    };

    if (fallback.id === "yearly") {
      return {
        ...live,
        billingSubtitle: formatMonthlyEquivalent(match.product.price, currencySymbol),
        // Without a live monthly price the saving cannot be worked out, so no badge.
        badgeText: monthlyPkg && savingsPct > 0 ? `Save ${savingsPct}%` : undefined,
      };
    }

    return live;
  });
}
