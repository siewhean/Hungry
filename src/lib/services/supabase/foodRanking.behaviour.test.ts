// Food ranking service methods against a fake Supabase client: which RPC each one calls, with which
// arguments, how rows and errors come back, and what happens while the server has no rankings yet.

import assert from "node:assert/strict";
import test, { before, beforeEach } from "node:test";

import { FoodRankingUnavailableError } from "@/lib/services/foodRankingUnavailable";
import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake, auth } = installFakeSupabase();
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const POST_A = "33333333-3333-4333-8333-333333333331";
const POST_B = "33333333-3333-4333-8333-333333333332";
const STYLE = "55555555-5555-4555-8555-555555555555";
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

function card(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    author_id: OTHER,
    venue_id: "venue-1",
    dish_id: "dish-1",
    generated_content: {},
    like_count: 4,
    media: [],
    author_display_name: "Mei",
    dish_name: "Katong laksa",
    published_at: "2026-12-06T10:00:00Z",
    viewer_has_liked: false,
    ...extra,
  };
}

test("listFoods maps foods, styles and the default view in one call", async () => {
  fake.rpc.get_food_portfolio_rankings = () => ({
    data: {
      foods: [
        {
          food_type: "Laksa",
          dish_count: 6,
          like_count: 3,
          viewer_has_liked: true,
          top: [card(POST_A, { place: 1 }), card(POST_B, { place: 3 })],
        },
        { food_type: null },
      ],
      styles: [
        { id: STYLE, name: "Broth", method: "score", labels: ["Soup", "Value"] },
        { id: null, name: "Broken" },
      ],
      default_view: STYLE,
    },
  });
  const result = await service.foodRanking.listFoods(OTHER);
  assert.deepEqual(
    result.foods.map((food) => ({ ...food, top: food.top.map((t) => [t.place, t.post.id]) })),
    [
      {
        foodType: "Laksa",
        // Second place is hidden from this viewer: bronze stays bronze.
        top: [
          [1, POST_A],
          [3, POST_B],
        ],
        dishCount: 6,
        likeCount: 3,
        viewerHasLiked: true,
      },
    ],
  );
  assert.deepEqual(result.styles, [
    { id: STYLE, name: "Broth", method: "score", labels: ["Soup", "Value"] },
  ]);
  assert.equal(result.defaultView, STYLE);
  assert.equal(fake.rpcCalls.length, 1);
  assert.deepEqual(fake.rpcCalls[0].args, { p_user_id: OTHER });
  assert.deepEqual(await service.foodRanking.listFoods("mock-user"), {
    foods: [],
    styles: [],
    defaultView: "ranking",
  });
  assert.equal(fake.rpcCalls.length, 1, "a non-account id makes no call");
});

test("getRanking maps place, advice, tip, area and style values", async () => {
  fake.rpc.get_food_ranking = () => ({
    data: {
      food_type: "Laksa",
      like_count: 2,
      viewer_has_liked: false,
      dishes: [
        card(POST_A, {
          place: 1,
          advice: "must_try",
          tip: "Extra cockles",
          area: "Marine Parade",
          latitude: 1.3,
          longitude: 103.9,
          style_values: [
            { style_id: STYLE, scores: [5, 0] },
            { style_id: ME, position: 2 },
            { style_id: OTHER, group: 0 },
          ],
        }),
        card(POST_B, { place: 2, advice: "unknown", tip: null, area: null, style_values: [] }),
      ],
    },
  });
  const ranking = await service.foodRanking.getRanking(OTHER, "laksa");
  assert.deepEqual(fake.rpcCalls[0].args, { p_user_id: OTHER, p_food_type: "laksa" });
  assert.equal(ranking.foodType, "Laksa");
  assert.equal(ranking.likeCount, 2);
  const [first, second] = ranking.dishes.map(({ post, ...rest }) => ({ ...rest, id: post.id }));
  assert.deepEqual(first, {
    id: POST_A,
    place: 1,
    advice: "must_try",
    tip: "Extra cockles",
    area: "Marine Parade",
    latitude: 1.3,
    longitude: 103.9,
    styleValues: [
      { styleId: STYLE, position: undefined, scores: [5, 0], group: undefined },
      { styleId: ME, position: 2, scores: undefined, group: undefined },
      { styleId: OTHER, position: undefined, scores: undefined, group: 0 },
    ],
  });
  assert.equal(second.advice, undefined);
  assert.equal(second.tip, undefined);
  assert.deepEqual(await service.foodRanking.getRanking("mock-user", "Laksa"), {
    foodType: "Laksa",
    dishes: [],
    likeCount: 0,
    viewerHasLiked: false,
  });
  assert.equal(fake.rpcCalls.length, 1);
});

