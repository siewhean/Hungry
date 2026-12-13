import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";
import { userProfile, dishes } from "@/lib/services/mock/data";
import { hungryService } from "@/lib/services/mock/mockService";
import { dataRepositoryMock } from "@/lib/services/mock/repositories";
import { similarityScore } from "@/lib/ai/similarityScore";
import { setServiceProvider, resetServiceProvider } from "@/lib/services/serviceProvider";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { useSessionStore } from "./useSessionStore";
import { useSocialStore, type SocialComment } from "./useSocialStore";
import { createWheelStore, getSpinWinnerIndex } from "./useWheelStore";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const broadcast = () => new Promise<void>((resolve) => setTimeout(resolve, 75));

test("old follow completion cannot change the replacement account or release its in-flight guard", async (context) => {
  const previous = deferred<"pending">();
  const replacement = deferred<"approved">();
  let followCalls = 0;
  configure(context, {
    followUser: () => (++followCalls === 1 ? previous.promise : replacement.promise),
  });
  const target = randomUUID();
  useSocialStore.getState().toggleFollow(target);
  useSessionStore.setState({ authenticatedUserId: randomUUID() });
  useSocialStore.getState().clearAccountScopedState();
  useSocialStore.getState().toggleFollow(target);
  previous.resolve("pending");
  await flush();
  assert.equal(useSocialStore.getState().followedUserIds[target], true);
  assert.equal(useSocialStore.getState().requestedUserIds[target], false);
  useSocialStore.getState().toggleFollow(target);
  assert.equal(useSocialStore.getState().followedUserIds[target], true);
  assert.equal(followCalls, 2);
  replacement.resolve("approved");
  await flush();
});
function enableMockWheel(t: TestContext) {
  const descriptor = Object.getOwnPropertyDescriptor(FEATURE_FLAGS, "wheelPartyEnabled");
  assert.ok(descriptor);
  Object.defineProperty(FEATURE_FLAGS, "wheelPartyEnabled", { ...descriptor, value: true });
  t.after(() => Object.defineProperty(FEATURE_FLAGS, "wheelPartyEnabled", descriptor));
}
function configure(t: TestContext, social: Partial<typeof hungryService.social>) {
  const beforeSession = useSessionStore.getState();
  useSessionStore.setState({ isAuthenticated: true, authenticatedUserId: userProfile.id });
  useSocialStore.getState().clearAccountScopedState();
  setServiceProvider({
    mode: "supabase",
    service: { ...hungryService, social: { ...hungryService.social, ...social } },
    repository: dataRepositoryMock,
    similarityScore,
  });
  const original = console.error.bind(console);
  const errors: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    if (args[1] instanceof Error && args[1].message.startsWith("expected ")) errors.push(args);
    else original(...args);
  });
  t.after(() => {
    resetServiceProvider();
    useSessionStore.setState(beforeSession);
    useSocialStore.getState().clearAccountScopedState();
  });
  return errors;
}
function comment(): SocialComment {
  return {
    id: randomUUID(),
    userId: userProfile.id,
    authorName: userProfile.displayName,
    text: dishes[0].name,
    createdAt: new Date().toISOString(),
  };
}
function accepted(input: SocialComment, parentCommentId?: string) {
  return {
    id: randomUUID(),
    userId: userProfile.id,
    authorName: input.authorName,
    body: input.text,
    createdAt: input.createdAt,
    parentCommentId,
  };
}

test("S14 queued like rejection rolls back its fields without undoing a successful save or share", async (t) => {
  const like = deferred<void>();
  const errors = configure(t, {
    reactToBite: (_id, reaction) => (reaction === "craving" ? like.promise : Promise.resolve()),
    shareBite: async () => undefined,
  });
  const postId = randomUUID();
  useSocialStore.getState().toggleLike(postId);
  useSocialStore.getState().toggleSave(postId);
  useSocialStore.getState().incrementShare(postId, "whatsapp");
  await flush();
  like.reject(new Error("expected like rejection"));
  await flush();
  const state = useSocialStore.getState().interactions[postId];
  assert.equal(state.liked, false);
  assert.equal(state.likeCount, 0);
  assert.equal(state.saved, true);
  assert.equal(state.saveCount, 1);
  assert.equal(state.shareCount, 1);
  assert.equal(errors.length, 1);
});

