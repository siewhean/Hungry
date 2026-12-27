// The post page: Save keeps the dish (also one this device never loaded) and says what happened,
// unfollowing asks first, and an Only me post shows a lock and no Share.
// Run with `node scripts/test-render.mjs src/app/screens/home/ActivityPostDetailScreen.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { Alert } from "react-native";

import { ActivityPostDetailScreen } from "@/app/screens/home/ActivityPostDetailScreen";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { Bite } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useSocialStore } from "@/store/useSocialStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, renderScreen } from "@/test/render";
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
