import assert from "node:assert/strict";
import test, { before, beforeEach } from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();
const VENUE_ID = "stall-venue";
const DISH_ID = "stall-dish";
let repository: typeof import("@/lib/services/supabase/supabaseRepository");
let detailPrefetch: typeof import("./detailPrefetch");

before(async () => {
  repository = await import("@/lib/services/supabase/supabaseRepository");
  detailPrefetch = await import("./detailPrefetch");
});

beforeEach(() => {
  fake.rpcCalls.length = 0;
  fake.rpc = {};
  repository.resetPrefetchedReads();
  detailPrefetch.resetPressBudget();
  fake.rpc.get_stall_header = () => ({ data: [{ venue_id: VENUE_ID, name: "Stall" }] });
  fake.rpc.get_stall_menu_page = () => ({
    data: [
      {
        dishes: [{ venue_id: VENUE_ID, dish_id: DISH_ID, name: "Dish", price: 5 }],
        next_cursor: null,
      },
    ],
  });
  fake.rpc.get_dish_detail = () => ({
    data: [{ dish_id: DISH_ID, venue_id: VENUE_ID, name: "Dish", price: 5 }],
  });
});

test("a press-in starts the stall page's two reads, and the page takes them instead of asking again", async () => {
  repository.prefetchStallPageViaRpc(VENUE_ID);
  repository.prefetchStallPageViaRpc(VENUE_ID); // a second press-in does not read twice
  assert.equal(fake.callsTo("get_stall_header").length, 1);
  assert.equal(fake.callsTo("get_stall_menu_page").length, 1);

  assert.equal((await repository.getStallHeaderViaRpc(VENUE_ID))?.id, VENUE_ID);
  assert.equal((await repository.listStallMenuPageViaRpc(VENUE_ID)).dishes[0]?.id, DISH_ID);
  assert.equal(fake.rpcCalls.length, 2, "the page used the reads already made");

  // Handed over once: opening the stall again later reads fresh.
  await repository.getStallHeaderViaRpc(VENUE_ID);
  assert.equal(fake.callsTo("get_stall_header").length, 2);
});

test("a press-in on a dish reads the dish and its stall's header; later menu pages are never prefetched", async () => {
  repository.prefetchDishPageViaRpc(DISH_ID, VENUE_ID);
  assert.equal(fake.callsTo("get_dish_detail").length, 1);
  assert.equal(fake.callsTo("get_stall_header").length, 1);
  assert.equal((await repository.getDishByIdViaRpc(DISH_ID))?.id, DISH_ID);
  assert.equal((await repository.getStallHeaderViaRpc(VENUE_ID))?.id, VENUE_ID);
  assert.equal(fake.rpcCalls.length, 2);

  repository.prefetchStallPageViaRpc(VENUE_ID);
  await repository.listStallMenuPageViaRpc(VENUE_ID, "next-page-cursor");
  assert.equal(fake.callsTo("get_stall_menu_page").length, 2, "a cursor page is its own read");
});

test("a failed read ahead reaches the page as the same failure, and is not reused", async () => {
  fake.rpc.get_stall_header = () => ({ error: { code: "57014", message: "statement timeout" } });
  repository.prefetchStallPageViaRpc(VENUE_ID);
  await assert.rejects(repository.getStallHeaderViaRpc(VENUE_ID));
  fake.rpc.get_stall_header = () => ({ data: [{ venue_id: VENUE_ID, name: "Stall" }] });
  assert.equal((await repository.getStallHeaderViaRpc(VENUE_ID))?.id, VENUE_ID);
});

test("a merchant edit drops a stall's read ahead, so the page shows the edit", async () => {
  repository.prefetchStallPageViaRpc(VENUE_ID);
  repository.invalidateVenueDetail(VENUE_ID);
  await repository.getStallHeaderViaRpc(VENUE_ID);
  assert.equal(fake.callsTo("get_stall_header").length, 2);
});

