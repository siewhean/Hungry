/**
 * useLifecycleStore — the signed-in user's lifecycle state for this app session.
 *
 * recordAppOpen() runs on launch and when the app returns to the foreground.
 * It calls the server at most once every 30 minutes, so the meal picks push knows
 * the person opened Hungry recently (user_activity_days.last_seen_at), and tags
 * every later PostHog event with lifecycle_state so funnels and retention can be
 * split by it. The lifecycle_state_recorded event is sent once per Singapore day.
 */

import { create } from "zustand";

import { singaporeDateKey } from "@/features/lifecycle/lifecycle";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { LifecycleSnapshot } from "@/types/domain";

/** How often a foreground refreshes "last seen" on the server. */
export const APP_OPEN_REFRESH_MS = 30 * 60 * 1000;

interface LifecycleStoreState {
  snapshot: LifecycleSnapshot | null;
  /** Singapore date the visit was last recorded for. */
  recordedDate: string | null;
  /** When the visit was last sent to the server (ms since epoch). */
  recordedAt: number | null;
  /** The welcome back card was closed this app session. */
  welcomeBackDismissed: boolean;
  /** welcome_back_shown was sent this app session; a remount of the card does not resend it. */
  welcomeBackShown: boolean;
  recordAppOpen: () => Promise<void>;
  dismissWelcomeBack: () => void;
  markWelcomeBackShown: () => void;
  reset: () => void;
}

function registerLifecycleProperty(state: LifecycleSnapshot["state"]) {
  if (
    process.env.EXPO_PUBLIC_DISABLE_POSTHOG === "1" ||
    !process.env.EXPO_PUBLIC_POSTHOG_API_KEY?.trim()
  ) {
    return;
  }
  const { registerPostHogProperties } =
    require("@/lib/analytics/posthogSink") as typeof import("@/lib/analytics/posthogSink");
  registerPostHogProperties({ lifecycle_state: state });
}

export const useLifecycleStore = create<LifecycleStoreState>()((set, get) => ({
  snapshot: null,
  recordedDate: null,
  recordedAt: null,
  welcomeBackDismissed: false,
  welcomeBackShown: false,

  recordAppOpen: async () => {
    const today = singaporeDateKey();
    const now = Date.now();
    const { recordedDate: previousDate, recordedAt: previousAt } = get();
    if (previousDate === today && previousAt !== null && now - previousAt < APP_OPEN_REFRESH_MS) {
      return;
    }
    const firstToday = previousDate !== today;
    set({ recordedDate: today, recordedAt: now });
    try {
      const snapshot = await getHungryService().lifecycle.recordAppOpen();
      if (get().recordedDate !== today) return;
      set({ snapshot });
      if (!snapshot || !firstToday) return;
      registerLifecycleProperty(snapshot.state);
      trackAnalyticsEvent("lifecycle_state_recorded", {
        lifecycle_state: snapshot.state,
        days_since_previous: snapshot.daysSincePrevious,
      });
    } catch {
      // Try again on the next foreground.
      if (get().recordedDate === today && get().recordedAt === now) {
        set({ recordedDate: previousDate, recordedAt: previousAt });
      }
    }
  },

  dismissWelcomeBack: () => set({ welcomeBackDismissed: true }),

  markWelcomeBackShown: () => set({ welcomeBackShown: true }),

  reset: () =>
    set({
      snapshot: null,
      recordedDate: null,
      recordedAt: null,
      welcomeBackDismissed: false,
      welcomeBackShown: false,
    }),
}));
