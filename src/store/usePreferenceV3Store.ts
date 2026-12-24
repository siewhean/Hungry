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

export interface PreferenceV3StoreState {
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
        state: store.state,
      }),
    },
  ),
);
