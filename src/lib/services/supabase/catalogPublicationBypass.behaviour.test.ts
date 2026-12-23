import assert from "node:assert/strict";
import test, { before, beforeEach } from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";
import {
  clearCachedDiscoverFeed,
  DISCOVER_FEED_CACHE_MAX_AGE_MS,
  discardDiscoverFirstPage,
  peekDiscoverFirstPage,
  readDiscoverFirstPage,
} from "@/features/discover/feedCache";

const { fake } = installFakeSupabase();
let service: typeof import("./supabaseService").supabaseService;
let repoModule: typeof import("./supabaseRepository");

before(async () => {
  service = (await import("./supabaseService")).supabaseService;
  repoModule = await import("./supabaseRepository");
});

beforeEach(() => {
  fake.rpcCalls.length = 0;
  fake.queries.length = 0;
  fake.rpc = {};
  clearCachedDiscoverFeed();
});

test("Step 8.1-8.3 & Temp Closure: discovery feed, dish search, and stall search keep temporarily closed outlets while excluding revoked/archived", async () => {
  fake.rpc.get_discovery_feed_by_location = () => ({
    data: [
      {
        venue_id: "ven-temp-closed",
        venue_name: "Temp Closed Hawker",
        is_open: false,
        operating_hours: "Daily 08:00-20:00",
        top_dish_id: "dish-approved-1",
        top_dish_name: "Approved Kaya Toast",
        top_dish_price: 4.2,
      },
    ],
  });
  fake.rpc.search_dishes = () => ({
    data: [
      {
        dish_id: "dish-approved-1",
        venue_id: "ven-temp-closed",
        name: "Approved Kaya Toast",
        price: 4.2,
        is_open: false,
      },
    ],
  });
  fake.rpc.search_venues_by_location = () => ({
    data: [{ venue_id: "ven-temp-closed", name: "Temp Closed Hawker", is_open: false }],
  });

  const feed = await service.discovery.listDiscoveryFeedByLocation({
    limit: 10,
    deferEnrichment: true,
  });
  assert.equal(feed?.venues[0]?.id, "ven-temp-closed");
  assert.equal(feed?.venues[0]?.isOpen, false);
  assert.equal(feed?.results[0]?.dish.id, "dish-approved-1");

  const searchRes = await service.discovery.searchDishes(
    {
      query: "Kaya",
      categories: [],
      dietaryFlags: [],
      tasteValues: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
      radius: 5,
    },
    { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
  );
  assert.equal(searchRes.length, 1);
  assert.equal(searchRes[0]?.dish.id, "dish-approved-1");

  const stalls = await service.discovery.searchVenuesByLocation({ query: "Temp Closed" });
  assert.equal(stalls?.length, 1);
  assert.equal(stalls?.[0]?.isOpen, false);
  assert.equal(fake.queries.length, 0);
});

test("Step 8.4-8.6: dish detail, stall header/menu, and map discovery isolate revoked/unapproved records cleanly", async () => {
  fake.rpc.get_dish_detail = (args: Record<string, unknown>) =>
    args.p_dish_id === "dish-approved-1"
      ? {
          data: [
            {
              dish_id: "dish-approved-1",
              venue_id: "ven-temp-closed",
              name: "Approved Kaya Toast",
              price: 4.2,
            },
          ],
        }
      : { data: [] };
  fake.rpc.get_stall_header = () => ({
    data: [{ venue_id: "ven-temp-closed", name: "Temp Closed Hawker", is_open: false }],
  });
  fake.rpc.get_stall_menu_page = () => ({
    data: [
      {
        dishes: [
          {
            dish_id: "dish-approved-1",
            venue_id: "ven-temp-closed",
            name: "Approved Kaya Toast",
            price: 4.2,
          },
        ],
        next_cursor: null,
      },
    ],
  });
  fake.rpc.list_venues_by_building = () => ({
    data: [
      {
        venue_id: "ven-temp-closed",
        building_id: "bld-1",
        name: "Temp Closed Hawker",
        is_open: false,
        latitude: 1.3,
        longitude: 103.8,
      },
    ],
  });

  assert.equal((await service.discovery.getDishDetail?.("dish-approved-1"))?.id, "dish-approved-1");
  assert.equal(await service.discovery.getDishDetail?.("dish-revoked"), undefined);
  assert.equal((await service.discovery.getStallHeader?.("ven-temp-closed"))?.isOpen, false);
  assert.equal((await service.discovery.listStallMenuPage?.("ven-temp-closed"))?.dishes.length, 1);
  assert.equal((await service.discovery.listVenuesByBuilding("bld-1")).length, 1);
  assert.equal(fake.queries.length, 0);
});

test("Step 8.7-8.9: saved dishes, recently viewed item details, and recommendations never issue direct dishes/venues table reads", async () => {
  fake.rpc.get_saved_dish_cards = () => ({
    data: [
      {
        dish_id: "dish-approved-1",
        name: "Approved Kaya Toast",
        venue_id: "ven-temp-closed",
        venue_name: "Temp Closed Hawker",
        price: 4.2,
        is_open: false,
        rating_avg: 4.7,
        review_count: 14,
      },
    ],
  });
  fake.rpc.get_item_details = () => ({
    data: [
      {
        dish_id: "dish-approved-1",
        name: "Approved Kaya Toast",
        stall_name: "Temp Closed Hawker",
        price: 4.2,
      },
    ],
  });
  fake.rpc.get_taste_recommendations = () => ({
    data: [
      {
        dish_id: "dish-approved-1",
        venue_id: "ven-temp-closed",
        venue_name: "Temp Closed Hawker",
        name: "Approved Kaya Toast",
        price: 4.2,
        match_score: 0.92,
      },
    ],
  });
  fake.rpc.get_stall_stamp_facts = () => ({
    data: [
      {
        stall_id: "ven-temp-closed",
        name: "Temp Closed Hawker",
        cuisine_tags: ["local"],
        building_type: "hawker_centre",
        planning_area: "Orchard",
        place_text: "Newton",
      },
    ],
  });
  fake.rpc.get_stall_header = () => ({
    data: [{ venue_id: "ven-temp-closed", name: "Temp Closed Hawker", is_open: false }],
  });

  const saved = await service.discovery.getSavedDishCards(["dish-approved-1", "dish-revoked"]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0]?.id, "dish-approved-1");
  assert.equal(saved[0]?.isOpen, false);

  const recent = await service.discovery.getItemDetails({
    dishIds: ["dish-approved-1", "dish-revoked"],
    stallIds: [],
  });
  assert.equal(recent.length, 1);

  const slate = await service.recommendations.getSlate({
    surface: "discover",
    tasteProfile: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    limit: 5,
    liveOnly: true,
  });
  assert.equal(slate.items.length, 1);

  const stamps = await service.discovery.getStallStampFacts(["ven-temp-closed", "ven-archived"]);
  assert.equal(stamps.length, 1);
  assert.equal(stamps[0]?.stallId, "ven-temp-closed");

  const sched = await service.discovery.getVenueOpeningSchedule("ven-temp-closed");
  assert.equal(sched, undefined);

  // Zero direct .from("dishes"|"venues"|"buildings") queries across every consumer read above!
  const directCatalogQueries = fake.queries.filter((q) =>
    ["dishes", "venues", "buildings", "dish_images"].includes(q.table),
  );
  assert.equal(directCatalogQueries.length, 0);
});

