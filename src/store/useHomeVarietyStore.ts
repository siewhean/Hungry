import { create } from "zustand";
import { persist } from "zustand/middleware";

import { newVarietySeed, rememberShown, VISIT_GAP_MS } from "@/features/discover/homeVariety";
import { hungryPersistStorage } from "./persistStorage";

interface HomeVarietyState {
  /** Deals this visit's variety (see homeVariety.ts). 0 means no variety. Not saved. */
  seed: number;
  /** Dishes shown on earlier visits, pushed back this visit. Fixed for the visit. Not saved. */
  avoidIds: readonly string[];
  /** Dishes Home has shown lately, newest first. Saved on this phone. */
  recentShownIds: readonly string[];
  /** Confirmed meals eaten (dishId -> epoch ms) for recency cooldown. Saved on this phone. */
  recentlyEatenByDishId: Readonly<Record<string, number>>;
  /** Count of distinct slates where a dish appeared without being opened. Not saved. */
  repeatedSkipCounts: Readonly<Record<string, number>>;
  /** When Home was last on screen (ms since epoch). Not saved. */
  lastSeenAt: number;
  /** Increments on each explicit refresh so Home switches into strict unseen-first rotation. */
  refreshEpoch: number;
  /** Home came into view: a long gap away starts a new visit with a fresh seed. */
  beginVisit: (now?: number) => void;
  /** Home went out of view. */
  endVisit: (now?: number) => void;
  /** A pull or tap to refresh: records just-shown dishes immediately, deals a fresh seed, and bumps epoch. */
  reshuffle: (justShownIds?: readonly string[]) => void;
  /** Remembers the dishes on screen, for the next visit. Does not change this visit. */
  recordShown: (dishIds: readonly string[]) => void;
  /** Marks a meal as actually consumed (Try/VisitCheckIn confirm) for recency cooldown. */
  recordMealEaten: (dishId: string, now?: number) => void;
  /** Records a repeated-skip increment for soft demotion after 3+ skipped slates. */
  recordRepeatedSkip: (dishId: string, count: number) => void;
  /** Clears a dish's skip count once the user opens it. */
  clearRepeatedSkip: (dishId: string) => void;
  /** Clears recommendation history and temporary cooldowns on user request. */
  clearHistory: () => void;
}

const RECENTLY_EATEN_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Keeps Home's dishes from being the same every time: a seed that stays put during a visit and
 * changes on the next, and a short memory of what was shown last so it moves down the rails.
 */
export const useHomeVarietyStore = create<HomeVarietyState>()(
  persist(
    (set, get) => ({
      seed: newVarietySeed(),
      avoidIds: [],
      recentShownIds: [],
      recentlyEatenByDishId: {},
      repeatedSkipCounts: {},
      lastSeenAt: Date.now(),
      refreshEpoch: 0,
      beginVisit: (now = Date.now()) => {
        const { lastSeenAt, recentShownIds } = get();
        if (now - lastSeenAt <= VISIT_GAP_MS) return;
        set({ seed: newVarietySeed(), avoidIds: recentShownIds, lastSeenAt: now });
      },
      endVisit: (now = Date.now()) => set({ lastSeenAt: now }),
      reshuffle: (justShownIds) =>
        set((state) => {
          const nextRecent =
            justShownIds && justShownIds.length > 0
              ? rememberShown(state.recentShownIds, justShownIds)
              : state.recentShownIds;
          return {
            seed: newVarietySeed(),
            recentShownIds: nextRecent,
            avoidIds: nextRecent,
            refreshEpoch: state.refreshEpoch + 1,
          };
        }),
      recordShown: (dishIds) => {
        if (dishIds.length === 0) return;
        const next = rememberShown(get().recentShownIds, dishIds);
        const current = get().recentShownIds;
        if (next.length === current.length && next.every((id, index) => id === current[index])) {
          return;
        }
        set({ recentShownIds: next });
      },
      recordMealEaten: (dishId, now = Date.now()) => {
        if (!dishId) return;
        set((state) => {
          const pruned: Record<string, number> = {};
          for (const [id, at] of Object.entries(state.recentlyEatenByDishId)) {
            if (typeof at === "number" && now - at <= RECENTLY_EATEN_RETENTION_MS) {
              pruned[id] = at;
            }
          }
          pruned[dishId] = now;
          return { recentlyEatenByDishId: pruned };
        });
      },
      recordRepeatedSkip: (dishId, count) => {
        if (!dishId || count <= 0) return;
        set((state) => {
          if ((state.repeatedSkipCounts[dishId] ?? 0) === count) return state;
          return {
            repeatedSkipCounts: {
              ...state.repeatedSkipCounts,
              [dishId]: count,
            },
          };
        });
      },
      clearRepeatedSkip: (dishId) => {
        if (!dishId) return;
        set((state) => {
          if (!(dishId in state.repeatedSkipCounts)) return state;
          const next = { ...state.repeatedSkipCounts };
          delete next[dishId];
          return { repeatedSkipCounts: next };
        });
      },
      clearHistory: () => {
        set({
          seed: newVarietySeed(),
          avoidIds: [],
          recentShownIds: [],
          recentlyEatenByDishId: {},
          repeatedSkipCounts: {},
          refreshEpoch: 0,
        });
      },
    }),
    {
      name: "hungry-home-variety-v1",
      storage: hungryPersistStorage,
      partialize: (state) => ({
        recentShownIds: state.recentShownIds,
        recentlyEatenByDishId: state.recentlyEatenByDishId,
      }),
      // A launch starts a visit: what was shown last time is what gets pushed back.
      merge: (persisted, current) => {
        const saved = persisted as Partial<HomeVarietyState> | undefined;
        const recent = saved?.recentShownIds ?? [];
        const eaten = saved?.recentlyEatenByDishId ?? {};
        return {
          ...current,
          recentShownIds: recent,
          avoidIds: recent,
          recentlyEatenByDishId: eaten,
        };
      },
    },
  ),
);
