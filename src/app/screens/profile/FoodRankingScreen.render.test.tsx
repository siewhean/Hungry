// Someone's Food Portfolio and their ranking of one food (FoodRankingScreen, FoodRankingFoodPage):
// view, like, follow, share and open; your own page with what is left to rank; and the empty,
// private and failed states. Drawn with RankingTitle, FoodCard, RankedDishCard, PostTile, PlaceBadge
// and ScoreBars; likes go through RankingLikeButtons and LikeHeart, the owner through
// useRankingOwner.
// Run with `node scripts/test-render.mjs src/app/screens/profile/FoodRankingScreen.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { Share } from "react-native";

import { FoodRankingScreen } from "@/app/screens/profile/FoodRankingScreen";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { getHungryService } from "@/lib/services/serviceProvider";
import type {
  Bite,
  FoodPortfolioRankings,
  FoodRankingStyle,
  RankedDish,
} from "@/lib/services/types";
import { useLocationStore } from "@/store/useLocationStore";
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

const SPICE: FoodRankingStyle = {
  id: "style-1",
  name: "Spice level",
  method: "score",
  labels: ["Heat", "Value"],
};

/** Someone's rankings by food, best first, as the server answers them. */
function serve(
  ranked: Record<string, RankedDish[]>,
  extra: Partial<FoodPortfolioRankings> = {},
  posted: Bite[] = [],
) {
  const { foodPortfolio, foodRanking } = getHungryService();
  const likes: unknown[][] = [];
  const page = {
    foods: Object.entries(ranked).map(([foodType, dishes]) => ({
      foodType,
      top: dishes.slice(0, 3).map(({ place, post }) => ({ place, post })),
      dishCount: dishes.length,
      likeCount: 2,
      viewerHasLiked: false,
    })),
    styles: [] as FoodRankingStyle[],
    defaultView: "ranking",
    ...extra,
  };
  stub(foodRanking, "listFoods", async () => ({ ...page }));
  stub(foodRanking, "getRanking", async (_userId, foodType) => ({
    foodType,
    dishes: ranked[foodType] ?? [],
    likeCount: 2,
    viewerHasLiked: false,
  }));
  stub(foodRanking, "setLike", async (...args) => {
    likes.push(args);
    return { likeCount: args[2] ? 3 : 2, liked: args[2] };
  });
  stub(foodPortfolio, "getDiary", async () =>
    posted.map((post) => ({
      post,
      visibility: "public" as const,
      dishFoodType: post.dishName,
      pickKinds: [],
    })),
  );
  stub(foodPortfolio, "listStalls", async () => []);
  return { likes, page };
}

const ranked = (posts: Bite[], rest: Partial<RankedDish>[] = []): RankedDish[] =>
  posts.map((post, index) => ({ place: index + 1, post, styleValues: [], ...rest[index] }));

async function open(params: { userId: string; userName?: string; foodType?: string }) {
  const view = await renderScreen(FoodRankingScreen as never, { name: "FoodRanking", params });
  await view.settle();
  return view;
}

function catchShares(): string[] {
  const shared: string[] = [];
  stub(Share, "share", (async (content: { message: string }) => {
    shared.push(content.message);
    return { action: "sharedAction" };
  }) as never);
  return shared;
}

const navigated = (view: RenderResult) =>
  view.navigation.calls.map((call) => [call.method, ...call.args]);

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

