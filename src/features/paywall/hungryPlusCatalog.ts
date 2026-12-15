export type PlanId = "monthly" | "yearly" | "lifetime";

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
  },
];

export const HUNGRY_PLUS_PERKS: readonly PaywallPerk[] = [
  {
    id: "widgets",
    icon: "grid-outline",
    title: "Hungry Widgets on your Home Screen",
  },
  {
    id: "squads",
    icon: "people-outline",
    title: "Hungry Squads for up to 6 friends",
  },
  {
    id: "taste_engine",
    icon: "sparkles-outline",
    title: "Unlimited adaptive taste decks & floor maps",
  },
  {
    id: "daily_tingkat",
    icon: "gift-outline",
    title: "A Plus Tingkat crate each day at 7 AM",
  },
  {
    id: "costume_pack",
    icon: "ribbon-outline",
    title: "An exclusive Singapore dish costume pack every month",
  },
];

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

export interface RevenueCatPackageLike {
  identifier: string;
  product: {
    price: number;
    priceString: string;
    currencyCode: string;
  };
}

/** Exposes only purchasable packages with a localized store price. */
export function mapRevenueCatPackages(
  packages: readonly RevenueCatPackageLike[],
): HungryPlusPlan[] {
  const byId = new Map(
    packages
      .filter(({ product }) =>
        Number.isFinite(product.price) &&
        product.price > 0 &&
        Boolean(product.priceString.trim() && product.currencyCode.trim()),
      )
      .map((pkg) => [pkg.identifier, pkg]),
  );
  const monthly = byId.get("$rc_monthly")?.product;
  const yearly = byId.get("$rc_annual")?.product;
  const savings = monthly && yearly && monthly.currencyCode === yearly.currencyCode
    ? calculateSavingsPercent(monthly.price, yearly.price)
    : 0;

  return DEFAULT_HUNGRY_PLUS_PLANS.flatMap((tier) => {
    const product = byId.get(tier.rcPackageId)?.product;
    if (!product) return [];

    const currencySymbol =
      product.priceString.replace(/[\d.,\s]+/g, "") || `${product.currencyCode} `;

    return [{
      ...tier,
      priceString: product.priceString,
      priceAmount: product.price,
      currencyCode: product.currencyCode,
      ...(tier.id === "yearly" && {
        billingSubtitle: formatMonthlyEquivalent(product.price, currencySymbol),
        badgeText: savings > 0 ? `Save ${savings}%` : undefined,
      }),
    }];
  });
}
