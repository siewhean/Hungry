// Ranking your own dishes of one food (RankFoodScreen) and making a ranking style
// (RankingStyleScreen): tapping for medals, changing the order, advice, scores and groups, what is
// sent to the server, and closing once it is saved (useDraftGuard). Drawn with RankPodium,
// DishPickGrid, OrderList, DishValueCard, ScorePicker and Medal.
// Run with `node scripts/test-render.mjs src/app/screens/profile/RankFoodScreen.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { RankFoodScreen } from "@/app/screens/profile/RankFoodScreen";
import { RankingStyleScreen } from "@/app/screens/profile/RankingStyleScreen";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { Bite, FoodRankingStyle, RankedDish } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, renderScreen, type RenderResult } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

const flags = FEATURE_FLAGS as unknown as Record<string, boolean>;
const savedFlags = { ...flags };
const restores: (() => void)[] = [];

function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

const bite = (id: string): Bite =>
  ({
    id,
    authorId: useProfileStore.getState().profile.id,
    dishName: "Laksa",
    venueName: `Stall ${id}`,
    buildingName: "Maxwell",
    photoUrl: "",
    createdAt: "2026-11-06T10:00:00Z",
    cravingCount: 0,
    savedCount: 0,
  }) as unknown as Bite;

function serve({
  ranked = [],
  posted = [],
  styles = [],
  announced = false,
}: {
  ranked?: RankedDish[];
  posted?: string[];
  styles?: FoodRankingStyle[];
  announced?: boolean;
}) {
  const { foodPortfolio, foodRanking } = getHungryService();
  const calls: unknown[][] = [];
  stub(foodRanking, "getRanking", async (_userId, foodType) => ({
    foodType,
    dishes: ranked,
    likeCount: 0,
    viewerHasLiked: false,
  }));
  stub(foodRanking, "listFoods", async () => ({ foods: [], styles, defaultView: "ranking" }));
  stub(foodPortfolio, "getDiary", async () =>
    posted.map((id) => ({
      post: bite(id),
      visibility: "public" as const,
      dishFoodType: "Laksa",
      pickKinds: [],
    })),
  );
  stub(foodRanking, "saveRanking", async (...args) => {
    calls.push(["saveRanking", ...args]);
    return { announced };
  });
  stub(foodRanking, "saveStyleValues", async (...args) => {
    calls.push(["saveStyleValues", ...args]);
  });
  stub(foodRanking, "saveStyle", async (style) => {
    calls.push(["saveStyle", style]);
    return { ...style, id: style.id ?? "style-new" };
  });
  stub(foodRanking, "setDefaultView", async (view) => {
    calls.push(["setDefaultView", view]);
  });
  stub(foodRanking, "deleteStyle", async (id) => {
    calls.push(["deleteStyle", id]);
  });
  return calls;
}

const dish = (id: string, place: number, rest: Partial<RankedDish> = {}): RankedDish => ({
  place,
  post: bite(id),
  styleValues: [],
  ...rest,
});

async function rank(params: { foodType: string; view?: string }): Promise<RenderResult> {
  const view = await renderScreen(RankFoodScreen as never, { name: "RankFood", params });
  await view.settle();
  return view;
}

async function styleForm(params: { styleId?: string } = {}): Promise<RenderResult> {
  const view = await renderScreen(RankingStyleScreen as never, { name: "RankingStyle", params });
  await view.settle();
  return view;
}

const toast = () => useUIStore.getState().toast?.message ?? "";
const wentBack = (view: RenderResult) =>
  view.navigation.calls.filter((call) => call.method === "goBack").length;

beforeEach(async () => {
  flags.foodPortfolioEnabled = true;
  await enterScenario("user");
});

afterEach(async () => {
  await cleanup();
  while (restores.length) restores.pop()!();
  Object.assign(flags, savedFlags);
});

