import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { PlanId } from "@/features/paywall/hungryPlusCatalog";
import { hungryPersistStorage } from "./persistStorage";

export const HUNGRY_PLUS_TOUR_TOTAL_STEPS = 6;

interface HungryPlusState {
  isMember: boolean;
  planId: PlanId | null;
  isBetaPass: boolean;
  memberSince: string | null;
  claimedDropIds: string[];
  tourActive: boolean;
  tourStep: number;
  tourCompleted: boolean;
  activateBetaPass: (planId: PlanId) => void;
  syncRevenueCatEntitlement: (active: boolean, planId?: PlanId | null) => void;
  claimMonthlyDrop: (dropId: string) => void;
  startTour: () => void;
  advanceTour: () => void;
  completeTour: () => void;
  dismissTour: () => void;
  reset: () => void;
}

const initialState = {
  isMember: false,
  planId: null as PlanId | null,
  isBetaPass: false,
  memberSince: null as string | null,
  claimedDropIds: [] as string[],
  tourActive: false,
  tourStep: 0,
  tourCompleted: false,
};

export const useHungryPlusStore = create<HungryPlusState>()(
  persist(
    (set, get) => ({
      ...initialState,
      activateBetaPass: (planId) =>
        set((state) => ({
          isMember: true,
          planId,
          isBetaPass: true,
          memberSince: state.memberSince ?? new Date().toISOString(),
        })),
      syncRevenueCatEntitlement: (active, planId) =>
        set((state) => {
          if (active) {
            return {
              isMember: true,
              isBetaPass: false,
              planId: planId ?? state.planId ?? "yearly",
              memberSince: state.memberSince ?? new Date().toISOString(),
            };
          }
          if (state.isBetaPass) {
            return state;
          }
          return {
            isMember: false,
            planId: null,
          };
        }),
      claimMonthlyDrop: (dropId) => {
        if (!dropId) return;
        const current = get().claimedDropIds;
        if (current.includes(dropId)) return;
        set({ claimedDropIds: [...current, dropId] });
      },
      startTour: () => set({ tourActive: true, tourStep: 0 }),
      advanceTour: () => {
        const next = get().tourStep + 1;
        if (next >= HUNGRY_PLUS_TOUR_TOTAL_STEPS) {
          set({ tourActive: false, tourStep: 0, tourCompleted: true });
          return;
        }
        set({ tourStep: next });
      },
      completeTour: () => set({ tourActive: false, tourStep: 0, tourCompleted: true }),
      dismissTour: () => set({ tourActive: false }),
      reset: () => set(initialState),
    }),
    {
      name: "hungry-plus-state-v1",
      storage: hungryPersistStorage,
      partialize: (state) => ({
        isMember: state.isMember,
        planId: state.planId,
        isBetaPass: state.isBetaPass,
        memberSince: state.memberSince,
        claimedDropIds: state.claimedDropIds,
        tourCompleted: state.tourCompleted,
      }),
    },
  ),
);
