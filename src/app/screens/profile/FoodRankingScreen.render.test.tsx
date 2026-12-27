// The food ranking page: someone else's (view, like, follow, share, open) and your own (choose a
// best, fill and swap top three places), with the empty, private and failed states. Likes go through
// RankingLikeButton.
// Run with `node scripts/test-render.mjs src/app/screens/profile/FoodRankingScreen.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { Share } from "react-native";

import { FoodRankingScreen } from "@/app/screens/profile/FoodRankingScreen";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { Bite, PortfolioDiaryEntry, PortfolioPicks } from "@/lib/services/types";
import { notifyChoiceSheetClosed, useChoiceSheetStore } from "@/store/useChoiceSheetStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSocialStore } from "@/store/useSocialStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, renderScreen, type RenderResult } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

const flags = FEATURE_FLAGS as unknown as Record<string, boolean>;
const savedFlags = { ...flags };
const restores: (() => void)[] = [];
const OTHER = "22222222-2222-4222-8222-222222222222";

function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

function bite(id: string, dishName: string, authorId: string, likes = 0): Bite {
  return {
    id,
    authorId,
    authorName: "Mei",
    dishId: `dish-${id}`,
    dishName,
    venueId: "venue-1",
    venueName: `Stall ${id}`,
    unitNumber: "",
    buildingId: "b1",
    buildingName: "Chinatown Complex",
    photoUrl: `https://example.com/${id}.jpg`,
    caption: "",
    tags: [],
    cravingCount: likes,
    savedCount: 0,
    viewerHasLiked: false,
    rating: 0,
    price: 0,
    expiresAt: "2026-11-06T10:00:00Z",
    createdAt: "2026-11-06T10:00:00Z",
  } as unknown as Bite;
}

/** A small server: the same slot rules as set_portfolio_pick. */
function serve(posts: Bite[], start: PortfolioPicks) {
  const picks: PortfolioPicks = {
    topThree: [...start.topThree],
    bests: [...start.bests],
  };
  const calls: string[] = [];
  const { foodPortfolio } = getHungryService();
  const find = (id: string) => posts.find((post) => post.id === id)!;
  stub(foodPortfolio, "getPicks", async () => ({
    topThree: [...picks.topThree].sort((a, b) => a.place - b.place),
    bests: [...picks.bests],
  }));
  stub(foodPortfolio, "getDiary", async () =>
    posts.map(
      (post): PortfolioDiaryEntry => ({
        post,
        visibility: "public",
        dishFoodType: post.dishName,
        pickKinds: [],
      }),
    ),
  );
  stub(foodPortfolio, "listStalls", async () => []);
  stub(foodPortfolio, "setPick", async (postId, kind, place) => {
    calls.push(`${kind}:${place ?? find(postId).dishName}:${postId}`);
    const post = find(postId);
    if (kind === "dish_type") {
      const replaced = picks.bests.find((best) => best.foodType === post.dishName);
      picks.bests = picks.bests.filter((best) => best !== replaced);
      picks.bests.push({ foodType: post.dishName, post });
      return { kind, slot: post.dishName, postId, replacedPostId: replaced?.post.id };
    }
    picks.topThree = picks.topThree.filter((pick) => pick.post.id !== postId);
    const replaced = picks.topThree.find((pick) => pick.place === place);
    picks.topThree = picks.topThree.filter((pick) => pick !== replaced);
    picks.topThree.push({ place: place!, post });
    return { kind, slot: String(place), postId, replacedPostId: replaced?.post.id };
  });
  return { picks, calls };
}

async function open(userId: string, userName?: string): Promise<RenderResult> {
  return renderScreen(FoodRankingScreen as never, {
    name: "FoodRanking",
    params: { userId, userName },
  });
}

async function answer(view: RenderResult, id: string) {
  await view.settle();
  const { request } = useChoiceSheetStore.getState();
  assert.ok(request, "a question is open");
  useChoiceSheetStore.getState().settle(id);
  notifyChoiceSheetClosed();
  await view.settle();
}

