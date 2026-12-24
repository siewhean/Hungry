import assert from "node:assert/strict";
import test from "node:test";

import { formatDishPriceChecked } from "@/features/detail/dishFreshness";

test("a price says when it was checked, and says nothing without a real date", () => {
  const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  assert.match(formatDishPriceChecked(twoDaysAgo) ?? "", /^Price checked 2d/);
  assert.equal(formatDishPriceChecked(undefined), undefined);
  assert.equal(formatDishPriceChecked("not a date"), undefined);
});
