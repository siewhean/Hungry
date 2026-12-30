// People, follow requests, another person's profile, and the pages around your own profile: what
// they show while a read is pending, failed, overtaken by a tap, or repeated on return. Run with
// `node scripts/test-render.mjs src/app/screens/profile/lateProfileReview.render.test.tsx`.

import assert from "node:assert/strict";
import { act, createElement } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { AddStallScreen } from "@/app/screens/profile/AddStallScreen";
import { EditProfileScreen } from "@/app/screens/profile/EditProfileScreen";
import { FollowRequestsScreen } from "@/app/screens/profile/FollowRequestsScreen";
import { PassportScreen } from "@/app/screens/profile/PassportScreen";
import { FollowersScreen, FollowingScreen } from "@/app/screens/profile/ProfileConnectionsScreen";
import { TastePaletteScreen } from "@/app/screens/profile/TastePaletteScreen";
import { UserProfileContent } from "@/app/screens/profile/UserProfileContent";
import { UserProfileScreen } from "@/app/screens/profile/UserProfileScreen";
import { VisitedStallsScreen } from "@/app/screens/profile/VisitedStallsScreen";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { getHungryService } from "@/lib/services/serviceProvider";
import { usePassportStore } from "@/store/usePassportStore";
import { useProfileStore } from "@/store/useProfileStore";
import { clearCachedReads, readCacheKey, rememberCachedRead } from "@/store/useReadCacheStore";
import { useSocialStore } from "@/store/useSocialStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import { cleanup, createFakeNavigation, render, renderScreen } from "@/test/render";
import type { FakeNavigation } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { Review } from "@/types/domain";

const flags = FEATURE_FLAGS as unknown as Record<string, boolean>;
const savedFlags = { ...flags };
const restores: (() => void)[] = [];
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

/** A promise a test answers when it wants to. */
function later<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

/** A navigation whose focus can be toggled, firing focus/blur listeners like a stack would. */
function focusableNavigation() {
  const listeners = new Map<string, Set<() => void>>();
  let focused = true;
  const navigation = createFakeNavigation();
  Object.assign(navigation, {
    isFocused: () => focused,
    addListener: (event: string, callback: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(callback);
      return () => listeners.get(event)?.delete(callback);
    },
  });
  const setFocused = async (value: boolean) => {
    await act(async () => {
      focused = value;
      for (const callback of listeners.get(value ? "focus" : "blur") ?? []) callback();
    });
  };
  return { navigation, setFocused };
}

function people(count: number, from = 0) {
  return Array.from({ length: count }, (_, index) => ({
    userId: `p${from + index}`,
    displayName: `Diner ${from + index}`,
  }));
}

/** Calls the list's onEndReached (jsdom never scrolls). False when the list has none. */
async function reachEnd(container: HTMLElement): Promise<boolean> {
  type Fiber = {
    memoizedProps?: Record<string, unknown> | null;
    child: Fiber | null;
    sibling: Fiber | null;
    stateNode?: { current: Fiber };
  };
  const rootKey = Object.keys(container).find((name) => name.startsWith("__reactContainer$"));
  const root = (container as unknown as Record<string, Fiber>)[rootKey ?? ""];
  const queue: (Fiber | null)[] = [root.stateNode!.current];
  while (queue.length > 0) {
    const fiber = queue.shift();
    if (!fiber) continue;
    if (fiber.memoizedProps && "onEndReachedThreshold" in fiber.memoizedProps) {
      const onEndReached = fiber.memoizedProps.onEndReached as (() => void) | undefined;
      if (!onEndReached) return false;
      await act(async () => onEndReached());
      return true;
    }
    queue.push(fiber.child, fiber.sibling);
  }
  throw new Error("no list on screen");
}

beforeEach(async () => {
  await enterScenario("user");
  clearCachedReads();
  flags.foodPortfolioEnabled = true;
  flags.followConnectionsEnabled = true;
  useSocialStore.setState({ followedUserIds: {}, requestedUserIds: {} });
  const { leaderboard, reviews, social } = getHungryService();
  stub(social, "getFollowCounts", async () => ({ followersCount: 1, followingCount: 1 }));
  stub(social, "getFollowRequestCount", async () => 0);
  stub(social, "getTasteMatches", async () => ({}));
  stub(social, "listPeopleSuggestions", async () => []);
  stub(leaderboard, "getLeaderboard", async () => []);
  stub(reviews, "getUserReviews", async () => []);
});

afterEach(async () => {
  await cleanup();
  while (restores.length) restores.pop()!();
  Object.assign(flags, savedFlags);
});

