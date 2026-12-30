// The in-memory food rankings follow the server's rules (20261228090000_food_rankings.sql), so
// screens built on mock data match production.

import assert from "node:assert/strict";
import test from "node:test";

import { createMockFoodRanking } from "@/lib/services/mock/mockFoodRanking";
import type { Bite } from "@/lib/services/types";

function setUp() {
  const posts = ["a", "b", "c", "d", "e"].map(
    (id) => ({ id, authorId: "mei", dishName: "Laksa", venueName: id }) as Bite,
  );
  posts.push({ id: "s", authorId: "mei", dishName: "Satay", venueName: "s" } as Bite);
  posts.push({ id: "x", authorId: "ali", dishName: "Laksa", venueName: "x" } as Bite);
  const state = {
    viewer: "mei",
    private: new Set<string>(),
    blocked: new Set<string>(),
    gold: [] as unknown[][],
  };
  const mock = createMockFoodRanking({
    viewerId: () => state.viewer,
    posts: async () => posts,
    isPrivate: (id) => state.private.has(id),
    isBlocked: (id) => state.blocked.has(id),
    onGoldChanged: (...change) => state.gold.push(change),
    resolve: async (value) => value,
  });
  return { ...mock, state, posts };
}

const items = (ids: string) => [...ids].map((postId) => ({ postId }));

test("saving replaces the ranking, keeps gold as the best, and says when followers are told", async () => {
  const { service, state } = setUp();
  assert.deepEqual(await service.saveRanking("Laksa", items("ab")), { announced: false });
  assert.deepEqual(await service.saveRanking("laksa", items("bac")), { announced: true });
  assert.deepEqual(await service.saveRanking("Laksa", items("bacd")), { announced: false });
  assert.deepEqual(state.gold.at(-1), ["mei", "Laksa", "b"]);
  const { foods } = await service.listFoods("mei");
  assert.deepEqual(
    foods.map(({ foodType, dishCount, top }) => [foodType, dishCount, top.map((d) => d.post.id)]),
    [["Laksa", 4, ["b", "a", "c"]]],
  );
  await service.saveRanking("Laksa", []);
  assert.deepEqual((await service.listFoods("mei")).foods, []);
  assert.deepEqual(state.gold.at(-1), ["mei", "Laksa", undefined]);
});

test("only your own public dishes of that food can be ranked, each once", async () => {
  const { service, state } = setUp();
  await assert.rejects(service.saveRanking("Laksa", items("ax")), /Only your own/);
  await assert.rejects(service.saveRanking("Laksa", items("as")), /Only laksa dishes/);
  await assert.rejects(service.saveRanking("Laksa", items("aa")), /only once/);
  await assert.rejects(service.saveRanking(" ", items("a")), /Choose a food/);
  await assert.rejects(service.saveRanking("Laksa", items("a".repeat(51))), /up to 50/);
  state.private.add("a");
  await assert.rejects(service.saveRanking("Laksa", items("a")), /public before ranking/);
});

