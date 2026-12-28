// The Food Portfolio section on a profile (the foods this person ranked, the diary and its entry
// sheet; its data comes from useFoodPortfolio and useFoodRankings), the Following feed screen, and
// the profile entry points, rendered and pressed against stubbed service reads.
// Run with `node scripts/test-render.mjs src/components/foodPortfolio/FoodPortfolioSection.render.test.tsx`.

import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { FollowingFeedScreen } from "@/app/screens/profile/FollowingFeedScreen";
import { ProfileHomeScreen } from "@/app/screens/profile/ProfileHomeScreen";
import { FoodPortfolioSection } from "@/components/foodPortfolio/FoodPortfolioSection";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { getHungryService } from "@/lib/services/serviceProvider";
import type {
  Bite,
  FoodPortfolioStall,
  PortfolioDiaryEntry,
  RankedFood,
} from "@/lib/services/types";
import { notifyChoiceSheetClosed, useChoiceSheetStore } from "@/store/useChoiceSheetStore";
import { useUIStore } from "@/store/useUIStore";
import {
  cleanup,
  createFakeNavigation,
  render,
  renderScreen,
  type FakeNavigation,
} from "@/test/render";
import { resetWeeklyRanks } from "@/features/leaderboard/boardRanks";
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

/** The arguments of the last navigate() call. */
function lastNavigate(navigation: FakeNavigation) {
  return navigation.calls.filter((call) => call.method === "navigate").at(-1)?.args;
}

const OWNER = "22222222-2222-4222-8222-222222222222";

function bite(id: string, overrides: Partial<Bite> = {}): Bite {
  return {
    id,
    authorId: OWNER,
    authorName: "Mei",
    dishId: `dish-${id}`,
    dishName: `Dish ${id}`,
    venueId: "venue-1",
    venueName: "Hill Street",
    unitNumber: "",
    buildingId: "b1",
    buildingName: "Chinatown Complex",
    photoUrl: `https://example.com/${id}.jpg`,
    caption: `Caption ${id}`,
    tags: [],
    cravingCount: 0,
    savedCount: 0,
    rating: 0,
    price: 0,
    expiresAt: "2026-11-06T10:00:00Z",
    createdAt: "2026-11-06T10:00:00Z",
    ...overrides,
  } as Bite;
}

const STALLS: FoodPortfolioStall[] = [
  { venueId: "venue-1", venueName: "Hill Street", buildingName: "Chinatown Complex", dishCount: 2 },
  { venueId: "venue-2", venueName: "Tian Tian", dishCount: 1 },
];

function entry(post: Bite, overrides: Partial<PortfolioDiaryEntry> = {}): PortfolioDiaryEntry {
  return { post, visibility: "public", dishFoodType: "Laksa", pickKinds: [], ...overrides };
}

const DIARY = [
  entry(bite("a"), { dishFoodType: "Chicken Rice" }),
  entry(bite("b"), { pickKinds: ["dish_type"] }),
  entry(bite("c")),
  entry(bite("d"), { visibility: "private" }),
];
const food = (foodType: string, posts: Bite[]): RankedFood => ({
  foodType,
  top: posts.map((post, index) => ({ place: index + 1, post })),
  dishCount: posts.length,
  likeCount: 0,
  viewerHasLiked: false,
});
const FOODS = [food("Laksa", [bite("b"), bite("c")])];

function stubPortfolio({
  diary = DIARY,
  foods = FOODS,
  stalls = STALLS,
}: {
  diary?: PortfolioDiaryEntry[];
  foods?: RankedFood[];
  stalls?: FoodPortfolioStall[];
} = {}) {
  const service = getHungryService();
  const calls = { visibility: [] as unknown[][], diaryReads: 0, foodReads: 0 };
  stub(service.foodPortfolio, "getDiary", async () => {
    calls.diaryReads += 1;
    return diary;
  });
  stub(service.foodRanking, "listFoods", async () => {
    calls.foodReads += 1;
    return { foods, styles: [], defaultView: "ranking" };
  });
  stub(service.foodPortfolio, "listStalls", async () => stalls);
  stub(service.foodPortfolio, "setEntryVisibility", async (postId, visibility) => {
    calls.visibility.push([postId, visibility]);
    return visibility;
  });
  // Mei is 7th on this week's board; your own summary has no rank yet.
  stub(service.leaderboard, "getLeaderboard", async () => [
    { rank: 7, userId: OWNER, displayName: "Mei", score: 40, isMe: false },
  ]);
  stub(service.leaderboard, "getMySummary", async () => null);
  return calls;
}