// --- People --------------------------------------------------------------------------------

test("People: coming back reads the requests, counts and followers again, with the list kept", async () => {
  const { social } = getHungryService();
  let waiting = 1;
  let followers = people(1);
  stub(social, "getFollowRequestCount", async () => waiting);
  stub(social, "getFollowCounts", async () => ({
    followersCount: followers.length,
    followingCount: 0,
  }));
  stub(social, "listFollowers", async () => followers);
  const { navigation, setFocused } = focusableNavigation();
  const view = await renderScreen(FollowersScreen as never, { name: "Followers", navigation });
  assert.ok(view.findByText("1 follow request"));

  await setFocused(false);
  waiting = 0;
  followers = people(2);
  const answer = later<void>();
  stub(social, "listFollowers", async () => {
    await answer.promise;
    return followers;
  });
  await setFocused(true);
  await view.settle();
  assert.ok(view.findByText("Diner 0"), "the list stays while it is read again");
  answer.resolve();
  await view.settle();
  assert.equal(view.findByTestId("people-requests-banner"), null);
  assert.ok(view.findByText("Followers 2"));
  assert.ok(view.findByText("Diner 1"));
});

test("People: a failed next page keeps the list, offers Retry and then finishes it", async () => {
  const offsets: number[] = [];
  let fail = true;
  stub(getHungryService().social, "listFollowers", async (_id, page) => {
    const offset = page?.offset ?? 0;
    offsets.push(offset);
    if (offset === 0) return people(100);
    if (fail) throw new Error("offline");
    return people(1, 100);
  });
  const view = await renderScreen(FollowersScreen as never, { name: "Followers" });
  assert.equal(await reachEnd(view.container), true);
  await view.settle();
  assert.ok(view.findByText("Couldn't load more people."));
  assert.equal(await reachEnd(view.container), false, "no automatic repeat of a failed page");
  fail = false;
  await view.press(view.findByText("Retry"));
  assert.deepEqual(offsets, [0, 100, 100]);
  assert.equal(view.findByText("Couldn't load more people."), null);
});

test("People: a remembered Following list is only shown, it does not follow anyone again", async () => {
  const me = useProfileStore.getState().profile.id;
  rememberCachedRead(readCacheKey(me, `connections:${me}:following`), {
    people: [{ userId: A, name: "Mei", avatarUrl: "" }],
    rowCount: 1,
  });
  useSocialStore.setState({ followedUserIds: { [A]: false } });
  stub(getHungryService().social, "listFollowing", () => new Promise<never>(() => undefined));
  const view = await renderScreen(FollowingScreen as never, { name: "Following" });
  assert.ok(view.findByLabel("Follow Mei"));
  assert.equal(useSocialStore.getState().followedUserIds[A], false);
});

test("People: a private list shows its message, and an offline one keeps the last visit", async () => {
  const me = useProfileStore.getState().profile.id;
  const key = readCacheKey(me, `connections:${B}:followers`);
  const remember = () =>
    rememberCachedRead(key, { people: [{ userId: A, name: "Mei", avatarUrl: "" }], rowCount: 1 });
  remember();
  const { social } = getHungryService();
  stub(social, "listFollowers", async () => {
    throw new Error("offline");
  });
  stub(social, "canViewFollowLists", async () => false);
  const open = () =>
    renderScreen(FollowersScreen as never, {
      name: "UserFollowers",
      params: { userId: B, userDisplayName: "Ahmad" },
    });
  const hidden = await open();
  assert.ok(hidden.findByText("This account is private"));
  assert.equal(hidden.findByText("Mei"), null);
  await cleanup();

  // With no answer at all the list from the last visit stays, as before.
  remember();
  stub(social, "canViewFollowLists", async () => {
    throw new Error("offline");
  });
  const offline = await open();
  assert.ok(offline.findByText("Mei"));
});

// --- Follow requests -----------------------------------------------------------------------

