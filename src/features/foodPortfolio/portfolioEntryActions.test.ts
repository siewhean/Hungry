// The owner's sheet on one Food Portfolio diary entry (portfolioEntryActions): which choices it
// offers, and what it says about a review that stays public.

import assert from "node:assert/strict";
import test from "node:test";

import {
  entryActionSheet,
  entryName,
  onlyMeQuestion,
  onlyMeToast,
} from "@/features/foodPortfolio/portfolioEntryActions";
import type { Bite, PortfolioDiaryEntry } from "@/lib/services/types";

const post = (id: string, dishName = `Dish ${id}`, venueName = "Hill Street") =>
  ({ id, dishName, venueName }) as Bite;
const entry = (id: string, overrides: Partial<PortfolioDiaryEntry> = {}): PortfolioDiaryEntry => ({
  post: post(id),
  visibility: "public",
  dishFoodType: "Chicken Rice",
  pickKinds: [],
  ...overrides,
});

test("an entry's name is its dish at its stall", () => {
  assert.equal(entryName(post("x", "Laksa", "Sungei Road")), "Laksa at Sungei Road");
  assert.equal(entryName(post("x", "", "")), "A dish");
});

test("a public dish can be ranked with its food or go Only me; with no food it cannot be ranked", () => {
  assert.deepEqual(entryActionSheet(entry("b")), {
    title: "Dish b at Hill Street",
    options: [
      { id: "rank", label: "Rank my chicken rice" },
      { id: "private", label: "Make it Only me" },
    ],
  });
  assert.deepEqual(
    entryActionSheet(entry("c", { dishFoodType: undefined })).options.map((option) => option.id),
    ["private"],
  );
});

test("an Only me entry can only go public", () => {
  const sheet = entryActionSheet(entry("c", { visibility: "private" }));
  assert.match(sheet.message ?? "", /can't be ranked/);
  assert.deepEqual(
    sheet.options.map((option) => option.id),
    ["public"],
  );
});

test("going Only me says what happens to a review of the same dish", () => {
  const question = onlyMeQuestion(entry("c"));
  assert.equal(question.title, "Make Dish c at Hill Street Only me?");
  assert.match(question.message, /Your review stays public/);
  assert.deepEqual(
    question.options.map((option) => option.id),
    ["private"],
  );
  assert.match(onlyMeToast("linked"), /Your review is still public/);
  assert.match(onlyMeToast("unknown"), /If you reviewed this dish/);
  assert.equal(onlyMeToast("none"), "Only you can see this dish now.");
});