test("S14 reaction queues retain desired-value order and old failures cannot undo newer equal state", async (t) => {
  const first = deferred<void>();
  const calls: boolean[] = [];
  const errors = configure(t, {
    reactToBite: (_id, _reaction, active) => {
      calls.push(active);
      return calls.length === 1 ? first.promise : Promise.resolve();
    },
  });
  const postId = randomUUID();
  useSocialStore.getState().toggleLike(postId);
  useSocialStore.getState().toggleLike(postId);
  useSocialStore.getState().toggleLike(postId);
  await flush();
  assert.deepEqual(calls, [true], "same reaction writes remain serialized");
  first.reject(new Error("expected older rejection"));
  await flush();
  await flush();
  assert.deepEqual(calls, [true, false, true]);
  assert.equal(useSocialStore.getState().interactions[postId].liked, true);
  assert.equal(useSocialStore.getState().interactions[postId].likeCount, 1);
  assert.equal(errors.length, 1);
});

test("S14 concurrent failed share removes only its contribution and retains successful reaction", async (t) => {
  const share = deferred<void>();
  let calls = 0;
  const errors = configure(t, {
    shareBite: () => (++calls === 1 ? share.promise : Promise.resolve()),
    reactToBite: async () => undefined,
  });
  const postId = randomUUID();
  useSocialStore.getState().incrementShare(postId);
  useSocialStore.getState().incrementShare(postId);
  useSocialStore.getState().toggleLike(postId);
  share.reject(new Error("expected share rejection"));
  await flush();
  assert.equal(useSocialStore.getState().interactions[postId].shareCount, 1);
  assert.equal(useSocialStore.getState().interactions[postId].liked, true);
  assert.equal(errors.length, 1);
});

test("S14 current feed read/write synchronization still protects a pending and then settled write", async (t) => {
  const write = deferred<void>();
  configure(t, { reactToBite: () => write.promise });
  const postId = randomUUID();
  const readStartedAt = Date.now();
  useSocialStore.getState().toggleLike(postId);
  useSocialStore
    .getState()
    .initializeInteractions([{ id: postId, viewerHasLiked: false, likeCount: 0 }], readStartedAt);
  assert.equal(useSocialStore.getState().interactions[postId].liked, true);
  await flush();
  write.resolve();
  await flush();
  await flush();
  useSocialStore
    .getState()
    .initializeInteractions([{ id: postId, viewerHasLiked: false, likeCount: 0 }], readStartedAt);
  assert.equal(useSocialStore.getState().interactions[postId].liked, true);
});

test("S13 old comment load cannot replace a successfully created comment and reply", async (t) => {
  const load = deferred<Awaited<ReturnType<typeof hungryService.social.listCommentsForPost>>>();
  configure(t, {
    listCommentsForPost: () => load.promise,
    createComment: async (_id, text, parent) => accepted({ ...comment(), text }, parent),
  });
  const postId = randomUUID();
  const root = comment();
  const pending = useSocialStore.getState().loadCommentsForPost(postId);
  useSocialStore.getState().addComment(postId, root);
  useSocialStore.getState().addReply(postId, { ...comment(), parentCommentId: root.id });
  await flush();
  load.resolve([]);
  await pending;
  assert.equal(useSocialStore.getState().commentsByPostId[postId].length, 1);
  assert.equal(useSocialStore.getState().repliesByCommentId[root.id].length, 1);
  assert.equal(useSocialStore.getState().interactions[postId].commentCount, 2);
});

test("S13 a load during pending creation preserves the pending comment, and newest load wins", async (t) => {
  const mutation = deferred<ReturnType<typeof accepted>>();
  const lists: ReturnType<
    typeof deferred<Awaited<ReturnType<typeof hungryService.social.listCommentsForPost>>>
  >[] = [];
  configure(t, {
    listCommentsForPost: () => {
      const result =
        deferred<Awaited<ReturnType<typeof hungryService.social.listCommentsForPost>>>();
      lists.push(result);
      return result.promise;
    },
    createComment: () => mutation.promise,
  });
  const postId = randomUUID();
  const root = comment();
  useSocialStore.getState().addComment(postId, root);
  const loading = useSocialStore.getState().loadCommentsForPost(postId);
  lists[0].resolve([]);
  await loading;
  assert.equal(useSocialStore.getState().commentsByPostId[postId][0].id, root.id);
  mutation.resolve(accepted(root));
  await flush();
  const old = useSocialStore.getState().loadCommentsForPost(postId);
  const fresh = useSocialStore.getState().loadCommentsForPost(postId);
  const newest = accepted(comment());
  lists[2].resolve([newest]);
  await fresh;
  lists[1].resolve([]);
  await old;
  assert.equal(useSocialStore.getState().commentsByPostId[postId][0].id, newest.id);
});

