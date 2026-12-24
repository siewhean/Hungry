/**
 * usePassportStore — Hungry Passport progress per user
 *
 * Computes passport progress by joining:
 *   - `useStallInteractionStore.getTriedStallIds()` (which stalls the user tried)
 *   - `ALL_PASSPORT_CATEGORIES` config (which cuisine/neighbourhood tags to match)
 *   - Venue metadata (cuisineTags, neighbourhood) from the repository
 *
 * MVP: progress is computed client-side on demand (no separate DB table).
 *
 * Production swap:
 *   1. Add a `passport_stamps` table in Supabase to cache computed stamps.
 *   2. Replace `computeProgress()` body with a Supabase RPC call.
 */

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { trackAnalyticsEvent } from "@/lib/analytics";
import type { AchievementId } from "@/features/achievements/achievements";
import { hungryPersistStorage } from "@/store/persistStorage";
import { stallMatchesCategory } from "@/features/passport/stampMatching";
import { reportError } from "@/lib/monitoring/reportError";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import {
  ALL_PASSPORT_CATEGORIES,
  computePassportProgress,
  createPassportCelebrateMarker,
  getEarnedPassportStamps,
  getNewlyEarnedUncelebratedStamp,
  getNextPassportStamp,
} from "@/constants/passportConfig";
import type {
  EarnedPassportStamp,
  PassportCelebrateMarker,
  PassportContributionStats,
  PassportNextStamp,
  PassportProgressEvent,
  PassportStamp,
  StallStampFacts,
  UserPassportProgress,
} from "@/types/domain";

// ─── State Interface ──────────────────────────────────────────────────────────

interface PassportState {
  /** Map of categoryId → computed progress */
  progressMap: Record<string, UserPassportProgress>;
  celebratedStampIds: Record<string, boolean>;
  /** Singapore weeks (YYYY-Www) whose weekly goal was already celebrated. */
  celebratedGoalWeeks: Record<string, boolean>;
  /** Highest level celebrated per achievement ID. */
  celebratedAchievementLevels: Record<string, number>;
  /** Up to 3 achievement IDs pinned by the user to showcase on Profile. */
  pinnedAchievementIds: AchievementId[];
  /** Stamps already reported as passport_stamp_earned, so a cold start does not re-emit them. */
  reportedEarnedStampIds: Record<string, boolean>;
  /** User the persisted celebrated/reported ids belong to. */
  ownerUserId: string | null;
  isComputed: boolean;
  /** What the catalog says about each tried stall (cuisine, building, area); not saved on the device. */
  stallFacts: Record<string, StallStampFacts>;
  /** True while facts for tried stalls are still being fetched, so progress may be short. */
  stallFactsPending: boolean;

  /** Database-backed stamps (new gamification features) */
  stamps: PassportStamp[];
  events: PassportProgressEvent[];
  isLoaded: boolean;

  // Queries
  getProgress: (categoryId: string) => UserPassportProgress | null;
  /** Returns categories with at least 1 stamp earned */
  getEarnedCategories: () => UserPassportProgress[];
  getEarnedStamps: () => EarnedPassportStamp[];
  getNextStamp: () => PassportNextStamp | null;
  getNewlyEarnedUncelebratedStamp: () => EarnedPassportStamp | null;
  getCelebrateMarker: () => PassportCelebrateMarker | null;
  getPortfolioContributionStats: () => PassportContributionStats;

  // Actions
  /**
   * Re-compute passport progress from current tried stall set.
   * Call after markTried() or on screen focus.
   */
  computeProgress: (triedStallIds: string[]) => void;
  /** Fetches the facts for stalls not yet known, then recomputes from the last tried set. */
  loadStallFacts: (stallIds: string[]) => Promise<void>;
  markStampCelebrated: (stampId: string) => void;
  markGoalWeekCelebrated: (weekKey: string) => void;
  markAchievementCelebrated: (achievementId: string, level: number) => void;
  togglePinnedAchievement: (achievementId: AchievementId) => void;