test("Step 8.10-8.11: cached offline feed stays usable within TTL without throwing fatal errors and invalidates cleanly on revocation", async () => {
  let now = 10_000;
  const key = "scope:discover:home";
  const initialFeed = {
    venues: [
      {
        id: "ven-1",
        buildingId: "bld-1",
        name: "Stall 1",
        unitNumber: "#01-01",
        floor: "1",
        isOpen: true,
        topDishId: "d-1",
        operatingHours: "Daily",
        deliveryLinks: [],
      },
    ],
    results: [],
    needsEnrichment: false,
  };
  await readDiscoverFirstPage(
    key,
    async () => initialFeed,
    false,
    () => now,
  );
  const peeked = peekDiscoverFirstPage(key, now + DISCOVER_FEED_CACHE_MAX_AGE_MS - 1_000);
  assert.ok(
    peeked,
    "Valid cached feed must remain available under offline/slow network without fatal error",
  );

  // Expired TTL must invalidate automatically
  assert.equal(peekDiscoverFirstPage(key, now + DISCOVER_FEED_CACHE_MAX_AGE_MS + 1), undefined);

  // Explicit revocation discards cached discovery page and invalidates repository venue cache via RPC
  discardDiscoverFirstPage(key);
  assert.equal(peekDiscoverFirstPage(key, now + 100), undefined);
  await repoModule.refreshSupabaseRepositoryVenueDishes("ven-temp-closed");
  repoModule.invalidateSupabaseCatalogCache({
    dishIds: ["dish-revoked"],
    venueIds: ["ven-archived"],
  });
  assert.equal(fake.queries.filter((q) => q.table === "dishes").length, 0);
});

