// The food ranking page's rules: its title and summary, which foods still need a best, and which
// dishes a choice sheet offers for a top three place.

import assert from "node:assert/strict";
import test from "node:test";

import {
  RANKING_CHOICE_LIMIT,
  bestLabel,
  dishChoices,
  placeCandidates,
  rankingSummary,
  rankingTitle,
  unrankedFoods,
} from "@/features/foodPortfolio/foodRanking";
import type { Bite, PortfolioDiaryEntry, PortfolioPicks } from "@/lib/services/types";

const post = (id: string) => ({ id, dishName: `Dish ${id}`, venueName: "Hill Street" }) as Bite;
const entry = (
  id: string,
  dishFoodType: string | undefined,
  visibility: "public" | "private" = "public",
): PortfolioDiaryEntry => ({ post: post(id), visibility, dishFoodType, pickKinds: [] });

const picks: PortfolioPicks = {
  topThree: [{ place: 1, post: post("a") }],
  bests: [{ foodType: "Laksa", post: post("a") }],
};

test("the title names the owner, or you, and never shows an empty name", () => {
  assert.equal(rankingTitle("Mei", false), "Mei's food ranking");
  assert.equal(rankingTitle("Mei", true), "My food ranking");
  assert.equal(rankingTitle("  ", false), "Food ranking");
  assert.equal(bestLabel(" Chicken Rice "), "Best chicken rice");
});

test("the summary counts top dishes and foods, one or many, and is empty with nothing ranked", () => {
  assert.equal(rankingSummary(picks), "1 top dish, best of 1 food");
  assert.equal(
    rankingSummary({
      topThree: [],
      bests: [...picks.bests, { foodType: "Satay", post: post("b") }],
    }),
    "Best of 2 foods",
  );
  assert.equal(rankingSummary({ topThree: [], bests: [] }), null);
});

test("foods still to rank: public, typed, without a best, most posted first", () => {
  const foods = unrankedFoods(
    [
      entry("a", "Laksa"),
      entry("b", "Satay"),
      entry("c", "Mee Pok"),
      entry("d", "mee pok"),
      entry("e", "Rojak", "private"),
      entry("f", undefined),
    ],
    picks,
  );
  assert.deepEqual(
    foods.map((food) => [food.foodType, food.entries.map((item) => item.post.id)]),
    [
      ["Mee Pok", ["c", "d"]],
      ["Satay", ["b"]],
    ],
  );
});

test("a place offers public dishes but not the one already there, and says where others are", () => {
  const entries = [entry("a", "Laksa"), entry("b", "Satay"), entry("c", "Rojak", "private")];
  assert.deepEqual(
    placeCandidates(entries, picks, 1).map((item) => item.post.id),
    ["b"],
  );
  assert.deepEqual(dishChoices(placeCandidates(entries, picks, 2), picks), [
    { id: "a", label: "Dish a at Hill Street (now #1)" },
    { id: "b", label: "Dish b at Hill Street" },
  ]);
  const many = Array.from({ length: 40 }, (_, index) => entry(`m${index}`, "Laksa"));
  assert.equal(placeCandidates(many, picks, 2).length, RANKING_CHOICE_LIMIT);
});
