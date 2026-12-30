// The Leaderboard screen and its Profile entry row, rendered and pressed against stubbed reads.
// Run with `node scripts/test-render.mjs src/app/screens/profile/LeaderboardScreen.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { LeaderboardScreen } from "@/app/screens/profile/LeaderboardScreen";
import { ProfileHomeScreen } from "@/app/screens/profile/ProfileHomeScreen";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { getHungryService } from "@/lib/services/serviceProvider";
import type {
  LeaderboardQuery,
  LeaderboardRow,
  LeaderboardSummary,
  PortfolioPointsEntry,
} from "@/lib/services/types";
import { useSocialStore } from "@/store/useSocialStore";
import { cleanup, renderScreen, type FakeNavigation } from "@/test/render";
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

function lastNavigate(navigation: FakeNavigation) {
  return navigation.calls.filter((call) => call.method === "navigate").at(-1)?.args;
}

const SUMMARY: LeaderboardSummary = {
  totalPoints: 85,
  weekPoints: 23,
  activeWeekRank: 51,
  activeAllRank: 3,
  trendingRank: null,
  creditedPostsToday: 2,
  dailyCap: 6,
};

function row(
  rank: number,
  userId: string,
  overrides: Partial<LeaderboardRow> = {},
): LeaderboardRow {
  return {
    rank,
    userId,
    displayName: `Diner ${userId}`,
    score: 100 - rank,
    isMe: false,
    ...overrides,
  };
}

function stubBoard({
  rows = [row(1, "a"), row(2, "b")],
  summary = SUMMARY,
  points = [
    { id: "e1", kind: "post", points: 10, createdAt: "2026-11-07T05:00:00Z", voided: false },
    {
      id: "e2",
      kind: "achievement",
      points: 15,
      achievementId: "posted",
      tier: 1,
      createdAt: "2026-11-07T05:01:00Z",
      voided: false,
    },
  ] as PortfolioPointsEntry[],
  fail = false,
}: {
  rows?: LeaderboardRow[];
  summary?: LeaderboardSummary | null;
  points?: PortfolioPointsEntry[];
  fail?: boolean;
} = {}) {
  const service = getHungryService();
  const queries: LeaderboardQuery[] = [];
  let failNext = fail;
  stub(service.leaderboard, "getLeaderboard", async (query: LeaderboardQuery) => {
    queries.push(query);
    if (failNext) {
      failNext = false;
      throw new Error("offline");
    }
    return rows;
  });
  stub(service.leaderboard, "getMySummary", async () => summary);
  stub(service.leaderboard, "listMyPoints", async () => points);
  return queries;
}

beforeEach(async () => {
  await enterScenario("user");
  // Someone who follows a person: the board opens on Friends.
  useSocialStore.setState({ followedUserIds: { z: true } });
  flags.foodPortfolioEnabled = true;
});

afterEach(async () => {
  await cleanup();
  while (restores.length) restores.pop()!();
  Object.assign(flags, savedFlags);
});

test("shows your points, the podium, your pinned row and how points work; a row opens the person", async () => {
  const queries = stubBoard();
  const view = await renderScreen(LeaderboardScreen as never, { name: "Leaderboard" });
  assert.ok(view.findByText("85"), "total Portfolio points");
  assert.ok(view.findByText("2 of 6 credited posts today"));
  assert.deepEqual(queries[0], { board: "active", period: "week", scope: "following", limit: 50 });
  assert.ok(view.findByTestId("leaderboard-row-a"));
  assert.equal(
    view.findByTestId("leaderboard-own-row"),
    null,
    "#51 is your place among everyone, not among friends",
  );
  assert.ok(view.findByTestId("leaderboard-be-first"), "fewer than 10 people on the board");
  assert.ok(view.findByTestId("leaderboard-podium"), "the top three stand on the podium");
  assert.ok(view.findByTestId("leaderboard-summary-art"));
  assert.ok(view.findByText("Weeks reset on Monday"));

  // The rules and your recent points live in a sheet.
  assert.equal(view.findByText("Posted, tier 1"), null);
  await view.press(view.findByText("How points work"));
  assert.ok(view.findByTestId("leaderboard-points-sheet"));
  assert.ok(view.findByText("Dish post with a photo, at a stall"));
  await view.press(view.findByText("Your points"));
  assert.ok(view.findByText("Posted, tier 1"));
  await view.press(view.findByLabel("Close"));
  assert.equal(view.findByTestId("leaderboard-points-sheet"), null);

  await view.press(view.findByTestId("leaderboard-row-a"));
  assert.deepEqual(lastNavigate(view.navigation), [
    "UserProfile",
    { authorId: "a", authorName: "Diner a", authorAvatarUrl: undefined },
  ]);
});

test("your place among everyone is pinned on the everyone board only", async () => {
  stubBoard();
  const view = await renderScreen(LeaderboardScreen as never, { name: "Leaderboard" });
  await view.press(view.findByText("Friends"));
  assert.ok(view.findByTestId("leaderboard-own-row"), "you are #51, outside the rows shown");
  await view.press(view.findByText("Friends"));
  assert.equal(view.findByTestId("leaderboard-own-row"), null);
});