test("Round 33 Step 5: publication cache epoch blocks stale in-flight hydration/venue menus and dish invalidation clears containing venue menus", async () => {
  const epochBefore = repoModule.getCatalogEpoch();
  let calls = 0;
  fake.rpc.get_venue_detail = () => {
    calls += 1;
    return {
      data: [
        {
          venue_id: "ven-cache-1",
          building_id: "bld-1",
          name: calls === 1 ? "Stale Stall" : "Fresh Stall",
          unit_number: "#01-01",
          floor: "1",
          is_open: true,
          top_dish_id: "dish-in-ven-1",
          operating_hours: "Daily",
          dishes: [
            {
              dish_id: "dish-in-ven-1",
              venue_id: "ven-cache-1",
              name: calls === 1 ? "Stale Dish" : "Fresh Dish",
              price: 5.5,
              menu_approved_for_display: true,
              menu_rights_status: "licensed",
              menu_source_url: "https://example.sg",
            },
          ],
        },
      ],
    };
  };

  const first = await repoModule.getVenueByIdViaRpc("ven-cache-1");
  assert.equal(first?.name, "Stale Stall");
  // Dish-level invalidation must evict cached venue menu containing dish-in-ven-1 and bump epoch
  repoModule.invalidateSupabaseCatalogCache({ dishIds: ["dish-in-ven-1"] });
  assert.ok(repoModule.getCatalogEpoch() > epochBefore);

  const second = await repoModule.getVenueByIdViaRpc("ven-cache-1");
  assert.equal(second?.name, "Fresh Stall");

  // Delayed in-flight get_venue_detail must not repopulate cache if invalidated mid-flight
  let resolveSlow!: (v: unknown) => void;
  fake.rpc.get_venue_detail = () =>
    new Promise((resolve) => {
      resolveSlow = resolve;
    }) as never;
  const slowPromise = repoModule.getVenueByIdViaRpc("ven-cache-2");
  await new Promise((r) => setTimeout(r, 10));
  repoModule.invalidateSupabaseCatalogCache();
  resolveSlow({
    data: [
      {
        venue_id: "ven-cache-2",
        building_id: "bld-1",
        name: "Ghost Stall",
        unit_number: "#01-02",
        floor: "1",
        is_open: true,
        top_dish_id: "d-ghost",
        dishes: [],
        operating_hours: "Daily",
      },
    ],
  });
  assert.equal(await slowPromise, undefined);
  // Next fetch after invalidation must hit RPC again rather than reusing Ghost Stall
  let freshCalls = 0;
  fake.rpc.get_venue_detail = () => {
    freshCalls += 1;
    return {
      data: [
        {
          venue_id: "ven-cache-2",
          building_id: "bld-1",
          name: "Live Stall",
          unit_number: "#01-02",
          floor: "1",
          is_open: true,
          top_dish_id: "d-live",
          dishes: [],
          operating_hours: "Daily",
        },
      ],
    };
  };
  const third = await repoModule.getVenueByIdViaRpc("ven-cache-2");
  assert.equal(freshCalls, 1);
  assert.equal(third?.name, "Live Stall");

  // Full invalidation clears cached feed and prevents in-flight feed from commiting stale entries
  let resolveFeed!: (v?: unknown) => void;
  const inFlightFeed = readDiscoverFirstPage(
    "scope:inflight:feed",
    () =>
      new Promise((resolve) => {
        resolveFeed = resolve as (v?: unknown) => void;
      }),
  );
  await Promise.resolve();
  repoModule.invalidateSupabaseCatalogCache();
  resolveFeed({ venues: [], results: [], needsEnrichment: false });
  await inFlightFeed;
  assert.equal(peekDiscoverFirstPage("scope:inflight:feed"), undefined);
});

