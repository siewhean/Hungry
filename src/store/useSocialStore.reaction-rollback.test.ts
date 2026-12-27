// Quick taps on Like, Save and Share when the server refuses: the button and its count always end
// at what the server holds, whichever of the taps failed.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { setConfiguredDataSource } from "@/lib/services/supabase/client";
import { getHungryService, setMockServiceProvider } from "@/lib/services/serviceProvider";
import { useSessionStore } from "@/store/useSessionStore";
import { useSocialStore, type InteractionState } from "@/store/useSocialStore";
import { useUIStore } from "@/store/useUIStore";

const POST = "44444444-4444-4444-8444-444444444444";
const START: InteractionState = {
  liked: false,
  saved: false,
  likeCount: 5,
  saveCount: 2,
  shareCount: 1,
  commentCount: 0,
};
const restores: (() => void)[] = [];

/** Answers each write in order: true accepts it, false refuses it. */
function answerWrites(answers: boolean[]) {
  const { social } = getHungryService();
  const original = social.reactToBite;
  const sent: [string, boolean][] = [];
  social.reactToBite = async (_postId, reaction, active) => {
    const accepted = answers[sent.length];
    sent.push([reaction, active]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (!accepted) throw new Error("refused");
  };
  restores.push(() => {
    social.reactToBite = original;
  });
  return sent;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
const state = () => useSocialStore.getState().interactions[POST];
const start = (overrides: Partial<InteractionState> = {}) =>
  useSocialStore.getState().setInteraction(POST, { ...START, ...overrides });

beforeEach(() => {
  setConfiguredDataSource("mock");
  setMockServiceProvider();
  useSessionStore.setState({ isAuthenticated: true });
  useUIStore.setState({ toast: null });
  const originalConsoleError = console.error;
  console.error = () => undefined;
  restores.push(() => {
    console.error = originalConsoleError;
  });
});
afterEach(() => {
  while (restores.length) restores.pop()!();
  useSocialStore.getState().clearAccountScopedState();
});

test("one refused like goes back to not liked and says so", async () => {
  start();
  answerWrites([false]);
  useSocialStore.getState().toggleLike(POST);
  assert.deepEqual([state().liked, state().likeCount], [true, 6]);
  await settle();
  assert.deepEqual(state(), START);
  assert.match(useUIStore.getState().toast?.message ?? "", /Couldn't like this post/);
});

test("like then unlike, both refused: still not liked, with the old count and no toast", async () => {
  start();
  const sent = answerWrites([false, false]);
  useSocialStore.getState().toggleLike(POST);
  useSocialStore.getState().toggleLike(POST);
  await settle();
  assert.deepEqual(sent, [
    ["craving", true],
    ["craving", false],
  ]);
  assert.deepEqual([state().liked, state().likeCount], [false, 5]);
  assert.equal(useUIStore.getState().toast, null, "the post is as the last tap left it");
});

test("like accepted, unlike refused: liked, counted once", async () => {
  start();
  answerWrites([true, false]);
  useSocialStore.getState().toggleLike(POST);
  useSocialStore.getState().toggleLike(POST);
  await settle();
  assert.deepEqual([state().liked, state().likeCount], [true, 6]);
  assert.match(useUIStore.getState().toast?.message ?? "", /Couldn't remove your like/);
});

test("unsave then save, both refused: still saved, since the first time", async () => {
  start({ saved: true, savedAt: "2026-01-01T00:00:00.000Z" });
  answerWrites([false, false]);
  useSocialStore.getState().toggleSave(POST);
  await settle();
  assert.equal(state().savedAt, "2026-01-01T00:00:00.000Z");
  useSocialStore.getState().toggleSave(POST);
  useSocialStore.getState().toggleSave(POST);
  await settle();
  assert.deepEqual([state().saved, state().saveCount], [true, 2]);
});

test("a refused like next to an accepted save is taken back, and the save stays", async () => {
  start();
  const { social } = getHungryService();
  const original = social.reactToBite;
  social.reactToBite = async (_postId, reaction) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (reaction === "craving") throw new Error("refused");
  };
  restores.push(() => {
    social.reactToBite = original;
  });
  useSocialStore.getState().toggleLike(POST);
  useSocialStore.getState().toggleSave(POST);
  await settle();
  assert.deepEqual([state().liked, state().likeCount], [false, 5]);
  assert.deepEqual([state().saved, state().saveCount], [true, 3]);
});

test("a refused share next to a like takes back only the share", async () => {
  start();
  answerWrites([true]);
  const { social } = getHungryService();
  const original = social.shareBite;
  social.shareBite = async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    throw new Error("refused");
  };
  restores.push(() => {
    social.shareBite = original;
  });
  useSocialStore.getState().incrementShare(POST, "copy_link");
  useSocialStore.getState().toggleLike(POST);
  await settle();
  assert.equal(state().shareCount, 1);
  assert.deepEqual([state().liked, state().likeCount], [true, 6]);
});
