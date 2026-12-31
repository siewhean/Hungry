import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import {
  MAX_REQUESTS_PER_RING,
  useInfiniteFeaturedStalls,
} from "@/features/discover/useInfiniteFeaturedStalls";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { FeaturedStallsNearbyRequest, FeaturedStallsNearbyResult } from "@/lib/services/types";
import { cleanup, render, settle } from "@/test/render";
import type { Coordinate, DietaryFlag, DishDetail, VenueSummary } from "@/types/domain";

afterEach(cleanup);

function makeStall(
  index: number,
  options?: { name?: string; dietaryFlags?: DietaryFlag[]; photoCount?: number },
): { venue: VenueSummary; dishes: DishDetail[] } {
  const id = `inf-${index}`;
  const venue: VenueSummary = {
    id,
    buildingId: "b-1",
    name: options?.name ?? `Featured Stall ${index}`,
    unitNumber: `#01-0${index}`,
    floor: "L1",
    isOpen: true,
    topDishId: `${id}-d1`,
    operatingHours: "10:00-22:00",
    deliveryLinks: [],
    distanceMeters: 200 + index * 20,
    mediaRightsStatus: "brand_official",
  };
  const photoCount = options?.photoCount ?? 5;
  const dishes: DishDetail[] = Array.from({ length: photoCount }, (_, d) => ({
    id: `${id}-d${d + 1}`,
    venueId: id,
    venueName: venue.name,
    buildingId: "b-1",
    name: `Dish ${index}-${d + 1}`,
    imageUrl: `https://cdn.example.com/${id}-d${d + 1}.jpg`,
    gallery: [`https://cdn.example.com/${id}-d${d + 1}.jpg`],
    price: 5.5 + d,
    priceRange: "$",
    rating: 4.5,
    reviewCount: 20,
    distanceMeters: venue.distanceMeters ?? 200,
    tasteTags: [],
    tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    dietaryFlags: options?.dietaryFlags ?? [],
    mustOrder: d === 0,
    availabilityFlags: ["available"],
    reviews: [],
    unitNumber: venue.unitNumber,
    floor: venue.floor,
    mediaRightsStatus: "brand_official",
    heroEligible: true,
    imageQualityScore: 85,
  }));
  return { venue, dishes };
}

function packStalls(
  stalls: { venue: VenueSummary; dishes: DishDetail[] }[],
): FeaturedStallsNearbyResult {
  const dishesByVenueId: Record<string, DishDetail[]> = {};
  for (const s of stalls) dishesByVenueId[s.venue.id] = s.dishes;
  return { venues: stalls.map((s) => s.venue), dishesByVenueId, rawVenueCount: stalls.length };
}

test("useInfiniteFeaturedStalls paginates with excludeVenueIds and preserves prior batch order", async () => {
  const discovery = getHungryService().discovery;
  const original = discovery.listFeaturedStallsNearby;
  const requests: FeaturedStallsNearbyRequest[] = [];
  const stall1 = makeStall(1);
  const stall2 = makeStall(2);

  discovery.listFeaturedStallsNearby = async (req) => {
    requests.push(req);
    const exclude = new Set(req.excludeVenueIds ?? []);
    if (req.radiusMeters === 3000 && !exclude.has("inf-1")) return packStalls([stall1]);
    if (req.radiusMeters === 6000 && exclude.has("inf-1")) return packStalls([stall2]);
    return { venues: [], dishesByVenueId: {}, rawVenueCount: 0 };
  };

  let latest: ReturnType<typeof useInfiniteFeaturedStalls> | undefined;
  function Probe() {
    latest = useInfiniteFeaturedStalls({
      enabled: true,
      isSupabaseDataSource: true,
      feedKey: "test-feed",
      gps: { latitude: 1.3376, longitude: 103.6973 },
      dietaryPreferences: [],
      batchSize: 10,
    });
    return null;
  }

  try {
    await render(<Probe />);
    await settle();
    assert.deepEqual(
      latest!.items.map((item) => item.id),
      ["inf-1"],
    );

    latest!.loadMore();
    await settle();
    assert.equal(requests[1].radiusMeters, 6000);
    assert.deepEqual(requests[1].excludeVenueIds, ["inf-1"]);
    assert.deepEqual(
      latest!.items.map((item) => item.id),
      ["inf-1", "inf-2"],
    );
    assert.equal(latest!.entries[0].distanceBanner, undefined);
    assert.equal(latest!.entries[1].distanceBanner, "More featured stalls · 3–6 km");
  } finally {
    discovery.listFeaturedStallsNearby = original;
  }
});

