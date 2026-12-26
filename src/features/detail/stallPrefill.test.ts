import assert from "node:assert/strict";
import test from "node:test";

import { readStallPrefill, stallPrefillFrom } from "./stallPrefill";

test("a stall card gives its name, photo and place, and nothing that can go out of date", () => {
  assert.deepEqual(
    stallPrefillFrom({
      name: "  Tian Tian ",
      imageUrl: "https://cdn.example.sg/tian-tian.jpg",
      buildingName: "Maxwell Food Centre",
      planningArea: "Downtown Core",
      // What a card may also carry: none of it may reach the page before the live answer.
      isOpen: true,
      halalStatus: "yes",
      rating: 4.8,
      distanceMeters: 120,
    } as never),
    {
      name: "Tian Tian",
      imageUrl: "https://cdn.example.sg/tian-tian.jpg",
      locationName: "Maxwell Food Centre",
    },
  );
});

test("the place falls back to the area, and missing facts are left out", () => {
  assert.deepEqual(stallPrefillFrom({ name: "Laksa", planningArea: "Queenstown" }), {
    name: "Laksa",
    locationName: "Queenstown",
  });
  assert.deepEqual(stallPrefillFrom({ name: "Laksa" }), { name: "Laksa" });
  assert.equal(stallPrefillFrom({ name: "  " }), undefined);
  assert.equal(stallPrefillFrom(undefined), undefined);
});

test("only a card's own prefill is read back: text from a link is not one", () => {
  const prefill = stallPrefillFrom({ name: "Laksa" });
  assert.equal(readStallPrefill(prefill), prefill);
  for (const value of [undefined, null, "Laksa", "[object Object]", ["Laksa"], {}, { name: 1 }]) {
    assert.equal(readStallPrefill(value), undefined);
  }
});