test("S13 account cleanup invalidates a pending thread load", async (t) => {
  const load = deferred<Awaited<ReturnType<typeof hungryService.social.listCommentsForPost>>>();
  configure(t, { listCommentsForPost: () => load.promise });
  const postId = randomUUID();
  const pending = useSocialStore.getState().loadCommentsForPost(postId);
  useSocialStore.getState().clearAccountScopedState();
  load.resolve([accepted(comment())]);
  await pending;
  assert.equal(useSocialStore.getState().commentsByPostId[postId], undefined);
});

function setupWheel(t: TestContext) {
  enableMockWheel(t);
  const host = createWheelStore();
  const guest = createWheelStore();
  const late = createWheelStore();
  t.after(() => {
    host.getState().closeParty();
    guest.getState().closeParty();
    guest.getState().reset();
    late.getState().reset();
  });
  return {
    host,
    guest,
    late,
    choices: [...new Map(dishes.map((dish) => [dish.venueId, dish])).values()].slice(0, 4),
  };
}

test("S16 guest reset and guest explicit close leave the host mock party joinable", async (t) => {
  const { host, guest, late } = setupWheel(t);
  const party = await host.getState().createParty("classic", "manual");
  await guest.getState().joinParty(party.code, userProfile.displayName);
  guest.getState().closeParty();
  assert.equal(guest.getState().party?.id, party.id);
  guest.getState().reset();
  await late.getState().joinParty(party.code, userProfile.displayName);
  assert.equal(late.getState().party?.id, party.id);
});

test("S17 lagging guest entry and presence updates cannot rewind a host spin for a late joiner", async (t) => {
  const { host, guest, late, choices } = setupWheel(t);
  const party = await host.getState().createParty("classic", "manual");
  for (const dish of choices.slice(0, 2))
    host.getState().addEntry(dish.venueId, dish.buildingId, dish.name, dish.imageUrl);
  await guest.getState().joinParty(party.code, userProfile.displayName);
  host.getState().triggerSpin();
  const startedAt = host.getState().party!.spinStartedAt;
  const seed = host.getState().party!.spinSeed;
  const extra = choices[2];
  guest.getState().addEntry(extra.venueId, extra.buildingId, extra.name, extra.imageUrl);
  guest.setState({ members: [...guest.getState().members] });
  await late.getState().joinParty(party.code, userProfile.displayName);
  assert.equal(late.getState().party?.status, "spinning");
  assert.equal(late.getState().party?.spinStartedAt, startedAt);
  assert.equal(late.getState().party?.spinSeed, seed);
  assert.equal(late.getState().entries.length, 3, "current main permits adding during a spin");
});

test("S17 late joins get completion and elimination rounds without stale phase rollback", async (t) => {
  const { host, guest, late, choices } = setupWheel(t);
  const party = await host.getState().createParty("elimination", "manual");
  for (const dish of choices.slice(0, 3))
    host.getState().addEntry(dish.venueId, dish.buildingId, dish.name, dish.imageUrl);
  await guest.getState().joinParty(party.code, userProfile.displayName);
  host.getState().triggerSpin();
  const spin = host.getState().party!;
  const entries = host.getState().entries;
  const landed = entries[getSpinWinnerIndex(spin.spinSeed!, entries.length)].id;
  host.getState().completeSpin(landed);
  guest.getState()._onEvent({
    type: "spin_triggered",
    seed: spin.spinSeed!,
    startedAt: spin.spinStartedAt!,
    activeEntryIds: entries.map((entry) => entry.id),
  });
  await late.getState().joinParty(party.code, userProfile.displayName);
  assert.equal(late.getState().party?.currentRound, 2);
  assert.equal(late.getState().party?.status, "lobby");
  assert.equal(late.getState().entries.find((entry) => entry.id === landed)?.isEliminated, true);
});

