// Profile reads against a fake Supabase client: which errors fall back, which reach the screen.

import assert from "node:assert/strict";
import test, { before, beforeEach } from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake, auth } = installFakeSupabase();
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

let service: typeof import("./supabaseService").supabaseService;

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
  auth.userId = ME;
});

test("getUserReviews throws when the profile-reviews rpc fails, instead of reading the table", async () => {
  fake.rpc.get_user_profile_reviews = () => ({
    error: { message: "rate limit exceeded", code: "P0001" },
  });
  await assert.rejects(service.reviews.getUserReviews(OTHER), { message: "rate limit exceeded" });
  assert.equal(fake.queriesOn("reviews").length, 0, "the table read is not used");
});

test("getUserReviews falls back to the table read only when the rpc does not exist", async () => {
  fake.rpc.get_user_profile_reviews = () => ({
    error: { message: "function does not exist", code: "42883" },
  });
  fake.tables.reviews = () => ({ data: [] });
  assert.deepEqual(await service.reviews.getUserReviews(OTHER), []);
  assert.equal(fake.queriesOn("reviews").length, 1);
});

test("getPublicProfile maps the server's reviewed-dish counter", async () => {
  fake.tables.public_profiles = () => ({
    data: { id: OTHER, display_name: "Ahmad", dishes_reviewed: 73, stalls_visited: 12 },
  });
  const profile = await service.profile.getPublicProfile(OTHER);
  assert.equal(profile?.dishesReviewed, 73);
  assert.equal(profile?.stallsVisited, 12);
  const select = fake.queriesOn("public_profiles")[0].ops.find(([op]) => op === "select");
  assert.match(String(select?.[1][0]), /dishes_reviewed/);
});

test("getPublicProfile throws when the private-profile card fails, so the screen can retry", async () => {
  fake.tables.public_profiles = () => ({ data: null });
  fake.rpc.get_profile_card = () => ({ error: { message: "network down", code: "08006" } });
  await assert.rejects(service.profile.getPublicProfile(OTHER), { message: "network down" });

  fake.rpc.get_profile_card = () => ({ data: [] });
  assert.equal(await service.profile.getPublicProfile(OTHER), undefined, "no card is not found");
});

test("a burst of taste signals shares one set of profile reads", async () => {
  const signal = () =>
    service.recommendations.recordExplicitFeedback({
      feedbackType: "dish_like",
      surface: "home",
      dishId: "unknown-dish",
    } as never);
  await Promise.all([signal(), signal(), signal()]);
  assert.equal(fake.queriesOn("user_profiles").length, 1);
  assert.equal(fake.queriesOn("privacy_settings").length, 1);
  assert.equal(fake.queriesOn("user_favourite_dishes").length, 1);
  assert.equal(fake.callsTo("record_taste_interaction_event").length, 3, "every signal is sent");

  // Nothing is kept: a later signal reads the profile again.
  await signal();
  assert.equal(fake.queriesOn("user_profiles").length, 2);
});

test("overlapping food and stall history reads share one request each", async () => {
  await Promise.all([
    service.recommendations.getFoodHistory(),
    service.recommendations.getFoodHistory(),
    service.recommendations.getStallHistory(),
    service.recommendations.getStallHistory(),
  ]);
  assert.equal(fake.callsTo("get_my_food_history").length, 1);
  assert.equal(fake.queriesOn("user_stall_affinities").length, 1);
});

/** Answers wait until released; each one holds the rows the server had when it was asked. */
function holdHistoryReads() {
  let rows: Record<string, unknown>[] = [{ dish_id: "old", venue_id: "old" }];
  const release: (() => void)[] = [];
  const answer = () => {
    const data = rows;
    return new Promise<{ data: unknown }>((resolve) => release.push(() => resolve({ data })));
  };
  let finishDelete: () => void = () => undefined;
  const deleting = new Promise<void>((resolve) => (finishDelete = resolve));
  const table = async (call: { ops: [string, unknown[]][] }) => {
    if (!call.ops.some(([op]) => op === "delete")) return answer();
    await deleting;
    rows = [];
    return { data: null };
  };
  fake.rpc.get_my_food_history = answer;
  fake.tables.user_dish_affinities = table;
  fake.tables.user_stall_affinities = table;
  return { release, finishDelete };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));

for (const history of ["Food", "Stall"] as const) {
  test(`${history.toLowerCase()} history read after a reset does not join a read sent before it`, async () => {
    const { release, finishDelete } = holdHistoryReads();
    const api = service.recommendations;
    const read = () => (history === "Food" ? api.getFoodHistory() : api.getStallHistory());
    const before = read();
    await tick();
    assert.equal(release.length, 1);

    const reset = history === "Food" ? api.resetFoodHistory() : api.resetStallHistory();
    await tick();
    const during = read();
    await tick();
    assert.equal(release.length, 2, "a read sent during the delete is its own request");

    finishDelete();
    await reset;
    const after = read();
    await tick();
    assert.equal(release.length, 3, "a read sent after the reset is its own request");

    // The older answers land first: they must not end or replace the newer shared request.
    release[0]();
    release[1]();
    await Promise.all([before, during]);
    const joined = read();
    await tick();
    assert.equal(release.length, 3, "later reads still share the new request");
    release[2]();
    assert.deepEqual(await after, []);
    assert.deepEqual(await joined, []);
  });
}

test("a failed taste-picks read keeps the database error code", async () => {
  fake.rpc.get_taste_recommendations = () => ({
    error: { message: "canceling statement due to statement timeout", code: "57014" },
  });
  await assert.rejects(
    service.recommendations.getSlate({
      surface: "home",
      tasteProfile: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
      dietaryFlags: [],
      liveOnly: true,
    }),
    { code: "57014" },
  );
});