test("before the migration, each best is a food with one gold dish and saving says to wait", async () => {
  fake.rpc.get_food_portfolio_rankings = () => MISSING;
  fake.rpc.get_food_ranking = () => ({ error: { message: "no function", code: "42883" } });
  fake.rpc.get_portfolio_picks = () => ({
    data: [
      { ...card(POST_B), kind: "overall", slot: "1" },
      { ...card(POST_A), kind: "dish_type", slot: "Laksa" },
    ],
  });
  const list = await service.foodRanking.listFoods(OTHER);
  assert.deepEqual(
    list.foods.map((food) => [food.foodType, food.dishCount, food.likeCount, food.top.length]),
    [["Laksa", 1, 0, 1]],
  );
  assert.equal(list.foods[0].top[0].post.id, POST_A);
  assert.deepEqual([list.styles, list.defaultView], [[], "ranking"]);
  const ranking = await service.foodRanking.getRanking(OTHER, " laksa ");
  assert.equal(ranking.foodType, "Laksa");
  assert.deepEqual(
    ranking.dishes.map((dish) => [dish.place, dish.post.id, dish.styleValues]),
    [[1, POST_A, []]],
  );
  assert.deepEqual((await service.foodRanking.getRanking(OTHER, "Satay")).dishes, []);

  for (const name of [
    "save_food_ranking",
    "set_food_ranking_like",
    "save_food_ranking_style",
    "delete_food_ranking_style",
    "save_food_ranking_style_values",
    "set_food_ranking_default_view",
  ]) {
    fake.rpc[name] = () => MISSING;
  }
  const { foodRanking } = service;
  for (const write of [
    () => foodRanking.saveRanking("Laksa", []),
    () => foodRanking.setLike(OTHER, "Laksa", true),
    () => foodRanking.saveStyle({ name: "Broth", method: "order", labels: [] }),
    () => foodRanking.deleteStyle(STYLE),
    () => foodRanking.saveStyleValues(STYLE, "Laksa", []),
    () => foodRanking.setDefaultView("location"),
  ]) {
    await assert.rejects(
      write,
      (error) =>
        error instanceof FoodRankingUnavailableError &&
        error.code === "food_ranking_unavailable" &&
        error.message === "Rankings are being updated. Try again later.",
    );
  }
});

test("other read errors are thrown, not read as an older server", async () => {
  fake.rpc.get_food_portfolio_rankings = () => ({ error: { message: "timeout", code: "57014" } });
  fake.rpc.get_food_ranking = () => ({ error: { message: "timeout", code: "57014" } });
  await assert.rejects(service.foodRanking.listFoods(OTHER), { message: "timeout" });
  await assert.rejects(service.foodRanking.getRanking(OTHER, "Laksa"), { message: "timeout" });
  assert.equal(fake.rpcCalls.length, 2);
});

test("saveRanking sends the list in order with trimmed tips and says if followers were told", async () => {
  fake.rpc.save_food_ranking = () => ({ data: { announced: true } });
  const saved = await service.foodRanking.saveRanking("Laksa", [
    { postId: POST_B, advice: "if_nearby", tip: " Extra cockles " },
    { postId: POST_A, tip: "  " },
  ]);
  assert.deepEqual(saved, { announced: true });
  assert.deepEqual(fake.rpcCalls[0].args, {
    p_food_type: "Laksa",
    p_items: [
      { post_id: POST_B, advice: "if_nearby", tip: "Extra cockles" },
      { post_id: POST_A, advice: null, tip: null },
    ],
  });
  await assert.rejects(service.foodRanking.saveRanking("Laksa", [{ postId: "mock-post" }]));
  assert.equal(fake.rpcCalls.length, 1, "bad input never reaches the server");
  fake.rpc.save_food_ranking = () => ({
    error: { message: "Only laksa dishes can go in this ranking.", code: "22023" },
  });
  await assert.rejects(service.foodRanking.saveRanking("Laksa", [{ postId: POST_A }]), {
    message: "Only laksa dishes can go in this ranking.",
  });
});