test("another board shows its skeleton until it is read, never the last board's people", async () => {
  stubBoard();
  const view = await renderScreen(LeaderboardScreen as never, { name: "Leaderboard" });
  assert.ok(view.findByTestId("leaderboard-row-a"));
  let answer: (rows: LeaderboardRow[]) => void = () => undefined;
  stub(
    getHungryService().leaderboard,
    "getLeaderboard",
    () => new Promise<LeaderboardRow[]>((resolve) => (answer = resolve)),
  );
  await view.press(view.findByText("Trending"));
  assert.equal(view.findByTestId("leaderboard-row-a"), null);
  assert.ok(view.findByTestId("leaderboard-loading"));
  answer([row(1, "t")]);
  await view.settle();
  assert.ok(view.findByTestId("leaderboard-row-t"));
});

test("a person who follows nobody opens on everyone, and Friends is one tap away", async () => {
  useSocialStore.setState({ followedUserIds: { z: false } });
  const queries = stubBoard();
  const view = await renderScreen(LeaderboardScreen as never, { name: "Leaderboard" });
  assert.equal(queries[0].scope, "everyone");
  await view.press(view.findByText("Friends"));
  assert.equal(queries.at(-1)?.scope, "following");
});

test("switching board, period and scope reads the matching board", async () => {
  const queries = stubBoard();
  const view = await renderScreen(LeaderboardScreen as never, { name: "Leaderboard" });
  await view.press(view.findByText("All time"));
  assert.deepEqual(queries.at(-1), {
    board: "active",
    period: "all",
    scope: "following",
    limit: 50,
  });
  await view.press(view.findByText("Friends"));
  assert.equal(queries.at(-1)?.scope, "everyone");
  await view.press(view.findByText("Trending"));
  assert.equal(queries.at(-1)?.board, "trending");
  assert.equal(view.findByText("All time"), null, "Trending is always the last 7 days");
  await view.press(view.findByText("How points work"));
  assert.ok(view.findByText(/each person counts once a day/));
});

test("an empty board shows its illustration and Add a dish", async () => {
  stubBoard({ rows: [] });
  const view = await renderScreen(LeaderboardScreen as never, { name: "Leaderboard" });
  assert.ok(view.findByText("Nobody on the board yet"));
  assert.ok(view.findByTestId("leaderboard-empty-art"));
  await view.press(view.findByText("Add a dish"));
  assert.deepEqual(lastNavigate(view.navigation), ["Post"]);
});

test("rows below the podium offer Follow for people you do not follow", async () => {
  stubBoard({ rows: [row(1, "a"), row(2, "b"), row(3, "c"), row(4, "d")] });
  const view = await renderScreen(LeaderboardScreen as never, { name: "Leaderboard" });
  await view.press(view.findByText("Friends"));
  assert.ok(view.findByLabel("Follow Diner d"));
  assert.equal(view.findByLabel("Follow Diner a"), null, "the podium has no pills");
});

test("a failed read shows Retry and reads again", async () => {
  const queries = stubBoard({ fail: true });
  const view = await renderScreen(LeaderboardScreen as never, { name: "Leaderboard" });
  assert.ok(view.findByText("Couldn't load the leaderboard"));
  await view.press(view.findByText("Retry"));
  assert.ok(view.findByTestId("leaderboard-row-a"));
  assert.ok(queries.length >= 2);
});

test("your own row is not tappable and not pinned twice", async () => {
  stubBoard({ rows: [row(1, "me", { isMe: true })], summary: { ...SUMMARY, activeWeekRank: 1 } });
  const view = await renderScreen(LeaderboardScreen as never, { name: "Leaderboard" });
  assert.ok(view.findByText("You"));
  assert.equal(view.findByTestId("leaderboard-own-row"), null);
});

test("own Profile opens the Leaderboard from the Portfolio's Rank, only with the Food Portfolio on", async () => {
  stubBoard();
  const service = getHungryService();
  stub(service.social, "getFollowCounts", async () => ({ followersCount: 0, followingCount: 0 }));
  stub(service.social, "listUserPosts", async () => []);
  stub(service.foodRanking, "listFoods", async () => ({
    foods: [],
    styles: [],
    defaultView: "ranking",
  }));
  stub(service.foodPortfolio, "getDiary", async () => []);
  stub(service.foodPortfolio, "listStalls", async () => []);
  let view = await renderScreen(ProfileHomeScreen as never, { name: "ProfileHome" });
  assert.equal(view.findByTestId("profile-leaderboard-row"), null, "no separate row any more");
  await view.press(view.findByLabel(/^Rank/));
  assert.ok(
    view.navigation.calls.some(
      (call) => call.method === "navigate" && call.args[0] === "Leaderboard",
    ),
  );
  await view.unmount();

  flags.foodPortfolioEnabled = false;
  view = await renderScreen(ProfileHomeScreen as never, { name: "ProfileHome" });
  assert.equal(view.findByLabel(/^Rank/), null);
});

test("the summary says how far you moved since Monday and where you finished last week", async () => {
  stubBoard();
  stub(getHungryService().leaderboard, "getMyMovement", async () => ({
    lastWeekRank: 5,
    weekStartAllRank: 9,
    allRank: 6,
  }));
  const view = await renderScreen(LeaderboardScreen as never, { name: "Leaderboard" });
  assert.ok(view.findByText("Up 3 places since Monday · Last week #5"));
});

test("no movement and no last week: no movement line", async () => {
  stubBoard();
  stub(getHungryService().leaderboard, "getMyMovement", async () => ({
    lastWeekRank: null,
    weekStartAllRank: 4,
    allRank: 4,
  }));
  const view = await renderScreen(LeaderboardScreen as never, { name: "Leaderboard" });
  assert.equal(view.findByTestId("leaderboard-movement"), null);
});
