import { useEffect } from "react";
import { AppState, DeviceEventEmitter, NativeModules } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { randomUUID } from "expo-crypto";
import { create } from "zustand";

import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { reportError } from "@/lib/monitoring/reportError";
import { getDataRepository, getSocialImportService } from "@/lib/services/serviceProvider";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import {
  emptyLedger,
  expireDrafts,
  finishDraft,
  initialDraft,
  makeRoom,
  MAX_LOCAL_IMPORTS,
  projectImports,
  type ImportDraft,
  type ImportLedger,
} from "./draftLedger";
import { parseImportContent } from "./source";
import { SocialImportServiceError, type ShareInbox, type SocialImportRecord } from "./types";

const PAGE_SIZE = 25;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMPTY_VIEW = projectImports(emptyLedger, null, new Map());
const READY_ERROR = "Shared posts are unavailable on this build.";
const ACCOUNT_ERROR = "Sign in to see your shared posts.";
const LOADING_ERROR = "Couldn’t load shared posts. Try again.";

const useImportView = create<
  ReturnType<typeof projectImports> & {
    owner: string | null;
    intakeEnabled: boolean;
    loading: boolean;
    error: string | null;
    hasMore: boolean;
  }
>()(() => ({
  ...EMPTY_VIEW,
  owner: null,
  intakeEnabled: false,
  loading: false,
  error: null,
  hasMore: false,
}));

let ledger = emptyLedger;
let ledgerLoaded = false;
let intakeEnabled = false;
let owner: string | null = null;
let accountVersion = 0;
let cloudVersion = 0;
let cursor: SocialImportRecord | undefined;
const cloud = new Map<string, SocialImportRecord>();
let localLane = Promise.resolve();
let active = false;
let connected = true;
let syncing = false;
let retryAfter = 2000;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
const deferred = new Set<string>();
const removedIds = new Set<string>();

function nativeInbox(): ShareInbox | undefined {
  return NativeModules.HungryShareInbox as ShareInbox | undefined;
}

function currentOwner(): string | null {
  const state = useSessionStore.getState();
  const id = state.authenticatedUserId;
  return state.isAuthReady && state.isAuthenticated && !state.signOutPending && id && UUID.test(id)
    ? id
    : null;
}

function requireOwner() {
  const account = currentOwner();
  if (!account || account !== owner) throw new Error(ACCOUNT_ERROR);
  return account;
}

function reportFailure(action: string) {
  reportError(new Error("Shared post operation failed."), { screen: "social_import", action });
}

function publish() {
  const view = projectImports(ledger, owner, cloud);
  useImportView.setState({
    ...view,
    owner,
    intakeEnabled,
  });
}

function switchOwner() {
  const nextOwner = currentOwner();
  if (nextOwner === owner) return;
  owner = nextOwner;
  accountVersion += 1;
  cloudVersion += 1;
  cursor = undefined;
  cloud.clear();
  deferred.clear();
  removedIds.clear();
  useImportView.setState({ loading: false, error: null, hasMore: false });
  publish();
}

function serialize<T>(task: () => Promise<T>) {
  const run = localLane.then(task);
  localLane = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function loadLedger(local: ShareInbox) {
  if (ledgerLoaded) return;
  const content = await local.readState();
  if (content) {
    const saved = JSON.parse(content) as ImportLedger;
    if (saved.version !== 1 || !Array.isArray(saved.entries)) throw new Error(READY_ERROR);
    ledger = saved;
  }
  ledgerLoaded = true;
}

async function commit(next: ImportLedger) {
  const local = nativeInbox();
  if (!local?.writeState) throw new Error(READY_ERROR);
  if (next === ledger) return;
  await local.writeState(JSON.stringify(next));
  ledger = next;
  publish();
}

function withDraft(id: string, update: (draft: ImportDraft) => ImportDraft): ImportLedger {
  return {
    ...ledger,
    entries: ledger.entries.map((draft) => (draft.id === id ? update(draft) : draft)),
  };
}

function cache(record: SocialImportRecord) {
  if (removedIds.has(record.id)) return;
  cloudVersion += 1;
  cloud.set(record.id, record);
  publish();
}

function scheduleRetry() {
  if (retryTimer || !active || !connected) return;
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    void sync();
  }, retryAfter);
  retryAfter = Math.min(retryAfter * 2, 60_000);
}

