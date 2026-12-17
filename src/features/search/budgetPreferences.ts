export const DEFAULT_QUICK_BUDGET_SGD = 6;
export const DEFAULT_BUDGET_RAIL_CEILING_SGD = 8;

export interface ResolvedQuickBudget {
  maxPrice: number;
  label: string;
  filterId: string;
}

/**
 * Resolves the diner's quick budget chip/filter from onboarding `maxDishBudget`,
 * falling back to S$6 when unset or invalid.
 */
export function resolveUserQuickBudget(maxDishBudget?: number | null): ResolvedQuickBudget {
  const cap =
    typeof maxDishBudget === "number" && Number.isFinite(maxDishBudget) && maxDishBudget > 0
      ? Math.round(maxDishBudget)
      : DEFAULT_QUICK_BUDGET_SGD;
  const label = `Under S$${cap}`;
  return { maxPrice: cap, label, filterId: label };
}

/**
 * Resolves the diner's Budget rail / QuickBites budget ceiling from onboarding `maxDishBudget`,
 * falling back to S$8 when unset or invalid.
 */
export function resolveUserBudgetRailCeiling(maxDishBudget?: number | null): number {
  return typeof maxDishBudget === "number" && Number.isFinite(maxDishBudget) && maxDishBudget > 0
    ? maxDishBudget
    : DEFAULT_BUDGET_RAIL_CEILING_SGD;
}