test("A1: 20 eligible stalls across two pages appear exactly once via reserve overflow", async () => {
  const discovery = getHungryService().discovery;
  const original = discovery.listFeaturedStallsNearby;
  const stalls = Array.from({ length: 20 }, (_, i) => makeStall(i + 1));
  let calls = 0;

  discovery.listFeaturedStallsNearby = async () => {
    calls += 1;
    return packStalls(stalls);
  };

  let latest: ReturnType<typeof useInfiniteFeaturedStalls> | undefined;
  function Probe() {
    latest = useInfiniteFeaturedStalls({
      enabled: true,
      isSupabaseDataSource: true,
      feedKey: "overflow-feed",
      gps: { latitude: 1.3376, longitude: 103.6973 },
      dietaryPreferences: [],
      batchSize: 10,
    });
    return null;
  }

  try {
    await render(<Probe />);
    await settle();
    assert.equal(latest!.items.length, 10);
    assert.equal(latest!.reserveCount, 10);
    assert.equal(calls, 1);

    latest!.loadMore();
    await settle();
    assert.equal(calls, 1, "second batch drains from reserve without extra network call");
    assert.equal(latest!.items.length, 20);
    assert.equal(new Set(latest!.items.map((it) => it.id)).size, 20);
    assert.equal(latest!.reserveCount, 0);
  } finally {
    discovery.listFeaturedStallsNearby = original;
  }
});

test("A1: filtered-out batch continues within 3 km before expanding to 6 km", async () => {
  const discovery = getHungryService().discovery;
  const original = discovery.listFeaturedStallsNearby;
  const requests: FeaturedStallsNearbyRequest[] = [];
  // First 3km batch: full page (10) of stalls with <5 photos (all rejected by photo filter).
  const badBatch = Array.from({ length: 10 }, (_, i) => makeStall(i + 1, { photoCount: 2 }));
  const goodStall = makeStall(99, { photoCount: 5 });

  discovery.listFeaturedStallsNearby = async (req) => {
    requests.push(req);
    const exclude = new Set(req.excludeVenueIds ?? []);
    if (req.radiusMeters === 3000 && exclude.size === 0) return packStalls(badBatch);
    if (req.radiusMeters === 3000 && exclude.size > 0) return packStalls([goodStall]);
    return packStalls([]);
  };

  let latest: ReturnType<typeof useInfiniteFeaturedStalls> | undefined;
  function Probe() {
    latest = useInfiniteFeaturedStalls({
      enabled: true,
      isSupabaseDataSource: true,
      feedKey: "within-ring-feed",
      gps: { latitude: 1.3376, longitude: 103.6973 },
      dietaryPreferences: [],
      batchSize: 10,
    });
    return null;
  }

  try {
    await render(<Probe />);
    await settle();
    assert.ok(requests.length >= 2);
    assert.ok(requests.length <= MAX_REQUESTS_PER_RING);
    assert.equal(requests[0].radiusMeters, 3000);
    assert.equal(requests[1].radiusMeters, 3000, "continues inside 3km before expanding to 6km");
    assert.deepEqual(
      latest!.items.map((it) => it.id),
      ["inf-99"],
    );
  } finally {
    discovery.listFeaturedStallsNearby = original;
  }
});

test("A1: distinguishes failed request (error=true, hasMore=true) from empty response (error=false, hasMore=false)", async () => {
  const discovery = getHungryService().discovery;
  const original = discovery.listFeaturedStallsNearby;
  let mode: "fail" | "empty" = "fail";

  discovery.listFeaturedStallsNearby = async () => {
    if (mode === "fail") return undefined;
    return packStalls([]);
  };

  let latest: ReturnType<typeof useInfiniteFeaturedStalls> | undefined;
  function Probe({ feedKey }: { feedKey: string }) {
    latest = useInfiniteFeaturedStalls({
      enabled: true,
      isSupabaseDataSource: true,
      feedKey,
      gps: { latitude: 1.3376, longitude: 103.6973 },
      dietaryPreferences: [],
      batchSize: 10,
    });
    return null;
  }

  try {
    const view = await render(<Probe feedKey="err-vs-empty-1" />);
    await settle();
    assert.equal(latest!.error, true);
    assert.equal(latest!.hasMore, true);

    mode = "empty";
    await view.rerender(<Probe feedKey="err-vs-empty-2" />);
    await settle();
    assert.equal(latest!.error, false);
    assert.equal(latest!.hasMore, false);
    assert.equal(latest!.items.length, 0);
  } finally {
    discovery.listFeaturedStallsNearby = original;
  }
});

