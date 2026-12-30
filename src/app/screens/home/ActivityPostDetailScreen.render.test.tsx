// The post page: Save keeps the dish (also one this device never loaded) and says what happened,
// unfollowing asks first, and an Only me post shows a lock and no Share.
// Run with `node scripts/test-render.mjs src/app/screens/home/ActivityPostDetailScreen.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { Alert } from "react-native";

import { ActivityPostDetailScreen } from "@/app/screens/home/ActivityPostDetailScreen";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { biteToStallPost } from "@/lib/services/postTransforms";
import {
  getDataRepository,
  getHungryService,
  getServiceProvider,
  setMockServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import type { Bite, DataRepository } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { usePublishedPostStore } from "@/store/usePublishedPostStore";
import { useSocialStore } from "@/store/useSocialStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { StallPost } from "@/types/domain";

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

/** Someone else's post of a dish the local catalogue does not have. */
function bite(overrides: Partial<Bite> = {}): Bite {
  return {
    id: "post-remote",
    authorId: "user-mei",
    authorName: "Mei",
    dishId: "dish-not-loaded",
    dishName: "Fish soup",
    venueId: "venue-not-loaded",
    venueName: "Hill Street",
    unitNumber: "",
    buildingId: "b1",
    buildingName: "Chinatown Complex",
    photoUrl: "",
    caption: "Clear and sweet",
    cravingCount: 0,
    savedCount: 0,
    rating: 0,
    price: 0,
    expiresAt: "2026-12-20T10:00:00Z",
    createdAt: "2026-12-20T10:00:00Z",
    ...overrides,
  } as Bite;
}

async function openPost(post: Bite) {
  stub(getHungryService().social, "getPostById", async () => post);
  const view = await renderScreen(ActivityPostDetailScreen as never, {
    name: "ActivityPostDetail",
    params: { postId: post.id },
  });
  await view.settle();
  return view;
}

beforeEach(async () => {
  await enterScenario("user");
  flags.socialFeedEnabled = false;
});
afterEach(async () => {
  await cleanup();
  while (restores.length) restores.pop()!();
  Object.assign(flags, savedFlags);
});

test("Save keeps a dish this device never loaded, turns on, and turns off again", async () => {
  const view = await openPost(bite());
  const isSaved = () =>
    useProfileStore.getState().profile.favouriteDishIds.includes("dish-not-loaded");

  await view.press(view.findByLabel("Save Hill Street"));
  await view.settle();
  assert.equal(isSaved(), true);
  assert.equal(useUIStore.getState().toast?.message, "Saved dish to your list.");

  await view.press(view.findByLabel("Unsave Hill Street"));
  await view.settle();
  assert.equal(isSaved(), false);
  assert.equal(useUIStore.getState().toast?.message, "Removed dish from Saved.");
  assert.ok(view.findByLabel("Save Hill Street"));
});

test("a save the server refused says so and stays off", async () => {
  const { toggleFavourite } = useProfileStore.getState();
  useProfileStore.setState({
    toggleFavourite: async () => ({
      status: "failed",
      reason: "sync_failed",
      message: "Couldn't update your favourites.",
    }),
  });
  restores.push(() => useProfileStore.setState({ toggleFavourite }));
  const view = await openPost(bite());
  await view.press(view.findByLabel("Save Hill Street"));
  await view.settle();
  assert.deepEqual(useUIStore.getState().toast, {
    message: "Couldn't update your favourites.",
    tone: "error",
  });
  assert.ok(view.findByLabel("Save Hill Street"));
});

test("Follow acts at once, unfollow asks first", async () => {
  const prompts: { title: string; buttons: { text?: string; onPress?: () => void }[] }[] = [];
  stub(Alert, "alert", ((title: string, _message?: string, buttons = []) => {
    prompts.push({ title, buttons });
  }) as typeof Alert.alert);
  const follows: string[] = [];
  const original = useSocialStore.getState().toggleFollow;
  useSocialStore.setState({
    followedUserIds: {},
    toggleFollow: (userId) => {
      follows.push(userId);
      useSocialStore.setState((state) => ({
        followedUserIds: { [userId]: !state.followedUserIds[userId] },
      }));
    },
  });
  restores.push(() => useSocialStore.setState({ toggleFollow: original, followedUserIds: {} }));

  const view = await openPost(bite());
  await view.press(view.findByLabel("Follow Mei"));
  assert.deepEqual(follows, ["user-mei"]);
  assert.equal(prompts.length, 0);

  await view.press(view.findByLabel("Unfollow Mei"));
  assert.deepEqual(follows, ["user-mei"], "one tap does not unfollow");
  assert.equal(prompts[0]?.title, "Unfollow Mei?");
  prompts[0].buttons.find((button) => button.text === "Unfollow")?.onPress?.();
  assert.deepEqual(follows, ["user-mei", "user-mei"]);
});

test("an Only me post shows a lock and no Share; a public one can be shared", async () => {
  const me = useProfileStore.getState().profile;
  const own = { authorId: me.id, authorName: me.displayName };
  const onlyMe = await openPost(bite({ ...own, visibility: "private" }));
  assert.ok(onlyMe.findByTestId("post-only-me-post-remote"));
  assert.equal(onlyMe.findByLabel("Share Hill Street in Hungry"), null);
  await cleanup();

  const shared = await openPost(bite(own));
  assert.equal(shared.findByTestId("post-only-me-post-remote"), null);
  await shared.press(shared.findByLabel("Share Hill Street in Hungry"));
  await shared.settle();
  assert.ok(shared.findByText("Share post link"));
});

const SERVER_POST_ID = "33333333-3333-4333-8333-333333333333";
const LIKED_POST_ID = "44444444-4444-4444-8444-444444444444";

/** Supabase mode over the mock service, with one post saved on this phone. */
function serveSupabaseMode(cached: StallPost) {
  const base = getServiceProvider();
  const service = getHungryService();
  const repository = {
    ...getDataRepository(),
    listStallPosts: () => [cached],
  } as unknown as DataRepository;
  setServiceProvider({ ...base, mode: "supabase", service, repository });
  restores.push(() => setMockServiceProvider());
}

async function openById(postId: string) {
  const view = await renderScreen(ActivityPostDetailScreen as never, {
    name: "ActivityPostDetail",
    params: { postId },
  });
  await view.settle();
  return view;
}

test("a post deleted elsewhere says so instead of showing the copy saved on this phone", async () => {
  const cached = biteToStallPost(bite({ id: SERVER_POST_ID }));
  serveSupabaseMode(cached);
  stub(getHungryService().social, "getPostById", async () => null);
  const gone = await openById(SERVER_POST_ID);
  assert.ok(gone.findByText("This post is no longer available"));
  assert.doesNotMatch(gone.text(), /Clear and sweet/);
  await cleanup();

  // With no connection the saved copy still shows.
  stub(getHungryService().social, "getPostById", async () => {
    throw new Error("offline");
  });
  const offline = await openById(SERVER_POST_ID);
  assert.match(offline.text(), /Clear and sweet/);
});

test("an older stall post the post read does not know still opens from the cache", async () => {
  serveSupabaseMode(biteToStallPost(bite({ id: "legacy-post-1" })));
  stub(getHungryService().social, "getPostById", async () => null);
  const view = await openById("legacy-post-1");
  assert.match(view.text(), /Clear and sweet/);
});

test("a like made while the post was still being read is not undone by that read", async () => {
  useSocialStore.setState({ interactions: {} });
  const cached = biteToStallPost(bite({ id: LIKED_POST_ID, viewerHasLiked: false }));
  serveSupabaseMode(cached);
  let answer: (post: Bite) => void = () => undefined;
  stub(
    getHungryService().social,
    "getPostById",
    () => new Promise((resolve) => (answer = resolve)),
  );
  stub(getHungryService().social, "reactToBite", (async () => undefined) as never);
  const view = await openById(LIKED_POST_ID);
  await view.press(view.findByLabel(/^Like /));
  await view.settle();
  assert.equal(useSocialStore.getState().interactions[LIKED_POST_ID]?.liked, true);

  answer(bite({ id: LIKED_POST_ID, viewerHasLiked: false, caption: "Read from the server" }));
  await view.settle();
  assert.match(view.text(), /Read from the server/);
  assert.equal(useSocialStore.getState().interactions[LIKED_POST_ID]?.liked, true);
});

test("the comment sheet never lists the dish's reviews as comments on the post", async () => {
  flags.commentsEnabled = true;
  const dish = getDataRepository()
    .listPopularNearby()
    .find((candidate) => candidate.reviews.some((review) => review.text));
  assert.ok(dish, "a dish with a written review");
  const reviewText = dish.reviews.find((review) => review.text)!.text;
  const post = bite({ id: "post-with-reviewed-dish", dishId: dish.id, dishName: dish.name });
  // A post this phone already has in its feed, like the ones opened from Home.
  usePublishedPostStore.getState().upsertPost(biteToStallPost(post));
  restores.push(() => usePublishedPostStore.getState().removePost(post.id));
  const view = await openPost(post);
  await view.press(view.findByLabel(/comment/i));
  await view.settle();
  assert.ok(view.findByText("No comments yet"));
  assert.equal(view.text().includes(reviewText), false);
});
