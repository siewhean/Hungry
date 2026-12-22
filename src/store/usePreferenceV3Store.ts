import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
  applyPreferenceFeedback,
  clearDislikedDish,
  createInitialPreferenceStateV3,
  removeAxisPenalty,
  removeAvoidedToken,
  removePenalizedFamily,
  seedPreferencesFromInput,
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

interface PreferenceV3StoreState {
  ownerUserId: string | null;
  state: PreferenceStateV3;
  recordFeedback: (
    dish: PreferenceDishInput,
    feedback: { action: PreferenceAction; reason?: DislikeReason; avoidTokens?: string[] },
  ) => PreferenceStateV3;
  seedFromPreferences: (input: NaturalPreferenceSeed) => PreferenceStateV3;
  clearDishDislike: (dishId: string) => void;
  removeAvoidToken: (tokenKey: string) => void;
  removeAvoidFamily: (familyKey: string) => void;
  removeAxisLimit: (axisKey: AxisPenaltyKey) => void;
  resetPreferences: () => void;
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
        state: createInitialPreferenceStateV3(),

        recordFeedback: (dish, feedback) => {
          const base = resolveOwnerState();
          const next = applyPreferenceFeedback(base, dish, feedback);
          set({ ownerUserId: currentProfileId(), state: next });
          if (feedback.action === "snooze") {
            useFeedFeedbackStore.getState().snoozeDishForToday(dish.id);
          }
          return next;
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

        resetPreferences: () => {
          set({
            ownerUserId: currentProfileId(),
            state: createInitialPreferenceStateV3(),
          });
        },
      };
    },
    {
      name: "hungry-preference-v3-v1",
      storage: hungryPersistStorage,
      partialize: (store) => ({
        ownerUserId: store.ownerUserId,
        state: store.state,
      }),
    },
  ),
);
