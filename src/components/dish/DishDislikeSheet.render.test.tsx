import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach } from "node:test";

import { DishDislikeSheet } from "@/components/dish/DishDislikeSheet";
import type { PreferenceDishInput } from "@/lib/ai/preferenceEngineV3";
import { cleanup, render } from "@/test/render";

afterEach(cleanup);

function makeInput(
  overrides: Partial<PreferenceDishInput> & { id: string; name: string },
): PreferenceDishInput {
  return {
    price: 6,
    priceRange: "$$",
    distanceMeters: 300,
    rating: 4.4,
    reviewCount: 15,
    tasteTags: [],
    cuisineTags: [],
    tasteVector: { sweet: 4, spicy: 2, sour: 2, salty: 5, rich: 5, aromatic: 5 },
    tasteConfidence: 0.9,
    ...overrides,
  };
}

test("DishDislikeSheet for Coke Zero shows Not sweet enough and Zero sugar, never Too spicy or Too sweet", async () => {
  const received: unknown[] = [];
  const cokeZero = makeInput({
    id: "drink-coke-zero",
    name: "Coke Zero",
    foodTypeTag: "soft drinks",
    course: "drink",
    tasteVector: { sweet: 1, spicy: 0, sour: 1, salty: 0, rich: 0, aromatic: 2 },
  });
  const view = await render(
    createElement(DishDislikeSheet, {
      dish: cokeZero,
      onClose: () => undefined,
      onSelectFeedback: (fb) => received.push(fb),
    }),
  );

  assert.ok(view.findByTestId("dislike-axis-not_sweet_enough"));
  assert.equal(view.findByTestId("dislike-axis-too_spicy"), null);
  assert.equal(view.findByTestId("dislike-axis-too_sweet"), null);
  assert.ok(view.findByTestId("dislike-token-zero_sugar"));
  assert.ok(view.findByTestId("dislike-token-carbonated"));
  assert.match(
    view.findByTestId("dislike-dish-style")?.textContent ?? "",
    /Not Drinks dishes in general/,
  );

  await view.press(view.findByTestId("dislike-axis-not_sweet_enough"));
  assert.deepEqual(received, [{ action: "dislike", reason: "not_sweet_enough" }]);
});

test("DishDislikeSheet for Seafood Marinara isolates Tomato sauce and names Pasta explicitly", async () => {
  const received: unknown[] = [];
  const marinara = makeInput({
    id: "p-marinara",
    name: "Seafood Marinara Pasta",
    tasteVector: { sweet: 4, spicy: 2, sour: 5, salty: 6, rich: 5, aromatic: 6 },
  });
  const view = await render(
    createElement(DishDislikeSheet, {
      dish: marinara,
      onClose: () => undefined,
      onSelectFeedback: (fb) => received.push(fb),
    }),
  );

  assert.ok(view.findByTestId("dislike-token-tomato_sauce"));
  assert.ok(view.findByTestId("dislike-token-seafood"));
  assert.equal(view.findByTestId("dislike-token-noodles"), null);
  assert.equal(view.findByTestId("dislike-token-western"), null);
  assert.match(
    view.findByTestId("dislike-dish-style")?.textContent ?? "",
    /Not Pasta dishes in general/,
  );

  await view.press(view.findByTestId("dislike-token-tomato_sauce"));
  const confirmBtn = view.findByTestId("dislike-confirm-ingredients");
  assert.ok(confirmBtn);
  assert.match(confirmBtn.textContent ?? "", /Avoid Tomato sauce/);

  await view.press(confirmBtn);
  assert.deepEqual(received, [
    { action: "dislike", reason: "ingredient", avoidTokens: ["tomato_sauce"] },
  ]);
});