test("Follow requests: answering every request on the page still leaves the way to the next ones", async () => {
  let server = people(51);
  const offsets: number[] = [];
  const { social } = getHungryService();
  stub(social, "listFollowRequests", async (page) => {
    const offset = page?.offset ?? 0;
    offsets.push(offset);
    return server
      .slice(offset, offset + 50)
      .map((person) => ({ ...person, requestedAt: "2026-12-01T00:00:00Z" }));
  });
  const answered = later<void>();
  let isFirst = true;
  stub(social, "declineFollowRequest", async (userId) => {
    server = server.filter((person) => person.userId !== userId);
    if (isFirst) await answered.promise;
    isFirst = false;
  });
  const view = await renderScreen(FollowRequestsScreen as never, { name: "FollowRequests" });

  // The server has already dropped the row, the phone does not know yet: a page read now skips one.
  await view.press(view.findByLabel("Decline follow request from Diner 0"));
  await view.press(view.findByText("Load more"));
  assert.deepEqual(offsets, [0], "no page is read while an answer is on its way");
  answered.resolve();
  await view.settle();

  for (let index = 1; index < 50; index += 1) {
    await view.press(view.findByLabel(`Decline follow request from Diner ${index}`));
  }
  assert.equal(view.findByText("No follow requests"), null);
  await view.press(view.findByText("Load more"));
  assert.ok(view.findByText("Diner 50"));
});

// --- Another person's profile --------------------------------------------------------------

function review(id: string, authorId: string): Review {
  return {
    id,
    dishId: `dish-${id}`,
    authorId,
    authorName: "Someone",
    rating: 4,
    createdAt: "2026-12-01T00:00:00Z",
    text: `Notes ${id}`,
    tags: [],
    wouldRecommend: true,
    photos: [],
  };
}

test("a profile opened over another starts empty, and a late page of the first never joins it", async () => {
  const page2 = later<Review[]>();
  const service = getHungryService();
  stub(service.profile, "getPublicProfile", async (id) => ({
    id,
    displayName: id === A ? "Mei" : "Ahmad",
  }));
  stub(service.reviews, "getUserReviews", async (userId, page) => {
    if (userId === B) throw new Error("offline");
    if (page?.offset) return page2.promise;
    return Array.from({ length: 50 }, (_, index) => review(`a${index}`, A));
  });
  const navigation = createFakeNavigation() as FakeNavigation;
  const screen = (authorId: string) =>
    createElement(UserProfileScreen as never, {
      navigation,
      route: { key: "same-route", name: "UserProfile", params: { authorId } },
    });
  const view = await render(screen(A), { navigation });
  assert.ok(view.findByText("Notes a0"));
  await view.press(view.findByText("Load more"));

  await view.rerender(screen(B));
  assert.ok(view.findByText("Ahmad"));
  assert.equal(view.findByText("Notes a0"), null);
  assert.ok(view.findByText("Couldn't load reviews"));
  page2.resolve([review("a50", A)]);
  await view.settle();
  assert.equal(view.findByText("Notes a50"), null);
});

const openProfile = (authorName = "") =>
  render(
    createElement(UserProfileContent, {
      navigation: createFakeNavigation(),
      authorName,
      authorId: B,
    }),
  );

test("a follow made while the profile is still loading is not undone by the older answer", async () => {
  const service = getHungryService();
  stub(service.profile, "getPublicProfile", async (id) => ({ id, displayName: "Ahmad" }));
  const status = later<"none">();
  const counts = later<{ followersCount: number; followingCount: number }>();
  stub(service.social, "getFollowStatus", () => status.promise);
  stub(service.social, "getFollowCounts", () => counts.promise);
  stub(service.social, "followUser", (async () => "approved") as never);
  const view = await openProfile();
  await view.press(view.findByLabel("Follow Ahmad"));
  assert.ok(view.findByLabel("Following Ahmad"));
  status.resolve("none");
  await view.settle();
  assert.ok(view.findByLabel("Following Ahmad"));
  counts.resolve({ followersCount: 4, followingCount: 2 });
  await view.settle();
  assert.ok(view.findByLabel("Following Ahmad"));
  assert.ok(view.findByLabel("Followers 5"));
});

test("follow counts the server hides read as unavailable, never as 0, and a real 0 does not", async () => {
  const service = getHungryService();
  stub(service.profile, "getPublicProfile", async (id) => ({ id, displayName: "Ahmad" }));
  stub(service.social, "getFollowCounts", (async () => null) as never);
  const hidden = await openProfile();
  assert.ok(hidden.findByLabel("Followers, unavailable"));
  await cleanup();
  stub(service.social, "getFollowCounts", async () => ({ followersCount: 0, followingCount: 0 }));
  const zero = await openProfile();
  assert.equal(zero.findByLabel("Followers, unavailable"), null);
});

test("a profile opened with a name still says when it could not be read, and tries again", async () => {
  let fail = true;
  stub(getHungryService().profile, "getPublicProfile", async (id) => {
    if (fail) throw new Error("offline");
    return { id, displayName: "Ahmad", bio: "Laksa hunter" };
  });
  const view = await openProfile("Ahmad");
  assert.ok(view.findByText("Ahmad"), "the known name stays");
  assert.ok(view.findByTestId("user-profile-failed"));
  fail = false;
  await view.press(view.findByText("Try again"));
  assert.equal(view.findByTestId("user-profile-failed"), null);
  assert.ok(view.findByText("Laksa hunter"));
});

