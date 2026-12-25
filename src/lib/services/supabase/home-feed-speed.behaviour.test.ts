// Home's feed read against the real Supabase service with a fake client: the follow-up reads
// (taste vectors, paused stalls) go out together, not one after the other.

import assert from "node:assert/strict";
import test, { before, beforeEach } from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();

type ServiceModule = typeof import("./supabaseService");
let service: ServiceModule["supabaseService"];

before(async () => {
  const { setConfiguredDataSource } = await import("./client");
  setConfiguredDataSource("supabase");
  service = (await import("./supabaseService")).supabaseService;
});

beforeEach(() => {
  fake.rpcCalls.length = 0;
  fake.queries.length = 0;
  fake.rpc = {};
  fake.tables = {};
});

test("the paused-stall read is already out while the taste read is still waiting", async () => {
  fake.rpc.get_discovery_feed_by_location = () => ({
    data: [
      {
        venue_id: "venue-1",
        building_id: "b1",
        venue_name: "Ah Seng",
        is_open: true,
        top_dish_id: "dish-1",
        top_dish_name: "Laksa",
        top_dish_price: 4.5,
        top_dish_dietary_flags: [],
      },
    ],
    error: null,
  });
  let closuresAsked!: () => void;
  const closuresSeen = new Promise<void>((resolve) => {
    closuresAsked = resolve;
  });
  fake.rpc.get_venue_closures = () => {
    closuresAsked();
    return { data: [], error: null };
  };
  let closuresAskedBeforeTasteAnswered = false;
  fake.tables.dish_taste_vectors = async () => {
    // A sequential read would never reach get_venue_closures while this waits.
    closuresAskedBeforeTasteAnswered = await Promise.race([
      closuresSeen.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 500)),
    ]);
    return { data: [], error: null };
  };

  const feed = await service.discovery.listDiscoveryFeedByLocation({ areaName: "Tampines" });
  assert.equal(feed?.venues.length, 1);
  assert.equal(closuresAskedBeforeTasteAnswered, true);
  assert.equal(fake.callsTo("get_venue_closures").length, 1, "still one call for the whole page");
});

test("a stall's cuisine tags come through on the venue, even when it has no menu", async () => {
  fake.rpc.get_discovery_feed_by_location = () => ({
    data: [
      { venue_id: "venue-thai", building_id: "b1", venue_name: "Baan", cuisine_tags: ["thai"] },
      { venue_id: "venue-plain", building_id: "b1", venue_name: "Unit 3", cuisine_tags: [] },
    ],
    error: null,
  });
  fake.rpc.get_venue_closures = () => ({ data: [], error: null });
  fake.tables.dish_taste_vectors = () => ({ data: [], error: null });

  const feed = await service.discovery.listDiscoveryFeedByLocation({ areaName: "Tampines" });
  const [thai, plain] = feed?.venues ?? [];
  assert.deepEqual(thai?.cuisineTags, ["thai"]);
  assert.equal(plain?.cuisineTags, undefined);
  assert.equal(feed?.results.length, 0, "no menu, no dish card");
});

/** Feed requests wait until answered with one stall, or none. */
function holdFeedReads() {
  const answers: ((venueId?: string) => void)[] = [];
  fake.rpc.get_discovery_feed_by_location = () =>
    new Promise((resolve) =>
      answers.push((venueId) =>
        resolve({
          data: venueId ? [{ venue_id: venueId, building_id: "b1", venue_name: venueId }] : [],
          error: null,
        }),
      ),
    );
  return answers;
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a feed read sent after the catalog changes does not join one sent before it", async () => {
  const { listDiscoveryFeedByLocationViaRpc } = await import("./supabaseRepository");
  const { publishCatalogInvalidation } = await import("./catalogInvalidationBus");
  const answers = holdFeedReads();
  const read = () =>
    listDiscoveryFeedByLocationViaRpc({ areaName: "Tampines", deferEnrichment: true });

  const before = read();
  const alsoBefore = read();
  await tick();
  assert.equal(answers.length, 1, "overlapping reads share one request");

  publishCatalogInvalidation({ reason: "manual_revocation" });
  const after = read();
  await tick();
  assert.equal(answers.length, 2, "a second request is sent");

  // The old request finishes first: it must not end or replace the newer shared one.
  answers[0]("withdrawn");
  await Promise.all([before, alsoBefore]);
  const alsoAfter = read();
  await tick();
  assert.equal(answers.length, 2, "reads sent after the change still share one request");
  answers[1]("current");
  for (const feed of await Promise.all([after, alsoAfter])) {
    assert.deepEqual(
      feed.venues.map(({ id }) => id),
      ["current"],
    );
  }
});