test("the first three taps give gold, silver and bronze; a tap again takes one out", async () => {
  const calls = serve({ posted: ["a", "b", "c", "d"], announced: true });
  const view = await rank({ foodType: "Laksa" });
  assert.ok(view.findByLabel("Gold is empty"));
  await view.press(view.findByTestId("rank-food-save"));
  assert.deepEqual(calls, [], "nothing to save yet");

  for (const id of ["c", "a", "b", "d"]) await view.press(view.findByTestId(`pick-${id}`));
  assert.ok(view.findByLabel("Gold: Stall c"));
  assert.ok(view.findByLabel("Stall d, Maxwell, Number 4"));
  await view.press(view.findByTestId("pick-c"));
  assert.ok(view.findByLabel("Gold: Stall a"), "the rest move up");
  await view.press(view.findByTestId("move-up-d"));
  assert.ok(view.findByLabel("Silver: Stall d"));

  await view.press(view.findByTestId("rank-food-save"));
  await view.settle();
  assert.deepEqual(calls, [
    [
      "saveRanking",
      "Laksa",
      ["a", "d", "b"].map((postId) => ({ postId, advice: undefined, tip: undefined })),
    ],
  ]);
  assert.match(toast(), /Your followers will hear about it/);
  assert.equal(wentBack(view), 1);
});

test("leaving asks first only while something is not saved", async () => {
  serve({ posted: ["a", "b"] });
  const view = await rank({ foodType: "Laksa" });
  assert.equal(view.navigation.isRemovePrevented(), false);
  await view.press(view.findByTestId("pick-a"));
  assert.equal(view.navigation.isRemovePrevented(), true);
  await view.press(view.findByTestId("pick-a"));
  assert.equal(view.navigation.isRemovePrevented(), false, "back to how it was saved");
  await view.press(view.findByTestId("pick-b"));
  await view.press(view.findByTestId("rank-food-save"));
  await view.settle();
  assert.equal(view.navigation.isRemovePrevented(), false, "saved, so it closes");
});

test("a saved ranking opens in its order, and taking every dish out removes it", async () => {
  const calls = serve({
    ranked: [dish("b", 1, { tip: "Go early" }), dish("a", 2)],
    posted: ["a", "b", "c"],
  });
  const view = await rank({ foodType: "Laksa" });
  assert.ok(view.findByLabel("Gold: Stall b"));
  assert.ok(view.findByLabel("Bronze is empty"));
  await view.press(view.findByTestId("pick-a"));
  await view.press(view.findByTestId("pick-b"));
  await view.press(view.findByTestId("rank-food-save"));
  await view.settle();
  assert.deepEqual(calls, [["saveRanking", "Laksa", []]]);
  assert.match(toast(), /Your laksa ranking is removed/);
});

