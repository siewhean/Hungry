import assert from "node:assert/strict";
import test from "node:test";

import {
  getCostumeProgress,
  matchDishToCostumeSlugs,
  recordDistinctDishTry,
} from "./costumeUnlocks";

test("matchDishToCostumeSlugs matches Singapore noodle variants and shorthands", () => {
  assert.deepEqual(matchDishToCostumeSlugs({ id: "d1", name: "328 Katong Laksa" }), ["laksa"]);
  assert.deepEqual(matchDishToCostumeSlugs({ id: "d2", name: "Lau Pa Sat CKT" }), [
    "char-kway-teow",
  ]);
  assert.deepEqual(matchDishToCostumeSlugs({ id: "d3", name: "Dry BCM Mee Pok" }), [
    "bak-chor-mee",
  ]);
  assert.deepEqual(matchDishToCostumeSlugs({ id: "d4", name: "Penang Har Mee" }), ["prawn-mee"]);
  assert.deepEqual(matchDishToCostumeSlugs({ id: "d5", name: "Fish Ball Kway Teow Soup" }), [
    "fishball-noodles",
  ]);
  assert.deepEqual(matchDishToCostumeSlugs({ id: "d6", name: "Chicken Rice" }), []);
});

test("trying the SAME dish 25 times only counts as 1 distinct dish and keeps costume locked", () => {
  let tried: Record<string, string[]> = {};
  let unlocked: any[] = [];

  for (let i = 0; i < 25; i += 1) {
    const res = recordDistinctDishTry({
      dish: { id: "same-laksa-id", name: "Sungei Road Laksa" },
      triedDishIdsByCostume: tried,
      unlockedSlugs: unlocked,
    });
    tried = res.nextTriedDishIdsByCostume as Record<string, string[]>;
    unlocked = res.nextUnlockedSlugs;
    assert.deepEqual(res.newlyUnlocked, []);
  }

  const progress = getCostumeProgress("laksa", tried, unlocked);
  assert.equal(progress.count, 1);
  assert.equal(progress.remaining, 19);
  assert.equal(progress.unlocked, false);
});

test("trying 19 distinct dishes stays locked, and the 20th distinct dish unlocks the costume", () => {
  let tried: Record<string, string[]> = {};
  let unlocked: any[] = [];

  for (let i = 1; i <= 19; i += 1) {
    const res = recordDistinctDishTry({
      dish: { id: `laksa-${i}`, name: `Laksa Stall ${i}` },
      triedDishIdsByCostume: tried,
      unlockedSlugs: unlocked,
    });
    tried = res.nextTriedDishIdsByCostume as Record<string, string[]>;
    unlocked = res.nextUnlockedSlugs;
    assert.equal(res.newlyUnlocked.length, 0);
  }

  assert.equal(getCostumeProgress("laksa", tried, unlocked).unlocked, false);
  assert.equal(getCostumeProgress("laksa", tried, unlocked).count, 19);

  const twentieth = recordDistinctDishTry({
    dish: { id: "laksa-20", name: "Katong Laksa #20" },
    triedDishIdsByCostume: tried,
    unlockedSlugs: unlocked,
  });

  assert.deepEqual(twentieth.newlyUnlocked, ["laksa"]);
  assert.equal(
    getCostumeProgress("laksa", twentieth.nextTriedDishIdsByCostume, twentieth.nextUnlockedSlugs)
      .unlocked,
    true,
  );
});
