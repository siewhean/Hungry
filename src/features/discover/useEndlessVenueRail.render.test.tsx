import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { useEndlessVenueRail } from "@/features/discover/useEndlessVenueRail";
import type { CatalogPageRequest, CatalogRawVenueCard } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { cleanup, render, settle } from "@/test/render";

afterEach(cleanup);

function makeVenue(id: string): CatalogRawVenueCard {
  return {
    id,
    buildingId: "b-1",
    name: `Stall ${id}`,
    menuCount: 5,
    verificationStatus: "verified",
    menuRightsStatus: "operator_owned",
    mediaRightsStatus: "brand_official",
  };
}

async function mount(request: Omit<CatalogPageRequest, "cursor" | "limit"> | null) {
  let latest: ReturnType<typeof useEndlessVenueRail> | undefined;
  function Probe() {
    latest = useEndlessVenueRail(request);
    return null;
  }
  await render(<Probe />);
  return () => latest!;
}

test("useEndlessVenueRail paginates cursors, steps radius rings, and deduplicates stalls", async () => {
  const service = getCatalogRawService();
  const original = service.listVenues;
  const requests: CatalogPageRequest[] = [];
  service.listVenues = async (req) => {
    requests.push(req);
    if (req.radiusMeters === 3000 && !req.cursor) {
      return {
        items: [makeVenue("v1"), makeVenue("v2")],
        nextCursor: "c1",
        releaseId: "r1",
        totals: { venues: 2, dishes: 0 },
      };
    }
    if (req.radiusMeters === 3000 && req.cursor === "c1") {
      return {
        items: [makeVenue("v2"), makeVenue("v3")],
        releaseId: "r1",
        totals: { venues: 3, dishes: 0 },
      };
    }
    if (req.radiusMeters === 6000) {
      return {
        items: [makeVenue("v3"), makeVenue("v4")],
        releaseId: "r1",
        totals: { venues: 4, dishes: 0 },
      };
    }
    return { items: [], releaseId: "r1", totals: { venues: 0, dishes: 0 } };
  };

  try {
    const rail = await mount({
      coordinate: { latitude: 1.3376, longitude: 103.6973 },
      radiusMeters: 3000,
      dietaryFlags: ["vegetarian"],
      sort: "nearby",
    });

    rail().loadMore();
    await settle();
    assert.deepEqual(
      rail().items.map((i) => i.venue.id),
      ["v1", "v2"],
    );

    rail().loadMore();
    await settle();
    assert.deepEqual(
      rail().items.map((i) => i.venue.id),
      ["v1", "v2", "v3"],
    );

    rail().loadMore();
    await settle();
    assert.deepEqual(
      rail().items.map((i) => i.venue.id),
      ["v1", "v2", "v3", "v4"],
    );
    assert.ok(
      rail().entries.some((e) => e.kind === "divider" && e.label === "Further out · 3–6 km"),
    );
    assert.deepEqual(requests[2].dietaryFlags, ["vegetarian"]);
  } finally {
    service.listVenues = original;
  }
});