test("a ranking that is not saved stays open with the reason", async () => {
  serve({ posted: ["a"] });
  const view = await rank({ foodType: "Laksa" });
  await view.press(view.findByTestId("pick-a"));
  stub(getHungryService().foodRanking, "saveRanking", async () => {
    throw new Error("offline");
  });
  await view.press(view.findByTestId("rank-food-save"));
  await view.settle();
  assert.match(toast(), /Couldn't save your ranking/);
  assert.equal(wentBack(view), 0);
  assert.ok(view.findByLabel("Gold: Stall a"), "nothing chosen is lost");
});

test("nothing posted, nothing ranked and a failed read each say what to do", async () => {
  serve({});
  let view = await rank({ foodType: "Laksa" });
  assert.match(view.text(), /No laksa posted yet/);
  await view.press(view.findByText("Post a dish"));
  await view.unmount();

  view = await rank({ foodType: "Laksa", view: "recommended" });
  assert.match(view.text(), /Rank your laksa first/);
  await view.press(view.findByText("Rank my laksa"));
  assert.deepEqual(view.navigation.calls.at(-1)?.args, ["RankFood", { foodType: "Laksa" }]);
  await view.unmount();

  // A style deleted on another phone.
  view = await rank({ foodType: "Laksa", view: "style-gone" });
  assert.match(view.text(), /Couldn't load your laksa/);
  await view.press(view.findByText("Try again"));
  await view.settle();
  assert.match(view.text(), /Couldn't load your laksa/);
});

test("recommendations: one advice for each dish, taken back by a second tap, and a tip", async () => {
  const calls = serve({ ranked: [dish("a", 1, { advice: "must_try" }), dish("b", 2)] });
  const view = await rank({ foodType: "Laksa", view: "recommended" });
  await view.press(view.findByTestId("advice-must_try-a"));
  await view.press(view.findByTestId("advice-worth_a_trip-b"));
  await view.type(view.findByTestId("tip-b"), "Ask for cockles ");
  await view.press(view.findByTestId("rank-food-save"));
  await view.settle();
  assert.deepEqual(calls, [
    [
      "saveRanking",
      "Laksa",
      [
        { postId: "a", advice: undefined, tip: undefined },
        { postId: "b", advice: "worth_a_trip", tip: "Ask for cockles" },
      ],
    ],
  ]);
});

test("scores and groups save only the dishes given one", async () => {
  const spice: FoodRankingStyle = {
    id: "s1",
    name: "Spice",
    method: "score",
    labels: ["Heat", "Value"],
  };
  const when: FoodRankingStyle = {
    id: "s2",
    name: "When",
    method: "groups",
    labels: ["Lunch", "Supper"],
  };
  const calls = serve({
    ranked: [dish("a", 1), dish("b", 2, { styleValues: [{ styleId: "s2", group: 0 }] })],
    styles: [spice, when],
  });
  let view = await rank({ foodType: "Laksa", view: "s1" });
  await view.press(view.findByTestId("score-a-0-4"));
  await view.press(view.findByTestId("score-a-1-2"));
  await view.press(view.findByTestId("rank-food-save"));
  await view.settle();
  await view.unmount();

  view = await rank({ foodType: "Laksa", view: "s2" });
  await view.press(view.findByTestId("group-1-a"));
  await view.press(view.findByTestId("group-0-b"));
  await view.press(view.findByTestId("rank-food-save"));
  await view.settle();
  assert.deepEqual(calls, [
    ["saveStyleValues", "s1", "Laksa", [{ postId: "a", scores: [4, 2] }], ["Heat", "Value"]],
    ["saveStyleValues", "s2", "Laksa", [{ postId: "a", group: 1 }], ["Lunch", "Supper"]],
  ]);
});

test("a new style: named, scored on up to five things, and used as the default", async () => {
  const calls = serve({
    styles: [{ id: "s1", name: "Spice", method: "order", labels: [] }],
  });
  const view = await styleForm();
  await view.type(view.findByTestId("style-name"), "spice");
  assert.match(view.text(), /You already have a style with this name/);
  await view.type(view.findByTestId("style-name"), "Supper spots");
  await view.press(view.findByTestId("style-save"));
  assert.deepEqual(calls, [], "it needs something to score");

  for (const idea of ["Heat", "Flavour", "Value", "Portion", "Queue"]) {
    await view.press(view.findByLabel(`Add ${idea}`));
  }
  await view.type(view.findByLabel("Add something to score"), "Sixth,");
  assert.match(toast(), /up to 5/);
  await view.press(view.findByLabel("Remove Queue"));
  assert.ok(view.findByTestId("style-preview"));
  await view.press(view.findByLabel("Use as my default"));
  await view.press(view.findByTestId("style-save"));
  await view.settle();
  assert.deepEqual(calls, [
    [
      "saveStyle",
      {
        id: undefined,
        name: "Supper spots",
        method: "score",
        labels: ["Heat", "Flavour", "Value", "Portion"],
      },
    ],
    ["setDefaultView", "style-new"],
  ]);
  assert.match(toast(), /Supper spots is ready to use/);
  assert.equal(wentBack(view), 1);
});

test("changing a style keeps how it works; deleting it asks first; a style that is gone says so", async () => {
  const calls = serve({
    styles: [{ id: "s1", name: "When", method: "groups", labels: ["Lunch"] }],
  });
  let view = await styleForm({ styleId: "s1" });
  assert.equal(view.findByTestId("style-method-score"), null, "its way of working is fixed");
  await view.press(view.findByLabel("Add Supper"));
  await view.press(view.findByTestId("style-save"));
  await view.settle();
  await view.unmount();

  const globals = globalThis as { confirm?: (message: string) => boolean };
  const asked: string[] = [];
  const previous = globals.confirm;
  globals.confirm = (message) => {
    asked.push(message);
    return true;
  };
  restores.push(() => {
    globals.confirm = previous;
  });
  view = await styleForm({ styleId: "s1" });
  await view.press(view.findByTestId("style-delete"));
  await view.settle();
  assert.match(asked[0], /^Delete this style\?/);
  assert.deepEqual(calls, [
    ["saveStyle", { id: "s1", name: "When", method: "groups", labels: ["Lunch", "Supper"] }],
    ["deleteStyle", "s1"],
  ]);
  await view.unmount();

  view = await styleForm({ styleId: "s9" });
  assert.match(view.text(), /Couldn't load this style/);
});

test("switching how a new style works clears its labels, and a refused save gives the reason", async () => {
  serve({});
  const view = await styleForm();
  await view.type(view.findByTestId("style-name"), "Mine");
  await view.press(view.findByLabel("Add Heat"));
  await view.press(view.findByTestId("style-method-groups"));
  assert.equal(view.findByLabel("Remove Heat"), null);
  await view.press(view.findByTestId("style-method-order"));
  stub(getHungryService().foodRanking, "saveStyle", async () => {
    throw Object.assign(new Error("You can have up to 5 styles."), { code: "22023" });
  });
  await view.press(view.findByTestId("style-save"));
  await view.settle();
  assert.equal(toast(), "You can have up to 5 styles.");
  assert.equal(wentBack(view), 0);
});

test("what is changed while a save is on its way stays open, to be saved as well", async () => {
  const calls = serve({ posted: ["a", "b"] });
  let answer: () => void = () => undefined;
  stub(getHungryService().foodRanking, "saveRanking", async (...args) => {
    calls.push(["saveRanking", ...args]);
    await new Promise<void>((resolve) => (answer = resolve));
    return { announced: false };
  });
  let view = await rank({ foodType: "Laksa" });
  await view.press(view.findByTestId("pick-a"));
  await view.press(view.findByTestId("rank-food-save"));
  await view.press(view.findByTestId("pick-b"));
  answer();
  await view.settle();
  assert.equal(wentBack(view), 0);
  assert.equal(view.navigation.isRemovePrevented(), true, "b is not saved yet");
  await view.press(view.findByTestId("rank-food-save"));
  answer();
  await view.settle();
  assert.equal(calls.length, 2);
  assert.equal(wentBack(view), 1);
  await view.unmount();

  stub(getHungryService().foodRanking, "saveStyle", async (style) => {
    await new Promise<void>((resolve) => (answer = resolve));
    return { ...style, id: "style-new" };
  });
  view = await styleForm();
  await view.type(view.findByTestId("style-name"), "Mine");
  await view.press(view.findByTestId("style-method-order"));
  await view.press(view.findByTestId("style-save"));
  await view.type(view.findByTestId("style-name"), "Mine too");
  answer();
  await view.settle();
  assert.equal(wentBack(view), 0);
  assert.equal(view.navigation.isRemovePrevented(), true);
});

test("a new style that could not become the default is not made twice", async () => {
  const calls = serve({});
  const { foodRanking } = getHungryService();
  const { setDefaultView } = foodRanking;
  stub(foodRanking, "setDefaultView", async () => {
    throw new Error("offline");
  });
  const view = await styleForm();
  await view.type(view.findByTestId("style-name"), "Mine");
  await view.press(view.findByTestId("style-method-order"));
  await view.press(view.findByLabel("Use as my default"));
  await view.press(view.findByTestId("style-save"));
  await view.settle();
  assert.match(toast(), /Your style is saved, but not what visitors see first/);
  assert.equal(wentBack(view), 0);
  foodRanking.setDefaultView = setDefaultView;
  await view.press(view.findByTestId("style-save"));
  await view.settle();
  assert.deepEqual(
    calls.map(([name, value]) => [name, (value as { id?: string }).id ?? value]),
    [
      ["saveStyle", { id: undefined, name: "Mine", method: "order", labels: [] }],
      ["saveStyle", "style-new"],
      ["setDefaultView", "style-new"],
    ],
  );
  assert.equal(wentBack(view), 1);
});