test("someone else's Food Portfolio: one card for each food, with medals, a like, follow and share", async () => {
  const laksas = ["a", "b", "c", "d"].map((id) => bite(id, "Laksa", OTHER));
  const { likes } = serve({
    Laksa: ranked(laksas),
    "Chicken Rice": ranked([bite("r", "Chicken Rice", OTHER)]),
  });
  stub(getHungryService().social, "listFollowing", async () => [
    { userId: "u-emma", displayName: "Emma" },
  ]);
  const shared = catchShares();

  const view = await open({ userId: OTHER, userName: "Mei" });
  assert.ok(view.findByLabel("Mei's Food Portfolio"), "the title is one line");
  assert.match(view.text(), /2 foods ranked/);
  const laksa = view.findByTestId("food-card-Laksa");
  assert.match(laksa?.textContent ?? "", /Gold: Stall a/);
  for (const medal of ["gold", "silver", "bronze"]) {
    assert.ok(laksa?.querySelector(`[data-testid="medal-${medal}"]`), `a ${medal} medal`);
  }
  assert.equal(view.findByTestId("food-ranking-post"), null, "only the owner posts from here");
  assert.equal(view.findByTestId("food-ranking-to-rank"), null);

  await view.press(view.findByTestId("food-like-laksa"));
  assert.deepEqual(likes, [[OTHER, "Laksa", true]]);
  assert.ok(view.findByLabel("Unlike laksa ranking, 3 likes"));

  assert.ok(view.findByTestId("food-ranking-follow"));
  await view.press(view.findByTestId("food-ranking-share"));
  assert.match(
    shared[0],
    /^Mei's Food Portfolio on Hungry: https:\/\/.*\/user\/.*\/portfolio\?src=/,
  );

  await view.press(view.findByLabel("Laksa, 4 ranked. Gold: Stall a"));
  await view.press(view.findByLabel("Emma's Food Portfolio"));
  assert.deepEqual(navigated(view), [
    ["push", "FoodRanking", { userId: OTHER, userName: "Mei", foodType: "Laksa" }],
    ["push", "FoodRanking", { userId: "u-emma", userName: "Emma" }],
  ]);
});