beforeEach(async () => {
  flags.foodPortfolioEnabled = true;
  flags.followConnectionsEnabled = true;
  await enterScenario("user");
  useSocialStore.setState({ interactions: {}, followedUserIds: {}, requestedUserIds: {} });
  stub(getHungryService().social, "listFollowing", async () => []);
  stub(getHungryService().social, "listPeopleSuggestions", async () => []);
});

afterEach(async () => {
  await cleanup();
  while (restores.length) restores.pop()!();
  Object.assign(flags, savedFlags);
});

test("someone else's ranking: top three, bests, likes, follow, share and other rankings", async () => {
  const laksa = bite("a", "Laksa", OTHER, 4);
  const rice = bite("b", "Chicken Rice", OTHER);
  serve([laksa, rice], {
    topThree: [{ place: 1, post: laksa }],
    bests: [
      { foodType: "Laksa", post: laksa },
      { foodType: "Chicken Rice", post: rice },
    ],
  });
  stub(getHungryService().social, "listFollowing", async () => [
    { userId: "u-emma", displayName: "Emma" },
  ]);
  const shared: string[] = [];
  stub(Share, "share", (async (content: { message: string }) => {
    shared.push(content.message);
    return { action: "sharedAction" };
  }) as never);

  const view = await open(OTHER, "Mei");
  assert.match(view.text(), /Mei's food ranking/);
  assert.match(view.text(), /1 top dish, best of 2 foods/);
  assert.match(view.text(), /Best laksa/);
  assert.match(view.text(), /Best chicken rice/);
  assert.equal(view.findByTestId("food-ranking-post"), null, "only the owner posts from here");
  assert.equal(view.findByTestId("ranking-edit-1"), null, "only the owner changes places");
  assert.equal(view.findByTestId("ranking-empty-2"), null, "no empty places on someone else's");

  await view.press(view.findByTestId("ranking-like-b"));
  assert.equal(useSocialStore.getState().interactions.b.liked, true);
  assert.equal(useSocialStore.getState().interactions.b.likeCount, 1);

  assert.ok(view.findByTestId("food-ranking-follow"));
  await view.press(view.findByTestId("food-ranking-share"));
  assert.match(shared[0], /^Mei's food ranking on Hungry: https:\/\/.*\/user\//);

  await view.press(view.findByTestId("ranking-open-1"));
  await view.press(view.findByLabel("Emma's food ranking"));
  assert.deepEqual(
    view.navigation.calls.map((call) => [call.method, ...call.args]),
    [
      ["navigate", "ActivityPostDetail", { postId: "a" }],
      ["push", "FoodRanking", { userId: "u-emma", userName: "Emma" }],
    ],
  );
});

test("your own: pick the best of a food you posted twice, and make a single dish your best", async () => {
  const me = useProfileStore.getState().profile.id;
  const posts = [bite("a", "Laksa", me), bite("b", "Laksa", me), bite("c", "Satay", me)];
  const server = serve(posts, { topThree: [], bests: [] });
  const view = await open(me);
  assert.match(view.text(), /My food ranking/);
  assert.match(view.text(), /Still to rank/);

  await view.press(view.findByTestId("ranking-rank-laksa"));
  await answer(view, "b");
  await view.press(view.findByTestId("ranking-rank-satay"));
  await view.settle();
  assert.deepEqual(server.calls, ["dish_type:Laksa:b", "dish_type:Satay:c"]);
  assert.match(view.text(), /Best laksa/);
  assert.doesNotMatch(view.text(), /Still to rank/);
  assert.equal(useUIStore.getState().toast?.message, "Now your best satay.");
});

test("your own: fill an empty place, then moving #2 to #1 swaps the two dishes", async () => {
  const me = useProfileStore.getState().profile.id;
  const [a, b] = [bite("a", "Laksa", me), bite("b", "Satay", me)];
  const server = serve([a, b], { topThree: [{ place: 1, post: a }], bests: [] });
  const view = await open(me);

  await view.press(view.findByTestId("ranking-empty-2"));
  await answer(view, "b");
  assert.deepEqual(
    server.picks.topThree.map((pick) => [pick.place, pick.post.id]),
    [
      [1, "a"],
      [2, "b"],
    ],
  );

  await view.press(view.findByTestId("ranking-edit-2"));
  await answer(view, "move");
  const labels = useChoiceSheetStore.getState().request?.options.map((option) => option.label);
  assert.deepEqual(labels, ["#1, swaps with Laksa at Stall a", "#3"]);
  await answer(view, "1");
  assert.deepEqual(
    server.picks.topThree.map((pick) => [pick.place, pick.post.id]).sort(),
    [
      [1, "b"],
      [2, "a"],
    ],
    "nothing falls out of the top three",
  );
});

test("a guest is asked to sign in before a like", async () => {
  await enterScenario("guest");
  const laksa = bite("a", "Laksa", OTHER);
  serve([laksa], { topThree: [], bests: [{ foodType: "Laksa", post: laksa }] });
  const view = await open(OTHER, "Mei");
  await view.press(view.findByTestId("ranking-like-a"));
  assert.notEqual(useSocialStore.getState().interactions.a?.liked, true);
  assert.equal(useUIStore.getState().signInPrompt?.title, "Sign in to like dishes");
});

test("empty, private and failed rankings say so, and Try again reads it again", async () => {
  serve([], { topThree: [], bests: [] });
  const none = await open(OTHER, "Mei");
  assert.match(none.text(), /Mei hasn't ranked any dishes yet/);
  await cleanup();

  stub(getHungryService().profile, "getPublicProfile", async () => undefined);
  const hidden = await open(OTHER);
  assert.match(hidden.text(), /This ranking isn't available/);
  await cleanup();

  const mine = await open(useProfileStore.getState().profile.id);
  assert.match(mine.text(), /Start your food ranking/);
  await cleanup();

  const laksa = bite("a", "Laksa", OTHER);
  let fail = true;
  stub(getHungryService().foodPortfolio, "getPicks", async () => {
    if (fail) throw new Error("offline");
    return { topThree: [], bests: [{ foodType: "Laksa", post: laksa }] };
  });
  const failed = await open(OTHER, "Mei");
  assert.match(failed.text(), /Couldn't load this ranking/);
  fail = false;
  await failed.press(failed.findByText("Try again"));
  await failed.settle();
  assert.match(failed.text(), /Best laksa/);
});

test("your own with nothing ranked says when your dishes cannot be read, and tries again", async () => {
  const me = useProfileStore.getState().profile.id;
  serve([bite("a", "Laksa", me)], { topThree: [], bests: [] });
  const { getDiary } = getHungryService().foodPortfolio;
  let fail = true;
  stub(getHungryService().foodPortfolio, "getDiary", async (...args) => {
    if (fail) throw new Error("offline");
    return getDiary(...args);
  });
  const view = await open(me);
  assert.match(view.text(), /Couldn't load this ranking/);
  assert.doesNotMatch(view.text(), /Start your food ranking/);
  fail = false;
  await view.press(view.findByText("Try again"));
  await view.settle();
  assert.match(view.text(), /Still to rank/);
});

test("a like made while the ranking is read again is not undone by that read", async () => {
  const postId = "55555555-5555-4555-8555-555555555555";
  const laksa = bite(postId, "Laksa", OTHER);
  stub(getHungryService().social, "reactToBite", (async () => undefined) as never);
  serve([laksa], { topThree: [], bests: [{ foodType: "Laksa", post: laksa }] });
  await open(OTHER, "Mei");
  await cleanup();

  // The page opens again: its read starts, the like is saved, then the older answer arrives.
  let answerRead: () => void = () => undefined;
  stub(
    getHungryService().foodPortfolio,
    "getPicks",
    () =>
      new Promise<PortfolioPicks>((resolve) => {
        answerRead = () => resolve({ topThree: [], bests: [{ foodType: "Laksa", post: laksa }] });
      }),
  );
  const again = await open(OTHER, "Mei");
  await useSocialStore.getState().toggleLike(postId);
  await again.settle();
  assert.equal(useSocialStore.getState().interactions[postId].liked, true);
  answerRead();
  await again.settle();
  assert.match(again.text(), /Best laksa/);
  assert.equal(useSocialStore.getState().interactions[postId].liked, true);
});

test("your own: dishes older than the first page can be added and ranked", async () => {
  const me = useProfileStore.getState().profile.id;
  const newest = Array.from({ length: 30 }, (_, index) => bite(`n${index}`, "Laksa", me));
  const oldest = bite("old", "Satay", me);
  const server = serve([...newest, oldest], { topThree: [], bests: [] });
  const { getDiary } = getHungryService().foodPortfolio;
  stub(getHungryService().foodPortfolio, "getDiary", async (...args) => {
    const all = await getDiary(...args);
    return args[1]?.before ? all.slice(30) : all.slice(0, 30);
  });
  const view = await open(me);
  assert.equal(view.findByTestId("ranking-rank-satay"), null);
  await view.press(view.findByTestId("food-ranking-older"));
  await view.settle();
  assert.equal(view.findByTestId("food-ranking-older"), null, "that was the last page");
  await view.press(view.findByTestId("ranking-rank-satay"));
  assert.deepEqual(server.calls, ["dish_type:Satay:old"]);
});

test("your own ranking stays while your other dishes load, and says when they fail", async () => {
  const me = useProfileStore.getState().profile.id;
  const laksa = bite("a", "Laksa", me);
  serve([laksa, bite("b", "Satay", me)], { topThree: [{ place: 1, post: laksa }], bests: [] });
  const { getDiary } = getHungryService().foodPortfolio;
  let answer: (work: boolean) => void = () => undefined;
  stub(getHungryService().foodPortfolio, "getDiary", async (...args) => {
    if (!(await new Promise<boolean>((resolve) => (answer = resolve)))) throw new Error("offline");
    return getDiary(...args);
  });
  const view = await open(me);
  assert.ok(view.findByTestId("ranking-top-1"));
  assert.ok(view.findByLabel("Loading your dishes"));
  await view.press(view.findByTestId("ranking-empty-2"));
  assert.match(useUIStore.getState().toast?.message ?? "", /still loading/);
  answer(false);
  await view.settle();
  assert.ok(view.findByText("Couldn't load your other dishes."));
  assert.ok(view.findByTestId("ranking-top-1"), "the ranking stays");
  await view.press(view.findByText("Try again"));
  answer(true);
  await view.settle();
  assert.equal(view.findByTestId("food-ranking-dishes-failed"), null);
  assert.ok(view.findByTestId("ranking-rank-satay"));
});

test("a ranking opened over another never shows the first person's dishes", async () => {
  const { createElement } = await import("react");
  const { createFakeNavigation, render } = await import("@/test/render");
  const laksa = bite("a", "Laksa", OTHER);
  serve([laksa], { topThree: [{ place: 1, post: laksa }], bests: [] });
  const navigation = createFakeNavigation();
  const screen = (userId: string, userName: string) =>
    createElement(FoodRankingScreen as never, {
      navigation,
      route: { key: "same", name: "FoodRanking", params: { userId, userName } },
    });
  const view = await render(screen(OTHER, "Mei"), { navigation });
  assert.ok(view.findByTestId("ranking-top-1"));
  stub(getHungryService().foodPortfolio, "getPicks", async () => {
    throw new Error("offline");
  });
  await view.rerender(screen("33333333-3333-4333-8333-333333333333", "Ahmad"));
  assert.equal(view.findByTestId("ranking-top-1"), null);
  assert.match(view.text(), /Couldn't load this ranking/);
});