test("press-ins share a budget, so scrolling over many cards cannot flood the server", () => {
  const start = 1_000_000;
  for (let i = 0; i < detailPrefetch.PRESS_BUDGET; i += 1) {
    assert.equal(detailPrefetch.takePressBudget(start + i), true);
  }
  assert.equal(detailPrefetch.takePressBudget(start + 100), false);
  assert.equal(detailPrefetch.takePressBudget(start + detailPrefetch.PRESS_WINDOW_MS + 10), true);
});

test("builds that do not read the live catalogue never read ahead", () => {
  // Tests run on the mock data source.
  const previousEnv = process.env.EXPO_PUBLIC_APP_ENV;
  process.env.EXPO_PUBLIC_APP_ENV = "development";
  try {
    detailPrefetch.prefetchStallPage(VENUE_ID);
    detailPrefetch.prefetchDishPage(DISH_ID, VENUE_ID);
    assert.equal(fake.rpcCalls.length, 0);
  } finally {
    if (previousEnv === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = previousEnv;
  }
});

test("builds on the older stall read get that read ahead, not the split reads they never use", async () => {
  fake.rpc.get_venue_detail = () => ({
    data: [{ venue_id: VENUE_ID, name: "Stall", opening_schedule: null, dishes: [] }],
  });
  repository.invalidateVenueDetail(VENUE_ID);
  repository.prefetchDishPageViaRpc(DISH_ID, VENUE_ID, { legacy: true });
  assert.equal(fake.callsTo("get_dish_detail").length, 1);
  assert.equal(fake.callsTo("get_stall_header").length, 0, "no split read is thrown away");
  assert.equal(fake.callsTo("get_venue_detail").length, 1);

  // The dish page's stall read takes the one already on its way.
  const header = await repository.getLegacyStallHeaderViaRpc(VENUE_ID);
  assert.equal(header?.id, VENUE_ID);
  assert.equal(fake.callsTo("get_venue_detail").length, 1);

  repository.invalidateVenueDetail(VENUE_ID);
  repository.prefetchStallPageViaRpc(VENUE_ID, { legacy: true });
  assert.equal(fake.callsTo("get_venue_detail").length, 2);
  assert.equal(fake.callsTo("get_stall_menu_page").length, 0);
  assert.equal(fake.callsTo("get_stall_header").length, 0);
  repository.invalidateVenueDetail(VENUE_ID);
});

test("the read ahead follows the build's stall read setting", () => {
  const previous = process.env.EXPO_PUBLIC_ENABLE_STALL_READS_V2;
  try {
    delete process.env.EXPO_PUBLIC_ENABLE_STALL_READS_V2;
    assert.deepEqual(detailPrefetch.stallReadAhead(), { legacy: true });
    process.env.EXPO_PUBLIC_ENABLE_STALL_READS_V2 = "true";
    assert.deepEqual(detailPrefetch.stallReadAhead(), { legacy: false });
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_ENABLE_STALL_READS_V2;
    else process.env.EXPO_PUBLIC_ENABLE_STALL_READS_V2 = previous;
  }
});

test("a stall read that carried the schedule column says so, even with no schedule", async () => {
  fake.rpc.get_stall_header = () => ({
    data: [{ venue_id: VENUE_ID, name: "Stall", opening_schedule: null }],
  });
  assert.equal((await repository.getStallHeaderViaRpc(VENUE_ID))?.openingScheduleRead, true);
  // An older server whose row has no such column: the schedule is not known yet.
  fake.rpc.get_stall_header = () => ({ data: [{ venue_id: VENUE_ID, name: "Stall" }] });
  assert.equal((await repository.getStallHeaderViaRpc(VENUE_ID))?.openingScheduleRead, undefined);

  fake.rpc.get_venue_detail = () => ({
    data: [{ venue_id: VENUE_ID, name: "Stall", opening_schedule: null, dishes: [] }],
  });
  repository.invalidateVenueDetail(VENUE_ID);
  assert.equal((await repository.getLegacyStallHeaderViaRpc(VENUE_ID))?.openingScheduleRead, true);
  repository.invalidateVenueDetail(VENUE_ID);
});