test("others see and like a ranking; a hidden dish leaves it and a block hides it all", async () => {
  const { service, state, remove, putFirst } = setUp();
  await service.saveRanking("Laksa", items("abc"));
  await assert.rejects(service.setLike("mei", "Laksa", true), /your own/);
  state.viewer = "ali";
  assert.deepEqual(await service.setLike("mei", "laksa", true), { likeCount: 1, liked: true });
  assert.deepEqual(await service.setLike("mei", "laksa", true), { likeCount: 1, liked: true });
  assert.equal((await service.listFoods("mei")).foods[0].viewerHasLiked, true);
  assert.deepEqual(await service.setLike("mei", "Laksa", false), { likeCount: 0, liked: false });

  state.private.add("a");
  remove("mei", "a");
  assert.deepEqual(state.gold.at(-1), ["mei", "Laksa", "b"], "silver becomes gold");
  putFirst("mei", "Laksa", "d");
  assert.deepEqual(
    (await service.getRanking("mei", "LAKSA")).dishes.map((d) => [d.place, d.post.id]),
    [
      [1, "d"],
      [2, "b"],
      [3, "c"],
    ],
  );
  assert.deepEqual((await service.getRanking("mei", "Rojak")).dishes, []);

  state.blocked.add("mei");
  assert.deepEqual((await service.listFoods("mei")).foods, []);
  assert.deepEqual((await service.getRanking("mei", "Laksa")).dishes, []);
  await assert.rejects(service.setLike("mei", "Laksa", true), /isn't available/);
});

test("own styles: up to five, one name each, and values that follow their labels", async () => {
  const { service } = setUp();
  await service.saveRanking("Laksa", items("ab"));
  const spice = await service.saveStyle({
    name: " Spice ",
    method: "score",
    labels: ["Heat", "Value"],
  });
  assert.equal(spice.name, "Spice");
  await assert.rejects(
    service.saveStyle({ name: "spice", method: "order", labels: [] }),
    /already have/,
  );
  await assert.rejects(service.saveStyle({ name: "X", method: "groups", labels: [] }), /1 to 5/);
  await assert.rejects(service.saveStyle({ name: " ", method: "order", labels: [] }), /a name/);
  await assert.rejects(
    service.saveStyle({ id: spice.id, name: "Spice", method: "order", labels: [] }),
    /keeps the way it works/,
  );
  await service.saveStyleValues(spice.id, "Laksa", [{ postId: "a", scores: [4, 2] }]);
  await assert.rejects(
    service.saveStyleValues(spice.id, "Laksa", [{ postId: "c", scores: [1, 1] }]),
    /to your ranking first/,
  );
  await service.saveStyle({
    id: spice.id,
    name: "Spice",
    method: "score",
    labels: ["Value", "New"],
  });
  const [a] = (await service.getRanking("mei", "Laksa")).dishes;
  assert.deepEqual(a.styleValues, [{ styleId: spice.id, scores: [2, 0] }]);

  const groups = await service.saveStyle({
    name: "When",
    method: "groups",
    labels: ["Lunch", "Supper"],
  });
  await service.saveStyleValues(groups.id, "Laksa", [
    { postId: "a", group: 0 },
    { postId: "b", group: 1 },
  ]);
  await service.saveStyle({ id: groups.id, name: "When", method: "groups", labels: ["Supper"] });
  const [first, second] = (await service.getRanking("mei", "Laksa")).dishes;
  assert.equal(first.styleValues.length, 1, "its group is gone");
  assert.deepEqual(second.styleValues, [{ styleId: groups.id, group: 0 }]);

  for (const name of ["3", "4", "5"])
    await service.saveStyle({ name, method: "order", labels: [] });
  await assert.rejects(service.saveStyle({ name: "6", method: "order", labels: [] }), /up to 5/);

  await service.setDefaultView(spice.id);
  assert.equal((await service.listFoods("mei")).defaultView, spice.id);
  await assert.rejects(service.setDefaultView("nope"), /your own styles/);
  await service.deleteStyle(spice.id);
  const after = await service.listFoods("mei");
  assert.equal(after.defaultView, "ranking");
  assert.equal(after.styles.length, 4);
});

test("a dish taken out of a ranking loses its values in every style", async () => {
  const { service, remove } = setUp();
  await service.saveRanking("Laksa", items("ab"));
  const mine = await service.saveStyle({ name: "Mine", method: "order", labels: [] });
  await service.saveStyleValues(mine.id, "Laksa", [{ postId: "b", position: 1 }]);
  await service.saveRanking("Laksa", items("a"));
  await service.saveRanking("Laksa", items("ab"));
  assert.deepEqual((await service.getRanking("mei", "Laksa")).dishes[1].styleValues, []);

  await service.saveStyleValues(mine.id, "Laksa", [{ postId: "b", position: 1 }]);
  remove("mei", "b");
  await service.saveRanking("Laksa", items("ab"));
  assert.deepEqual((await service.getRanking("mei", "Laksa")).dishes[1].styleValues, []);
});

test("values given for labels a style no longer has are refused", async () => {
  const { service } = setUp();
  await service.saveRanking("Laksa", items("a"));
  const style = await service.saveStyle({ name: "When", method: "groups", labels: ["Lunch"] });
  const value = [{ postId: "a", group: 0 }];
  await assert.rejects(
    service.saveStyleValues(style.id, "Laksa", value, ["Supper"]),
    /changed on another device/,
  );
  await service.saveStyleValues(style.id, "Laksa", value, ["Lunch"]);
});
