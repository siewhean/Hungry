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
  /** When Home was last on screen (ms since epoch). Not saved. */
  lastSeenAt: number;
  /** Home came into view: a long gap away starts a new visit with a fresh seed. */
  beginVisit: (now?: number) => void;
  /** Home went out of view. */
  endVisit: (now?: number) => void;
  /** A pull to refresh: a fresh seed now, and what was just shown is pushed back. */
  reshuffle: () => void;
  /** Remembers the dishes on screen, for the next visit. Does not change this visit. */
  recordShown: (dishIds: readonly string[]) => void;
}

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
      lastSeenAt: Date.now(),
      beginVisit: (now = Date.now()) => {
        const { lastSeenAt, recentShownIds } = get();
        if (now - lastSeenAt <= VISIT_GAP_MS) return;
        set({ seed: newVarietySeed(), avoidIds: recentShownIds, lastSeenAt: now });
      },
      endVisit: (now = Date.now()) => set({ lastSeenAt: now }),
      reshuffle: () => set((state) => ({ seed: newVarietySeed(), avoidIds: state.recentShownIds })),
      recordShown: (dishIds) => {
        if (dishIds.length === 0) return;
        const next = rememberShown(get().recentShownIds, dishIds);
        const current = get().recentShownIds;
        if (next.length === current.length && next.every((id, index) => id === current[index])) {
          return;
        }
        set({ recentShownIds: next });
      },
    }),
    {
      name: "hungry-home-variety-v1",
      storage: hungryPersistStorage,
      partialize: (state) => ({ recentShownIds: state.recentShownIds }),
      // A launch starts a visit: what was shown last time is what gets pushed back.
      merge: (persisted, current) => {
        const recent = (persisted as Partial<HomeVarietyState> | undefined)?.recentShownIds ?? [];
        return { ...current, recentShownIds: recent, avoidIds: recent };
      },
    },
  ),
);
