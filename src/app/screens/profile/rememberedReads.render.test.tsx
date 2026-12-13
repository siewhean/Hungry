// Followers/following and Saved dishes draw the last answer this account saw on the first frame,
// refresh behind it, and keep it when the refresh fails. Run with
// `node scripts/test-render.mjs src/app/screens/profile/rememberedReads.render.test.tsx`.

import assert from "node:assert/strict";
import { createElement, useEffect } from "react";
import test, { afterEach, beforeEach } from "node:test";
import { Text } from "react-native";

import { ProfileHomeScreen } from "@/app/screens/profile/ProfileHomeScreen";
import { FollowersScreen } from "@/app/screens/profile/ProfileConnectionsScreen";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { useSavedDishes } from "@/features/saved/useSavedDishes";
import {
  getHungryService,
  getServiceProvider,
  resetServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import { useProfileStore } from "@/store/useProfileStore";
import { clearCachedReads, readCacheKey, rememberCachedRead } from "@/store/useReadCacheStore";
import { cleanup, render, renderScreen } from "@/test/render";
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

beforeEach(async () => {
  await enterScenario("user");
  clearCachedReads();
  flags.followConnectionsEnabled = true;
});

afterEach(async () => {
  await cleanup();
  while (restores.length) restores.pop()!();
  resetServiceProvider();
  Object.assign(flags, savedFlags);
});

function stubSocial(listFollowers: () => Promise<{ userId: string; displayName: string }[]>) {
  const social = getHungryService().social;
  stub(social, "listFollowers", listFollowers as never);
  stub(social, "getFollowCounts", async () => ({ followersCount: 2, followingCount: 0 }));
  stub(social, "getFollowRequestCount", async () => 0);
  stub(social, "getTasteMatches", async () => ({}));
  stub(social, "listPeopleSuggestions", async () => []);
}

test("Followers: the list this account saw last shows while the server is still answering", async () => {
  const me = useProfileStore.getState().profile.id;
  rememberCachedRead(readCacheKey(me, `connections:${me}:followers`), {
    people: [{ userId: "f1", name: "Mei", avatarUrl: "" }],
    rowCount: 1,
  });
  stubSocial(() => new Promise(() => undefined));
  const view = await renderScreen(FollowersScreen as never, { name: "Followers" });
  assert.ok(view.findByText("Mei"), "the remembered follower is on screen");
  assert.equal(view.findByText("Loading followers"), null, "no loading state over it");
});

test("Followers: a failed refresh keeps the remembered list and shows no error", async () => {
  const me = useProfileStore.getState().profile.id;
  rememberCachedRead(readCacheKey(me, `connections:${me}:followers`), {
    people: [{ userId: "f1", name: "Mei", avatarUrl: "" }],
    rowCount: 1,
  });
  stubSocial(async () => {
    throw new Error("offline");
  });
  const view = await renderScreen(FollowersScreen as never, { name: "Followers" });
  await view.settle();
  assert.ok(view.findByText("Mei"));
  assert.equal(view.findByText("Retry"), null);
});

test("Followers: a good answer replaces the list and is remembered for the next visit", async () => {
  const me = useProfileStore.getState().profile.id;
  stubSocial(async () => [{ userId: "f9", displayName: "Siti" }]);
  const view = await renderScreen(FollowersScreen as never, { name: "Followers" });
  assert.ok(view.findByText("Siti"));
  const again = await renderScreen(FollowersScreen as never, { name: "Followers" });
  assert.ok(again.findByText("Siti"));
  void me;
});

/** The Saved page reads the server in "supabase" mode; the mock mode answers from the store. */
function useLiveMode() {
  const base = getServiceProvider();
  setServiceProvider({ ...base, mode: "supabase" });
}

let saved: ReturnType<typeof useSavedDishes> | undefined;
function SavedProbe({ userKey }: { userKey: string }) {
  const current = useSavedDishes(userKey);
  useEffect(() => {
    saved = current;
  });
  return createElement(
    Text,
    { testID: "status" },
    `${current.status}:${current.savedIds.join(",")}`,
  );
}

test("Saved dishes: start ready from the last read, and a failed refresh keeps them", async () => {
  const userKey = "user:user";
  const card = { id: "d1", name: "Laksa" } as never;
  rememberCachedRead(readCacheKey(userKey, "saved-dishes"), {
    savedIds: ["d1"],
    cards: [card],
    goneIds: [],
  });
  useLiveMode();
  stub(getHungryService().profile, "getFavouriteDishIds", async () => {
    throw new Error("offline");
  });
  const view = await render(createElement(SavedProbe, { userKey }));
  assert.equal(view.findByTestId("status")?.textContent, "ready:d1", "ready on the first frame");
  await view.settle();
  assert.equal(view.findByTestId("status")?.textContent, "ready:d1", "an offline refresh keeps it");
  assert.equal(saved?.cards.get("d1")?.name, "Laksa");
});

test("Saved dishes: with nothing remembered the page starts loading", async () => {
  useLiveMode();
  stub(getHungryService().profile, "getFavouriteDishIds", () => new Promise(() => undefined));
  const view = await render(createElement(SavedProbe, { userKey: "user:none" }));
  assert.match(view.findByTestId("status")?.textContent ?? "", /^loading/);
});

test("Profile: follower and following counts show from the last visit while the server answers", async () => {
  const me = useProfileStore.getState().profile.id;
  flags.socialFeedEnabled = false;
  flags.activityEnabled = false;
  flags.gamificationEnabled = false;
  rememberCachedRead(readCacheKey(me, `follow-counts:${me}`), {
    followersCount: 4141,
    followingCount: 5858,
  });
  stub(getHungryService().social, "getFollowCounts", () => new Promise(() => undefined));
  const view = await renderScreen(ProfileHomeScreen as never, { name: "ProfileHome" });
  assert.match(view.text(), /4141/);
  assert.match(view.text(), /5858/);
});