test("Round 33 Step 6: social & review hydration deduplicate and batch sizes 0, 1, 199, 200, 201, 450 without truncation or unsafe table fallback", async () => {
  for (const n of [0, 1, 199, 200, 201, 450]) {
    fake.rpcCalls.length = 0;
    fake.queries.length = 0;
    const rows = Array.from({ length: n }, (_, i) => ({
      id: `rev-${i}`,
      dish_id: `dish-${i}`,
      venue_id: `ven-${i}`,
      user_id: "user-1",
      rating: 5,
      created_at: "2026-11-26T00:00:00Z",
      text: "Great",
      tags: [],
    }));
    // Inject duplicates too
    if (n > 2) rows.push({ ...rows[0]!, id: "rev-dup" });

    fake.rpc.get_review_feed_page = () => ({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function" },
    });
    fake.tables.reviews = () => ({ data: rows, error: null });
    fake.rpc.get_public_dish_venue_labels = (args: Record<string, unknown>) => ({
      data: (args.p_dish_ids as string[]).map((dId) => ({
        dish_id: dId,
        dish_name: `Dish ${dId}`,
        dish_venue_id: `ven-${dId.replace("dish-", "")}`,
        venue_id: `ven-${dId.replace("dish-", "")}`,
        venue_name: `Stall ${dId}`,
      })),
      error: null,
    });
    const page = await service.reviews.listRecentReviewsPage({ limit: Math.max(n + 5, 1) });
    assert.equal(page.entries.length, n === 0 ? 0 : n + (n > 2 ? 1 : 0));
    const batchLengths = fake
      .callsTo("get_public_dish_venue_labels")
      .map((c) => (c.args.p_dish_ids as string[]).length);
    const expectedBatches = n === 0 ? [] : n <= 200 ? [n] : n === 201 ? [200, 1] : [200, 200, 50];
    assert.deepEqual(batchLengths, expectedBatches);
    assert.equal(fake.queriesOn("dishes").length + fake.queriesOn("venues").length, 0);
  }

  // Revoked / omitted dish never falls back to raw .from("dishes") even if tables contain rows
  fake.rpcCalls.length = 0;
  fake.queries.length = 0;
  fake.rpc.get_review_feed_page = () => ({
    data: null,
    error: { code: "PGRST202", message: "Could not find the function" },
  });
  fake.tables.reviews = () => ({
    data: [
      {
        id: "rev-x",
        dish_id: "dish-revoked",
        venue_id: "ven-1",
        user_id: "user-1",
        rating: 4,
        created_at: "2026-11-26T00:00:00Z",
        text: "Ok",
        tags: [],
      },
    ],
    error: null,
  });
  fake.rpc.get_public_dish_venue_labels = () => ({ data: [], error: null });
  fake.tables.dishes = () => ({
    data: [{ id: "dish-revoked", name: "Should Never Leak" }],
    error: null,
  });
  const revokedPage = await service.reviews.listRecentReviewsPage({ limit: 5 });
  assert.equal(revokedPage.entries.length, 0);
  assert.equal(fake.queriesOn("dishes").length, 0);

  // RPC error also never falls back to raw tables
  fake.rpc.get_public_dish_venue_labels = () => ({ data: null, error: { message: "rpc boom" } });
  const errPage = await service.reviews.listRecentReviewsPage({ limit: 5 });
  assert.equal(errPage.entries.length, 0);
  assert.equal(fake.queriesOn("dishes").length, 0);
});

