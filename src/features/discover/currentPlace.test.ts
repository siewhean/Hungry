import assert from "node:assert/strict";
import test from "node:test";

import type { CatalogPlace } from "@/lib/services/catalog";
import { isStillInPlace, pickedPlaceSuccessor, startCurrentPlaceLookup } from "./currentPlace";
import { preferBuildingBites } from "./bites";
import type { Bite } from "@/lib/services/types";

const jem: CatalogPlace = {
  id: "b-jem",
  name: "JEM",
  venueCount: 40,
  latitude: 1.3331,
  longitude: 103.7437,
};

test("a place is kept while the phone stays within the leave radius, dropped beyond it", () => {
  assert.equal(isStillInPlace(jem, { latitude: 1.3331, longitude: 103.7437 }), true);
  // ~110 m north: past the 100 m enter radius but inside the 160 m leave radius.
  assert.equal(isStillInPlace(jem, { latitude: 1.3341, longitude: 103.7437 }), true);
  // ~220 m north: out.
  assert.equal(isStillInPlace(jem, { latitude: 1.3351, longitude: 103.7437 }), false);
  assert.equal(
    isStillInPlace({ ...jem, latitude: undefined }, { latitude: 1.3331, longitude: 103.7437 }),
    false,
  );
});

test("preferBuildingBites puts the current building first and keeps each group's order", () => {
  const bite = (id: string, buildingId: string) => ({ id, buildingId }) as unknown as Bite;
  const bites = [bite("a", "x"), bite("b", "jem"), bite("c", "x"), bite("d", "jem")];
  assert.deepEqual(
    preferBuildingBites(bites, "jem").map((item) => item.id),
    ["b", "d", "a", "c"],
  );
  assert.equal(preferBuildingBites(bites, undefined), bites);
});

test("a stalled retry still ends at the original place lookup deadline", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const answers: (CatalogPlace | undefined)[] = [];
  let calls = 0;
  let completeRetry!: (places: CatalogPlace[]) => void;
  startCurrentPlaceLookup(
    () => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error("temporarily offline"))
        : new Promise((resolve) => {
            completeRetry = resolve;
          });
    },
    (place) => answers.push(place),
  );
  await new Promise<void>((resolve) => setImmediate(resolve));

  t.mock.timers.tick(2_000);
  assert.equal(calls, 2);
  assert.deepEqual(answers, []);
  t.mock.timers.tick(1_000);
  assert.deepEqual(answers, [undefined]);

  completeRetry([jem]);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(answers, [undefined]);
});

test("cancelling a place lookup discards its result and stops its timer", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let resolveResult!: (places: CatalogPlace[]) => void;
  const cancel = startCurrentPlaceLookup(
    () =>
      new Promise((resolve) => {
        resolveResult = resolve;
      }),
    () => assert.fail("a cancelled read must not resolve"),
  );
  cancel();
  resolveResult([jem]);
  await new Promise<void>((resolve) => setImmediate(resolve));
  t.mock.timers.tick(3_000);
});

test("a picked mall stays itself, and a merged-away pick moves to the same-named place", () => {
  const picked = { id: "b-old", name: "Northpoint City", venueCount: 0 };
  const merged = { id: "b-kept", name: "Northpoint City ", venueCount: 120 };
  const neighbour = { id: "b-next", name: "Yishun Park Hawker Centre", venueCount: 40 };
  assert.equal(pickedPlaceSuccessor(picked, []), undefined, "no answer keeps the pick");
  assert.equal(
    pickedPlaceSuccessor(picked, [neighbour, { ...picked, venueCount: 80 }]),
    undefined,
    "the pick still exists",
  );
  assert.equal(pickedPlaceSuccessor(picked, [neighbour, merged]), merged);
  assert.equal(pickedPlaceSuccessor(picked, [neighbour]), undefined, "never a neighbour");
});