async function sync() {
  if (syncing || !active || !connected || !FEATURE_FLAGS.socialImportEnabled) return;
  const account = currentOwner();
  if (!account || account !== owner) return;
  const session = accountVersion;
  syncing = true;
  try {
    while (active && connected && session === accountVersion && account === currentOwner()) {
      const item = await serialize(async () => {
        const draft = ledger.entries.find(
          (entry) =>
            entry.owner === account &&
            (entry.pendingDeletionId || (entry.content && !deferred.has(entry.id))),
        );
        if (draft && !draft.attempted)
          await commit(withDraft(draft.id, (entry) => ({ ...entry, attempted: true })));
        return draft;
      });
      if (!item || session !== accountVersion || account !== currentOwner()) break;
      if (item.pendingDeletionId) {
        // n-plus-one-ok: drain each durable compensation for an independently accepted import.
        await getSocialImportService().remove(account, item.pendingDeletionId);
        await serialize(() => commit(withDraft(item.id, (entry) => finishDraft(entry, null))));
        continue;
      }
      if (!item.content) break;
      let record: SocialImportRecord | null;
      try {
        // n-plus-one-ok: each draft has its own stable server receipt.
        record = await getSocialImportService().save(account, item.id, item.content);
      } catch (error) {
        if (error instanceof SocialImportServiceError && error.code === "22023") {
          deferred.add(item.id);
          if (session === accountVersion)
            useImportView.setState({
              error: "One shared post could not sync. You can still view or remove its draft.",
            });
          continue;
        }
        throw error;
      }
      // A draft discarded during an in-flight save needs a compensating delete of its own row.
      // A dedup hit on an earlier share resolves to a different request ID.
      const latest = ledger.entries.find((entry) => entry.id === item.id);
      if (latest?.discarded && record?.localId === item.id) {
        // n-plus-one-ok: each discarded draft compensates only its own accepted request.
        await getSocialImportService().remove(account, record.id);
        record = null;
      }
      if (session !== accountVersion || account !== currentOwner()) break;
      await serialize(async () => {
        const draft = ledger.entries.find((entry) => entry.id === item.id);
        if (!draft?.content || (draft.discarded && !latest?.discarded)) return;
        await commit(
          withDraft(item.id, (entry) => finishDraft(entry, entry.discarded ? null : record)),
        );
        if (record && !draft.discarded && account === owner) cache(record);
      });
      retryAfter = 2000;
    }
  } catch {
    scheduleRetry();
  } finally {
    syncing = false;
    if (session !== accountVersion) void sync();
  }
}

async function drain() {
  const local = nativeInbox();
  if (!local?.readState) return;
  await serialize(async () => {
    await loadLedger(local);
    await commit(expireDrafts(ledger, Date.now()));
    intakeEnabled = Boolean(FEATURE_FLAGS.socialImportIntakeEnabled && (await local.isEnabled()));
    publish();
    if (!intakeEnabled) return;
    const account = currentOwner();
    await local.setOwner(account);
    const received = await local.read();
    const receivedIds = new Set(received.map((item) => item.id));
    let updated: ImportLedger = {
      ...ledger,
      entries: ledger.entries.map((entry) =>
        entry.awaitingNativeAck &&
        (entry.owner === account || !entry.owner) &&
        !receivedIds.has(entry.id)
          ? { ...entry, awaitingNativeAck: false }
          : entry,
      ),
    };
    const acknowledge: string[] = [];
    const knownIds = new Set(ledger.entries.map((entry) => entry.id));
    for (const item of received) {
      if (knownIds.has(item.id)) {
        acknowledge.push(item.id);
        continue;
      }
      if (!UUID.test(item.id) || !Number.isFinite(item.receivedAt)) continue;
      if (item.ownerAccountId && item.ownerAccountId !== account) continue;
      updated = makeRoom(updated, 1);
      if (updated.entries.length >= MAX_LOCAL_IMPORTS) {
        useImportView.setState({
          error:
            "Shared posts are waiting for space. Sync or remove some drafts, then reopen Hungry.",
        });
        break;
      }
      let entry: ImportDraft;
      try {
        entry = initialDraft(
          item.id,
          item.ownerAccountId,
          parseImportContent(item.text, undefined, true),
          item.receivedAt,
          true,
        );
      } catch {
        // Retain a reviewable receipt without retaining a rejected link or any credentials.
        entry = {
          id: item.id,
          owner: item.ownerAccountId,
          receivedAt: item.receivedAt,
          content: null,
          showPrompt: true,
          attempted: false,
          discarded: false,
          unsupported: true,
        };
      }
      updated.entries.push({ ...entry, awaitingNativeAck: true });
      knownIds.add(item.id);
      acknowledge.push(item.id);
    }
    await commit(updated);
    // n-plus-one-ok: each native file can be removed only after its contents are durably copied.
    for (const id of acknowledge) await local.acknowledge(id);
    if (acknowledge.length) {
      const cleared = new Set(acknowledge);
      await commit({
        ...ledger,
        entries: ledger.entries.map((entry) =>
          entry.awaitingNativeAck && cleared.has(entry.id)
            ? { ...entry, awaitingNativeAck: false }
            : entry,
        ),
      });
    }
  });
}

