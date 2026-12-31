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
import { nextSingaporeMealBoundaryMs } from "@/features/discover/mealTime";
import { SESSION_INTENT_MAX_AGE_MS, type SessionIntentSignal } from "@/lib/ai/searchIntentVector";
import { useUIStore } from "./useUIStore";
import { hungryPersistStorage } from "./persistStorage";

export const IMPRESSION_FATIGUE_WINDOW_MS = 48 * 60 * 60 * 1000;
export const IMPRESSION_COOLDOWN_MS = 5 * 60 * 1000;
export const MAX_RECENT_IMPRESSIONS = 120;
export const MAX_IMPRESSION_COUNT = 5;
export const MAX_SESSION_INTENTS = 20;
export const SNOOZE_DISH_MS = 24 * 60 * 60 * 1000;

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
  /** Short-term search/click intent signals (24h half-life, gated on allowSearchHistory). */
  sessionIntents: SessionIntentSignal[];
  /** Dishes snoozed with "Not today" or "Not feeling this meal" (dishId -> expiry timestamp). */
  snoozedDishIds: Record<string, number>;
  /** Tracks whether a dish snooze expires at the next SGT meal boundary or after 24h. */
  snoozeScopeByDishId: Record<string, "this_meal" | "today_24h">;
  recordSessionAction: (dishId: string, kind: SessionActionKind, now?: number) => void;
  recordRailImpressions: (dishIds: readonly string[], now?: number) => void;
  recordSearchIntent: (
    signal: Omit<SessionIntentSignal, "id" | "createdAt"> & { createdAt?: string },
  ) => void;
  clearSessionIntents: () => void;
  snoozeDishForToday: (dishId: string, now?: number) => void;
  snoozeDishForThisMeal: (dishId: string, now?: number) => void;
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
      sessionIntents: [],
      snoozedDishIds: {},
      snoozeScopeByDishId: {},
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
      recordSearchIntent: (signal) => {
        if (!useUIStore.getState().allowSearchHistory) return;
        const createdAt = signal.createdAt ?? new Date().toISOString();
        const nowMs = Date.parse(createdAt) || Date.now();
        set((state) => {
          const fresh = state.sessionIntents.filter((item) => {
            const t = Date.parse(item.createdAt);
            return Number.isFinite(t) && nowMs - t <= SESSION_INTENT_MAX_AGE_MS;
          });
          const nextSignal: SessionIntentSignal = {
            ...signal,
            id: `si-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            createdAt,
          };
          return {
            sessionIntents: [...fresh, nextSignal].slice(-MAX_SESSION_INTENTS),
          };
        });
      },
      clearSessionIntents: () => set({ sessionIntents: [] }),
      snoozeDishForToday: (dishId, now = Date.now()) => {
        const trimmed = dishId.trim();
        if (!trimmed) return;
        set((state) => {
          const active: Record<string, number> = {};
          const scopes: Record<string, "this_meal" | "today_24h"> = {};
          for (const [id, until] of Object.entries(state.snoozedDishIds)) {
            if (until > now) {
              active[id] = until;
              if (state.snoozeScopeByDishId[id]) scopes[id] = state.snoozeScopeByDishId[id];
            }
          }
          active[trimmed] = now + SNOOZE_DISH_MS;
          scopes[trimmed] = "today_24h";
          return { snoozedDishIds: active, snoozeScopeByDishId: scopes };
        });
      },
      snoozeDishForThisMeal: (dishId, now = Date.now()) => {
        const trimmed = dishId.trim();
        if (!trimmed) return;
        set((state) => {
          const active: Record<string, number> = {};
          const scopes: Record<string, "this_meal" | "today_24h"> = {};
          for (const [id, until] of Object.entries(state.snoozedDishIds)) {
            if (until > now) {
              active[id] = until;
              if (state.snoozeScopeByDishId[id]) scopes[id] = state.snoozeScopeByDishId[id];
            }
          }
          active[trimmed] = nextSingaporeMealBoundaryMs(now);
          scopes[trimmed] = "this_meal";
          return { snoozedDishIds: active, snoozeScopeByDishId: scopes };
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
          sessionIntents: [],
          snoozedDishIds: {},
          snoozeScopeByDishId: {},
        }),
    }),
    {
      name: "hungry-feed-feedback-v1",
      storage: hungryPersistStorage,
      partialize: (state) => ({
        mutedFoodTypes: state.mutedFoodTypes,
        favouriteFoodStyleIds: state.favouriteFoodStyleIds,
        recentImpressions: state.recentImpressions,
        sessionIntents: state.sessionIntents,
        snoozedDishIds: state.snoozedDishIds,
        snoozeScopeByDishId: state.snoozeScopeByDishId,
      }),
    },
  ),
);
