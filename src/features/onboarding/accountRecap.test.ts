import assert from "node:assert/strict";
import test from "node:test";

import { accountRecap } from "./accountRecap";

const nothing = { areaNames: [], dietLabels: [], likedCount: 0, mealTimes: {} };

test("a person who skipped everything gets no recap", () => {
  assert.deepEqual(accountRecap(nothing), []);
});

test("the recap names the person's own answers in order", () => {
  assert.deepEqual(
    accountRecap({
      areaNames: ["Jurong West"],
      dietLabels: ["Halal"],
      likedCount: 3,
      mealTimes: { lunch: "12:00", dinner: "19:00" },
    }),
    ["Jurong West", "Halal", "3 dishes you like", "Lunch, Dinner"],
  );
});

test("long lists become counts, and one dish is singular", () => {
  assert.deepEqual(
    accountRecap({
      ...nothing,
      areaNames: ["Jurong West", "Boon Lay", "Orchard"],
      dietLabels: ["Halal", "Nut Free", "Dairy Free"],
      likedCount: 1,
    }),
    ["Jurong West +2", "3 dietary needs", "1 dish you like"],
  );
});