test("a food like that fails goes back, and quick taps end on the last one", async () => {
  serve({ Laksa: ranked([bite("a", "Laksa", OTHER)]) });
  const view = await open({ userId: OTHER, userName: "Mei" });
  stub(getHungryService().foodRanking, "setLike", async () => {
    throw new Error("offline");
  });
  await view.press(view.findByTestId("food-like-laksa"));
  await view.settle();
  assert.ok(view.findByLabel("Like laksa ranking, 2 likes"));
  assert.match(useUIStore.getState().toast?.message ?? "", /Couldn't save your like/);

  const sent: boolean[] = [];
  let answer: (() => void) | undefined;
  stub(getHungryService().foodRanking, "setLike", (_owner, _food, liked) => {
    sent.push(liked);
    return new Promise((resolve) => {
      answer = () => resolve({ likeCount: liked ? 3 : 2, liked });
    });
  });
  await view.press(view.findByTestId("food-like-laksa"));
  await view.press(view.findByTestId("food-like-laksa"));
  assert.deepEqual(sent, [true], "one request at a time");
  answer?.();
  await view.settle();
  assert.deepEqual(sent, [true, false]);
  answer?.();
  await view.settle();
  assert.ok(view.findByLabel("Like laksa ranking, 2 likes"));
});

test("your own page: what is left to rank, no like button for yourself, and the picture to share", async () => {
  const me = useProfileStore.getState().profile.id;
  const laksa = bite("a", "Laksa", me);
  serve({ Laksa: ranked([laksa]) }, {}, [laksa, bite("s", "Satay", me), bite("t", "Satay", me)]);
  const view = await open({ userId: me });
  assert.ok(view.findByLabel("My Food Portfolio"));
  assert.match(view.text(), /1 food ranked/);
  assert.match(view.text(), /Ready to rank/);
  assert.match(view.text(), /Satay2 dishes posted/);
  assert.equal(view.findByLabel("Like laksa ranking, 2 likes"), null);
  assert.ok(view.findByLabel("2 likes on laksa ranking"));
  await view.press(view.findByTestId("ranking-rank-satay"));
  await view.press(view.findByLabel("Post a dish"));
  assert.deepEqual(navigated(view), [
    ["navigate", "RankFood", { foodType: "Satay" }],
    ["navigate", "Post"],
  ]);
  await view.press(view.findByTestId("food-ranking-share"));
  assert.ok(view.findByTestId("food-portfolio-share-sheet") ?? view.findByText("Share"));
});

test("nothing ranked: yours starts with a post, theirs says so, a private account says that", async () => {
  const me = useProfileStore.getState().profile.id;
  serve({});
  let view = await open({ userId: me });
  assert.match(view.text(), /Start your Food Portfolio/);
  await view.press(view.findByText("Post a dish"));
  assert.deepEqual(navigated(view), [["navigate", "Post"]]);
  await view.unmount();

  view = await open({ userId: OTHER, userName: "Mei" });
  assert.match(view.text(), /Mei hasn't ranked any food yet/);
  assert.equal(view.findByTestId("food-ranking-share"), null, "nothing to share");
  await view.unmount();

  stub(getHungryService().profile, "getPublicProfile", async () => undefined);
  view = await open({ userId: OTHER });
  assert.match(view.text(), /This Food Portfolio isn't available/);
  await view.unmount();
  view = await open({ userId: OTHER, foodType: "Laksa" });
  assert.match(view.text(), /This ranking isn't available/);
});

test("a failed read offers another try on both pages", async () => {
  serve({ Laksa: ranked([bite("a", "Laksa", OTHER)]) });
  const { foodRanking } = getHungryService();
  const { listFoods, getRanking } = foodRanking;
  let offline = true;
  stub(foodRanking, "listFoods", async (userId) => {
    if (offline) throw new Error("offline");
    return listFoods(userId);
  });
  stub(foodRanking, "getRanking", async (userId, foodType) => {
    if (offline) throw new Error("offline");
    return getRanking(userId, foodType);
  });
  let view = await open({ userId: OTHER, userName: "Mei" });
  assert.match(view.text(), /Couldn't load this Food Portfolio/);
  offline = false;
  await view.press(view.findByText("Try again"));
  await view.settle();
  assert.ok(view.findByTestId("food-card-Laksa"));
  await view.unmount();

  offline = true;
  view = await open({ userId: OTHER, userName: "Mei", foodType: "Laksa" });
  assert.match(view.text(), /Couldn't load this ranking/);
  offline = false;
  await view.press(view.findByText("Try again"));
  await view.settle();
  assert.ok(view.findByTestId("ranked-dish-a"));
});

test("one food of someone else: switch the view, like a dish, open it, share the page", async () => {
  const posts = ["a", "b", "c", "d"].map((id) => bite(id, "Laksa", OTHER, 4));
  serve(
    {
      Laksa: ranked(posts, [
        { area: "Katong", tip: "Ask for cockles", latitude: 1.305, longitude: 103.905 },
        { area: "Rochor", advice: "if_nearby", latitude: 1.303, longitude: 103.855 },
        { styleValues: [{ styleId: "style-1", scores: [5, 4] }] },
      ]),
    },
    { styles: [SPICE] },
  );
  useLocationStore.setState({ manualCoordinate: { latitude: 1.303, longitude: 103.855 } });
  const shared = catchShares();
  const view = await open({ userId: OTHER, userName: "Mei", foodType: "Laksa" });
  assert.ok(view.findByLabel("Mei's Laksa"));
  assert.match(view.text(), /Ask for cockles/);
  assert.match(view.findByTestId("ranked-dish-d")?.textContent ?? "", /^4/, "no medal, a number");
  assert.equal(view.findByTestId("food-page-edit"), null);
  assert.equal(view.findByTestId("food-view-new"), null);

  await view.press(view.findByTestId("ranking-like-b"));
  assert.equal(useSocialStore.getState().interactions.b.liked, true);
  assert.equal(useSocialStore.getState().interactions.b.likeCount, 5);

  await view.press(view.findByTestId("food-view-recommended"));
  assert.match(view.text(), /Must try.*Good if you're nearby.*Also ranked/);
  await view.press(view.findByTestId("food-view-location"));
  assert.ok(view.findByTestId("ranking-group-rochor"));
  await view.press(view.findByTestId("food-view-style-1"));
  assert.match(view.text(), /Scored on Heat and Value/);
  assert.ok(view.findByLabel("Heat, 5 out of 5"));
  assert.match(view.text(), /Not scored yet/);

  await view.press(view.findByTestId("food-page-share"));
  assert.match(shared[0], /^Mei's Laksa ranking on Hungry: .*\/portfolio\?food=Laksa&src=/);
  await view.press(view.findByLabel("Gold. Stall c. Chinatown Complex"));
  assert.deepEqual(navigated(view), [["navigate", "ActivityPostDetail", { postId: "c" }]]);
});

test("one food of yours: opens on your default view, edits it, and can show another first", async () => {
  const me = useProfileStore.getState().profile.id;
  const { page } = serve(
    { Laksa: ranked([bite("a", "Laksa", me)]) },
    { styles: [SPICE], defaultView: "style-1" },
  );
  const saved: string[] = [];
  stub(getHungryService().foodRanking, "setDefaultView", async (next) => {
    saved.push(next);
    page.defaultView = next;
  });
  const view = await open({ userId: me, foodType: "Laksa" });
  assert.match(view.text(), /Scored on Heat and Value/);
  await view.press(view.findByTestId("food-page-edit"));
  await view.press(view.findByTestId("food-page-edit-style"));
  await view.press(view.findByTestId("food-view-new"));
  await view.press(view.findByTestId("food-view-ranking"));
  await view.press(view.findByTestId("food-page-edit"));
  assert.deepEqual(navigated(view), [
    ["navigate", "RankFood", { foodType: "Laksa", view: "style-1" }],
    ["navigate", "RankingStyle", { styleId: "style-1" }],
    ["navigate", "RankingStyle", {}],
    ["navigate", "RankFood", { foodType: "Laksa", view: "ranking" }],
  ]);
  await view.press(view.findByTestId("food-page-show-first"));
  await view.settle();
  assert.deepEqual(saved, ["ranking"]);
  assert.match(view.text(), /Visitors see this first/);
  assert.equal(view.findByTestId("food-page-show-first"), null);

  stub(getHungryService().foodRanking, "setDefaultView", async () => {
    throw new Error("offline");
  });
  await view.press(view.findByTestId("food-view-location"));
  await view.press(view.findByTestId("food-page-show-first"));
  await view.settle();
  assert.match(useUIStore.getState().toast?.message ?? "", /Couldn't save that/);
});

test("a food you have not ranked yet opens the page to rank it", async () => {
  const me = useProfileStore.getState().profile.id;
  serve({});
  const view = await open({ userId: me, foodType: "Rojak" });
  assert.match(view.text(), /No rojak ranked yet/);
  await view.press(view.findByText("Rank my rojak"));
  assert.deepEqual(navigated(view), [["navigate", "RankFood", { foodType: "Rojak" }]]);
});

test("views that could not be read say so and are read again", async () => {
  serve({ Laksa: ranked([bite("a", "Laksa", OTHER)]) }, { styles: [SPICE] });
  const { foodRanking } = getHungryService();
  const { listFoods } = foodRanking;
  stub(foodRanking, "listFoods", async () => {
    throw new Error("offline");
  });
  const view = await open({ userId: OTHER, userName: "Mei", foodType: "Laksa" });
  assert.ok(view.findByTestId("ranked-dish-a"), "the ranking itself is there");
  assert.match(view.text(), /Couldn't load the other views/);
  foodRanking.listFoods = listFoods;
  await view.press(view.findByText("Try again"));
  await view.settle();
  assert.equal(view.findByTestId("food-page-views-failed"), null);
  assert.ok(view.findByTestId("food-view-style-1"));
});

test("newest dishes all Only me: older ones can still be reached", async () => {
  const me = useProfileStore.getState().profile.id;
  serve({});
  stub(getHungryService().foodPortfolio, "getDiary", async (_userId, page) =>
    page?.before
      ? [
          {
            post: bite("old", "Satay", me),
            visibility: "public" as const,
            dishFoodType: "Satay",
            pickKinds: [],
          },
        ]
      : Array.from({ length: 30 }, (_, index) => ({
          post: bite(`p${index}`, "Laksa", me),
          visibility: "private" as const,
          dishFoodType: "Laksa",
          pickKinds: [],
        })),
  );
  const view = await open({ userId: me });
  await view.press(view.findByTestId("food-ranking-older"));
  await view.settle();
  assert.ok(view.findByTestId("ranking-rank-satay"));
});
