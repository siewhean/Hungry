import { isDishIntentTransportAvailable } from "@/lib/services/waveAccountOperations";
import {
  flushMutationOutbox,
  overlayPendingDishMembership,
  useMutationOutboxStore,
} from "./useMutationOutboxStore";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { trackAnalyticsEvent } from "@/lib/analytics";
import {
  averageTasteVectors,
  processExplicitFeedback,
  type ExplicitFeedbackEvent,
} from "@/lib/ai/tasteEngine";
import { updateTasteClusters, type TasteCluster } from "@/lib/ai/multiInterestTaste";
import { resolveSearchQueryToIntent } from "@/lib/ai/searchIntentVector";
import { getCurrentMealSlot } from "@/features/discover/mealTime";
import {
  getDataRepository,
  getHungryService,
  getServiceProvider,
} from "@/lib/services/serviceProvider";
import type { ExplicitFeedbackInput } from "@/lib/services/types";
import { tasteMatchPercent } from "@/features/detail/tasteMatch";
import {
  applyAffinityEvent,
  deriveLocalFoodHistory,
  mergeFoodHistory,
  type AffinitySignal,
} from "@/lib/ai/foodHistory";
import type { SessionActionKind } from "@/features/discover/personalFeedback";
import { OPENNESS_NEOPHILIA_INDEX } from "@/lib/ai/exploration";
import type {
  DietaryFlag,
  Coordinate,
  DishDetail,
  FoodOpenness,
  RecommendationSurface,
  ProfileVisibility,
  TasteProfile,
  TasteInteractionEvent,
  TasteInteractionType,
  TasteVector,
  UserDishAffinity,
  UserProfile,
} from "@/types/domain";
import { NEUTRAL_TASTE_PROFILE, NEUTRAL_TASTE_VECTOR } from "@/constants/taste";
import { hungryPersistStorage } from "./persistStorage";
import { useStallHistoryStore } from "@/store/useStallHistoryStore";
import { useFeedFeedbackStore } from "./useFeedFeedbackStore";
import { useUIStore } from "./useUIStore";
import { getConfiguredDataSource } from "@/lib/services/supabase/client";
import { reportError } from "@/lib/monitoring/reportError";

const SUPABASE_USER_GUEST_PROFILE: UserProfile = {
  id: "guest-user",
  displayName: "Guest",
  email: "guest@hungry.local",
  profileVisibility: "public",
  tasteVector: NEUTRAL_TASTE_VECTOR,
  dietaryPreferences: [],
  favouriteDishIds: [],
  reviewedDishIds: [],
  stats: {
    dishesReviewed: 0,
    stallsVisited: 0,
    favouritesCount: 0,
    followersCount: 0,
    followingCount: 0,
  },
};

/**
 * A durable snapshot of onboarding choices that have not yet been confirmed
 * by the authenticated profile write. Device location intentionally remains a
 * device preference, but it is captured alongside the shared choices so a
 * failed profile migration never loses the completed onboarding state.
 */
export interface ProvisionalOnboardingMigration {
  userId: string;
  onboardingVersion: 1;
  capturedAt: string;
  displayName?: string;
  tasteProfile?: TasteProfile;
  /**
   * The blended profile computed once against the saved account profile, so a
   * retry after a partial failure writes the same result instead of blending twice.
   */
  resolvedTasteProfile?: TasteProfile;
  dietaryPreferences: DietaryFlag[];
  /** The onboarding dish budget (S$); a single answer, so it replaces a saved budget. */
  maxDishBudget?: number;
  location: {
    permission: "unknown" | "granted" | "denied";
    currentLocation: Coordinate;
    manualLocation?: string;
    manualCoordinate?: Coordinate;
    gpsBadgeState: "live" | "manual" | "denied";
  };
}

function isUuidLikeProfileId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

function ensureSupabaseCompatibleProfile(profile: UserProfile): UserProfile {
  if (getConfiguredDataSource() !== "supabase") {
    return profile;
  }
  if (isUuidLikeProfileId(profile.id)) {
    return profile;
  }
  if (profile.id === "guest-user") {
    return { ...SUPABASE_USER_GUEST_PROFILE };
  }
  return { ...SUPABASE_USER_GUEST_PROFILE };
}

function getSessionStoreState() {
  const { useSessionStore } = require("./useSessionStore") as typeof import("./useSessionStore");
  return useSessionStore.getState();
}

function shouldSyncAuthenticatedProfile(profile: UserProfile): boolean {
  if (getServiceProvider().mode === "mock") {
    return false;
  }
  const session = getSessionStoreState();
  return (
    session.isAuthenticated &&
    Boolean(session.authenticatedUserId) &&
    profile.id === session.authenticatedUserId
  );
}

function withNeutralTasteProfile(profile: UserProfile): UserProfile {
  return {
    ...profile,
    tasteProfile: profile.tasteProfile ?? {
      ...NEUTRAL_TASTE_PROFILE,
      vector: profile.tasteVector,
    },
  };
}

export interface LikedDishSummary {
  dishId: string;
  name: string;
  cuisineTags: string[];
  foodTypeTag?: string;
  tasteVector: TasteVector;
  tasteConfidence?: number;
  updatedAt: string;
}

const MAX_LIKED_DISH_SUMMARIES = 100;

