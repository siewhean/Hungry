import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  applyPreferenceFeedback,
  clearDislikedDish,
  clearTemporaryCooldowns,
  createInitialPreferenceStateV3,
  removeAxisPenalty,
  removeAvoidedToken,
  removePenalizedFamily,
  seedPreferencesFromInput,
  undoLastFeedback,
  type AxisPenaltyKey,
  type DislikeReason,
  type NaturalPreferenceSeed,
  type PreferenceAction,
  type PreferenceDishInput,
  type PreferenceStateV3,
} from "@/lib/ai/preferenceEngineV3";
import { hungryPersistStorage } from "./persistStorage";
import { useFeedFeedbackStore } from "./useFeedFeedbackStore";

function currentProfileId(): string | null {
  try {
    const { useProfileStore } = require("./useProfileStore") as typeof import("./useProfileStore");
    return useProfileStore.getState().profile?.id ?? null;
  } catch {
    return null;
  }
}

export interface PreferenceV3StoreState {
  ownerUserId: string | null;
  learningEnabledByOwner: Record<string, boolean>;
  learningEnabled: boolean;
  state: PreferenceStateV3;
  setLearningEnabled: (enabled: boolean) => void;
  recordFeedback: (
    dish: PreferenceDishInput,
    feedback: {
      action: PreferenceAction;
      reason?: DislikeReason;
      avoidTokens?: string[];
      slot?: string;
    },
  ) => PreferenceStateV3;
  undoLastFeedback: () => PreferenceStateV3;
  clearRecommendationHistory: () => void;
  seedFromPreferences: (input: NaturalPreferenceSeed) => PreferenceStateV3;
  clearDishDislike: (dishId: string) => void;
  removeAvoidToken: (tokenKey: string) => void;
  removeAvoidFamily: (familyKey: string) => void;
  removeAxisLimit: (axisKey: AxisPenaltyKey) => void;
  /** Transfers guest-captured onboarding preferences to the newly authenticated user id. */
  adoptGuestPreferences: (userId: string) => void;
  resetPreferences: () => void;
}

/** One shared object, so a mismatched owner does not re-render its subscribers. */
const UNOWNED_PREFERENCE_STATE: PreferenceStateV3 = createInitialPreferenceStateV3();

/**
 * Reads the preferences only when they belong to `profileId`. Anyone else gets the initial state,
 * so one account never sees or is ranked by another account's likes, dislikes and avoids.
 */
export function selectPreferencesOwnedBy(profileId: string | null | undefined) {
  return ({ ownerUserId, state }: Pick<PreferenceV3StoreState, "ownerUserId" | "state">) =>
    ownerUserId === (profileId ?? null) ? state : UNOWNED_PREFERENCE_STATE;
}

export const usePreferenceV3Store = create<PreferenceV3StoreState>()(
  persist(
    (set, get) => {
      const resolveOwnerState = (): PreferenceStateV3 => {
        const userId = currentProfileId();
        if (get().ownerUserId === userId) return get().state;
        const fresh = createInitialPreferenceStateV3();
        set({ ownerUserId: userId, state: fresh });
        return fresh;
      };

      return {
        ownerUserId: null,
        learningEnabledByOwner: {},
        learningEnabled: true,
        state: createInitialPreferenceStateV3(),

        setLearningEnabled: (enabled) => {
          const userId = currentProfileId() ?? "guest";
          set((prev) => ({
            learningEnabled: enabled,
            learningEnabledByOwner: {
              ...prev.learningEnabledByOwner,
              [userId]: enabled,
            },
          }));
        },

        recordFeedback: (dish, feedback) => {
          const userId = currentProfileId() ?? "guest";
          const enabled = get().learningEnabledByOwner[userId] ?? get().learningEnabled;
          const base = resolveOwnerState();
          // When behavioural learning is disabled, skip passive/positive learning updates
          // while still honoring explicit dislike/snooze/dietary rejections.
          if (!enabled && feedback.action !== "dislike" && feedback.action !== "snooze") {
            return base;
          }
          const next = applyPreferenceFeedback(base, dish, feedback);
          set({ ownerUserId: currentProfileId(), state: next });
          if (feedback.action === "snooze") {
            useFeedFeedbackStore.getState().snoozeDishForToday(dish.id);
          }
          return next;
        },

        undoLastFeedback: () => {
          const base = resolveOwnerState();
          const next = undoLastFeedback(base);
          set({ ownerUserId: currentProfileId(), state: next });
          return next;
        },

        clearRecommendationHistory: () => {
          const base = resolveOwnerState();
          const next = clearTemporaryCooldowns(base);
          set({
            ownerUserId: currentProfileId(),
            state: { ...next, history: [], previousSnapshot: undefined },
          });
          try {
            const { useHomeVarietyStore } =
              require("./useHomeVarietyStore") as typeof import("./useHomeVarietyStore");
            useHomeVarietyStore.getState().clearHistory?.();
          } catch {
            // noop
          }
        },

        seedFromPreferences: (input) => {
          const base = resolveOwnerState();
          const next = seedPreferencesFromInput(base, input);
          set({ ownerUserId: currentProfileId(), state: next });
          return next;
        },

        clearDishDislike: (dishId) => {
          const base = resolveOwnerState();
          set({ state: clearDislikedDish(base, dishId) });
        },

        removeAvoidToken: (tokenKey) => {
          const base = resolveOwnerState();
          set({ state: removeAvoidedToken(base, tokenKey) });
        },

        removeAvoidFamily: (familyKey) => {
          const base = resolveOwnerState();
          set({ state: removePenalizedFamily(base, familyKey) });
        },

        removeAxisLimit: (axisKey) => {
          const base = resolveOwnerState();
          set({ state: removeAxisPenalty(base, axisKey) });
        },

        adoptGuestPreferences: (userId) => {
          const { ownerUserId, state } = get();
          if (ownerUserId !== null && ownerUserId !== "guest-user") return;
          const hasSignals =
            state.updateCount > 0 ||
            Object.keys(state.penalties.avoidedTokens).length > 0 ||
            Object.keys(state.penalties.dislikedDishIds).length > 0 ||
            state.likedDishIds.length > 0;
          if (hasSignals) {
            set({ ownerUserId: userId });
          }
        },

        resetPreferences: () => {
          set({ ownerUserId: null, state: createInitialPreferenceStateV3() });
        },
      };
    },
    {
      name: "hungry-preference-v3-v1",
      storage: hungryPersistStorage,
      partialize: (store) => ({
        ownerUserId: store.ownerUserId,
        learningEnabledByOwner: store.learningEnabledByOwner,
        learningEnabled: store.learningEnabled,
        state: store.state,
      }),
    },
  ),
);