function scheduleDrain() {
  void drain()
    .catch(() => {
      reportFailure("read_drafts");
      useImportView.setState({ error: "Couldn’t open your shared drafts. Try reopening Hungry." });
    })
    .finally(() => {
      void sync();
    });
}

export function useStartSocialImport(isAuthReady: boolean) {
  useEffect(() => {
    if (!FEATURE_FLAGS.socialImportEnabled || !isAuthReady) return;
    active = AppState.currentState !== "background";
    switchOwner();
    scheduleDrain();

    const appState = AppState.addEventListener("change", (state) => {
      active = state === "active";
      if (active) scheduleDrain();
    });
    const native = DeviceEventEmitter.addListener("HungryShareInboxChanged", scheduleDrain);
    const connectivity = NetInfo.addEventListener((state) => {
      connected = state.isConnected !== false && state.isInternetReachable !== false;
      if (connected) void sync();
    });
    const identity = useSessionStore.subscribe(() => {
      if (currentOwner() === owner) return;
      switchOwner();
      scheduleDrain();
    });
    return () => {
      active = false;
      appState.remove();
      native.remove();
      connectivity();
      identity();
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = undefined;
    };
  }, [isAuthReady]);
}

async function readPage(append: boolean) {
  const account = requireOwner();
  if (useImportView.getState().loading || (append && !cursor)) return;
  const version = accountVersion;
  const cacheVersion = cloudVersion;
  let becameStale = false;
  useImportView.setState({ loading: true, error: null });
  try {
    const rows = await getSocialImportService().list(
      account,
      PAGE_SIZE,
      append ? cursor : undefined,
    );
    if (version !== accountVersion || account !== currentOwner()) return;
    if (cacheVersion !== cloudVersion) {
      becameStale = true;
      return;
    }
    if (!append) cloud.clear();
    for (const item of rows) cloud.set(item.id, item);
    cursor = rows.at(-1);
    useImportView.setState({ hasMore: rows.length === PAGE_SIZE });
    publish();
  } catch {
    if (version !== accountVersion) return;
    reportFailure("list");
    useImportView.setState({ error: LOADING_ERROR });
  } finally {
    if (version === accountVersion) {
      useImportView.setState({ loading: false });
      if (becameStale) void readPage(append);
    }
  }
}

async function save(input: string, note?: string) {
  const account = requireOwner();
  if (!intakeEnabled) throw new Error(READY_ERROR);
  const content = parseImportContent(input, note);
  await serialize(async () => {
    if (requireOwner() !== account) throw new Error(ACCOUNT_ERROR);
    const available = makeRoom(ledger, 1);
    if (available.entries.length >= MAX_LOCAL_IMPORTS)
      throw new Error("Your device has too many shared drafts.");
    const entry = initialDraft(randomUUID(), account, content, Date.now(), false);
    await commit({ ...available, entries: [...available.entries, entry] });
  });
  void sync();
}

async function updateSaved(account: string, record: SocialImportRecord) {
  if (!record.venueId) return;
  const version = accountVersion;
  const previous = useStallInteractionStore.getState().interactions[record.venueId];
  const stall = await getDataRepository().getStallInteraction?.(account, record.venueId);
  if (version !== accountVersion || account !== currentOwner() || stall?.userId !== account) return;
  useStallInteractionStore.setState((state) =>
    state.interactions[stall.stallId] === previous
      ? { interactions: { ...state.interactions, [stall.stallId]: stall } }
      : {},
  );
}