test("likes, styles, values and the default view send what the server expects", async () => {
  const { foodRanking } = service;
  fake.rpc.set_food_ranking_like = () => ({ data: { liked: true, like_count: 5 } });
  assert.deepEqual(await foodRanking.setLike(OTHER, "Laksa", true), { likeCount: 5, liked: true });
  assert.deepEqual(fake.rpcCalls[0].args, {
    p_owner_id: OTHER,
    p_food_type: "Laksa",
    p_liked: true,
  });

  const row = { id: STYLE, name: "Broth", method: "groups", labels: ["Top", "Skip"] };
  fake.rpc.save_food_ranking_style = () => ({ data: row });
  assert.deepEqual(
    await foodRanking.saveStyle({ name: "Broth", method: "groups", labels: ["Top", "Skip"] }),
    row,
  );
  await foodRanking.saveStyle({ ...row, method: "groups" });
  assert.deepEqual(
    fake.rpcCalls.slice(1).map((call) => (call.args as { p_id: unknown }).p_id),
    [null, STYLE],
  );

  fake.rpc.save_food_ranking_style_values = () => ({ data: 1 });
  await foodRanking.saveStyleValues(STYLE, "Laksa", [{ postId: POST_A, group: 1 }], ["Hot"]);
  assert.deepEqual(JSON.parse(JSON.stringify(fake.rpcCalls[3].args)), {
    p_style_id: STYLE,
    p_food_type: "Laksa",
    p_values: [{ post_id: POST_A, group: 1 }],
    p_labels: ["Hot"],
  });
  fake.rpc.delete_food_ranking_style = () => ({ data: true });
  await foodRanking.deleteStyle(STYLE);
  fake.rpc.set_food_ranking_default_view = () => ({ data: "location" });
  await foodRanking.setDefaultView("location");
  assert.deepEqual(
    fake.rpcCalls.slice(4).map((call) => call.args),
    [{ p_id: STYLE }, { p_view: "location" }],
  );

  await foodRanking.deleteStyle("mock-style");
  await assert.rejects(foodRanking.setLike("mock-user", "Laksa", true));
  await assert.rejects(foodRanking.saveStyleValues("mock-style", "Laksa", []));
  assert.equal(fake.rpcCalls.length, 6, "ids that are not the server's make no call");
});

test("a top picks activity event carries its food, read only when there is one", async () => {
  const event = {
    id: "e1",
    event_type: "top_picks",
    target_type: "food_ranking",
    target_id: POST_A,
    read_at: null,
    created_at: "2026-12-28T04:00:00Z",
    actor: { id: OTHER, display_name: "Mei", avatar_url: null },
  };
  const like = { ...event, id: "e2", event_type: "new_like", target_type: "post" };
  let rows = [event, like];
  const selects: string[] = [];
  fake.tables.activity_events = (call) => {
    const [, args] = call.ops.find(([op]) => op === "select") ?? ["", []];
    const columns = String(args[0]).trim();
    selects.push(columns);
    return columns === "id,food_type"
      ? { data: [{ id: "e1", food_type: "Laksa" }], error: null }
      : { data: rows, error: null };
  };
  const events = await service.notifications.listActivityEvents();
  assert.deepEqual(
    events.map((e) => [e.id, e.eventType, e.targetType, e.foodType, e.postId, e.actorId]),
    [
      ["e1", "top_picks", "food_ranking", "Laksa", undefined, OTHER],
      ["e2", "new_like", "post", undefined, POST_A, OTHER],
    ],
  );
  rows = [like];
  selects.length = 0;
  await service.notifications.listActivityEvents();
  assert.equal(selects.length, 1, "an older server is never asked for the food column");
});