// --- Your own pages ------------------------------------------------------------------------

test("Edit profile: a failed email change keeps the address and still guards leaving", async () => {
  const service = getHungryService();
  let fail = true;
  const asked: string[] = [];
  stub(service.auth, "requestEmailChange", async (email) => {
    asked.push(email);
    if (fail) throw new Error("offline");
  });
  const view = await renderScreen(EditProfileScreen as never, { name: "EditProfile" });
  const goBack = () => view.navigation.calls.filter((call) => call.method === "goBack").length;
  assert.equal(view.navigation.isRemovePrevented(), false);
  const emailInput = () => view.findByLabel("Email") as HTMLInputElement;
  await view.type(emailInput(), "new@example.com");
  assert.equal(view.navigation.isRemovePrevented(), true, "the iOS swipe is stopped too");

  await view.press(view.findByLabel("Save changes"));
  assert.equal(emailInput().value, "new@example.com");
  assert.equal(goBack(), 0);
  assert.equal(view.navigation.isRemovePrevented(), true);

  fail = false;
  await view.press(view.findByLabel("Save changes"));
  assert.deepEqual(asked, ["new@example.com", "new@example.com"]);
  assert.equal(goBack(), 1);
  assert.equal(view.navigation.isRemovePrevented(), false);
});

test("Add a stall: a started form stops the swipe back, an empty one does not", async () => {
  const view = await renderScreen(AddStallScreen as never, { name: "AddStall" });
  assert.equal(view.navigation.isRemovePrevented(), false);
  await view.type(document.body.querySelector("input"), "Nam Sing");
  assert.equal(view.navigation.isRemovePrevented(), true);
});

test("Taste Palette: tuning back to neutral keeps the bars and Undo", async () => {
  const start = useProfileStore.getState().profile.tasteVector;
  const neutral = Object.fromEntries(Object.keys(start).map((key) => [key, 5]));
  useProfileStore.setState((state) => ({
    profile: { ...state.profile, tasteVector: { ...neutral, spicy: 6 } as typeof start },
    tasteInteractionEvents: [],
    foodHistory: [],
  }));
  const view = await renderScreen(TastePaletteScreen as never, { name: "TastePalette" });
  await view.press(view.findByLabel("Decrease Spicy"));
  assert.equal(view.findByTestId("taste-palette-empty"), null);
  await view.press(view.findByTestId("taste-palette-undo"));
  assert.equal(useProfileStore.getState().profile.tasteVector.spicy, 6);
});

test("Visited stalls: a stall that is missing is mentioned beside the ones that loaded", async () => {
  useProfileStore.setState((state) => ({ profile: { ...state.profile, reviewedDishIds: [] } }));
  const tried = (stallId: string) => ({
    stallId,
    isSaved: false,
    isTried: true,
    triedAt: "2026-12-01T00:00:00Z",
  });
  stub(getHungryService().discovery, "getVenuesByIds", (async () => [
    { id: "here", name: "Nam Sing" },
  ]) as never);
  const { loadInteractions } = useStallInteractionStore.getState();
  restores.push(() => useStallInteractionStore.setState({ interactions: {}, loadInteractions }));
  useStallInteractionStore.setState({
    isLoaded: true,
    interactions: { here: tried("here"), gone: tried("gone") } as never,
    loadInteractions: async () => undefined,
  });
  const view = await renderScreen(VisitedStallsScreen as never, { name: "VisitedStalls" });
  assert.ok(view.findByText("Nam Sing"));
  assert.match(
    view.findByTestId("visited-stalls-partial")?.textContent ?? "",
    /1 stall couldn't be loaded/,
  );
});

test("Passport: contributions that cannot be read say so, and Try again reads them", async () => {
  let fail = true;
  const original = usePassportStore.getState().loadEvents;
  restores.push(() => usePassportStore.setState({ loadEvents: original }));
  usePassportStore.setState({
    events: [],
    loadEvents: async () => {
      if (fail) throw new Error("offline");
    },
  });
  const view = await renderScreen(PassportScreen as never, { name: "PassportScreen" });
  assert.ok(view.findByText("Couldn't load your contributions."));
  assert.doesNotMatch(view.text(), /build your contributor marks/);
  fail = false;
  await view.press(view.findByText("Try again"));
  assert.equal(view.findByText("Couldn't load your contributions."), null);
});