  // Database-backed actions (new gamification features)
  loadStamps: () => Promise<void>;
  loadEvents: (categoryId?: string) => Promise<void>;
  recordContribution: (
    userId: string,
    eventType: PassportProgressEvent["eventType"],
    referenceId?: string,
  ) => Promise<void>;

  _reset: () => void;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Whether one visited stall counts towards a Passport category. The stall's own cuisine,
 * building and area decide it; the tags of its dishes are the older fallback.
 */
export function triedStallMatchesCategory(
  stallId: string,
  matchTag: string,
  facts: Record<string, StallStampFacts>,
): boolean {
  const stallFacts = facts[stallId];
  if (stallFacts && stallMatchesCategory(stallFacts, { matchTag })) return true;
  const tag = matchTag.toLowerCase();
  return getDataRepository()
    .listDishesByVenue(stallId)
    .some((dish) => (dish.tasteTags ?? []).some((t: string) => t.toLowerCase().includes(tag)));
}

function countMatchingTriedStalls(
  triedStallIds: Set<string>,
  matchTag: string,
  facts: Record<string, StallStampFacts>,
): number {
  let count = 0;
  for (const stallId of triedStallIds) {
    if (triedStallMatchesCategory(stallId, matchTag, facts)) count++;
  }
  return count;
}

function countUniqueContributionEvents(
  events: PassportProgressEvent[],
  eventType: PassportProgressEvent["eventType"],
): number {
  return new Set(
    events
      .filter((event) => event.eventType === eventType)
      .map((event) => event.referenceId ?? event.id),
  ).size;
}

function buildContributionStats(
  stamps: PassportStamp[],
  events: PassportProgressEvent[],
): PassportContributionStats {
  const stampTotals = stamps.reduce(
    (totals, stamp) => ({
      stallsSubmitted: totals.stallsSubmitted + stamp.stallsSubmittedCount,
      portfolioItemsAdded: totals.portfolioItemsAdded + stamp.portfolioItemsAdded,
      publicPortfoliosPublished: totals.publicPortfoliosPublished + stamp.publicPortfoliosPublished,
      trailsCompleted: totals.trailsCompleted + stamp.trailsCompleted,
    }),
    {
      stallsSubmitted: 0,
      portfolioItemsAdded: 0,
      publicPortfoliosPublished: 0,
      trailsCompleted: 0,
    },
  );

  const recentEvents = events
    .filter((event) =>
      [
        "stall_submitted",
        "portfolio_item_added",
        "public_portfolio_published",
        "trail_completed",
      ].includes(event.eventType),
    )
    .slice(0, 4);

  return {
    stallsSubmitted: Math.max(
      stampTotals.stallsSubmitted,
      countUniqueContributionEvents(events, "stall_submitted"),
    ),
    portfolioItemsAdded: Math.max(
      stampTotals.portfolioItemsAdded,
      countUniqueContributionEvents(events, "portfolio_item_added"),
    ),
    publicPortfoliosPublished: Math.max(
      stampTotals.publicPortfoliosPublished,
      countUniqueContributionEvents(events, "public_portfolio_published"),
    ),
    trailsCompleted: Math.max(
      stampTotals.trailsCompleted,
      countUniqueContributionEvents(events, "trail_completed"),
    ),
    recentEvents,
  };
}

// ─── Store ────────────────────────────────────────────────────────────────────

function getCurrentProfileId(): string | null {
  const { useProfileStore } = require("./useProfileStore") as typeof import("./useProfileStore");
  return useProfileStore.getState().profile?.id ?? null;
}

export const usePassportStore = create<PassportState>()(
  persist(
    (set, get) => {
      /** Persisted ids are per user: switch accounts and they start empty. */
      const ensureOwner = () => {
        const userId = getCurrentProfileId();
        if (get().ownerUserId === userId) return;
        set({
          ownerUserId: userId,
          celebratedStampIds: {},
          celebratedGoalWeeks: {},
          celebratedAchievementLevels: {},
          pinnedAchievementIds: [],
          reportedEarnedStampIds: {},
        });
      };
      /** Latest input queued before the persisted ids finished loading. */
      let pendingTriedStallIds: string[] | null = null;
      /** The tried set last computed, so fetched facts can recompute it. */
      let lastTriedStallIds: string[] = [];
      /** Stall ids with a facts read in flight, so one is not asked for twice. */
      const factsRequested = new Set<string>();
      let factsInFlight = 0;
      /** Bumped by _reset, so a facts load started before it neither writes nor counts. */
      let factsGeneration = 0;

      return {
        stallFacts: {},
        stallFactsPending: false,
        progressMap: {},
        celebratedStampIds: {},
        celebratedGoalWeeks: {},
        celebratedAchievementLevels: {},
        pinnedAchievementIds: [],
        reportedEarnedStampIds: {},
        ownerUserId: null,
        isComputed: false,
        stamps: [],
        events: [],
        isLoaded: false,

        getProgress: (categoryId) => get().progressMap[categoryId] ?? null,

        getEarnedCategories: () =>
          Object.values(get().progressMap).filter((p) => p.earnedStampThresholds.length > 0),

        getEarnedStamps: () => getEarnedPassportStamps(get().progressMap),

        getNextStamp: () => getNextPassportStamp(get().progressMap),

        getNewlyEarnedUncelebratedStamp: () =>
          getNewlyEarnedUncelebratedStamp(get().progressMap, get().celebratedStampIds),

        getCelebrateMarker: () =>
          createPassportCelebrateMarker(
            getNewlyEarnedUncelebratedStamp(get().progressMap, get().celebratedStampIds),
          ),

        getPortfolioContributionStats: () => buildContributionStats(get().stamps, get().events),

        computeProgress: (triedStallIds) => {
          // Until the persisted reported ids load, every stamp looks new and would re-fire
          // passport_stamp_earned on cold start; run once hydration finishes instead.
          if (!usePassportStore.persist.hasHydrated()) {
            if (pendingTriedStallIds === null) {
              usePassportStore.persist.onFinishHydration(() => {
                const queued = pendingTriedStallIds;
                pendingTriedStallIds = null;
                if (queued) get().computeProgress(queued);
              });
            }
            pendingTriedStallIds = triedStallIds;
            return;
          }
          ensureOwner();
          const previousEarnedIds = new Set([
            ...getEarnedPassportStamps(get().progressMap).map((stamp) => stamp.id),
            ...Object.keys(get().reportedEarnedStampIds),
          ]);
          const stallSet = new Set(triedStallIds);
          lastTriedStallIds = triedStallIds;
          const newMap: Record<string, UserPassportProgress> = {};

          for (const category of ALL_PASSPORT_CATEGORIES) {
            const matchCount = countMatchingTriedStalls(
              stallSet,
              category.matchTag,
              get().stallFacts,
            );
            newMap[category.id] = computePassportProgress(category, matchCount);
          }

          const newlyEarned = getEarnedPassportStamps(newMap).filter(
            (stamp) => !previousEarnedIds.has(stamp.id),
          );
          set((state) => ({
            progressMap: newMap,
            isComputed: true,
            reportedEarnedStampIds: newlyEarned.length
              ? {
                  ...state.reportedEarnedStampIds,
                  ...Object.fromEntries(newlyEarned.map((stamp) => [stamp.id, true])),
                }
              : state.reportedEarnedStampIds,
          }));
          for (const stamp of newlyEarned) {
            trackAnalyticsEvent("passport_stamp_earned", {
              stamp_id: stamp.id,
              category_id: stamp.categoryId,
              threshold: stamp.threshold,
            });
          }
          const missing = triedStallIds.filter(
            (id) => !(id in get().stallFacts) && !factsRequested.has(id),
          );
          if (missing.length > 0) {
            set({ stallFactsPending: true });
            void get().loadStallFacts(missing);
          }
        },

        loadStallFacts: async (stallIds) => {
          const ids = stallIds.filter((id) => !factsRequested.has(id));
          if (ids.length === 0) return;
          ids.forEach((id) => factsRequested.add(id));
          const generation = factsGeneration;
          factsInFlight += 1;
          set({ stallFactsPending: true });
          try {
            const rows = await getHungryService().discovery.getStallStampFacts(ids);
            if (generation !== factsGeneration) return;
            const known = new Map(rows.map((row) => [row.stallId, row]));
            set((state) => ({
              stallFacts: {
                ...state.stallFacts,
                // A stall the catalog no longer has still gets an entry, so it is not asked for again.
                ...Object.fromEntries(
                  ids.map((id) => [id, known.get(id) ?? { stallId: id, cuisineTags: [] }]),
                ),
              },
            }));
            get().computeProgress(lastTriedStallIds);
          } catch (error) {
            if (generation !== factsGeneration) return;
            // Let the next compute ask again; progress stays at what the dish tags give.
            ids.forEach((id) => factsRequested.delete(id));
            reportError(error, { screen: "Passport", action: "load_stall_facts" });
          } finally {
            if (generation === factsGeneration) {
              factsInFlight -= 1;
              if (factsInFlight === 0) set({ stallFactsPending: false });
            }
          }
        },

        markStampCelebrated: (stampId) => {
          ensureOwner();
          set((state) => ({
            celebratedStampIds: {
              ...state.celebratedStampIds,
              [stampId]: true,
            },
          }));
        },

        markGoalWeekCelebrated: (weekKey) => {
          ensureOwner();
          set((state) => ({
            celebratedGoalWeeks: { ...state.celebratedGoalWeeks, [weekKey]: true },
          }));
        },

        markAchievementCelebrated: (achievementId, level) => {
          ensureOwner();
          set((state) => ({
            celebratedAchievementLevels: {
              ...state.celebratedAchievementLevels,
              [achievementId]: Math.max(
                state.celebratedAchievementLevels[achievementId] ?? 0,
                level,
              ),
            },
          }));
        },

        togglePinnedAchievement: (achievementId) => {
          ensureOwner();
          set((state) => {
            const exists = state.pinnedAchievementIds.includes(achievementId);
            if (exists) {
              return {
                pinnedAchievementIds: state.pinnedAchievementIds.filter(
                  (id) => id !== achievementId,
                ),
              };
            }
            const next = [...state.pinnedAchievementIds, achievementId];
            return {
              pinnedAchievementIds: next.slice(-3),
            };
          });
        },

        loadStamps: async () => {
          const service = getHungryService();
          const stamps = await service.passport.getPassportStamps();
          set({ stamps, isLoaded: true });
        },

        loadEvents: async (categoryId?: string) => {
          const service = getHungryService();
          const events = await service.passport.getPassportProgressEvents(categoryId);
          set({ events });
        },

        recordContribution: async (_userId, eventType, referenceId) => {
          const service = getHungryService();
          await service.passport.recordProgress("contributor", eventType, referenceId);
          const [stamps, events] = await Promise.all([
            service.passport.getPassportStamps(),
            service.passport.getPassportProgressEvents("contributor"),
          ]);
          set({ stamps, events, isLoaded: true });
        },

        _reset: () => {
          factsRequested.clear();
          factsInFlight = 0;
          factsGeneration += 1;
          set({
            progressMap: {},
            celebratedStampIds: {},
            celebratedGoalWeeks: {},
            celebratedAchievementLevels: {},
            pinnedAchievementIds: [],
            reportedEarnedStampIds: {},
            ownerUserId: null,
            isComputed: false,
            stallFacts: {},
            stallFactsPending: false,
            stamps: [],
            events: [],
            isLoaded: false,
          });
        },
      };
    },
    {
      name: "passport-celebrations-v1",
      storage: hungryPersistStorage,
      partialize: (state) => ({
        celebratedStampIds: state.celebratedStampIds,
        celebratedGoalWeeks: state.celebratedGoalWeeks,
        celebratedAchievementLevels: state.celebratedAchievementLevels,
        pinnedAchievementIds: state.pinnedAchievementIds,
        reportedEarnedStampIds: state.reportedEarnedStampIds,
        ownerUserId: state.ownerUserId,
      }),
    },
  ),
);

/** All passport category configs — for display in the Passport screen */
export { ALL_PASSPORT_CATEGORIES };