interface ProfileState {
  profile: UserProfile;
  /** Extended taste profile with psychometric secondary axes */
  tasteProfile: TasteProfile;
  tasteInteractionEvents: TasteInteractionEvent[];
  /** Bounded cache of liked/reviewed dish metadata so cross-area affinity works everywhere. */
  likedDishSummaries: Record<string, LikedDishSummary>;
  /** Multi-interest taste cluster centroids (max 4, Pinterest PinnerSage pattern). */
  tasteClusters: TasteCluster[];
  reviewEntries: Record<
    string,
    { rating: number; text: string; tags: string[]; createdAt: string }
  >;
  provisionalOnboardingMigration?: ProvisionalOnboardingMigration;
  /** True when the last attempt to load favourites from the backend failed. Not persisted. */
  favouritesRehydrationFailed: boolean;
  /** Per-dish food history: server rows plus this device's not-yet-synced signals. */
  foodHistory: UserDishAffinity[];
  loadFoodHistory: () => Promise<void>;
  resetFoodHistory: () => Promise<void>;
  /** Onboarding / Settings: how open the user is to new food. Also sets neophiliaIndex. */
  /** `changedFromDefault`: false when the user kept the preselected answer. */
  setFoodOpenness: (
    openness: FoodOpenness,
    surface: "onboarding" | "settings",
    options?: { changedFromDefault?: boolean },
  ) => void;
  applyProfile: (profile: UserProfile) => void;
  /**
   * Merge a profile returned by `profile.updateProfile` after an Edit Profile save.
   * Only identity fields are adopted; favourites, stats and taste state stay with their
   * own sources of truth (the mock backend never receives favourite toggles).
   */
  applySavedProfileEdits: (savedProfile: UserProfile) => void;
  setProvisionalOnboardingMigration: (migration: ProvisionalOnboardingMigration) => void;
  clearProvisionalOnboardingMigration: (userId: string) => void;
  syncProfile: (isAuthenticated: boolean, userId?: string | null) => void;
  /** `surface` names the page the tap came from, for the dish_favourited event. */
  toggleFavourite: (
    dish: FavouriteDishInput,
    options?: { surface?: string },
  ) => Promise<FavouriteToggleResult>;
  /**
   * Adds several favourites with one server write (a guest's pending saves after sign-up).
   * Only adds; resolves to the dishes that could not be saved.
   */
  addFavourites: (
    dishes: FavouriteDishInput[],
    options?: { surface?: string },
  ) => Promise<FavouriteDishInput[]>;
  updateProfile: (next: Partial<Pick<UserProfile, "displayName" | "email" | "avatarUrl">>) => void;
  /** Resolves false when the server rejected the change and the old value was restored. */
  setProfileVisibility: (profileVisibility: ProfileVisibility) => Promise<boolean>;
  /** Shows the new palate at once; resolves false when the account could not save it. */
  setTasteVector: (tasteVector: TasteVector) => Promise<boolean>;
  setTasteProfile: (tasteProfile: TasteProfile) => void;
  /** `surface` tags the analytics event: the onboarding quiz or the profile/Settings edit. */
  setDietaryPreferences: (
    dietaryPreferences: DietaryFlag[],
    options?: { surface?: "onboarding" | "profile" | "settings" | "home" },
  ) => void;
  /** Saved on the account (user_profiles.max_dish_budget) when signed in; kept on the device for guests. */
  setMaxDishBudget: (
    maxDishBudget: number | undefined,
    options?: { surface?: "onboarding" | "profile" | "settings" | "home" },
  ) => void;
  addReview: (dish: DishDetail) => void;
  addReviewedDish: (dishId: string) => void;
  removeReviewedDish: (dishId: string) => void;
  /**
   * The dish "Tried" button: updates the Tried list at once, saves it on the server and
   * restores the old list when the save fails. Resolves false on failure.
   */
  setDishTried: (dishId: string, tried: boolean) => Promise<boolean>;
  recordReviewEntry: (
    dishId: string,
    entry: { rating: number; text: string; tags: string[] },
  ) => void;
  recordTasteInteraction: (input: RecordTasteInteractionInput) => TasteInteractionEvent | undefined;
  clearProfile: () => void;
}

interface RecordTasteInteractionInput {
  type: TasteInteractionType;
  surface: RecommendationSurface;
  dish?: DishDetail;
  dishId?: string;
  query?: string;
  chipId?: string;
  buttonId?: string;
  rating?: number;
}

const FEEDBACK_CONFIDENCE_DELTAS: Record<ExplicitFeedbackEvent["type"], number> = {
  saved: 0.04,
  unsaved: 0.005,
  rating_5_star: 0.03,
  rating_4_star: 0.02,
  rating_3_star: 0.01,
  rating_2_star: 0.015,
  rating_1_star: 0.02,
  logged: 0.015,
  hawker_tag_positive: 0.01,
  hawker_tag_negative: 0.01,
  search_query: 0.003,
  dish_result_click: 0.012,
  dish_like: 0.018,
  food_button_click: 0.012,
  dismissed: 0.01,
};

const pendingFavouriteDishToggles = new Set<string>();
const activatedProfileIds = new Set<string>();

// supabase-js fires SIGNED_IN before signIn/verifyOtp return, so syncProfile swaps
// the guest profile for the account's blank one before the screen can merge it.
// Keep the guest's profile here so applySignedInProfile still sees the guest's
// diet and taste.
type GuestSnapshot = { userId: string; profile: UserProfile; tasteProfile: TasteProfile };
let guestSnapshotBeforeSignIn: GuestSnapshot | null = null;

export function takeGuestSnapshotForSignIn(userId: string) {
  const snapshot = guestSnapshotBeforeSignIn;
  guestSnapshotBeforeSignIn = null;
  return snapshot && snapshot.userId === userId ? snapshot : null;
}

// "activated": a person's first Tried or first save. `previous` is the profile
// before the action, so it fires only when nothing was saved or tried yet.
function trackActivationOnce(previous: UserProfile, trigger: "tried" | "saved", dishId: string) {
  if (previous.favouriteDishIds.length > 0 || previous.reviewedDishIds.length > 0) return;
  if (activatedProfileIds.has(previous.id)) return;
  activatedProfileIds.add(previous.id);
  trackAnalyticsEvent("activated", { trigger, dish_id: dishId }, { userId: previous.id });
}

/**
 * Bumped whenever the in-memory profile is cleared or replaced by another account.
 * Async writes capture it before awaiting and drop their result if it changed, so a
 * slow response for user A can never mutate (or persist into) user B's profile.
 */
let profileAccountEpoch = 0;

function bumpProfileAccountEpoch() {
  profileAccountEpoch += 1;
}

/** Legacy screens pass a full dish; Release 0.1 catalog screens pass only ids. */
export type FavouriteDishInput = DishDetail | Pick<DishDetail, "id" | "venueId">;

/** Resolved only after the authenticated write settles, so UI never claims an unsaved write. */
export type FavouriteToggleResult =
  | { status: "saved" | "removed" }
  | {
      status: "failed";
      reason: "pending" | "signed_out" | "sync_failed" | "stale";
      message: string;
    };

function staleFavouriteResult(): FavouriteToggleResult {
  return {
    status: "failed",
    reason: "stale",
    message: "Your account changed before this favourite finished saving.",
  };
}

function isFullFavouriteDish(dish: FavouriteDishInput): dish is DishDetail {
  return "tasteVector" in dish && Boolean(dish.tasteVector);
}

function setFavouriteMembership(
  set: (fn: (state: ProfileState) => Partial<ProfileState>) => void,
  dishId: string,
  isFavourite: boolean,
) {
  set((state) => {
    const hasDish = state.profile.favouriteDishIds.includes(dishId);
    if (hasDish === isFavourite) return {};
    const nextIds = isFavourite
      ? [...state.profile.favouriteDishIds, dishId]
      : state.profile.favouriteDishIds.filter((id) => id !== dishId);
    return {
      profile: {
        ...state.profile,
        favouriteDishIds: nextIds,
        stats: { ...state.profile.stats, favouritesCount: nextIds.length },
      },
    };
  });
}

function clampConfidence(value: number) {
  return Math.max(0, Math.min(1, Number(value.toFixed(3))));
}