test("Round 33 Step 7: saved-card fallback handles both unmigrated label+venue RPC enrichment and item-details-only without unsafe direct reads", async () => {
  // Scenario A: unmigrated DB lacking get_saved_dish_cards, with get_public_dish_venue_labels + get_venue_summaries
  fake.rpc.get_saved_dish_cards = () => ({
    data: null,
    error: { code: "PGRST202", message: "Could not find the function" },
  });
  fake.rpc.get_public_dish_venue_labels = () => ({
    data: [
      {
        dish_id: "d-1",
        dish_name: "Laksa",
        dish_venue_id: "v-1",
        dish_price: 5.0,
        dish_rating_avg: 4.8,
        dish_image_url: "https://img.example/1.jpg",
        venue_id: "v-1",
        venue_name: "Laksa Stall",
      },
    ],
    error: null,
  });
  fake.rpc.get_venue_summaries = () => ({
    data: [
      {
        venue_id: "v-1",
        building_id: "b-1",
        name: "Laksa Stall",
        unit_number: "#01-12",
        floor: "1",
        is_open: true,
        top_dish_id: "d-1",
        operating_hours: "Daily",
        building: {
          id: "b-1",
          name: "Maxwell",
          address: "1 Kadayanallur St",
          postalCode: "069184",
        },
        delivery_links: [],
        logo_url: "https://img.example/logo.png",
        latitude: 1.28,
        longitude: 103.84,
      },
    ],
    error: null,
  });
  const unmigratedRich = await service.discovery.getSavedDishCards(["d-1"]);
  assert.equal(unmigratedRich[0]?.venueId, "v-1");
  assert.equal(unmigratedRich[0]?.buildingName, "Maxwell");
  assert.equal(unmigratedRich[0]?.address, "1 Kadayanallur St");
  assert.equal(unmigratedRich[0]?.postalCode, "069184");
  assert.equal(unmigratedRich[0]?.unitNumber, "#01-12");
  assert.equal(unmigratedRich[0]?.logoUrl, "https://img.example/logo.png");
  assert.equal(unmigratedRich[0]?.isOpen, true);
  assert.equal(unmigratedRich[0]?.latitude, 1.28);
  assert.equal(fake.queriesOn("dishes").length + fake.queriesOn("venues").length, 0);

  // Scenario B: oldest unmigrated DB with only get_item_details RPC (optional fields undefined cleanly)
  fake.rpc.get_public_dish_venue_labels = () => ({
    data: null,
    error: { code: "PGRST202", message: "Could not find the function" },
  });
  fake.rpc.get_item_details = () => ({
    data: [
      {
        dish_id: "d-2",
        name: "Toast",
        stall_name: "Ya Kun",
        price: 3.2,
        image_url: "https://img.example/toast.jpg",
      },
    ],
    error: null,
  });
  const minimal = await service.discovery.getSavedDishCards(["d-2"]);
  assert.equal(minimal[0]?.id, "d-2");
  assert.equal(minimal[0]?.venueName, "Ya Kun");
  assert.equal(minimal[0]?.address, undefined);
  assert.equal(fake.queriesOn("dishes").length + fake.queriesOn("venues").length, 0);
});