/** Answers the open choice sheet and waits for the next step. */
async function answerChoice(view: { settle: () => Promise<void> }, id: string | null) {
  useChoiceSheetStore.getState().settle(id);
  notifyChoiceSheetClosed();
  await new Promise((resolve) => setTimeout(resolve, 120));
  await view.settle();
}

function sheet() {
  const request = useChoiceSheetStore.getState().request;
  return {
    title: request?.title,
    message: request?.message,
    labels: request?.options.map((option) => option.label) ?? [],
  };
}

beforeEach(async () => {
  await enterScenario("user");
  resetWeeklyRanks();
  flags.foodPortfolioEnabled = true;
  flags.activityEnabled = true;
  flags.followConnectionsEnabled = true;
  flags.socialFeedEnabled = false;
});

afterEach(async () => {
  await cleanup();
  useChoiceSheetStore.getState().settle(null);
  while (restores.length) restores.pop()!();
  Object.assign(flags, savedFlags);
});

test("another person's portfolio: ranked foods, diary, stalls tab, taps open the post and stall", async () => {
  stubPortfolio({ diary: DIARY.filter((item) => item.visibility !== "private") });
  const navigation = createFakeNavigation();
  const view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: false,
      navigation,
    }),
  );
  assert.ok(view.findByText("Food Portfolio"));
  // The counts sit in the tabs, and the rank by the title opens the Leaderboard.
  assert.ok(view.findByLabel("Show diary, 3"));
  assert.ok(view.findByLabel("Show stalls, 2"));
  await view.press(view.findByTestId("food-portfolio-rank"));
  assert.deepEqual(lastNavigate(navigation), ["Leaderboard"]);
  await view.press(view.findByLabel("Laksa, 2 ranked. Gold: Dish b"));
  assert.deepEqual(lastNavigate(navigation), [
    "FoodRanking",
    { userId: OWNER, userName: "Mei", foodType: "Laksa" },
  ]);
  await view.press(view.findByText("Open Food Portfolio"));
  assert.deepEqual(lastNavigate(navigation), ["FoodRanking", { userId: OWNER, userName: "Mei" }]);
  assert.ok(
    view.findByTestId("food-portfolio-tile-b")?.querySelector('[data-testid="medal-gold"]'),
    "a ranked dish keeps its medal in the diary",
  );
  assert.equal(view.findByText("Add a dish"), null, "no posting on someone else's portfolio");
  assert.equal(view.findByTestId("food-portfolio-edit"), null, "no editing someone else's dishes");

  await view.press(view.findByTestId("food-portfolio-tile-c"));
  assert.deepEqual(lastNavigate(navigation), ["ActivityPostDetail", { postId: "c" }]);

  await view.press(view.findByLabel("Show stalls, 2"));
  assert.ok(view.findByTestId("food-portfolio-stalls"));
  assert.ok(view.findByText("Hill Street"));
  assert.ok(view.findByText("1 dish"));
  await view.press(view.findByLabel("Tian Tian, 1 dish posted"));
  assert.deepEqual(lastNavigate(navigation), ["StallDetail", { venueId: "venue-2" }]);
});

test("your own portfolio: Only me shows a lock, Add a dish opens the composer, the share card leaves Only me out", async () => {
  stubPortfolio();
  const navigation = createFakeNavigation();
  const view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: true,
      navigation,
    }),
  );
  assert.ok(view.findByText("Open my Food Portfolio"));
  assert.ok(view.findByLabel("Show diary, 4"), "your own diary counts Only me entries");
  assert.ok(view.findByLabel("Open Dish d at Hill Street, Only me"));
  await view.press(view.findByTestId("food-portfolio-post"));
  assert.deepEqual(lastNavigate(navigation), ["Post"]);
  assert.equal(view.findByTestId("food-portfolio-rank"), null, "not on the board yet: no rank");
});

