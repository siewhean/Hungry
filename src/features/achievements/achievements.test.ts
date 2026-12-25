import assert from "node:assert/strict";
import test from "node:test";

import {
  ACHIEVEMENT_DEFINITIONS,
  computeAchievements,
  countAchievementMedals,
  isNearAchievementUnlock,
  sortAchievementsForRetention,
  type AchievementInput,
} from "./achievements";

const empty: AchievementInput = {
  triedDishes: 0,
  distinctCentres: 0,
  stallsVisited: 0,
  spicyDishes: 0,
  sweetDishes: 0,
  budgetDishes: 0,
  reviewsWritten: 0,
  dishesSaved: 0,
  tasteLeads: 0,
  foodTypes: 0,
};

const byId = (rows: ReturnType<typeof computeAchievements>, id: string) =>
  rows.find((row) => row.id === id)!;

test("a new diner starts every achievement at level 0 with a 1-step Day-1 bronze target", () => {
  const rows = computeAchievements(empty);
  assert.equal(rows.length, ACHIEVEMENT_DEFINITIONS.length);
  for (const row of rows) {
    assert.equal(row.level, 0);
    assert.equal(row.completed, false);
    assert.equal(row.fraction, 0);
    assert.equal(row.target, 1);
  }
});

test("trying the very first dish unlocks Dish collector level 1 and targets 10 next", () => {
  const first = byId(computeAchievements({ ...empty, triedDishes: 1 }), "dish-collector");
  assert.equal(first.level, 1);
  assert.equal(first.target, 10);
  assert.equal(first.fraction, 0);

  const half = byId(computeAchievements({ ...empty, triedDishes: 17 }), "dish-collector");
  assert.equal(half.level, 2);
  assert.equal(half.target, 25);
  assert.equal(Math.round(half.fraction * 100), 47);

  const done = byId(computeAchievements({ ...empty, triedDishes: 140 }), "dish-collector");
  assert.equal(done.completed, true);
  assert.equal(done.level, 5);
  assert.equal(done.target, 100);
  assert.equal(done.fraction, 1);
});

test("centre hopper, spice chaser and critic read their own counts", () => {
  const rows = computeAchievements({
    ...empty,
    distinctCentres: 5,
    spicyDishes: 3,
    reviewsWritten: 1,
  });
  assert.equal(byId(rows, "centre-hopper").level, 2);
  assert.match(byId(rows, "centre-hopper").description, /different hawker centres/);
  assert.equal(byId(rows, "spice-chaser").level, 1);
  assert.equal(byId(rows, "critic").level, 1);
});

test("negative or fractional counts never break a row", () => {
  const row = byId(computeAchievements({ ...empty, triedDishes: -4 }), "dish-collector");
  assert.equal(row.progress, 0);
  const fractional = byId(computeAchievements({ ...empty, triedDishes: 10.9 }), "dish-collector");
  assert.equal(fractional.level, 2);
});

test("range achievements count different tastes and kinds of food, not volume", () => {
  const rows = computeAchievements({ ...empty, tasteLeads: 5, foodTypes: 4 });
  const taste = rows.find((row) => row.id === "taste-explorer");
  const food = rows.find((row) => row.id === "food-explorer");
  assert.equal(taste?.level, 3);
  assert.equal(taste?.target, 6);
  assert.equal(food?.level, 1);
  assert.equal(food?.description, "Try 5 different kinds of food");
});

test("retention helpers sort near-complete goals first, flag near-unlocks, and count medals", () => {
  const rows = computeAchievements({
    ...empty,
    triedDishes: 9, // 9/10 toward level 2 -> fraction 8/9 = 0.89 (near unlock!)
    stallsVisited: 2, // 2/5 toward level 2 -> fraction 1/4 = 0.25
    dishesSaved: 50, // completed gold!
  });
  const sorted = sortAchievementsForRetention(rows);
  assert.equal(sorted[0]?.id, "dish-collector");
  assert.equal(sorted[1]?.id, "stall-explorer");
  assert.equal(sorted.at(-1)?.id, "curator");

  assert.equal(isNearAchievementUnlock(byId(rows, "dish-collector")), true);
  assert.equal(isNearAchievementUnlock(byId(rows, "curator")), false);

  const tally = countAchievementMedals(rows);
  assert.equal(tally.bronze, 2);
  assert.equal(tally.gold, 1);
  assert.equal(tally.totalUnlocked, 3);
});