function getRatingFeedbackType(rating: number): ExplicitFeedbackEvent["type"] {
  if (rating <= 0) return "logged";
  if (rating >= 5) return "rating_5_star";
  if (rating >= 4) return "rating_4_star";
  if (rating >= 3) return "rating_3_star";
  if (rating >= 2) return "rating_2_star";
  return "rating_1_star";
}

function bumpRecommendationSignals(
  profile: UserProfile,
  feedbackType: ExplicitFeedbackEvent["type"],
) {
  const previous =
    profile.recommendationSignals ??
    ({
      confidence: 0,
      signalCount: 0,
    } as const);
  return {
    confidence: clampConfidence(previous.confidence + FEEDBACK_CONFIDENCE_DELTAS[feedbackType]),
    signalCount: previous.signalCount + 1,
    lastSignalAt: new Date().toISOString(),
  };
}

const MAX_TASTE_INTERACTION_EVENTS = 100;
const LOW_VALUE_SIGNAL_WINDOW_MS = 10 * 60 * 1000;
const LOW_VALUE_SIGNAL_CAP = 3;
const CAPPED_INTERACTION_TYPES = new Set<TasteInteractionType>([
  "search_query",
  "dish_result_click",
  "food_button_click",
]);

function appendTasteEvent(events: TasteInteractionEvent[], event: TasteInteractionEvent) {
  return [event, ...events].slice(0, MAX_TASTE_INTERACTION_EVENTS);
}