test("Edit: a dish opens the ranking of its food", async () => {
  stubPortfolio();
  const navigation = createFakeNavigation();
  const view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: true,
      navigation,
    }),
  );
  await view.press(view.findByLabel("Edit your dishes"));
  assert.ok(view.findByTestId("food-portfolio-edit-bar"));
  await view.press(view.findByLabel("Choose for Dish c"));
  assert.deepEqual(sheet(), {
    title: "Dish c at Hill Street",
    message: undefined,
    labels: ["Rank my laksa", "Make it Only me"],
  });
  await answerChoice(view, "rank");
  assert.deepEqual(lastNavigate(navigation), ["RankFood", { foodType: "Laksa" }]);
  await view.press(view.findByLabel("Done choosing"));
  assert.equal(view.findByTestId("food-portfolio-edit-bar"), null);
});

test("Edit: Only me and back to public; an Only me entry cannot be ranked", async () => {
  const calls = stubPortfolio();
  const view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: true,
      navigation: createFakeNavigation(),
    }),
  );
  await view.press(view.findByLabel("Edit your dishes"));
  await view.press(view.findByLabel("Choose for Dish d"));
  assert.deepEqual(sheet().labels, ["Make it public"]);
  const readsBefore = calls.foodReads;
  await answerChoice(view, "public");
  assert.ok(calls.foodReads > readsBefore, "the rankings are read again");
  await view.press(view.findByLabel("Choose for Dish c"));
  await answerChoice(view, "private");
  assert.deepEqual(calls.visibility, [
    ["d", "public"],
    ["c", "private"],
  ]);
  await view.press(view.findByLabel("Done choosing"));
  assert.ok(view.findByLabel("Open Dish c at Hill Street, Only me"));
  assert.ok(view.findByLabel("Open Dish d at Hill Street"));
});

test("an older diary answer never undoes Only me", async () => {
  stubPortfolio();
  const view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: true,
      navigation: createFakeNavigation(),
    }),
  );
  let reads = 0;
  let answerOld: (rows: PortfolioDiaryEntry[]) => void = () => undefined;
  const now = DIARY.map((row) =>
    row.post.id === "a" ? { ...row, visibility: "private" as const } : row,
  );
  stub(getHungryService().foodPortfolio, "getDiary", async () => {
    reads += 1;
    return reads === 1 ? new Promise((resolve) => (answerOld = resolve)) : now;
  });
  await view.rerender(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: true,
      navigation: createFakeNavigation(),
      reloadKey: 1,
    }),
  );
  await view.press(view.findByLabel("Edit your dishes"));
  await view.press(view.findByLabel("Choose for Dish a"));
  await answerChoice(view, "private");
  answerOld(DIARY);
  await view.settle();
  await view.settle();
  assert.equal(reads, 2, "the older answer is asked for again");
  await view.press(view.findByLabel("Done choosing"));
  assert.ok(view.findByLabel("Open Dish a at Hill Street, Only me"));
});

test("Only me on an entry with a review says the review stays public, before and after", async () => {
  const calls = stubPortfolio();
  stub(getHungryService().foodPortfolio, "getReviewForEntry", async () => "review-c");
  const view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: true,
      navigation: createFakeNavigation(),
    }),
  );
  await view.press(view.findByLabel("Edit your dishes"));
  await view.press(view.findByLabel("Choose for Dish c"));
  await answerChoice(view, "private");
  assert.match(sheet().message ?? "", /Your review stays public on the dish page/);
  await answerChoice(view, null);
  assert.deepEqual(calls.visibility, [], "backing out changes nothing");

  await view.press(view.findByLabel("Choose for Dish c"));
  await answerChoice(view, "private");
  await answerChoice(view, "private");
  assert.deepEqual(calls.visibility, [["c", "private"]]);
  assert.match(useUIStore.getState().toast?.message ?? "", /Your review is still public/);
});

