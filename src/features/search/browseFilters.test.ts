import assert from "node:assert/strict";
import test from "node:test";

import {
  BROWSE_ALL_FILTER,
  BUDGET_FILTER,
  isBrowseFilterId,
  parseBudgetCapFromFilter,
  parseFilterIds,
  toggleFilterId,
} from "./browseFilters";

test("a link's filters keep real chips once each and drop everything else", () => {
  assert.deepEqual(parseFilterIds(undefined), []);
  assert.deepEqual(parseFilterIds("halal, Noodles,HALAL,Local,Spicy"), ["Halal", "Noodles"]);
  assert.deepEqual(parseFilterIds("under s$8.4,Under S$8"), ["Under S$8"]);
});

test("a price chip gives its cap; zero and plain words give none", () => {
  assert.equal(parseBudgetCapFromFilter(BUDGET_FILTER), 6);
  assert.equal(parseBudgetCapFromFilter("Under S$0"), undefined);
  assert.equal(parseBudgetCapFromFilter("Rice"), undefined);
  assert.equal(isBrowseFilterId("Under S$12"), true);
  assert.equal(isBrowseFilterId("Local"), false);
});

test("tapping a chip adds it, tapping again removes it, and All clears every chip", () => {
  assert.deepEqual(toggleFilterId(["Halal"], "Rice"), ["Halal", "Rice"]);
  assert.deepEqual(toggleFilterId(["Halal", "Rice"], "Halal"), ["Rice"]);
  assert.deepEqual(toggleFilterId(["Halal"], "Local"), ["Halal"]);
  assert.deepEqual(toggleFilterId(["Halal", "Rice"], BROWSE_ALL_FILTER), []);
});