test("S17 immediate resetSpin plus triggerSpin retains the new phase through queued old events", async (t) => {
  const { host, guest, late, choices } = setupWheel(t);
  const party = await host.getState().createParty("classic", "manual");
  for (const dish of choices.slice(0, 2))
    host.getState().addEntry(dish.venueId, dish.buildingId, dish.name, dish.imageUrl);
  await guest.getState().joinParty(party.code, userProfile.displayName);
  host.getState().triggerSpin();
  const first = host.getState().party!;
  const landed =
    host.getState().entries[getSpinWinnerIndex(first.spinSeed!, host.getState().entries.length)].id;
  host.getState().completeSpin(landed);
  await late.getState().joinParty(party.code, userProfile.displayName);
  assert.equal(late.getState().party?.winnerEntryId, landed);
  host.getState().resetSpin();
  host.getState().triggerSpin();
  const second = host.getState().party!;
  assert.ok(second.spinStartedAt! > first.spinStartedAt!);
  await broadcast();
  assert.equal(host.getState().party?.status, "spinning");
  assert.equal(guest.getState().party?.status, "spinning");
  late.getState().reset();
  await late.getState().joinParty(party.code, userProfile.displayName);
  assert.equal(late.getState().party?.spinStartedAt, second.spinStartedAt);
  assert.equal(late.getState().party?.status, "spinning");
});

for (const reaction of ["craving", "save"] as const) {
  test(`S14 queued ${reaction} writes cannot cross accounts or clear the replacement queue`, async (t) => {
    const oldWrite = deferred<void>();
    const replacementWrite = deferred<void>();
    const replacementSubject = randomUUID();
    const calls: { subject: string | null | undefined; active: boolean }[] = [];
    configure(t, {
      reactToBite: (_id, _reaction, active) => {
        calls.push({ subject: useSessionStore.getState().authenticatedUserId, active });
        if (calls.length === 1) return oldWrite.promise;
        if (calls.length === 2) return replacementWrite.promise;
        return Promise.resolve();
      },
    });
    const postId = randomUUID();
    const toggle = () =>
      reaction === "craving"
        ? useSocialStore.getState().toggleLike(postId)
        : useSocialStore.getState().toggleSave(postId);
    toggle();
    toggle();
    await flush();
    assert.deepEqual(calls, [{ subject: userProfile.id, active: true }]);
    useSocialStore.getState().clearAccountScopedState();
    useSessionStore.setState({ authenticatedUserId: replacementSubject });
    toggle();
    await flush();
    assert.deepEqual(
      calls,
      [
        { subject: userProfile.id, active: true },
        { subject: replacementSubject, active: true },
      ],
      "replacement account starts independently of the held old queue",
    );
    oldWrite.resolve();
    await flush();
    await flush();
    assert.equal(calls.length, 2, "old queued intent never runs with replacement credentials");
    useSocialStore
      .getState()
      .initializeInteractions([
        {
          id: postId,
          liked: false,
          saved: false,
          likeCount: 0,
          saveCount: 0,
          shareCount: 0,
          commentCount: 0,
        },
      ]);
    const pending = useSocialStore.getState().interactions[postId];
    assert.equal(
      reaction === "craving" ? pending.liked : pending.saved,
      true,
      "old completion cannot clear the replacement account's pending-write guard",
    );
    toggle();
    await flush();
    assert.equal(calls.length, 2, "replacement writes remain serialized after old cleanup");
    replacementWrite.resolve();
    await flush();
    await flush();
    assert.deepEqual(calls, [
      { subject: userProfile.id, active: true },
      { subject: replacementSubject, active: true },
      { subject: replacementSubject, active: false },
    ]);
  });
}

