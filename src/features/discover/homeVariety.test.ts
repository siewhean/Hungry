import assert from "node:assert/strict";
import test from "node:test";

import {
  newVarietySeed,
  RECENT_PENALTY,
  RECENT_SHOWN_LIMIT,
  rememberShown,
  seededUnit,
  varyOrder,
} from "./homeVariety";

const ids = Array.from({ length: 30 }, (_, index) => `dish-${index}`);
const idOf = (id: string) => id;

test("seed 0 leaves the ranked order alone", () => {
  assert.deepEqual(varyOrder(ids, idOf, { seed: 0 }), ids);
});

test("the same seed always gives the same order, a new seed gives a different one", () => {
  const a = varyOrder(ids, idOf, { seed: 11 });
  assert.deepEqual(varyOrder(ids, idOf, { seed: 11 }), a);
  const orders = new Set([12, 13, 14, 15, 16].map((seed) => varyOrder(ids, idOf, { seed }).join()));
  assert.ok(orders.size > 1, "different seeds deal different orders");
});

test("it only reorders: every dish is still there once, and none moves far", () => {
  const varied = varyOrder(ids, idOf, { seed: 99 });
  assert.deepEqual([...varied].sort(), [...ids].sort());
  varied.forEach((id, position) => {
    assert.ok(Math.abs(position - ids.indexOf(id)) <= 12, `${id} moved too far`);
  });
});

test("the best-ranked dish stays within the top three", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const position = varyOrder(ids, idOf, { seed }).indexOf(ids[0]);
    assert.ok(position <= 2, `seed ${seed} put the top dish at ${position}`);
  }
});

test("dishes shown last time are pushed back", () => {
  const avoid = new Set(ids.slice(0, 6));
  for (let seed = 1; seed <= 50; seed += 1) {
    const top = varyOrder(ids, idOf, { seed, avoid }).slice(0, 6);
    const repeats = top.filter((id) => avoid.has(id)).length;
    assert.ok(repeats <= 1, `seed ${seed} repeated ${repeats} of last time's top six`);
  }
  assert.ok(RECENT_PENALTY > 0);
});

test("a short or empty list comes back as it is", () => {
  assert.deepEqual(varyOrder([], idOf, { seed: 5 }), []);
  assert.deepEqual(varyOrder(["only"], idOf, { seed: 5 }), ["only"]);
});

test("seededUnit stays in range and newVarietySeed is never 0", () => {
  for (let index = 0; index < 100; index += 1) {
    const unit = seededUnit(index + 1, `dish-${index}`);
    assert.ok(unit >= 0 && unit < 1);
  }
  assert.equal(
    newVarietySeed(() => 0),
    1,
  );
  assert.ok(newVarietySeed(() => 0.999999999) > 0);
});

test("rememberShown puts the newest first, drops repeats and keeps the limit", () => {
  assert.deepEqual(rememberShown(["a", "b", "c"], ["c", "d"]), ["c", "d", "a", "b"]);
  const many = Array.from({ length: RECENT_SHOWN_LIMIT + 10 }, (_, index) => `x${index}`);
  assert.equal(rememberShown([], many).length, RECENT_SHOWN_LIMIT);
});
