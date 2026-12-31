import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { useEndlessDishRail } from "@/features/discover/useEndlessDishRail";
import type { CatalogPageRequest, CatalogRawDishCard } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { cleanup, render, settle } from "@/test/render";

afterEach(cleanup);

function makeDish(id: string): CatalogRawDishCard {
  return {
    id,
    venueId: `v-${id}`,
    buildingId: "b-1",
    name: `Dish ${id}`,
    venueName: `Stall ${id}`,
    cuisineTags: [],
    dietaryFlags: ["halal"],
    sectionTags: [],
    verificationStatus: "verified",
    menuRightsStatus: "operator_owned",
    mediaRightsStatus: "brand_official",
  };
}

async function mount(request: Omit<CatalogPageRequest, "cursor" | "limit"> | null) {
  let latest: ReturnType<typeof useEndlessDishRail> | undefined;
  function Probe() {
    latest = useEndlessDishRail(request);
    return null;
  }
  await render(<Probe />);
  return () => latest!;
}

test("expands through 3 -> 6 -> 12 -> 25 km rings and keeps dietaryFlags on continuation", async () => {
  const service = getCatalogRawService();
  const original = service.listDishes;
  const requests: CatalogPageRequest[] = [];
  const replies: Record<string, CatalogRawDishCard[]> = {
    "3000": [makeDish("d1")],
    "6000": [makeDish("d1"), makeDish("d2")],
    "12000": [makeDish("d3")],
    "25000": [makeDish("d4")],
    continuation: [makeDish("d5")],
  };
  service.listDishes = async (req) => {
    requests.push(req);
    const key = req.foodKeywords?.length ? String(req.radiusMeters) : "continuation";
    return {
      items: replies[key] ?? [],
      releaseId: "r1",
      totals: { venues: 0, dishes: 0 },
    };
  };

  try {
    const rail = await mount({
      coordinate: { latitude: 1.3376, longitude: 103.6973 },
      radiusMeters: 3000,
      dietaryFlags: ["halal"],
      foodKeywords: ["laksa"],
      sort: "quality",
    });

    // Ring 0: 3000m
    rail().loadMore();
    await settle();
    assert.deepEqual(
      rail().bites.map((b) => b.dishId),
      ["d1"],
    );
    assert.equal(rail().currentRadiusMeters, 6000);

    // Ring 1: 6000m (dedupes d1, emits divider before d2)
    rail().loadMore();
    await settle();
    assert.deepEqual(
      rail().bites.map((b) => b.dishId),
      ["d1", "d2"],
    );
    assert.ok(
      rail().entries.some((e) => e.kind === "divider" && e.label === "Further out · 3–6 km"),
    );

    // Ring 2: 12000m
    rail().loadMore();
    await settle();
    // Ring 3: 25000m
    rail().loadMore();
    await settle();
    assert.equal(rail().inContinuation, true);

    // Option A continuation: drops foodKeywords, STRICTLY retains dietaryFlags!
    rail().loadMore();
    await settle();
    const contReq = requests[requests.length - 1];
    assert.equal(contReq.foodKeywords, undefined);
    assert.deepEqual(contReq.dietaryFlags, ["halal"]);
    assert.deepEqual(
      rail().bites.map((b) => b.dishId),
      ["d1", "d2", "d3", "d4", "d5"],
    );
    assert.ok(
      rail().entries.some(
        (e) =>
          e.kind === "divider" &&
          e.dividerKind === "continuation" &&
          e.label === "More nearby dishes",
      ),
    );
  } finally {
    service.listDishes = original;
  }
});