for (const mutationKind of ["comment", "reply"] as const) {
  test(`R2 thread load merges existing server rows with a concurrent ${mutationKind}`, async (t) => {
    const load = deferred<Awaited<ReturnType<typeof hungryService.social.listCommentsForPost>>>();
    const creation = deferred<ReturnType<typeof accepted>>();
    configure(t, {
      listCommentsForPost: () => load.promise,
      createComment: () => creation.promise,
    });
    const postId = randomUUID();
    const serverRoot = accepted(comment());
    const serverReply = accepted(comment(), serverRoot.id);
    const local = comment();
    const pending = useSocialStore.getState().loadCommentsForPost(postId);
    if (mutationKind === "comment") useSocialStore.getState().addComment(postId, local);
    else useSocialStore.getState().addReply(postId, { ...local, parentCommentId: serverRoot.id });
    load.resolve([serverRoot, serverReply]);
    await pending;
    assert.ok(
      useSocialStore.getState().commentsByPostId[postId].some((row) => row.id === serverRoot.id),
    );
    assert.ok(
      useSocialStore
        .getState()
        .repliesByCommentId[serverRoot.id].some((row) => row.id === serverReply.id),
    );
    assert.equal(useSocialStore.getState().interactions[postId].commentCount, 3);
    const synced = accepted(local, mutationKind === "reply" ? serverRoot.id : undefined);
    creation.resolve(synced);
    await flush();
    const state = useSocialStore.getState();
    assert.ok(state.commentsByPostId[postId].some((row) => row.id === serverRoot.id));
    const target =
      mutationKind === "comment"
        ? state.commentsByPostId[postId]
        : state.repliesByCommentId[serverRoot.id];
    assert.ok(target.some((row) => row.id === synced.id));
    assert.equal(
      target.some((row) => row.id === local.id),
      false,
      "optimistic row is replaced, not duplicated",
    );
    assert.equal(state.interactions[postId].commentCount, 3);
  });
}

test("R2 failed share cannot decrement an authoritative refreshed count", async (t) => {
  const share = deferred<void>();
  const errors = configure(t, { shareBite: () => share.promise });
  const postId = randomUUID();
  useSocialStore
    .getState()
    .initializeInteractions([{ id: postId, viewerHasLiked: false, shareCount: 10 }]);
  useSocialStore.getState().incrementShare(postId);
  assert.equal(useSocialStore.getState().interactions[postId].shareCount, 11);
  useSocialStore
    .getState()
    .initializeInteractions([{ id: postId, viewerHasLiked: false, shareCount: 10 }]);
  assert.equal(useSocialStore.getState().interactions[postId].shareCount, 10);
  share.reject(new Error("expected share rejection after refresh"));
  await flush();
  assert.equal(useSocialStore.getState().interactions[postId].shareCount, 10);
  assert.equal(errors.length, 1);
});

test("R2 delayed elimination resolution retains the immediately started next spin", async (t) => {
  const { host, guest, late, choices } = setupWheel(t);
  const party = await host.getState().createParty("elimination", "manual");
  for (const dish of choices.slice(0, 3))
    host.getState().addEntry(dish.venueId, dish.buildingId, dish.name, dish.imageUrl);
  await guest.getState().joinParty(party.code, userProfile.displayName);
  host.getState().triggerSpin();
  const first = host.getState().party!;
  const entries = host.getState().entries;
  const landed = entries[getSpinWinnerIndex(first.spinSeed!, entries.length)].id;
  host.getState().completeSpin(landed);
  assert.equal(host.getState().party?.currentRound, 2);
  host.getState().triggerSpin();
  const second = host.getState().party!;
  assert.equal(second.status, "spinning");
  await broadcast();
  for (const store of [host, guest]) {
    assert.equal(store.getState().party?.status, "spinning");
    assert.equal(store.getState().party?.currentRound, 2);
    assert.equal(store.getState().party?.spinSeed, second.spinSeed);
    assert.equal(store.getState().party?.spinStartedAt, second.spinStartedAt);
    assert.equal(store.getState().entries.find((row) => row.id === landed)?.isEliminated, true);
  }
  await late.getState().joinParty(party.code, userProfile.displayName);
  assert.equal(late.getState().party?.status, "spinning");
  assert.equal(late.getState().party?.spinStartedAt, second.spinStartedAt);
});

test("R2 viewer-only refresh preserves rollback for an optimistic share still present", async (t) => {
  const share = deferred<void>();
  configure(t, { shareBite: () => share.promise });
  const postId = randomUUID();
  useSocialStore
    .getState()
    .initializeInteractions([{ id: postId, viewerHasLiked: false, shareCount: 10 }]);
  useSocialStore.getState().incrementShare(postId);
  useSocialStore.getState().initializeInteractions([{ id: postId, viewerHasLiked: true }]);
  assert.equal(useSocialStore.getState().interactions[postId].shareCount, 11);
  share.reject(new Error("expected share rejection after viewer-only refresh"));
  await flush();
  assert.equal(useSocialStore.getState().interactions[postId].shareCount, 10);
});
