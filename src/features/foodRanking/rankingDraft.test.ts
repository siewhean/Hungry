// What the owner edits in one food (rankingDraft), and the reasons shown when it is not saved.

import assert from "node:assert/strict";
import test from "node:test";

import {
  draftFrom,
  rankingItems,
  styleItems,
  withScore,
} from "@/features/foodRanking/rankingDraft";
import { foodRankingShareUrl } from "@/features/share/profileShare";
import {
  FoodRankingUnavailableError,
  foodRankingErrorMessage,
} from "@/lib/services/foodRankingUnavailable";
import type { Bite, FoodRankingStyle, RankedDish } from "@/lib/services/types";

const dish = (id: string, place: number, rest: Partial<RankedDish> = {}): RankedDish => ({
  place,
  post: { id } as Bite,
  styleValues: [],
  ...rest,
});

test("a new order keeps each dish's advice and tip, and drops an empty tip", () => {
  const draft = draftFrom([
    dish("a", 1, { advice: "must_try", tip: "Go early" }),
    dish("b", 2, { tip: "Add cockles" }),
  ]);
  draft.order = ["b", "a", "c"];
  draft.notes.b = { tip: "   " };
  assert.deepEqual(rankingItems(draft), [
    { postId: "b", advice: undefined, tip: undefined },
    { postId: "a", advice: "must_try", tip: "Go early" },
    { postId: "c", advice: undefined, tip: undefined },
  ]);
});

test("scores: a tap sets one, the same tap clears it, and a dish with none is left out", () => {
  const style: FoodRankingStyle = {
    id: "s",
    name: "S",
    method: "score",
    labels: ["Heat", "Value", "New"],
  };
  const draft = draftFrom(
    [dish("a", 1, { styleValues: [{ styleId: "s", scores: [4, 2] }] }), dish("b", 2)],
    style,
  );
  assert.deepEqual(styleItems(draft, style), [{ postId: "a", scores: [4, 2, 0] }]);
  draft.scores.b = withScore(undefined, 3, 1, 5);
  assert.deepEqual(draft.scores.b, [0, 5, 0]);
  draft.scores.a = withScore(withScore(draft.scores.a, 3, 0, 4), 3, 1, 2);
  assert.deepEqual(styleItems(draft, style), [{ postId: "b", scores: [0, 5, 0] }]);
});

test("a style placed by hand starts from its own places; groups send one group for each dish", () => {
  const order: FoodRankingStyle = { id: "s", name: "S", method: "order", labels: [] };
  const placed = (id: string, place: number, position: number) =>
    dish(id, place, { styleValues: [{ styleId: "s", position }] });
  const draft = draftFrom([placed("a", 1, 2), placed("b", 2, 1), dish("c", 3)], order);
  assert.deepEqual(styleItems(draft, order), [
    { postId: "b", position: 1 },
    { postId: "a", position: 2 },
  ]);
  const groups: FoodRankingStyle = { id: "g", name: "G", method: "groups", labels: ["Lunch"] };
  const sorted = draftFrom([dish("a", 1, { styleValues: [{ styleId: "g", group: 0 }] })], groups);
  assert.deepEqual(styleItems(sorted, groups), [{ postId: "a", group: 0 }]);
});

test("the server's own reason is shown; anything else gets the plain sentence", () => {
  const fallback = "Couldn't save.";
  assert.match(
    foodRankingErrorMessage(new FoodRankingUnavailableError(), fallback),
    /being updated/,
  );
  assert.equal(
    foodRankingErrorMessage({ code: "22023", message: "You can have up to 5 styles." }, fallback),
    "You can have up to 5 styles.",
  );
  assert.equal(
    foodRankingErrorMessage({ code: "57014", message: "canceling" }, fallback),
    fallback,
  );
  assert.equal(foodRankingErrorMessage(null, fallback), fallback);
});

test("a shared ranking links to the food, and the whole portfolio without one", () => {
  assert.match(
    foodRankingShareUrl("u1", "Chicken Rice", "system_share"),
    /\/user\/u1\/portfolio\?food=Chicken%20Rice&src=system_share$/,
  );
  assert.match(
    foodRankingShareUrl("u1", undefined, "system_share"),
    /\/user\/u1\/portfolio\?src=system_share$/,
  );
});