test("Only me never promises a hidden review when the review could not be looked up", async () => {
  const calls = stubPortfolio();
  stub(getHungryService().foodPortfolio, "getReviewForEntry", async () => {
    throw new Error("offline");
  });
  const view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: true,
      navigation: createFakeNavigation(),
    }),
  );
  await view.press(view.findByLabel("Edit your dishes"));
  await view.press(view.findByLabel("Choose for Dish c"));
  await answerChoice(view, "private");
  assert.deepEqual(calls.visibility, [["c", "private"]]);
  assert.match(useUIStore.getState().toast?.message ?? "", /If you reviewed this dish/);
});

test("a refused change shows an error and leaves the entry as it was", async () => {
  stubPortfolio();
  stub(getHungryService().foodPortfolio, "setEntryVisibility", async () => {
    throw new Error("rate limited");
  });
  const view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: true,
      navigation: createFakeNavigation(),
    }),
  );
  await view.press(view.findByLabel("Edit your dishes"));
  await view.press(view.findByLabel("Choose for Dish c"));
  await answerChoice(view, "private");
  assert.equal(useUIStore.getState().toast?.message, "Couldn't save that. Try again.");
  await view.press(view.findByLabel("Done choosing"));
  assert.ok(view.findByLabel("Open Dish c at Hill Street, Silver"));
});

test("an empty own portfolio invites the first post; an empty other one says so", async () => {
  stubPortfolio({ diary: [], foods: [], stalls: [] });
  const navigation = createFakeNavigation();
  let view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: true,
      navigation,
    }),
  );
  assert.ok(view.findByText("Post your first dish"));
  assert.equal(view.findByTestId("food-portfolio-open-ranking"), null, "nothing to rank yet");
  await view.unmount();

  view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: false,
      navigation,
    }),
  );
  assert.ok(view.findByText("No dishes yet"));
  assert.ok(view.findByText("Mei hasn't posted a dish yet."));
});

test("a failed diary read shows Retry and reads again", async () => {
  const service = getHungryService();
  let reads = 0;
  stub(service.foodPortfolio, "getDiary", async () => {
    reads += 1;
    if (reads === 1) throw new Error("offline");
    return [entry(bite("a"))];
  });
  stub(service.foodPortfolio, "listStalls", async () => []);
  const view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: false,
      navigation: createFakeNavigation(),
    }),
  );
  assert.ok(view.findByText("Couldn't load dishes"));
  await view.press(view.findByText("Retry"));
  assert.ok(view.findByTestId("food-portfolio-tile-a"));
});

test("with the Food Portfolio off the section renders nothing and reads nothing", async () => {
  flags.foodPortfolioEnabled = false;
  const calls = stubPortfolio();
  const view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: false,
      navigation: createFakeNavigation(),
    }),
  );
  assert.equal(view.findByTestId("food-portfolio-section"), null);
  assert.equal(calls.diaryReads + calls.foodReads, 0);
});

test("own Profile shows the Food Portfolio only with the flag; Followers opens People", async () => {
  stubPortfolio();
  stub(getHungryService().social, "getFollowCounts", async () => ({
    followersCount: 1,
    followingCount: 2,
  }));
  let view = await renderScreen(ProfileHomeScreen as never, { name: "ProfileHome" });
  assert.ok(view.findByTestId("food-portfolio-section"));
  assert.equal(view.findByTestId("profile-following-feed-row"), null, "the Feed lives in People");
  await view.press(view.findByLabel("Follower 1"));
  assert.ok(
    view.navigation.calls.some(
      (call) => call.method === "navigate" && call.args[0] === "Followers",
    ),
  );
  await view.unmount();

  flags.foodPortfolioEnabled = false;
  view = await renderScreen(ProfileHomeScreen as never, { name: "ProfileHome" });
  assert.equal(view.findByTestId("food-portfolio-section"), null);
});

