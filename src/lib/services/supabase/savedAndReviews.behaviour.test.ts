// What the Saved and Reviews pages read, against a fake Supabase client: sorted reviews and the star
// bars (with and without the server's functions), your own stars, and the photos and owners of lists.

import assert from "node:assert/strict";
import test, { before, beforeEach } from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake, auth } = installFakeSupabase();
const ME = "11111111-1111-4111-8111-111111111111";
const FRIEND = "22222222-2222-4222-8222-222222222222";
const REVIEW = "33333333-3333-4333-8333-333333333331";
const MISSING = { error: { message: "Could not find the function", code: "PGRST202" } };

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

const row = {
  id: REVIEW,
  user_id: FRIEND,
  dish_id: "dish-1",
  venue_id: "venue-1",
  author_name: "Mei",
  rating: 4,
  created_at: "2026-12-06T10:00:00Z",
  text: "Rich broth",
  tags: [],
  would_recommend: true,
  helpful_count: 3,
  dish_name: "Katong laksa",
  venue_name: "Laksa Stall",
  photos: [],
};

test("a sorted page is one call with the sort, the filters and the position", async () => {
  fake.rpc.get_review_feed_sorted = () => ({
    data: { entries: [row], raw_count: 2, has_more: true, next_cursor: null },
  });
  const page = await service.reviews.listSortedReviewsPage({
    scope: "following",
    sort: "nearest",
    food: "Laksa",
    near: { latitude: 1.28, longitude: 103.84 },
    withinMeters: 1000,
    limit: 30,
    offset: 30,
  });
  assert.equal(page.entries[0].review.id, REVIEW);
  assert.equal(page.entries[0].dishName, "Katong laksa");
  assert.equal(page.complete, true);
  assert.equal(page.hasMore, true);
  assert.equal(page.nextOffset, 32, "a row that was left out still moves the page on");
  const calls = fake.rpcCalls.filter((call) => call.name === "get_review_feed_sorted");
  assert.equal(calls.length, 1);
  const args = calls[0].args as Record<string, unknown>;
  assert.equal(args.p_scope, "following");
  assert.equal(args.p_sort, "nearest");
  assert.equal(args.p_food, "Laksa");
  assert.equal(args.p_latitude, 1.28);
  assert.equal(args.p_within_meters, 1000);
  assert.equal(args.p_offset, 30);
});

test("before the function is there, Following reads the reviews of approved follows, and says it is not sorted", async () => {
  fake.rpc.get_review_feed_sorted = () => MISSING;
  fake.tables.follows = () => ({ data: [{ followee_id: FRIEND }] });
  fake.tables.reviews = () => ({ data: [row] });
  fake.tables.dishes = () => ({ data: [{ id: "dish-1", name: "Laksa", venue_id: "venue-1" }] });
  fake.tables.venues = () => ({ data: [{ id: "venue-1", name: "Laksa Stall" }] });
  const page = await service.reviews.listSortedReviewsPage({ scope: "following", sort: "liked" });
  assert.equal(page.complete, false);
  assert.deepEqual(
    page.entries.map((entry) => entry.review.id),
    [REVIEW],
  );
});

test("following nobody needs no read of reviews", async () => {
  fake.rpc.get_review_feed_sorted = () => MISSING;
  fake.tables.follows = () => ({ data: [] });
  let reads = 0;
  fake.tables.reviews = () => {
    reads += 1;
    return { data: [row] };
  };
  const page = await service.reviews.listSortedReviewsPage({ scope: "following" });
  assert.deepEqual(page.entries, []);
  assert.equal(page.complete, true);
  assert.equal(reads, 0);
});

test("any other failure of the sorted page is thrown, not hidden", async () => {
  fake.rpc.get_review_feed_sorted = () => ({ error: { message: "timeout", code: "57014" } });
  await assert.rejects(async () => service.reviews.listSortedReviewsPage({ sort: "liked" }));
});

test("the star bars are five counts, or nothing where the server has none", async () => {
  fake.rpc.get_dish_rating_bars = () => ({ data: [1, 0, 2, 5, 9] });
  assert.deepEqual(await service.reviews.getDishRatingBars("dish-1"), [1, 0, 2, 5, 9]);
  fake.rpc.get_dish_rating_bars = () => MISSING;
  assert.equal(await service.reviews.getDishRatingBars("dish-1"), undefined);
  fake.rpc.get_dish_rating_bars = () => ({ data: null });
  assert.equal(await service.reviews.getDishRatingBars("dish-1"), undefined);
});

test("your stars: the newest rating of each dish counts, and a guest has none", async () => {
  fake.tables.reviews = () => ({
    data: [
      { dish_id: "a", rating: 4 },
      { dish_id: "a", rating: 1 },
      { dish_id: "b", rating: 0 },
    ],
  });
  assert.deepEqual(await service.reviews.getMyRatings(), { a: 4 });
  auth.userId = null;
  assert.deepEqual(await service.reviews.getMyRatings(), {});
});

test("the dishes of several lists come in one read, and an empty list is still there", async () => {
  fake.tables.checklist_items = () => ({
    data: [
      { id: "i1", checklist_id: "c1", item_type: "dish", dish_id: "d1", position: 0 },
      { id: "i2", checklist_id: "c1", item_type: "dish", dish_id: "d2", position: 1 },
    ],
  });
  const byList = await service.checklist.getChecklistItemsForChecklists(["c1", "c2", "c1"]);
  assert.deepEqual(
    byList.c1.map((item) => item.dishId),
    ["d1", "d2"],
  );
  assert.deepEqual(byList.c2, []);
  assert.equal(fake.queries.filter((query) => query.table === "checklist_items").length, 1);
  assert.deepEqual(await service.checklist.getChecklistItemsForChecklists([]), {});
});

test("list owners are read together, and one without a public name is left out", async () => {
  fake.tables.public_profiles = () => ({
    data: [
      { id: FRIEND, display_name: " Mei " },
      { id: ME, display_name: "" },
    ],
  });
  assert.deepEqual(await service.portfolio.getPortfolioOwnerNames([FRIEND, ME, FRIEND]), {
    [FRIEND]: "Mei",
  });
  assert.equal(fake.queries.filter((query) => query.table === "public_profiles").length, 1);
});
