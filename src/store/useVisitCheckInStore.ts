import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { TasteVector } from "@/types/domain";
import { hungryPersistStorage } from "./persistStorage";

export const VISIT_CHECKIN_MIN_MS = 2 * 60 * 60 * 1000;
export const VISIT_CHECKIN_MAX_MS = 24 * 60 * 60 * 1000;

export interface PendingVisitCheckIn {
  dishId: string;
  venueId: string;
  dishName: string;
  venueName: string;
  category?: string;
  tags?: string[];
  tasteVector?: TasteVector;
  tappedAt: number;
}

interface VisitCheckInState {
  pendingVisit: PendingVisitCheckIn | null;
  recordDirectionsTap: (visit: Omit<PendingVisitCheckIn, "tappedAt">, now?: number) => void;
  dismissVisitCheckIn: () => void;
  completeVisitCheckIn: () => void;
  reset: () => void;
}

export function isVisitCheckInDue(
  visit: PendingVisitCheckIn | null,
  now: number = Date.now(),
): boolean {
  if (!visit) return false;
  const elapsed = now - visit.tappedAt;
  return elapsed >= VISIT_CHECKIN_MIN_MS && elapsed <= VISIT_CHECKIN_MAX_MS;
}

export const useVisitCheckInStore = create<VisitCheckInState>()(
  persist(
    (set) => ({
      pendingVisit: null,
      recordDirectionsTap: (visit, now = Date.now()) =>
        set({
          pendingVisit: {
            ...visit,
            tappedAt: now,
          },
        }),
      dismissVisitCheckIn: () => set({ pendingVisit: null }),
      completeVisitCheckIn: () => set({ pendingVisit: null }),
      reset: () => set({ pendingVisit: null }),
    }),
    {
      name: "hungry-visit-checkin-v1",
      version: 1,
      storage: hungryPersistStorage,
      partialize: (state) => ({ pendingVisit: state.pendingVisit }),
    },
  ),
);