test("Following feed: tiles open the post and the author, grouped by day, Load more pages from the last post", async () => {
  const pages: unknown[] = [];
  const firstPage = Array.from({ length: 20 }, (_, index) =>
    bite(`p${index}`, { authorId: "author-1", authorName: "Ahmad" }),
  );
  stub(getHungryService().foodPortfolio, "getFollowingFeed", async (page) => {
    pages.push(page);
    return pages.length === 1 ? firstPage : [bite("p20", { authorName: "Ahmad" })];
  });
  const view = await renderScreen(FollowingFeedScreen as never, { name: "FollowingFeed" });
  assert.ok(view.findByTestId("following-feed-post-p0"));
  await view.press(view.findByLabel("Open Dish p0 at Hill Street"));
  assert.deepEqual(lastNavigate(view.navigation), ["ActivityPostDetail", { postId: "p0" }]);
  await view.press(view.findByLabel("Open Ahmad's Food Portfolio"));
  assert.equal(lastNavigate(view.navigation)?.[0], "UserProfile");
  // The FollowingFeed route is your own People, on its Feed tab, with the posts under a day.
  assert.ok(view.findByTestId("people-screen"));
  assert.ok(view.findByText("Feed"));
  assert.ok(view.findByTestId("following-feed-day-2026-11-6"));

  await view.press(view.findByText("Load more"));
  assert.deepEqual(pages[1], {
    limit: 20,
    cursor: { createdAt: firstPage[19].createdAt, postId: "p19" },
  });
  assert.ok(view.findByTestId("following-feed-post-p20"));
});

test("Following feed with nobody followed offers Find people on the Following tab", async () => {
  stub(getHungryService().foodPortfolio, "getFollowingFeed", async () => []);
  const view = await renderScreen(FollowingFeedScreen as never, { name: "FollowingFeed" });
  assert.ok(view.findByText("Follow someone to see their dishes"));
  assert.ok(view.findByTestId("following-feed-empty-art"));
  await view.press(view.findByText("Find people"));
  assert.equal(view.findByTestId("following-feed"), null, "left the Feed tab");
  assert.ok(view.findByLabel("Search following"));
});

test("Following feed from a stall page shows only that stall's dishes, and the chip clears it", async () => {
  stub(getHungryService().foodPortfolio, "getFollowingFeed", async () => [
    bite("x1", { venueId: "venue-1", venueName: "Hill Street" }),
    bite("x2", { venueId: "venue-2", venueName: "Tian Tian" }),
  ]);
  const view = await renderScreen(FollowingFeedScreen as never, {
    name: "FollowingFeed",
    params: { venueId: "venue-2", venueName: "Tian Tian" },
  });
  assert.ok(view.findByTestId("following-feed-post-x2"));
  assert.equal(view.findByTestId("following-feed-post-x1"), null);
  await view.press(view.findByLabel("Showing dishes at Tian Tian. Show all dishes"));
  assert.ok(view.findByTestId("following-feed-post-x1"));
});

test("a dish without a photo shows its name on the diary tile, not over a ranked photo", async () => {
  const noPhoto = bite("n", { photoUrl: "" });
  stubPortfolio({ diary: [entry(noPhoto)], foods: [food("Laksa", [noPhoto])] });
  const view = await render(
    createElement(FoodPortfolioSection, {
      userId: OWNER,
      ownerName: "Mei",
      isSelf: true,
      navigation: createFakeNavigation(),
    }),
  );
  assert.ok(view.findByTestId("food-portfolio-tile-n")?.textContent?.includes("Dish n"));
  assert.equal(
    view.findByTestId("food-card-Laksa")?.textContent,
    "LaksaGold: Dish n",
    "the card names it once, under the photo",
  );
});

test("nothing ranked yet offers ranking; many foods show three and a way to the rest", async () => {
  stubPortfolio({ foods: [] });
  const navigation = createFakeNavigation();
  const props = { userId: OWNER, ownerName: "Mei", isSelf: true, navigation };
  let view = await render(createElement(FoodPortfolioSection, props));
  await view.press(view.findByText("Rank your dishes"));
  assert.deepEqual(lastNavigate(navigation), ["FoodRanking", { userId: OWNER, userName: "Mei" }]);
  await view.unmount();

  const names = ["Laksa", "Satay", "Rojak", "Popiah"];
  stubPortfolio({ foods: names.map((name) => food(name, [bite(name)])) });
  view = await render(createElement(FoodPortfolioSection, props));
  assert.ok(view.findByText("See all 4 foods"));
  assert.ok(view.findByTestId("food-card-Rojak"));
  assert.equal(view.findByTestId("food-card-Popiah"), null);
});
