import assert from "node:assert/strict";
import test from "node:test";

import { visualProgressFraction } from "./AnimatedProgressBar";

test("visualProgressFraction gives 0% an endowed 8% starter segment", () => {
  assert.equal(visualProgressFraction(0), 0.08);
});

test("visualProgressFraction increases monotonically on early progress steps", () => {
  const zero = visualProgressFraction(0);
  const oneOf25 = visualProgressFraction(1 / 25);
  const half = visualProgressFraction(0.5);
  const full = visualProgressFraction(1);

  assert.ok(Math.abs(oneOf25 - 0.1168) < 1e-9);
  assert.ok(Math.abs(half - 0.54) < 1e-9);
  assert.equal(full, 1);
  assert.ok(zero < oneOf25 && oneOf25 < half && half < full);
});

test("visualProgressFraction clamps negative, NaN, and >1 values safely", () => {
  assert.equal(visualProgressFraction(-0.5), 0.08);
  assert.equal(visualProgressFraction(Number.NaN), 0.08);
  assert.equal(visualProgressFraction(1.4), 1);
});

test("visualProgressFraction returns raw clamped fraction when minStarter is 0", () => {
  assert.equal(visualProgressFraction(0, 0), 0);
  assert.equal(visualProgressFraction(0.4, 0), 0.4);
  assert.equal(visualProgressFraction(1.2, 0), 1);
});
