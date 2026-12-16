// The Home dietary row reads the catalogue only for needs it can ask for, and only once per request.
// Run with `node scripts/test-render.mjs src/features/discover/useDietaryCatalogRow.render.test.tsx`.
import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import type { HomeChipId } from "@/features/discover/homeChipFilter";
import { useDietaryCatalogRow } from "@/features/discover/useDietaryCatalogRow";
import type { CatalogPageRequest, CatalogRawDishCard } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { cleanup, render, settle } from "@/test/render";

afterEach(cleanup);

function card(id: string, dietaryFlags: string[], name = `Dish ${id}`): CatalogRawDishCard {
  return {
    id,
    venueId: "venue-1",
    buildingId: "bld-1",
    name,
    venueName: "Stall",
    cuisineTags: [],
    dietaryFlags,
    sectionTags: [],
    verificationStatus: "unverified" as CatalogRawDishCard["verificationStatus"],
    menuRightsStatus: "",
    mediaRightsStatus: "",
  };
}

function stub(items: CatalogRawDishCard[]) {
  const service = getCatalogRawService();
  const original = service.listDishes;
  const requests: CatalogPageRequest[] = [];
  service.listDishes = async (request) => {
    requests.push(request);
    return { items, releaseId: "r1", totals: { venues: 0, dishes: 0 } };
  };
  return { requests, restore: () => (service.listDishes = original) };
}

async function mount(chipIds: HomeChipId[], savedNeeds: string[]) {
  let latest: ReturnType<typeof useDietaryCatalogRow> | undefined;
  function Probe() {
    latest = useDietaryCatalogRow({
      enabled: true,
      chipIds,
      savedNeeds,
      latitude: 1.3,
      longitude: 103.8,
      radiusMeters: 3000,
    });
    return null;
  }
  await render(<Probe />);
  return () => latest!;
}

test("saved needs the catalogue cannot be asked for make no extra read", async () => {
  const calls = stub([]);
  try {
    const row = await mount(["dietary"], ["pork_free", "nut_free", "keto"]);
    await settle();
    assert.equal(calls.requests.length, 0);
    assert.equal(row().isActive, false);
    assert.equal(row().isLoadingFirst, false);
  } finally {
    calls.restore();
  }
});

test("halal plus nut free asks for halal and keeps only the nut free dishes, once each", async () => {
  const calls = stub([
    card("a", ["halal", "nut_free"]),
    card("b", ["halal"]),
    card("c", ["halal", "nut_free"], "DISH A"),
  ]);
  try {
    const row = await mount(["dietary"], ["halal", "nut_free"]);
    await settle();
    assert.equal(calls.requests.length, 1);
    assert.deepEqual(calls.requests[0].dietaryFlags, ["halal"]);
    assert.deepEqual(
      row().cards.map((bite) => bite.dishId),
      ["a"],
      "dish b misses nut free; dish c is dish a again, in capitals",
    );
    assert.equal(row().title, "Dishes for your needs");
    assert.equal(row().seeAllFilter, null);
    assert.equal(row().isLoadingFirst, false);
  } finally {
    calls.restore();
  }
});

test("the Vegetarian chip reads vegetarian dishes and See all opens the vegetarian list", async () => {
  const service = getCatalogRawService();
  const original = service.listDishes;
  const requests: CatalogPageRequest[] = [];
  let release: () => void = () => undefined;
  service.listDishes = (request) => {
    requests.push(request);
    return new Promise((resolve) => {
      release = () =>
        resolve({
          items: [card("v", ["vegetarian"])],
          releaseId: "r1",
          totals: { venues: 0, dishes: 0 },
        });
    });
  };
  try {
    const row = await mount(["vegetarian"], []);
    // Still reading: the row shows its skeleton, so Home does not say nothing matched.
    assert.equal(row().isLoadingFirst, true);
    release();
    await settle();
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].dietaryFlags, ["vegetarian"]);
    assert.equal(row().isLoadingFirst, false);
    assert.equal(row().title, "Vegetarian dishes near you");
    assert.equal(row().seeAllFilter, "Vegetarian");
    assert.equal(row().cards.length, 1);
  } finally {
    service.listDishes = original;
  }
});