test("neither the splash read nor a forced refresh saves a stall withdrawn before it was sent", async () => {
  const { publishCatalogInvalidation } = await import("./catalogInvalidationBus");
  const { loadDiscoverFirstPage, warmHomeFeed } = await import("@/features/discover/warmHomeFeed");
  const { getDiscoverReadArgs } = await import("@/features/discover/discoverReadArgs");
  const { discoverSnapshotKey, peekHydratedDiscoverSnapshot } =
    await import("@/features/discover/discoverSnapshotCache");
  const { catalogRequestScope } = await import("@/lib/services/catalogReads");
  const { useLocationStore } = await import("@/store/useLocationStore");
  const args = getDiscoverReadArgs(useLocationStore.getState());
  const answers = holdFeedReads();

  const before = warmHomeFeed();
  await tick();
  publishCatalogInvalidation({ reason: "manual_revocation" });
  const after = warmHomeFeed();
  await tick();
  assert.equal(answers.length, 2);
  publishCatalogInvalidation({ reason: "manual_revocation" });
  const refresh = loadDiscoverFirstPage(catalogRequestScope(), args, true);
  await tick();
  assert.equal(answers.length, 3);
  publishCatalogInvalidation({ reason: "manual_revocation" });
  const last = warmHomeFeed();
  await tick();

  answers[0]("withdrawn");
  answers[1]("withdrawn");
  answers[2]("withdrawn");
  answers[3]("current");
  await Promise.all([before, after, refresh, last]);
  assert.deepEqual(
    peekHydratedDiscoverSnapshot(discoverSnapshotKey(args))?.feed.venues.map(({ id }) => id),
    ["current"],
  );
});

test("the splash hears of saved Home results only when Home would open on them", async () => {
  const { hasSavedHomeFeed } = await import("@/features/discover/warmHomeFeed");
  const { getDiscoverReadArgs } = await import("@/features/discover/discoverReadArgs");
  const { clearDiscoverSnapshotCache, discoverSnapshotKey, saveDiscoverSnapshot } =
    await import("@/features/discover/discoverSnapshotCache");
  const provider = await import("@/lib/services/serviceProvider");
  const { useLocationStore } = await import("@/store/useLocationStore");
  const { useUIStore } = await import("@/store/useUIStore");
  const args = getDiscoverReadArgs(useLocationStore.getState());
  const feed = { venues: [{ id: "v1" } as never], results: [] };
  const mock = provider.getServiceProvider();
  try {
    clearDiscoverSnapshotCache();
    provider.setServiceProvider({ ...mock, mode: "supabase" });
    assert.equal(await hasSavedHomeFeed(), false, "nothing saved");
    saveDiscoverSnapshot(discoverSnapshotKey({ ...args, areaName: "Elsewhere" }), feed);
    assert.equal(await hasSavedHomeFeed(), false, "another area's results");
    saveDiscoverSnapshot(discoverSnapshotKey(args), feed);
    assert.equal(await hasSavedHomeFeed(), true);
    useUIStore.setState({ isOffline: true });
    assert.equal(await hasSavedHomeFeed(), false, "offline, Home does not open on them");
    useUIStore.setState({ isOffline: false });
    provider.setServiceProvider({ ...mock, mode: "mock" });
    assert.equal(await hasSavedHomeFeed(), false, "sample data has no saved results");
    assert.equal(fake.rpcCalls.length, 0, "the check sends no request");
  } finally {
    useUIStore.setState({ isOffline: false });
    provider.resetServiceProvider();
    clearDiscoverSnapshotCache();
  }
});
