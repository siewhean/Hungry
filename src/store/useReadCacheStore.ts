import { create } from "zustand";
import { persist } from "zustand/middleware";

import { hungryPersistStorage } from "./persistStorage";

/**
 * The last answer of a few slow reads (Reviews first page, your own reviews and counts,
 * followers and following), kept on the phone. A screen shows the remembered answer the moment
 * it opens and asks the server again in the background, so a tab never opens on a blank
 * skeleton while the request travels. Keys name the account (see readCacheKey) and every key is
 * dropped on sign-out. Nothing here is read as a source of truth: the fresh answer replaces it.
 */
export const READ_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const READ_CACHE_MAX_ENTRIES = 24;

interface CachedRead {
  at: number;
  value: unknown;
}

interface ReadCacheState {
  entries: Record<string, CachedRead>;
  remember: (key: string, value: unknown, now?: number) => void;
  forget: (key: string) => void;
  clear: () => void;
}

/** Keeps the newest entries when more than the cap are stored. */
export function pruneReadCache(
  entries: Record<string, CachedRead>,
  now: number,
): Record<string, CachedRead> {
  const live = Object.entries(entries).filter(
    ([, entry]) => now - entry.at < READ_CACHE_MAX_AGE_MS,
  );
  live.sort((a, b) => b[1].at - a[1].at);
  return Object.fromEntries(live.slice(0, READ_CACHE_MAX_ENTRIES));
}

export const useReadCacheStore = create<ReadCacheState>()(
  persist(
    (set) => ({
      entries: {},
      remember: (key, value, now = Date.now()) =>
        set((state) => ({
          entries: pruneReadCache({ ...state.entries, [key]: { at: now, value } }, now),
        })),
      forget: (key) =>
        set((state) => {
          if (!(key in state.entries)) return state;
          const { [key]: _removed, ...rest } = state.entries;
          return { entries: rest };
        }),
      clear: () => set({ entries: {} }),
    }),
    {
      name: "hungry-read-cache-v1",
      version: 1,
      storage: hungryPersistStorage,
      partialize: (state) => ({ entries: state.entries }),
    },
  ),
);

/** `account` is the signed-in profile id, or "guest". */
export function readCacheKey(account: string | null | undefined, name: string): string {
  return `${account || "guest"}:${name}`;
}

/** The remembered answer for `key` and when it was stored, or undefined when none is kept. */
export function peekCachedRead<T>(
  key: string,
  now: number = Date.now(),
): { value: T; at: number } | undefined {
  const entry = useReadCacheStore.getState().entries[key];
  if (!entry || now - entry.at >= READ_CACHE_MAX_AGE_MS) return undefined;
  return { value: entry.value as T, at: entry.at };
}

export function rememberCachedRead(key: string, value: unknown): void {
  useReadCacheStore.getState().remember(key, value);
}

export function forgetCachedRead(key: string): void {
  useReadCacheStore.getState().forget(key);
}

/** Sign-out and account switches: no remembered answer is shown to the next account. */
export function clearCachedReads(): void {
  useReadCacheStore.getState().clear();
}
