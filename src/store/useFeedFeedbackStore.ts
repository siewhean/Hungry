import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  activeMutedFoodTypes,
  MUTE_FOOD_TYPE_MS,
  SESSION_ACTION_LIMIT,
  type MutedFoodType,
  type SessionAction,
  type SessionActionKind,
} from "@/features/discover/personalFeedback";
import { hungryPersistStorage } from "./persistStorage";

export const IMPRESSION_FATIGUE_WINDOW_MS = 48 * 60 * 60 * 1000;
export const IMPRESSION_COOLDOWN_MS = 5 * 60 * 1000;
export const MAX_RECENT_IMPRESSIONS = 120;
export const MAX_IMPRESSION_COUNT = 5;

export type DishImpressionRecord = {
  count: number;
  lastSeenAt: number;
};

type FeedFeedbackState = {
  /** Food types the diner asked to see less of (kept on the device for 30 days). */
  mutedFoodTypes: MutedFoodType[];
  /** What the diner did on Home in this app session. Never saved, so a new launch starts fresh. */
  sessionActions: SessionAction[];
  /** Popular dishes the diner pinned to Home, in the order they chose. */
  favouriteFoodStyleIds: string[];
  /** Recently shown Home dishes for 48h cross-session impression fatigue. */
  recentImpressions: Record<string, DishImpressionRecord>;
  recordSessionAction: (dishId: string, kind: SessionActionKind, now?: number) => void;
  recordRailImpressions: (dishIds: readonly string[], now?: number) => void;
  muteFoodType: (foodType: string, now?: number) => void;
  /** Pins a popular dish to Home (at the end), or unpins it when it is already pinned. */
  toggleFavouriteFoodStyle: (id: string) => void;
  _reset: () => void;
};

/**
 * Home feedback that is not a taste signal by itself: "Show less of this food", the dishes
 * touched in this visit, the popular dishes pinned to Home, and recent impressions for
 * cross-session variety.
 */
export const useFeedFeedbackStore = create<FeedFeedbackState>()(
  persist(
    (set) => ({
      mutedFoodTypes: [],
      sessionActions: [],
      recentImpressions: {},
      recordSessionAction: (dishId, kind, now = Date.now()) =>
        set((state) => ({
          sessionActions: [...state.sessionActions, { dishId, kind, at: now }].slice(
            -SESSION_ACTION_LIMIT,
          ),
        })),
      recordRailImpressions: (dishIds, now = Date.now()) => {
        const unique = [...new Set(dishIds.map((id) => id.trim()).filter(Boolean))];
        if (unique.length === 0) return;
        set((state) => {
          const cutoff = now - IMPRESSION_FATIGUE_WINDOW_MS;
          const next: Record<string, DishImpressionRecord> = {};
          for (const [id, record] of Object.entries(state.recentImpressions)) {
            if (record.lastSeenAt >= cutoff) {
              next[id] = record;
            }
          }
          for (const dishId of unique) {
            const existing = next[dishId];
            if (existing && now - existing.lastSeenAt < IMPRESSION_COOLDOWN_MS) {
              continue;
            }
            next[dishId] = {
              count: Math.min(MAX_IMPRESSION_COUNT, (existing?.count ?? 0) + 1),
              lastSeenAt: now,
            };
          }
          const entries = Object.entries(next);
          if (entries.length > MAX_RECENT_IMPRESSIONS) {
            entries.sort((a, b) => b[1].lastSeenAt - a[1].lastSeenAt);
            return {
              recentImpressions: Object.fromEntries(entries.slice(0, MAX_RECENT_IMPRESSIONS)),
            };
          }
          return { recentImpressions: next };
        });
      },
      muteFoodType: (foodType, now = Date.now()) => {
        const normalized = foodType.trim().toLowerCase();
        if (!normalized) return;
        set((state) => ({
          mutedFoodTypes: [
            ...activeMutedFoodTypes(state.mutedFoodTypes, now).filter(
              (item) => item.foodType !== normalized,
            ),
            { foodType: normalized, until: now + MUTE_FOOD_TYPE_MS },
          ],
        }));
      },
      favouriteFoodStyleIds: [],
      toggleFavouriteFoodStyle: (id) =>
        set((state) => ({
          favouriteFoodStyleIds: state.favouriteFoodStyleIds.includes(id)
            ? state.favouriteFoodStyleIds.filter((item) => item !== id)
            : [...state.favouriteFoodStyleIds, id],
        })),
      _reset: () =>
        set({
          mutedFoodTypes: [],
          sessionActions: [],
          favouriteFoodStyleIds: [],
          recentImpressions: {},
        }),
    }),
    {
      name: "hungry-feed-feedback-v1",
      storage: hungryPersistStorage,
      partialize: (state) => ({
        mutedFoodTypes: state.mutedFoodTypes,
        favouriteFoodStyleIds: state.favouriteFoodStyleIds,
        recentImpressions: state.recentImpressions,
      }),
    },
  ),
);
