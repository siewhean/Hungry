// One request for identical reads that overlap. Several screens (or one screen rendering twice)
// can ask for the same thing while the first answer is still on its way; they now share that
// answer instead of each sending the request. The entry is dropped the moment the request ends,
// so nothing is cached: the next read after it finishes is a fresh request.
//
// Two guards keep a share from doing harm:
// - Shares are kept per Supabase client, so a new sign-in (a new client) never joins a request
//   that was made for the old one.
// - A request that has been out longer than SHARE_WINDOW_MS is not joined any more. A stalled
//   phone request can hang, and a later screen must start its own instead of waiting on it.

import { RequestAbortedError } from "@/lib/services/requestAborted";

const SHARE_WINDOW_MS = 10_000;

interface Entry {
  request: Promise<unknown>;
  startedAt: number;
}

let pendingByClient = new WeakMap<object, Map<string, Entry>>();
let abortableByClient = new WeakMap<object, Map<string, AbortableEntry>>();

/** Forget every shared request. Tests call this so a read one test left hanging is not joined by the next. */
export function resetSharedReads(): void {
  pendingByClient = new WeakMap();
  abortableByClient = new WeakMap();
}

export function shareInFlight<T>(
  scope: object | null | undefined,
  key: string,
  start: () => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  if (!scope) return start();
  let pending = pendingByClient.get(scope);
  if (!pending) {
    pending = new Map();
    pendingByClient.set(scope, pending);
  }
  const existing = pending.get(key);
  if (existing && now() - existing.startedAt < SHARE_WINDOW_MS) {
    return existing.request as Promise<T>;
  }
  const entries = pending;
  const request: Promise<T> = start().finally(() => {
    if (entries.get(key)?.request === request) entries.delete(key);
  });
  entries.set(key, { request, startedAt: now() });
  return request;
}

/**
 * Later reads for this key send their own request instead of joining the one on its way, for
 * when what it reads has just been changed. Whoever already joined still gets its answer.
 */
export function stopSharingRead(scope: object, key: string): void {
  pendingByClient.get(scope)?.delete(key);
}

interface AbortableEntry {
  request: Promise<unknown>;
  startedAt: number;
  /** Only a request started for a caller that can call it off can itself be cancelled. */
  controller?: AbortController;
  /** Callers with a signal still waiting on the answer. */
  waiting: number;
  /** A caller without a signal shares it: the request runs to the end whatever the others do. */
  pinned: boolean;
}

/**
 * shareInFlight for reads a caller may call off (a typeahead read for text typed past). Overlapping
 * identical reads still share one request, with the same per-client scope and share window.
 *
 * - A caller whose signal fires gets RequestAbortedError at once; the others are not touched.
 * - The request itself is cancelled (its own signal fires) only when every caller waiting on it
 *   has called off and none joined without a signal. It then leaves the map at once, so the next
 *   identical read starts a fresh request instead of joining one that is being torn down.
 * - A caller without a signal (the results page) is never handed a cancellation: once it joins,
 *   the request runs to the end and that caller gets its answer.
 *
 * `start` gets a signal only when the first caller had one, so a read nobody can call off goes
 * out exactly as it did before.
 */
export function shareAbortableInFlight<T>(
  scope: object | null | undefined,
  key: string,
  start: (signal: AbortSignal | undefined) => Promise<T>,
  signal?: AbortSignal,
  now: () => number = Date.now,
): Promise<T> {
  if (signal?.aborted) return Promise.reject(new RequestAbortedError());
  if (!scope) return start(signal);
  let pending = abortableByClient.get(scope);
  if (!pending) {
    pending = new Map();
    abortableByClient.set(scope, pending);
  }
  const entries = pending;
  let entry = entries.get(key);
  if (!entry || now() - entry.startedAt >= SHARE_WINDOW_MS) {
    const controller = signal ? new AbortController() : undefined;
    const fresh: AbortableEntry = {
      request: Promise.resolve(),
      startedAt: now(),
      controller,
      waiting: 0,
      pinned: !signal,
    };
    fresh.request = start(controller?.signal).finally(() => {
      if (entries.get(key) === fresh) entries.delete(key);
    });
    // Each caller handles the outcome on its own; a request every caller left must not surface
    // as an unhandled rejection.
    fresh.request.catch(() => undefined);
    entries.set(key, fresh);
    entry = fresh;
  }
  if (!signal) {
    entry.pinned = true;
    return entry.request as Promise<T>;
  }
  return followAbortable<T>(entry, signal, () => {
    if (entries.get(key) === entry) entries.delete(key);
  });
}

function followAbortable<T>(
  entry: AbortableEntry,
  signal: AbortSignal,
  forget: () => void,
): Promise<T> {
  entry.waiting += 1;
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const leave = () => {
      settled = true;
      entry.waiting -= 1;
      signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      leave();
      if (entry.waiting === 0 && !entry.pinned) {
        forget();
        entry.controller?.abort();
      }
      reject(new RequestAbortedError());
    };
    signal.addEventListener("abort", onAbort);
    entry.request.then(
      (value) => {
        if (settled) return;
        leave();
        resolve(value as T);
      },
      (error: unknown) => {
        if (settled) return;
        leave();
        reject(error);
      },
    );
  });
}
