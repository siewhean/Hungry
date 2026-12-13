// The average rating on dish and stall pages. Run with `node scripts/test-render.mjs <this file>`.
import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { createElement } from "react";

import { RatingSummary, litShare, starFill } from "@/components/review/RatingSummary";
import { cleanup, render } from "@/test/render";

afterEach(cleanup);

test("starFill lights whole stars and the exact part of the next one", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((index) => Number(starFill(4.4, index).toFixed(2))),
    [1, 1, 1, 1, 0.4],
  );
  assert.equal(starFill(0, 0), 0);
  assert.equal(starFill(9, 4), 1);
  assert.equal(starFill(Number.NaN, 0), 0);
});

test("litShare keeps the lit edge inside the glyph, never past the box", () => {
  assert.equal(litShare(0), 0);
  assert.equal(litShare(1), 1);
  assert.ok(litShare(0.4) > 0.4 * 0.8 && litShare(0.4) < 1);
  assert.ok(litShare(0.1) < litShare(0.9));
});

test("it reads as one element: score, count and 'out of 5'", async () => {
  const view = await render(createElement(RatingSummary, { rating: 4.36, count: 12 }));
  assert.ok(view.findByLabel("Rated 4.4 out of 5 from 12 ratings"));
  assert.match(view.text(), /4\.4/);
  assert.match(view.text(), /\(12 ratings\)/);
});

test("one rating is singular, and a page can name its own noun", async () => {
  const view = await render(
    createElement(RatingSummary, { rating: 5, count: 1, noun: "dish rating" }),
  );
  assert.ok(view.findByLabel("Rated 5.0 out of 5 from 1 dish rating"));
});

test("with no ratings it says so instead of drawing empty stars", async () => {
  const view = await render(createElement(RatingSummary, { rating: 0, count: 0, testID: "r" }));
  assert.match(view.text(), /No ratings yet/);
  assert.equal(view.findByTestId("r-star-0"), null);
});

test("4.4 lights four whole stars and part of the fifth", async () => {
  const view = await render(createElement(RatingSummary, { rating: 4.4, count: 3, testID: "r" }));
  for (const index of [0, 1, 2, 3]) assert.ok(view.findByTestId(`r-star-${index}`));
  assert.ok(view.findByTestId("r-star-4"), "the fifth star is partly lit");
  const low = await render(createElement(RatingSummary, { rating: 0.0001, count: 1, testID: "s" }));
  assert.ok(low.findByTestId("s-star-0"));
});