test("A1: changing dietaryPreferences invalidates incompatible reserves and gps change discards stale response", async () => {
  const discovery = getHungryService().discovery;
  const original = discovery.listFeaturedStallsNearby;
  const nonHalal = Array.from({ length: 12 }, (_, i) => makeStall(i + 1, { dietaryFlags: [] }));
  const halal = [makeStall(50, { dietaryFlags: ["halal"] })];
  let resolveSlow: ((v: FeaturedStallsNearbyResult) => void) | undefined;

  discovery.listFeaturedStallsNearby = async (req) => {
    if (req.lat > 1.35) {
      return new Promise<FeaturedStallsNearbyResult>((res) => {
        resolveSlow = res;
      });
    }
    if (req.dietaryFlags?.includes("halal")) return packStalls(halal);
    return packStalls(nonHalal);
  };

  let latest: ReturnType<typeof useInfiniteFeaturedStalls> | undefined;
  function Probe({ dietary, gps }: { dietary: DietaryFlag[]; gps: Coordinate }) {
    latest = useInfiniteFeaturedStalls({
      enabled: true,
      isSupabaseDataSource: true,
      feedKey: "scope-feed",
      gps,
      dietaryPreferences: dietary,
      batchSize: 10,
    });
    return null;
  }

  try {
    const view = await render(
      <Probe dietary={[]} gps={{ latitude: 1.3376, longitude: 103.6973 }} />,
    );
    await settle();
    assert.equal(latest!.reserveCount, 2);

    // Dietary change drops non-halal reserve immediately.
    await view.rerender(
      <Probe dietary={["halal"]} gps={{ latitude: 1.3376, longitude: 103.6973 }} />,
    );
    await settle();
    assert.deepEqual(
      latest!.items.map((it) => it.id),
      ["inf-50"],
    );
    assert.equal(latest!.reserveCount, 0);

    // Start slow request at a new GPS, then switch back before it resolves.
    await view.rerender(<Probe dietary={["halal"]} gps={{ latitude: 1.36, longitude: 103.85 }} />);
    await view.rerender(
      <Probe dietary={["halal"]} gps={{ latitude: 1.3376, longitude: 103.6973 }} />,
    );
    await settle();
    resolveSlow?.(packStalls([makeStall(999, { dietaryFlags: ["halal"] })]));
    await settle();
    assert.ok(!latest!.items.some((it) => it.id === "inf-999"), "stale GPS response discarded");
  } finally {
    discovery.listFeaturedStallsNearby = original;
  }
});

test("A1: compatibilityFallbackCapped stops expansion without looping across rings", async () => {
  const discovery = getHungryService().discovery;
  const original = discovery.listFeaturedStallsNearby;
  const requests: FeaturedStallsNearbyRequest[] = [];
  const stall1 = makeStall(1);

  discovery.listFeaturedStallsNearby = async (req) => {
    requests.push(req);
    return { ...packStalls([stall1]), compatibilityFallbackCapped: true };
  };

  let latest: ReturnType<typeof useInfiniteFeaturedStalls> | undefined;
  function Probe() {
    latest = useInfiniteFeaturedStalls({
      enabled: true,
      isSupabaseDataSource: true,
      feedKey: "compat-feed",
      gps: { latitude: 1.3376, longitude: 103.6973 },
      dietaryPreferences: [],
      batchSize: 10,
    });
    return null;
  }

  try {
    await render(<Probe />);
    await settle();
    assert.equal(latest!.hasMore, false);
    latest!.loadMore();
    await settle();
    assert.equal(requests.length, 1, "does not loop into 6/12/25km on capped fallback");
  } finally {
    discovery.listFeaturedStallsNearby = original;
  }
});

test("A1: replaceUnusableStall swaps index 0 with reserve stall cleanly", async () => {
  const discovery = getHungryService().discovery;
  const original = discovery.listFeaturedStallsNearby;
  const stalls = Array.from({ length: 11 }, (_, i) => makeStall(i + 1));

  discovery.listFeaturedStallsNearby = async () => packStalls(stalls);

  let latest: ReturnType<typeof useInfiniteFeaturedStalls> | undefined;
  function Probe() {
    latest = useInfiniteFeaturedStalls({
      enabled: true,
      isSupabaseDataSource: true,
      feedKey: "swap-feed",
      gps: { latitude: 1.3376, longitude: 103.6973 },
      dietaryPreferences: [],
      batchSize: 10,
    });
    return null;
  }

  try {
    await render(<Probe />);
    await settle();
    assert.equal(latest!.items[0].id, "inf-1");
    assert.equal(latest!.reserveCount, 1);

    latest!.replaceUnusableStall("inf-1");
    await settle();
    assert.equal(latest!.items[0].id, "inf-11");
    assert.equal(latest!.reserveCount, 0);
    assert.equal(latest!.items.length, 10);
  } finally {
    discovery.listFeaturedStallsNearby = original;
  }
});

test("A1: going offline preserves already-loaded Featured stalls and pauses new fetches", async () => {
  const discovery = getHungryService().discovery;
  const original = discovery.listFeaturedStallsNearby;
  let calls = 0;
  const stalls = [makeStall(1), makeStall(2)];

  discovery.listFeaturedStallsNearby = async () => {
    calls += 1;
    return packStalls(stalls);
  };

  let latest: ReturnType<typeof useInfiniteFeaturedStalls> | undefined;
  function Probe({ offline }: { offline: boolean }) {
    latest = useInfiniteFeaturedStalls({
      enabled: true,
      isOffline: offline,
      isSupabaseDataSource: true,
      feedKey: "offline-preserve-feed",
      gps: { latitude: 1.3376, longitude: 103.6973 },
      dietaryPreferences: [],
      batchSize: 10,
    });
    return null;
  }

  try {
    const view = await render(<Probe offline={false} />);
    await settle();
    assert.equal(latest!.items.length, 2);
    assert.equal(calls, 1);

    await view.rerender(<Probe offline />);
    await settle();
    assert.equal(latest!.items.length, 2, "loaded cards remain mounted while offline");
    latest!.loadMore();
    await settle();
    assert.equal(calls, 1, "no new network fetch while offline");
  } finally {
    discovery.listFeaturedStallsNearby = original;
  }
});