async function confirm(record: SocialImportRecord, venueId: string, dishId?: string) {
  const account = requireOwner();
  if (record.pending)
    throw new Error("This post is on your device. Connect to finish saving it first.");
  const initialDishIds = useProfileStore.getState().profile.favouriteDishIds;
  const version = accountVersion;
  try {
    const confirmed = await getSocialImportService().confirm(account, record, venueId, dishId);
    if (!confirmed) throw new Error("This shared post is no longer available.");
    if (version !== accountVersion || account !== currentOwner()) return;
    cache(confirmed);
    if (dishId && confirmed.revision > record.revision) {
      useProfileStore.setState((state) => {
        if (
          state.profile.id !== account ||
          state.profile.favouriteDishIds !== initialDishIds ||
          initialDishIds.includes(dishId)
        )
          return {};
        return {
          profile: {
            ...state.profile,
            favouriteDishIds: [...initialDishIds, dishId],
            stats: { ...state.profile.stats, favouritesCount: initialDishIds.length + 1 },
          },
        };
      });
    }
    void updateSaved(account, confirmed).catch(() => reportFailure("refresh_saved"));
  } catch (error) {
    if (error instanceof SocialImportServiceError && error.code === "40001") {
      const latest = await getSocialImportService().get(account, record.id);
      if (latest && account === currentOwner()) cache(latest);
      throw new Error("This shared post changed. Review the latest selection and try again.");
    }
    if (error instanceof SocialImportServiceError && ["22023", "23503"].includes(error.code)) {
      throw new Error("This place or dish is no longer available. Choose a current listing.");
    }
    throw error;
  }
}

async function remove(record: SocialImportRecord) {
  const account = requireOwner();
  if (!record.pending) await getSocialImportService().remove(account, record.id);
  await serialize(async () => {
    if (currentOwner() !== account) return;
    const entry = ledger.entries.find(
      (item) => item.owner === account && item.id === record.localId,
    );
    const pendingDeletionId =
      record.pending && entry?.ownsServerRecord ? entry.serverId : undefined;
    await commit({
      ...ledger,
      entries: ledger.entries.map((item) => {
        if (item.owner !== account || (item.id !== record.localId && item.serverId !== record.id))
          return item;
        return {
          ...item,
          content: record.pending && item.attempted && !deferred.has(item.id) ? item.content : null,
          pendingDeletionId,
          showPrompt: false,
          discarded: true,
          preview: undefined,
          unsupported: false,
        };
      }),
    });
    if (!record.pending || pendingDeletionId) removedIds.add(pendingDeletionId ?? record.id);
    cloudVersion += 1;
    cloud.delete(pendingDeletionId ?? record.id);
    publish();
  });
  void sync();
}

async function claim() {
  const account = requireOwner();
  const unclaimed = new Set(
    ledger.entries
      .filter((entry) => !entry.owner && (entry.content || entry.unsupported))
      .map((entry) => entry.id),
  );
  await serialize(async () => {
    if (requireOwner() !== account) throw new Error(ACCOUNT_ERROR);
    await commit({
      ...ledger,
      entries: ledger.entries.map((entry) =>
        !entry.owner && unclaimed.has(entry.id) ? { ...entry, owner: account } : entry,
      ),
    });
  });
  void sync();
}

async function dismissPrompt(
  batch = useImportView.getState().promptRecords as readonly SocialImportRecord[],
) {
  const account = requireOwner();
  const ids = new Set(batch.map((record) => record.id));
  const localIds = new Set(batch.map((record) => record.localId));
  const visible = new Set(
    ledger.entries
      .filter(
        (entry) =>
          entry.owner === account &&
          entry.showPrompt &&
          (localIds.has(entry.id) || (entry.serverId && ids.has(entry.serverId))),
      )
      .map((entry) => entry.id),
  );
  await serialize(async () => {
    if (currentOwner() !== account) return;
    await commit({
      ...ledger,
      entries: ledger.entries.map((entry) =>
        entry.owner === account && visible.has(entry.id)
          ? { ...entry, showPrompt: false, preview: undefined }
          : entry,
      ),
    });
  });
}

async function dismissClaim() {
  const account = requireOwner();
  const visible = new Set(
    ledger.entries.filter((entry) => !entry.owner && entry.showPrompt).map((entry) => entry.id),
  );
  await serialize(async () => {
    if (currentOwner() !== account) return;
    await commit({
      ...ledger,
      entries: ledger.entries.map((entry) =>
        !entry.owner && visible.has(entry.id) ? { ...entry, showPrompt: false } : entry,
      ),
    });
  });
}

const actions = {
  refresh: () => readPage(false),
  loadMore: () => readPage(true),
  save,
  confirm,
  remove,
  claim,
  dismissPrompt,
  dismissClaim,
};

export function useSocialImport() {
  const view = useImportView();
  const account = useSessionStore((state) =>
    state.isAuthenticated && state.isAuthReady && !state.signOutPending
      ? state.authenticatedUserId
      : null,
  );
  return {
    ...view,
    ...(account === view.owner ? {} : { ...EMPTY_VIEW, error: null }),
    ...actions,
    enabled: FEATURE_FLAGS.socialImportEnabled,
    intakeEnabled: account === view.owner && view.intakeEnabled,
  };
}
