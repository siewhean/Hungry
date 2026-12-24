import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_BUDGET_RAIL_CEILING_SGD,
  DEFAULT_QUICK_BUDGET_SGD,
  resolveUserBudgetRailCeiling,
  resolveUserQuickBudget,
} from "./budgetPreferences";
import { parseFilterIds } from "./browseFilters";
import { buildBrowseRequest } from "./browseGrid";

test("budgetPreferences uses onboarding maxDishBudget and falls back cleanly when unset", () => {
  assert.deepEqual(resolveUserQuickBudget(undefined), {
    maxPrice: DEFAULT_QUICK_BUDGET_SGD,
    label: "Under S$6",
    filterId: "Under S$6",
  });
  assert.deepEqual(resolveUserQuickBudget(12), {
    maxPrice: 12,
    label: "Under S$12",
    filterId: "Under S$12",
  });
  assert.equal(resolveUserBudgetRailCeiling(undefined), DEFAULT_BUDGET_RAIL_CEILING_SGD);
  assert.equal(resolveUserBudgetRailCeiling(15), 15);
});

test("parseFilterIds and buildBrowseRequest honor dynamic onboarding budget chips", () => {
  const filters = parseFilterIds("Halal,Under S$12");
  assert.deepEqual(filters, ["Halal", "Under S$12"]);

  const request = buildBrowseRequest({
    query: "",
    coordinate: { latitude: 1.35, longitude: 103.8 },
    filters,
    sort: "relevance",
  });
  assert.equal(request.maxPrice, 12);
  assert.deepEqual(request.dietaryFlags, ["halal"]);
});
