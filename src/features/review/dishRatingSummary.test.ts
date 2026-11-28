import assert from "node:assert/strict";
import test from "node:test";

import { dishRatingSummary } from "./dishRatingSummary";

test("averages require three ratings while a small sample still shows its count", () => {
  assert.equal(dishRatingSummary(0, 0).label, undefined);
  assert.deepEqual(dishRatingSummary(5, 1), {
    average: undefined,
    count: 1,
    label: "1 rating so far",
  });
  assert.deepEqual(dishRatingSummary(4.5, 2), {
    average: undefined,
    count: 2,
    label: "2 ratings so far",
  });
  assert.deepEqual(dishRatingSummary(4.2, 3), { average: 4.2, count: 3, label: "3 ratings" });
});