function createTasteEvent(
  input: RecordTasteInteractionInput,
  before: TasteVector,
  after: TasteVector,
  applied: boolean,
  reason?: TasteInteractionEvent["reason"],
): TasteInteractionEvent {
  return {
    id: `taste-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type: input.type,
    surface: input.surface,
    dishId: input.dish?.id ?? input.dishId,
    query: input.query,
    chipId: input.chipId,
    buttonId: input.buttonId,
    rating: input.rating,
    createdAt: new Date().toISOString(),
    userVectorBefore: before,
    userVectorAfter: after,
    applied,
    reason,
  };
}

function getInteractionKey(input: RecordTasteInteractionInput) {
  const target =
    input.dish?.id ?? input.dishId ?? input.query ?? input.chipId ?? input.buttonId ?? "";
  return `${input.type}:${input.surface}:${target}`;
}

function isCappedInteraction(
  events: TasteInteractionEvent[],
  input: RecordTasteInteractionInput,
  now = Date.now(),
) {
  if (!CAPPED_INTERACTION_TYPES.has(input.type)) return false;
  const key = getInteractionKey(input);
  const recentCount = events.filter((event) => {
    if (getInteractionKey(event) !== key) return false;
    const timestamp = new Date(event.createdAt).getTime();
    return Number.isFinite(timestamp) && now - timestamp <= LOW_VALUE_SIGNAL_WINDOW_MS;
  }).length;
  return recentCount >= LOW_VALUE_SIGNAL_CAP;
}

function getInteractionFeedbackType(
  input: RecordTasteInteractionInput,
): ExplicitFeedbackEvent["type"] | undefined {
  if (input.type === "saved") return "saved";
  if (input.type === "unsaved") return "unsaved";
  if (input.type === "search_query") return "search_query";
  if (input.type === "dish_result_click") return "dish_result_click";
  if (input.type === "dish_like") return "dish_like";
  if (input.type === "food_button_click") return "food_button_click";
  if (input.type === "dismissed") return "dismissed";
  if (input.type === "hawker_tag") return "hawker_tag_positive";
  if (input.type === "rating" || input.type === "review") {
    return getRatingFeedbackType(input.rating ?? 3);
  }
  return undefined;
}

function getServiceFeedbackType(
  input: RecordTasteInteractionInput,
): ExplicitFeedbackInput["feedbackType"] | undefined {
  if (input.type === "saved") return "save";
  if (input.type === "unsaved") return "unsave";
  if (input.type === "rating") return "rating";
  if (input.type === "review") return "review";
  if (input.type === "search_query") return "search_query";
  if (input.type === "dish_result_click") return "dish_result_click";
  if (input.type === "dish_like") return "dish_like";
  if (input.type === "food_button_click") return "food_button_click";
  if (input.type === "dismissed") return "dismissed";
  if (input.type === "hawker_tag") return "hawker_tag";
  return undefined;
}

function persistTasteInteraction(
  input: RecordTasteInteractionInput,
  event?: TasteInteractionEvent,
) {
  // Silent taste signals are never sent for a guest; they stay on the device.
  if (
    !event ||
    getServiceProvider().mode !== "supabase" ||
    !getSessionStoreState().isAuthenticated
  ) {
    return;
  }

  const feedbackType = getServiceFeedbackType(input);
  if (!feedbackType) {
    return;
  }

  void getHungryService()
    .recommendations.recordExplicitFeedback({
      feedbackType,
      surface: input.surface,
      dishId: input.dish?.id ?? input.dishId,
      query: input.query,
      chipId: input.chipId,
      buttonId: input.buttonId,
      rating: input.rating,
      createdAt: event.createdAt,
      applied: event.applied,
      reason: event.reason,
      userVectorBefore: event.userVectorBefore,
      userVectorAfter: event.userVectorAfter,
    })
    .catch(() => {});
}

function getSearchInteractionVector(profile: UserProfile, query?: string) {
  const normalizedQuery = query?.trim();
  if (!normalizedQuery) return undefined;
  const repository = getDataRepository();
  const matchingDishes = repository
    .searchDishes(
      {
        query: normalizedQuery,
        categories: [],
        dietaryFlags: profile.dietaryPreferences,
        tasteValues: profile.tasteVector,
        radius: Number.MAX_SAFE_INTEGER,
      },
      profile.tasteVector,
    )
    .slice(0, 5);

  if (matchingDishes.length === 0) {
    return resolveSearchQueryToIntent(normalizedQuery)?.tasteVector;
  }
  return averageTasteVectors(
    matchingDishes.map((dish) => dish.tasteVector),
    profile.tasteVector,
  );
}

function resolveInteractionVector(input: RecordTasteInteractionInput, profile: UserProfile) {
  if (input.dish) return input.dish.tasteVector;
  if (input.dishId) {
    return getDataRepository().getDishById(input.dishId)?.tasteVector;
  }
  if (input.type === "search_query") {
    return getSearchInteractionVector(profile, input.query);
  }
  return undefined;
}

export const useProfileStore = create<ProfileState>()(
  persist(
    (set, get) => ({
      profile: withNeutralTasteProfile(
        ensureSupabaseCompatibleProfile(getDataRepository().getProfile(false)),
      ),
      tasteProfile: NEUTRAL_TASTE_PROFILE,
      tasteInteractionEvents: [],
      likedDishSummaries: {},
      tasteClusters: [],
      reviewEntries: {},
      provisionalOnboardingMigration: undefined,
      favouritesRehydrationFailed: false,
      foodHistory: [],
      loadFoodHistory: async () => {
        const userId = get().profile.id;
        try {
          const rows = await getHungryService().recommendations.getFoodHistory();
          if (get().profile.id !== userId) return;
          // Server rows replace local ones; dismissals made on this device stay until the server has them.
          set((state) => ({
            foodHistory: mergeFoodHistory(
              rows,
              state.foodHistory.filter((row) => row.dismissedUntil),
            ),
          }));
        } catch (error) {
          console.warn("Failed to load food history", error);
          reportError(error, { screen: "profile_store", action: "load_food_history" });
        }
      },
      resetFoodHistory: async () => {
        await getHungryService().recommendations.resetFoodHistory();
        set({ foodHistory: [] });
        trackAnalyticsEvent("food_history_reset", {});
      },
      setFoodOpenness: (openness, surface, options) => {
        const previousSnapshot = { profile: get().profile, tasteProfile: get().tasteProfile };
        const base = get().profile.tasteProfile ?? get().tasteProfile;
        const tasteProfile: TasteProfile = {
          ...base,
          // profile.tasteVector is the source of truth; base.vector can lag behind the quiz.
          vector: get().profile.tasteVector,
          foodOpenness: openness,
          neophiliaIndex: OPENNESS_NEOPHILIA_INDEX[openness],
        };
        set((state) => ({ profile: { ...state.profile, tasteProfile }, tasteProfile }));
        trackAnalyticsEvent("food_openness_set", {
          openness,
          surface,
          ...(options?.changedFromDefault === undefined
            ? {}
            : { changed_from_default: options.changedFromDefault }),
        });
        const optimisticProfile = get().profile;
        if (!shouldSyncAuthenticatedProfile(optimisticProfile)) return;
        void getHungryService()
          .profile.updateTasteProfile(tasteProfile)
          .catch((error) => {
            console.error("Failed to sync food openness", error);
            reportError(error, { screen: "profile_store", action: "sync_food_openness" });
            if (get().profile !== optimisticProfile) return;
            set(previousSnapshot);
          });
      },
      applyProfile: (profile) => {
        const favouriteDishIds = overlayPendingDishMembership(
          profile.id,
          "save",
          profile.favouriteDishIds,
        );
        const reviewedDishIds = overlayPendingDishMembership(
          profile.id,
          "tried",
          profile.reviewedDishIds,
        );
        set({
          profile: withNeutralTasteProfile(
            ensureSupabaseCompatibleProfile({
              ...profile,
              favouriteDishIds,
              reviewedDishIds,
              stats: { ...profile.stats, favouritesCount: favouriteDishIds.length },
            }),
          ),
          tasteProfile: profile.tasteProfile ?? {
            ...NEUTRAL_TASTE_PROFILE,
            vector: profile.tasteVector,
          },
        });
        // sign-in identifies the person before this email is known; a team account is marked now.
        const { markInternalAccountFromProfile } =
          require("./useSessionStore") as typeof import("./useSessionStore");
        markInternalAccountFromProfile(profile.id, profile.email);
      },
      applySavedProfileEdits: (savedProfile) =>
        set((state) => {
          // Ignore a late save result for an account that is no longer active.
          if (savedProfile.id !== state.profile.id) return {};
          return {
            profile: {
              ...state.profile,
              displayName: savedProfile.displayName,
              email: savedProfile.email ?? state.profile.email,
              // The save returns the whole row: a missing bio or photo means it was removed.
              bio: savedProfile.bio,
              avatarUrl: savedProfile.avatarUrl,
              dietaryPreferences:
                savedProfile.dietaryPreferences ?? state.profile.dietaryPreferences,
            },
          };
        }),
      setProvisionalOnboardingMigration: (migration) =>
        set({ provisionalOnboardingMigration: migration }),
      clearProvisionalOnboardingMigration: (userId) =>
        set((state) =>
          state.provisionalOnboardingMigration?.userId === userId
            ? { provisionalOnboardingMigration: undefined }
            : {},
        ),
      syncProfile: (isAuthenticated, userId) => {
        const currentProfile = get().profile;
        const authenticatedUserId =
          isAuthenticated && userId && getServiceProvider().mode !== "mock" ? userId : null;
        const rehydrateFavouriteDishIds = () => {
          if (!authenticatedUserId) return;
          const targetUserId = authenticatedUserId;
          void getHungryService()
            .profile.getFavouriteDishIds()
            .then((ids) => {
              const session = getSessionStoreState();
              if (!session.isAuthenticated || session.authenticatedUserId !== targetUserId) {
                return;
              }
              const visibleIds = overlayPendingDishMembership(targetUserId, "save", ids);
              set((state) => {
                if (state.profile.id !== targetUserId) return {};
                return {
                  favouritesRehydrationFailed: false,
                  profile: withNeutralTasteProfile({
                    ...state.profile,
                    favouriteDishIds: visibleIds,
                    stats: {
                      ...state.profile.stats,
                      favouritesCount: visibleIds.length,
                    },
                  }),
                };
              });
            })
            .catch((error) => {
              console.warn("Failed to rehydrate favourite dish IDs", error);
              reportError(error, {
                screen: "profile_store",
                action: "rehydrate_favourite_dish_ids",
              });
              set({ favouritesRehydrationFailed: true });
            });
        };

        if (isAuthenticated && userId && currentProfile.id === userId) {
          rehydrateFavouriteDishIds();
          if (authenticatedUserId) {
            void get().loadFoodHistory();
            void useStallHistoryStore.getState().load(authenticatedUserId);
          }
          return;
        }

        bumpProfileAccountEpoch();
        guestSnapshotBeforeSignIn =
          isAuthenticated && userId && currentProfile.id === "guest-user"
            ? { userId, profile: currentProfile, tasteProfile: get().tasteProfile }
            : null;
        set({
          profile: withNeutralTasteProfile(
            ensureSupabaseCompatibleProfile(
              getDataRepository().getProfile(isAuthenticated, userId),
            ),
          ),
          tasteProfile: NEUTRAL_TASTE_PROFILE,
          foodHistory: [],
        });
        rehydrateFavouriteDishIds();
        // Stall history belongs to the account: another account (or a guest) starts empty.
        void useStallHistoryStore.getState().load(authenticatedUserId ?? "");
        if (authenticatedUserId) void get().loadFoodHistory();
      },
      toggleFavourite: async (dish, options) => {
        const dishId = dish.id;
        // Sent only once the save is settled, with what was actually stored.
        const trackFavouriteResult = (saved: boolean) =>
          trackAnalyticsEvent(saved ? "dish_favourited" : "dish_unfavourited", {
            dish_id: dish.id,
            venue_id: dish.venueId,
            surface: options?.surface,
          });
        if (pendingFavouriteDishToggles.has(dishId)) {
          return {
            status: "failed",
            reason: "pending",
            message: "Still saving your last change. Try again in a moment.",
          };
        }
        const session = getSessionStoreState();
        if (!session.isAuthenticated) {
          console.warn("Favourite toggle ignored because the user is signed out.");
          return { status: "failed", reason: "signed_out", message: "Sign in to save favourites." };
        }
        // Capture the owning account before any await; never re-read it afterwards.
        const ownerUserId = session.authenticatedUserId ?? undefined;
        const ownerEpoch = profileAccountEpoch;
        const isStillOwner = () => {
          const current = getSessionStoreState();
          return (
            profileAccountEpoch === ownerEpoch &&
            current.isAuthenticated &&
            (current.authenticatedUserId ?? undefined) === ownerUserId
          );
        };
        pendingFavouriteDishToggles.add(dishId);
        const previousSnapshot = {
          profile: get().profile,
          tasteProfile: get().tasteProfile,
          tasteInteractionEvents: get().tasteInteractionEvents,
        };
        const wasFavourite = previousSnapshot.profile.favouriteDishIds.includes(dishId);
        // Catalog (release) dishes carry no taste vector; they only toggle membership.
        const tasteDish = isFullFavouriteDish(dish) ? dish : undefined;
        let recordedEvent: TasteInteractionEvent | undefined;
        let interactionInput: RecordTasteInteractionInput | undefined;
        set((state) => {
          const isFavourite = state.profile.favouriteDishIds.includes(dishId);
          const nextIds = isFavourite
            ? state.profile.favouriteDishIds.filter((id) => id !== dishId)
            : [...state.profile.favouriteDishIds, dishId];
          const feedbackType: ExplicitFeedbackEvent["type"] = isFavourite ? "unsaved" : "saved";

          if (!isFavourite) {
            trackActivationOnce(state.profile, "saved", dish.id);
          }

          if (!tasteDish) {
            return {
              profile: {
                ...state.profile,
                favouriteDishIds: nextIds,
                stats: { ...state.profile.stats, favouritesCount: nextIds.length },
              },
            };
          }

          const updatedTasteVector = processExplicitFeedback(state.profile.tasteVector, {
            type: feedbackType,
            dishVector: tasteDish.tasteVector,
            dishConfidence: tasteDish.tasteConfidence,
            timestamp: Date.now(),
          });
          interactionInput = {
            type: isFavourite ? "unsaved" : "saved",
            surface: "profile",
            dish: tasteDish,
          };
          const event = createTasteEvent(
            interactionInput,
            state.profile.tasteVector,
            updatedTasteVector,
            true,
          );
          recordedEvent = event;

          const nextProfile = {
            ...state.profile,
            favouriteDishIds: nextIds,
            stats: {
              ...state.profile.stats,
              favouritesCount: nextIds.length,
            },
            tasteVector: updatedTasteVector,
            recommendationSignals: bumpRecommendationSignals(state.profile, feedbackType),
          };

          return {
            profile: nextProfile,
            tasteProfile: {
              ...state.tasteProfile,
              vector: updatedTasteVector,
            },
            tasteInteractionEvents: appendTasteEvent(state.tasteInteractionEvents, event),
          };
        });
        if (interactionInput) {
          persistTasteInteraction(interactionInput, recordedEvent);
        }
        if (getServiceProvider().mode === "mock") {
          pendingFavouriteDishToggles.delete(dishId);
          trackFavouriteResult(!wasFavourite);
          return { status: wasFavourite ? "removed" : "saved" };
        }

        if (ownerUserId && isStillOwner() && isDishIntentTransportAvailable()) {
          useMutationOutboxStore.getState().enqueue(ownerUserId, "save", dishId, !wasFavourite);
          pendingFavouriteDishToggles.delete(dishId);
          void flushMutationOutbox(ownerUserId);
          trackFavouriteResult(!wasFavourite);
          return { status: wasFavourite ? "removed" : "saved" };
        }

        const optimisticProfile = get().profile;
        try {
          // Write the state the user asked for; a server toggle could flip a stale tap.
          const saved = await getHungryService().profile.setFavourite(
            dishId,
            !wasFavourite,
            ownerUserId,
          );
          if (!isStillOwner()) return staleFavouriteResult();
          setFavouriteMembership(set, dishId, saved);
          trackFavouriteResult(saved);
          return { status: saved ? "saved" : "removed" };
        } catch (error) {
          if (!isStillOwner()) return staleFavouriteResult();
          console.error("Failed to sync favourite toggle", error);
          reportError(error, { screen: "profile_store", action: "sync_favourite_toggle" });
          if (get().profile === optimisticProfile) {
            set(previousSnapshot);
          } else {
            setFavouriteMembership(set, dishId, wasFavourite);
          }
          return {
            status: "failed",
            reason: "sync_failed",
            message: "Couldn't update your favourites. Check your connection and try again.",
          };
        } finally {
          pendingFavouriteDishToggles.delete(dishId);
        }
      },
      addFavourites: async (dishes, options) => {
        const session = getSessionStoreState();
        if (!session.isAuthenticated) return dishes;
        const ownerUserId = session.authenticatedUserId ?? undefined;
        const ownerEpoch = profileAccountEpoch;
        const isStillOwner = () => {
          const current = getSessionStoreState();
          return (
            profileAccountEpoch === ownerEpoch &&
            current.isAuthenticated &&
            (current.authenticatedUserId ?? undefined) === ownerUserId
          );
        };
        const seen = new Set(get().profile.favouriteDishIds);
        const toAdd = dishes.filter((dish) => {
          if (seen.has(dish.id) || pendingFavouriteDishToggles.has(dish.id)) return false;
          seen.add(dish.id);
          return true;
        });
        if (toAdd.length === 0) return [];
        const ids = toAdd.map((dish) => dish.id);
        ids.forEach((id) => pendingFavouriteDishToggles.add(id));
        const previousSnapshot = {
          profile: get().profile,
          tasteProfile: get().tasteProfile,
          tasteInteractionEvents: get().tasteInteractionEvents,
        };
        const interactions: { input: RecordTasteInteractionInput; event: TasteInteractionEvent }[] =
          [];
        // One store update for every dish: membership, and the taste nudge a save gives.
        set((state) => {
          let profile = state.profile;
          let tasteInteractionEvents = state.tasteInteractionEvents;
          for (const dish of toAdd) {
            trackActivationOnce(profile, "saved", dish.id);
            if (!isFullFavouriteDish(dish)) continue;
            const updatedTasteVector = processExplicitFeedback(profile.tasteVector, {
              type: "saved",
              dishVector: dish.tasteVector,
              dishConfidence: dish.tasteConfidence,
              timestamp: Date.now(),
            });
            const input: RecordTasteInteractionInput = { type: "saved", surface: "profile", dish };
            const event = createTasteEvent(input, profile.tasteVector, updatedTasteVector, true);
            interactions.push({ input, event });
            tasteInteractionEvents = appendTasteEvent(tasteInteractionEvents, event);
            profile = {
              ...profile,
              tasteVector: updatedTasteVector,
              recommendationSignals: bumpRecommendationSignals(profile, "saved"),
            };
          }
          const favouriteDishIds = [...state.profile.favouriteDishIds, ...ids];
          return {
            profile: {
              ...profile,
              favouriteDishIds,
              stats: { ...profile.stats, favouritesCount: favouriteDishIds.length },
            },
            tasteProfile: { ...state.tasteProfile, vector: profile.tasteVector },
            tasteInteractionEvents,
          };
        });
        // n-plus-one-ok: fire-and-forget taste signals, at most 8 pending guest saves; there is no batched feedback RPC yet.
        interactions.forEach(({ input, event }) => persistTasteInteraction(input, event));
        const trackSaved = () =>
          toAdd.forEach((dish) =>
            trackAnalyticsEvent("dish_favourited", {
              dish_id: dish.id,
              venue_id: dish.venueId,
              surface: options?.surface,
            }),
          );
        if (getServiceProvider().mode === "mock") {
          ids.forEach((id) => pendingFavouriteDishToggles.delete(id));
          trackSaved();
          return [];
        }
        const optimisticProfile = get().profile;
        try {
          await getHungryService().profile.addFavourites(ids, ownerUserId);
          if (!isStillOwner()) return toAdd;
          trackSaved();
          return [];
        } catch (error) {
          if (!isStillOwner()) return toAdd;
          console.error("Failed to save favourites", error);
          reportError(error, { screen: "profile_store", action: "save_favourites" });
          if (get().profile === optimisticProfile) {
            set(previousSnapshot);
          } else {
            ids.forEach((id) => setFavouriteMembership(set, id, false));
          }
          return toAdd;
        } finally {
          ids.forEach((id) => pendingFavouriteDishToggles.delete(id));
        }
      },
      updateProfile: (next) => {
        const previousProfile = get().profile;
        set((state) => ({
          profile: {
            ...state.profile,
            ...next,
          },
        }));
        const optimisticProfile = get().profile;
        if (!shouldSyncAuthenticatedProfile(optimisticProfile)) {
          return;
        }
        void getHungryService()
          .profile.updateProfile(next)
          .catch((error) => {
            console.error("Failed to sync profile update", error);
            reportError(error, { screen: "profile_store", action: "sync_profile_update" });
            if (get().profile !== optimisticProfile) return;
            set({ profile: previousProfile });
          });
      },
      setProfileVisibility: async (profileVisibility) => {
        const currentVisibility = get().profile.profileVisibility;
        if (currentVisibility === profileVisibility) return true;
        const previousProfile = get().profile;
        set((state) => ({
          profile: {
            ...state.profile,
            profileVisibility,
          },
        }));
        const optimisticProfile = get().profile;
        if (!shouldSyncAuthenticatedProfile(optimisticProfile)) {
          return true;
        }
        try {
          await getHungryService().profile.updateProfile({ profileVisibility });
          return true;
        } catch (error) {
          console.error("Failed to update profile visibility", error);
          reportError(error, { screen: "profile_store", action: "update_profile_visibility" });
          if (get().profile === optimisticProfile) set({ profile: previousProfile });
          return false;
        }
      },
      setTasteVector: (tasteVector) => {
        const previousSnapshot = {
          profile: get().profile,
          tasteProfile: get().tasteProfile,
          tasteInteractionEvents: get().tasteInteractionEvents,
        };
        set((state) => {
          trackAnalyticsEvent("taste_quiz_completed", {
            skipped: false,
            vector: tasteVector,
          });
          const event = createTasteEvent(
            { type: "quiz_completed", surface: "profile" },
            state.profile.tasteVector,
            tasteVector,
            true,
          );
          return {
            profile: {
              ...state.profile,
              tasteVector,
              tasteProfile: state.profile.tasteProfile
                ? { ...state.profile.tasteProfile, vector: tasteVector }
                : undefined,
              recommendationSignals: {
                confidence: clampConfidence(
                  (state.profile.recommendationSignals?.confidence ?? 0) + 0.05,
                ),
                signalCount: (state.profile.recommendationSignals?.signalCount ?? 0) + 1,
                lastSignalAt: event.createdAt,
              },
            },
            tasteProfile: {
              ...state.tasteProfile,
              vector: tasteVector,
            },
            tasteInteractionEvents: appendTasteEvent(state.tasteInteractionEvents, event),
          };
        });
        const optimisticProfile = get().profile;
        if (!shouldSyncAuthenticatedProfile(optimisticProfile)) {
          return Promise.resolve(true);
        }
        return getHungryService()
          .profile.updateTasteVector(tasteVector)
          .then(() => true)
          .catch((error: unknown) => {
            console.error("Failed to sync taste vector", error);
            reportError(error, { screen: "profile_store", action: "sync_taste_vector" });
            if (get().profile === optimisticProfile) set(previousSnapshot);
            return false;
          });
      },
      setTasteProfile: (tasteProfile) => {
        const previousSnapshot = {
          profile: get().profile,
          tasteProfile: get().tasteProfile,
          tasteInteractionEvents: get().tasteInteractionEvents,
        };
        set((state) => {
          trackAnalyticsEvent("taste_quiz_completed", {
            skipped: false,
            vector: tasteProfile.vector,
            neophiliaIndex: tasteProfile.neophiliaIndex,
            textureArchetype: tasteProfile.textureArchetype,
          });
          const event = createTasteEvent(
            { type: "quiz_completed", surface: "profile" },
            state.profile.tasteVector,
            tasteProfile.vector,
            true,
          );
          return {
            profile: {
              ...state.profile,
              tasteVector: tasteProfile.vector,
              tasteProfile,
              recommendationSignals: {
                confidence: clampConfidence(
                  (state.profile.recommendationSignals?.confidence ?? 0) + 0.05,
                ),
                signalCount: (state.profile.recommendationSignals?.signalCount ?? 0) + 1,
                lastSignalAt: event.createdAt,
              },
            },
            tasteProfile,
            tasteInteractionEvents: appendTasteEvent(state.tasteInteractionEvents, event),
          };
        });
        const optimisticProfile = get().profile;
        if (!shouldSyncAuthenticatedProfile(optimisticProfile)) {
          return;
        }
        void getHungryService()
          .profile.updateTasteProfile(tasteProfile)
          .catch((error) => {
            console.error("Failed to sync taste profile", error);
            reportError(error, { screen: "profile_store", action: "sync_taste_profile" });
            if (get().profile !== optimisticProfile) return;
            set(previousSnapshot);
          });
      },
      setDietaryPreferences: (dietaryPreferences, options) => {
        const previousProfile = get().profile;
        set((state) => {
          // Religious and health diets are sensitive (PDPA): only how many were picked is sent.
          trackAnalyticsEvent("dietary_preferences_set", {
            flag_count: dietaryPreferences.length,
            surface: options?.surface ?? null,
          });
          return {
            profile: {
              ...state.profile,
              dietaryPreferences,
            },
          };
        });
        const optimisticProfile = get().profile;
        if (!shouldSyncAuthenticatedProfile(optimisticProfile)) {
          return;
        }
        void getHungryService()
          .profile.updateDietaryPreferences(dietaryPreferences)
          .catch((error) => {
            console.error("Failed to sync dietary preferences", error);
            reportError(error, { screen: "profile_store", action: "sync_dietary_preferences" });
            if (get().profile !== optimisticProfile) return;
            set({ profile: previousProfile });
          });
      },
      setMaxDishBudget: (maxDishBudget, options) => {
        trackAnalyticsEvent("budget_preference_set", {
          max_dish_budget: maxDishBudget ?? null,
          surface: options?.surface ?? null,
        });
        const previousProfile = get().profile;
        set((state) => ({ profile: { ...state.profile, maxDishBudget } }));
        const optimisticProfile = get().profile;
        if (!shouldSyncAuthenticatedProfile(optimisticProfile)) {
          return;
        }
        void getHungryService()
          .profile.updateMaxDishBudget(maxDishBudget ?? null)
          .catch((error) => {
            console.error("Failed to sync dish budget", error);
            reportError(error, { screen: "profile_store", action: "sync_dish_budget" });
            if (get().profile !== optimisticProfile) return;
            set({ profile: previousProfile });
          });
      },
      addReview: (dish) =>
        set((state) => {
          const reviewedDishIds = state.profile.reviewedDishIds.includes(dish.id)
            ? state.profile.reviewedDishIds
            : [...state.profile.reviewedDishIds, dish.id];

          return {
            profile: {
              ...state.profile,
              reviewedDishIds,
              stats: {
                ...state.profile.stats,
                // Each posted review counts; "Tried" taps never do.
                dishesReviewed: state.profile.stats.dishesReviewed + 1,
              },
            },
          };
        }),
      addReviewedDish: (dishId) =>
        set((state) => {
          const alreadyTried = state.profile.reviewedDishIds.includes(dishId);
          const reviewedDishIds = alreadyTried
            ? state.profile.reviewedDishIds
            : [...state.profile.reviewedDishIds, dishId];
          if (!alreadyTried) {
            trackActivationOnce(state.profile, "tried", dishId);
          }

          // Tried is not a review: stats.dishesReviewed is left alone.
          return { profile: { ...state.profile, reviewedDishIds } };
        }),
      removeReviewedDish: (dishId) =>
        set((state) => {
          const reviewedDishIds = state.profile.reviewedDishIds.filter((id) => id !== dishId);
          return { profile: { ...state.profile, reviewedDishIds } };
        }),
      setDishTried: async (dishId, tried) => {
        const previousIds = get().profile.reviewedDishIds;
        if (tried) {
          get().addReviewedDish(dishId);
          const knownDish = getDataRepository().getDishById(dishId);
          if (knownDish) {
            const { useMascotStore } =
              require("./useMascotStore") as typeof import("./useMascotStore");
            useMascotStore.getState().recordDishTry(knownDish);
          }
        } else get().removeReviewedDish(dishId);
        if (!shouldSyncAuthenticatedProfile(get().profile)) return true;
        const ownerId = getSessionStoreState().authenticatedUserId;
        if (ownerId && ownerId === get().profile.id && isDishIntentTransportAvailable()) {
          useMutationOutboxStore.getState().enqueue(ownerId, "tried", dishId, tried);
          void flushMutationOutbox(ownerId);
          return true;
        }
        try {
          const savedIds = await getHungryService().profile.setDishTried(dishId, tried);
          set((state) => ({ profile: { ...state.profile, reviewedDishIds: savedIds } }));
          return true;
        } catch (error) {
          console.error("Failed to save the Tried mark", error);
          reportError(error, { screen: "profile_store", action: "save_the_tried_mark" });
          set((state) => ({ profile: { ...state.profile, reviewedDishIds: previousIds } }));
          return false;
        }
      },
      recordReviewEntry: (dishId, entry) => {
        let recordedEvent: TasteInteractionEvent | undefined;
        let interactionInput: RecordTasteInteractionInput | undefined;
        set((state) => {
          const dish = getDataRepository().getDishById(dishId);
          if (!dish) {
            return {
              reviewEntries: {
                ...state.reviewEntries,
                [dishId]: {
                  ...entry,
                  text: entry.text.trim(),
                  createdAt: new Date().toISOString(),
                },
              },
            };
          }

          const feedbackType = getRatingFeedbackType(entry.rating);
          const updatedTasteVector = processExplicitFeedback(state.profile.tasteVector, {
            type: feedbackType,
            dishVector: dish.tasteVector,
            timestamp: Date.now(),
          });
          interactionInput = { type: "review", surface: "review", dish, rating: entry.rating };
          const event = createTasteEvent(
            interactionInput,
            state.profile.tasteVector,
            updatedTasteVector,
            true,
          );
          recordedEvent = event;

          return {
            reviewEntries: {
              ...state.reviewEntries,
              [dishId]: {
                ...entry,
                text: entry.text.trim(),
                createdAt: new Date().toISOString(),
              },
            },
            profile: {
              ...state.profile,
              tasteVector: updatedTasteVector,
              recommendationSignals: bumpRecommendationSignals(state.profile, feedbackType),
            },
            tasteProfile: {
              ...state.tasteProfile,
              vector: updatedTasteVector,
            },
            tasteInteractionEvents: appendTasteEvent(state.tasteInteractionEvents, event),
          };
        });
        if (interactionInput) {
          persistTasteInteraction(interactionInput, recordedEvent);
        }
      },
      recordTasteInteraction: (rawInput) => {
        // Settings > "Allow search history" off: no search signal and no query text is kept.
        const allowSearchHistory = useUIStore.getState().allowSearchHistory;
        if (!allowSearchHistory && rawInput.type === "search_query") return undefined;
        const input = allowSearchHistory ? rawInput : { ...rawInput, query: undefined };
        let recordedEvent: TasteInteractionEvent | undefined;
        set((state) => {
          const feedbackType = getInteractionFeedbackType(input);
          const interactionVector = resolveInteractionVector(input, state.profile);
          const capped = isCappedInteraction(state.tasteInteractionEvents, input);

          if (!feedbackType || !interactionVector || capped) {
            const reason: TasteInteractionEvent["reason"] = capped ? "capped" : "missing_signal";
            const event = createTasteEvent(
              input,
              state.profile.tasteVector,
              state.profile.tasteVector,
              false,
              reason,
            );
            recordedEvent = event;
            return {
              tasteInteractionEvents: appendTasteEvent(state.tasteInteractionEvents, event),
            };
          }

          const updatedTasteVector = processExplicitFeedback(state.profile.tasteVector, {
            type: feedbackType,
            dishVector: interactionVector,
            dishConfidence: input.dish?.tasteConfidence,
            timestamp: Date.now(),
          });
          const event = createTasteEvent(
            input,
            state.profile.tasteVector,
            updatedTasteVector,
            true,
          );
          recordedEvent = event;

          trackAnalyticsEvent("taste_interaction_recorded", {
            type: input.type,
            surface: input.surface,
            dish_id: input.dish?.id ?? input.dishId,
            query: input.query,
            applied: true,
          });

          const isPositiveClusterSignal =
            feedbackType === "saved" ||
            feedbackType === "dish_like" ||
            feedbackType === "dish_result_click" ||
            feedbackType === "hawker_tag_positive" ||
            feedbackType === "rating_4_star" ||
            feedbackType === "rating_5_star";

          const nowIso = new Date().toISOString();
          const nextClusters = isPositiveClusterSignal
            ? updateTasteClusters(
                state.tasteClusters,
                interactionVector,
                feedbackType === "rating_5_star" || feedbackType === "saved" ? 1.25 : 0.85,
                getCurrentMealSlot(),
                nowIso,
              )
            : state.tasteClusters;

          let nextSummaries = state.likedDishSummaries;
          if (isPositiveClusterSignal && input.dish?.id) {
            const merged: Record<string, LikedDishSummary> = {
              ...state.likedDishSummaries,
              [input.dish.id]: {
                dishId: input.dish.id,
                name: input.dish.name,
                cuisineTags: input.dish.cuisineTags ?? [],
                foodTypeTag: input.dish.foodTypeTag,
                tasteVector: input.dish.tasteVector,
                tasteConfidence: input.dish.tasteConfidence,
                updatedAt: nowIso,
              },
            };
            const entries = Object.entries(merged);
            if (entries.length > MAX_LIKED_DISH_SUMMARIES) {
              entries.sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt));
              nextSummaries = Object.fromEntries(entries.slice(0, MAX_LIKED_DISH_SUMMARIES));
            } else {
              nextSummaries = merged;
            }
          }

          return {
            profile: {
              ...state.profile,
              tasteVector: updatedTasteVector,
              recommendationSignals: bumpRecommendationSignals(state.profile, feedbackType),
            },
            tasteProfile: {
              ...state.tasteProfile,
              vector: updatedTasteVector,
            },
            tasteClusters: nextClusters,
            likedDishSummaries: nextSummaries,
            tasteInteractionEvents: appendTasteEvent(state.tasteInteractionEvents, event),
          };
        });
        const affinitySignal = getAffinitySignal(input, recordedEvent);
        const affinityDishId = input.dish?.id ?? input.dishId;
        if (affinitySignal && affinityDishId) {
          const dish = input.dish ?? getDataRepository().getDishById(affinityDishId);
          set((state) => {
            const existing = state.foodHistory.find((row) => row.dishId === affinityDishId);
            const next = applyAffinityEvent(existing, {
              dishId: affinityDishId,
              signal: affinitySignal,
              foodType: dish?.foodTypeTag,
              venueId: dish?.venueId,
            });
            return {
              foodHistory: [
                next,
                ...state.foodHistory.filter((row) => row.dishId !== affinityDishId),
              ],
            };
          });
        }
        persistTasteInteraction(input, recordedEvent);
        // What the diner just did, kept for this visit only: it nudges Home's ranking, not the saved palate.
        const sessionKind = SESSION_KIND_BY_INTERACTION[input.type];
        if (sessionKind && affinityDishId) {
          useFeedFeedbackStore.getState().recordSessionAction(affinityDishId, sessionKind);
        }
        return recordedEvent;
      },
      clearProfile: () => {
        bumpProfileAccountEpoch();
        set({
          profile: withNeutralTasteProfile(
            ensureSupabaseCompatibleProfile(getDataRepository().getProfile(false)),
          ),
          tasteProfile: NEUTRAL_TASTE_PROFILE,
          tasteInteractionEvents: [],
          likedDishSummaries: {},
          tasteClusters: [],
          reviewEntries: {},
          provisionalOnboardingMigration: undefined,
          favouritesRehydrationFailed: false,
          foodHistory: [],
        });
        void useStallHistoryStore.getState().load("");
      },
    }),
    {
      name: "hungry-profile-v1",
      storage: hungryPersistStorage,
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        if (!state.profile) {
          state.profile = withNeutralTasteProfile(SUPABASE_USER_GUEST_PROFILE);
          state.tasteProfile = NEUTRAL_TASTE_PROFILE;
          return;
        }

        state.profile = withNeutralTasteProfile(
          ensureSupabaseCompatibleProfile(state.profile as UserProfile),
        );
        if (!state.tasteProfile) {
          state.tasteProfile = NEUTRAL_TASTE_PROFILE;
        }
      },
      partialize: (state) => ({
        profile: state.profile,
        tasteProfile: state.tasteProfile,
        tasteInteractionEvents: state.tasteInteractionEvents,
        reviewEntries: state.reviewEntries,
        provisionalOnboardingMigration: state.provisionalOnboardingMigration,
        foodHistory: state.foodHistory,
      }),
    },
  ),
);

/** Taste interactions that also count as what the diner did in this visit (see sessionShift). */
const SESSION_KIND_BY_INTERACTION: Partial<
  Record<RecordTasteInteractionInput["type"], SessionActionKind>
> = {
  dish_result_click: "open",
  food_button_click: "open",
  saved: "save",
  dish_like: "save",
  dismissed: "hide",
};

/** Same signals the server trigger counts (20261020080000); saves and ratings come from favourites and reviews. */
function getAffinitySignal(
  input: RecordTasteInteractionInput,
  event: TasteInteractionEvent | undefined,
): AffinitySignal | undefined {
  if (input.type === "dismissed") return "dismissed";
  if (!event?.applied) return undefined;
  if (input.type === "dish_like") return "dish_like";
  if (input.type === "dish_result_click" || input.type === "food_button_click") return "click";
  return undefined;
}

/** Food history for ranking: stored rows, plus favourites and tried dishes the rows do not cover yet. */
export function selectFoodHistoryRows(
  state: Pick<ProfileState, "foodHistory" | "profile">,
): UserDishAffinity[] {
  const isSupabase = getServiceProvider().mode === "supabase";
  const repository = isSupabase ? undefined : getDataRepository();
  return mergeFoodHistory(
    state.foodHistory,
    deriveLocalFoodHistory(state.profile, (dishId) => repository?.getDishById(dishId)),
  );
}

export const getTasteSimilarityWithDish = (profile: UserProfile, dish: DishDetail) =>
  tasteMatchPercent(profile.tasteVector, dish.tasteVector);