test("Round 35 Step 7: catalogInvalidationBus clears feed/repo/raw caches on publication version bump and handles offline failures gracefully", async () => {
  const bus = await import("./catalogInvalidationBus");
  const { catalogRawService } = await import("@/lib/services/catalog");
  bus.resetCatalogInvalidationBusForTests();

  const events: { reason: string; serverVersion?: number }[] = [];
  const unsubscribe = bus.subscribeToCatalogInvalidation((ev) => {
    events.push({ reason: ev.reason, serverVersion: ev.serverVersion });
  });

  try {
    // Seed cached discovery feed page & bump baseline server version = 10
    await readDiscoverFirstPage("bus:scope:1", async () => ({
      venues: [],
      results: [],
      needsEnrichment: false,
    }));
    assert.ok(peekDiscoverFirstPage("bus:scope:1") !== undefined);

    const epochStart = repoModule.getCatalogEpoch();
    const bumped1 = await bus.syncCatalogPublicationVersion({
      rpc: async () => ({ data: [{ publication_version: 10 }], error: null }),
    });
    assert.equal(bumped1, false);
    assert.equal(events.length, 0);

    // Offline / transient RPC error leaves existing cache intact & does not throw
    const bumpedErr = await bus.syncCatalogPublicationVersion({
      rpc: async () => ({ data: null, error: { message: "network timeout" } }),
    });
    assert.equal(bumpedErr, false);
    assert.ok(peekDiscoverFirstPage("bus:scope:1") !== undefined);

    // Server publication_version bumps 10 -> 11: evicts feedCache, catalogRawService, bumps repo epoch, notifies subscribers
    let rawCleared = false;
    const origClear = catalogRawService.clearCache;
    catalogRawService.clearCache = () => {
      rawCleared = true;
      origClear.call(catalogRawService);
    };
    try {
      const bumped2 = await bus.syncCatalogPublicationVersion(
        { rpc: async () => ({ data: [{ publication_version: 11 }], error: null }) },
        "foreground_resume",
      );
      assert.equal(bumped2, true);
      assert.equal(peekDiscoverFirstPage("bus:scope:1"), undefined);
      assert.equal(rawCleared, true);
      assert.ok(repoModule.getCatalogEpoch() > epochStart);
      assert.deepEqual(events, [{ reason: "foreground_resume", serverVersion: 11 }]);
    } finally {
      catalogRawService.clearCache = origClear;
    }

    // Direct manual revocation broadcasts dish/venue IDs to active consumers
    bus.publishCatalogInvalidation({ reason: "manual_revocation", dishIds: ["d-1"] });
    assert.equal(events.length, 2);
    assert.equal(events[1]?.reason, "manual_revocation");
  } finally {
    unsubscribe();
    bus.resetCatalogInvalidationBusForTests();
  }
});

test("Round 39 Step 6: catalogInvalidationBus enforces monotonic non-regressing publication_version and reconnect sync", async () => {
  const bus = await import("./catalogInvalidationBus");
  bus.resetCatalogInvalidationBusForTests();

  const events: { reason: string; serverVersion?: number }[] = [];
  const unsubscribe = bus.subscribeToCatalogInvalidation((ev) => {
    events.push({ reason: ev.reason, serverVersion: ev.serverVersion });
  });

  try {
    assert.equal(
      await bus.syncCatalogPublicationVersion({
        rpc: async () => ({ data: [{ publication_version: 20 }], error: null }),
      }),
      false,
    );
    // Out-of-order / regressed version (18 < 20) must be ignored without regressing lastKnownServerVersion
    assert.equal(
      await bus.syncCatalogPublicationVersion({
        rpc: async () => ({ data: [{ publication_version: 18 }], error: null }),
      }),
      false,
    );
    // Returning to 20 after a regressed 18 must NOT spuriously invalidate
    assert.equal(
      await bus.syncCatalogPublicationVersion({
        rpc: async () => ({ data: [{ publication_version: 20 }], error: null }),
      }),
      false,
    );
    assert.equal(events.length, 0);

    // Genuine monotonic bump 20 -> 21 triggers invalidation
    assert.equal(
      await bus.syncCatalogPublicationVersion({
        rpc: async () => ({ data: [{ publication_version: 21 }], error: null }),
      }),
      true,
    );
    assert.deepEqual(events, [{ reason: "publication_version_bump", serverVersion: 21 }]);
  } finally {
    unsubscribe();
    bus.resetCatalogInvalidationBusForTests();
  }
});

test("a realtime publication bump wins over a pending older version snapshot", async () => {
  const bus = await import("./catalogInvalidationBus");
  bus.resetCatalogInvalidationBusForTests();
  const events: number[] = [];
  const unsubscribe = bus.subscribeToCatalogInvalidation(({ serverVersion }) => {
    if (serverVersion !== undefined) events.push(serverVersion);
  });
  let release!: (value: { data: unknown; error: null }) => void;
  const rpc = new Promise<{ data: unknown; error: null }>((resolve) => {
    release = resolve;
  });
  const client = { rpc: () => rpc };

  try {
    const pending = bus.syncCatalogPublicationVersion(client);
    assert.equal(
      await bus.syncCatalogPublicationVersion(client, "realtime_meta_change", {
        publication_version: 21,
      }),
      true,
    );
    release({ data: [{ publication_version: 20 }], error: null });
    assert.equal(await pending, false);
    assert.deepEqual(events, [21]);
  } finally {
    unsubscribe();
    bus.resetCatalogInvalidationBusForTests();
  }
});
