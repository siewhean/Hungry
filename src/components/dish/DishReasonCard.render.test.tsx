import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { createElement } from "react";

import { DishReasonCard } from "@/components/dish/DishReasonCard";
import { cleanup, render } from "@/test/render";

afterEach(cleanup);

const noop = () => undefined;
const base = { liked: false, disliked: false, onLike: noop, onDislike: noop };

test("with nothing to say the card only asks, and the buttons still teach Hungry", async () => {
  const taps: string[] = [];
  const view = await render(
    createElement(DishReasonCard, {
      ...base,
      reason: null,
      onLike: () => taps.push("like"),
      onDislike: () => taps.push("dislike"),
    }),
  );
  assert.equal(view.findByTestId("dish-palate-recommendation"), null);
  assert.match(view.text(), /Is this your kind of dish\?/);
  await view.press(view.findByTestId("dish-feedback-like"));
  await view.press(view.findByTestId("dish-feedback-dislike"));
  assert.deepEqual(taps, ["like", "dislike"]);
});

test("a reason shows its title, words, match, tastes and where they come from", async () => {
  const view = await render(
    createElement(DishReasonCard, {
      ...base,
      liked: true,
      reason: {
        kind: "personal",
        title: "Why it suits you",
        body: "Spicy kick you love",
        matchPercent: 88,
        tastes: [{ label: "Spicy", fill: 0.8 }],
        note: "Based on diner ratings.",
      },
    }),
  );
  assert.ok(view.findByTestId("dish-palate-recommendation"));
  assert.match(
    view.text(),
    /Why it suits you88% matchSpicy kick you loveSpicyLikedNot for meBased on diner ratings\./,
  );
});
