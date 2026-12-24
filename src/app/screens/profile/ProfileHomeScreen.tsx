import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import { useIsFocused } from "@react-navigation/native";

import { ActivityBellButton } from "@/components/foodPortfolio/ActivityBellButton";
import { FoodPortfolioSection } from "@/components/foodPortfolio/FoodPortfolioSection";
import { FavouriteDishesRow } from "@/components/profile/FavouriteDishesRow";
import { ProfileReviewCard } from "@/components/profile/ProfileReviewCard";
import { ProfileStatRow, STAT_UNAVAILABLE } from "@/components/profile/ProfileStatRow";
import { TasteRadar } from "@/components/profile/TasteRadar";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Badge,
  Button,
  CircularGlassButton,
  EmptyState,
  HeroBentoStatCard,
  PressableScale,
  SegmentedPillControl,
} from "@/components/ui";
import { HungryPlusQuickSheet } from "@/features/paywall/HungryPlusQuickSheet";
import { BAO_LOOK_LIST, BAO_LOOK_META } from "@/features/mascot/baoAssets";
import { getOwnProfileHandle } from "@/lib/services/profileHandle";
import { useHungryPlusStore } from "@/store/useHungryPlusStore";
import { ShareLinkCard } from "@/components/social";
import { AchievementBadgeArt } from "@/components/gamification/AchievementBadgeArt";
import { PassportCard } from "@/components/gamification/PassportCard";
import { FoodCredBadge } from "@/components/gamification/FoodCredBadge";
import { computeAchievements } from "@/features/achievements/achievements";
import { useAchievementInput } from "@/features/achievements/useAchievementInput";
import { preloadRoute } from "@/features/navigation/prefetch";
import { listSharedStallPosts, mergeStallPosts } from "@/features/social/sharedStallPosts";
import {
  buildTastePersonaSummary,
  buildTasteShareMessage,
  hasTasteSignal,
} from "@/features/profile/tasteFingerprint";
import { formatMemberSince } from "@/features/profile/relativeDate";
import { pluralLabel } from "@/features/profile/plural";
import { useProfileFavouriteDishes } from "@/features/profile/useProfileFavouriteDishes";
import { useRememberedState } from "@/features/profile/useRememberedState";
import { readCacheKey } from "@/store/useReadCacheStore";
import { useReviewDishDetails } from "@/features/profile/useReviewDishDetails";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { useExperimentVariant } from "@/lib/experiments/experiments";
import { reportError } from "@/lib/monitoring/reportError";
import { OwnReviewMenuButton, useOwnReviewEditor } from "@/features/profile/useOwnReviewEditor";
import { profileShareUrl, shareProfileLink } from "@/features/share/profileShare";
import { biteToStallPost } from "@/lib/services/postTransforms";
import { getRootNavigation } from "@/app/navigation/getRootNavigation";
import { getHungryService } from "@/lib/services/serviceProvider";
import { useProfileStore } from "@/store/useProfileStore";
import { selectPreferencesOwnedBy, usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import { hasActivePreferenceSignals } from "@/lib/ai/preferenceEngineV3";
import { usePublishedPostStore } from "@/store/usePublishedPostStore";
import { BaoAvatarStill, BaoMascot } from "@/components/mascot/BaoMascot";
import { SINGAPORE_NOODLE_COLLECTION_01_META } from "@/features/paywall/munchyCostumeMeta";
import { useMascotStore } from "@/store/useMascotStore";
import { PendingDeletionBanner } from "@/features/auth/PendingDeletionBanner";
import { useHungryTheme } from "@/theme";
import { useSessionStore } from "@/store/useSessionStore";
import { useStoryStore } from "@/store/useStoryStore";
import { ProfileGridSkeleton, ProfileReviewsSkeleton } from "./ProfileGridSkeleton";
import { ProfileScreenShell } from "./ProfileScreenShell";
import { useMerchantStore } from "@/store/useMerchantStore";
import { palateSummary } from "@/features/detail/perceivedTaste";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { useFoodCredStore } from "@/store/useFoodCredStore";
import { usePassportStore } from "@/store/usePassportStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import { useStallSubmissionStore } from "@/store/useStallSubmissionStore";
import { useUIStore } from "@/store/useUIStore";
import {
  BottomSheetBackdrop,
  BottomSheetModal,
  BottomSheetScrollView,
  BottomSheetView,
} from "@gorhom/bottom-sheet";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Review, StallPost } from "@/types/domain";

/** Own posts per server page; matches listUserPosts' default page size. */
const OWN_POSTS_PAGE_SIZE = 60;
/** Review cards shown inline; the rest are one tap away in Review History. */
const OWN_REVIEWS_INLINE_LIMIT = 20;
/** Coming back to the tab within this window reuses the reviews already loaded. */
const OWN_REVIEWS_STALE_MS = 60_000;
/** getUserReviews' default page: a full page means the list may be cut off. */
const OWN_REVIEWS_PAGE_SIZE = 200;

function haveEqualPosts(left: StallPost[], right: StallPost[]) {
  if (left.length !== right.length) return false;

  for (let i = 0; i < left.length; i += 1) {
    const lhs = left[i];
    const rhs = right[i];

    if (
      lhs.id !== rhs.id ||
      lhs.authorId !== rhs.authorId ||
      lhs.authorName !== rhs.authorName ||
      lhs.createdAt !== rhs.createdAt ||
      lhs.venueId !== rhs.venueId
    ) {
      return false;
    }
  }

  return true;
}

type ProfileHomeProps = {
  navigation: any;
};

/** Your own profile. Other people's profiles are UserProfileScreen / UserProfileContent. */
export function ProfileHomeScreen({ navigation }: ProfileHomeProps) {
  const { colorScheme, componentRadii, componentSizes, palette, spacing, radii, shadows } =
    useHungryTheme();
  // On a 320pt phone the title steps down a size and Share shows its icon alone.
  const compactTasteHeader = useWindowDimensions().width < 360;
  const headerActionSize = spacing[8] + spacing[2.5];
  const profile = useProfileStore((state) => state.profile);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  // A restored session can be signed in before its profile loads; the placeholder id is not a uuid.
  const hasAccountProfile = isAuthenticated && profile.id !== "guest-user";
  // Home is Discover, so the social feed's bell is hidden; the Food Portfolio puts it here.
  const showActivityBell =
    hasAccountProfile &&
    FEATURE_FLAGS.foodPortfolioEnabled &&
    FEATURE_FLAGS.activityEnabled &&
    !FEATURE_FLAGS.socialFeedEnabled;
  const setReturnRoute = useSessionStore((state) => state.setReturnRoute);
  const setMerchantAccount = useMerchantStore((state) => state.setAccount);
  const { loadStories } = useStoryStore();
  const loadCredProfile = useFoodCredStore((s) => s.loadCredProfile);
  const loadStallSubmissions = useStallSubmissionStore((s) => s.loadSubmissions);
  const stallSubmissions = useStallSubmissionStore((s) => s.submissions);
  const loadStallInteractions = useStallInteractionStore((s) => s.loadInteractions);
  const stallInteractions = useStallInteractionStore((state) => state.interactions);
  const computePassportProgress = usePassportStore((s) => s.computeProgress);
  const insets = useSafeAreaInsets();
  const showToast = useUIStore((state) => state.showToast);
  // The posts feed is archived: no Posts tab and no post reads without it.
  const socialFeedEnabled = FEATURE_FLAGS.socialFeedEnabled;
  /** Your approved follower/following counts; null until loaded, "unavailable" after a failed read. */
  // The last answers this account saw fill the page on the first frame; each read below then
  // refreshes them in the background.
  const [followCounts, setFollowCounts, rememberFollowCounts] = useRememberedState<
    | {
        followersCount: number;
        followingCount: number;
      }
    | "unavailable"
  >(hasAccountProfile ? readCacheKey(profile.id, `follow-counts:${profile.id}`) : null);
  const shareSheetRef = useRef<BottomSheetModal>(null);
  /** Incoming pending follow requests; null until loaded. */
  const [followRequestCount, setFollowRequestCount, rememberFollowRequestCount] =
    useRememberedState<number>(
      hasAccountProfile ? readCacheKey(profile.id, "follow-request-count") : null,
    );
  const triedStallIds = useMemo(
    () =>
      Object.values(stallInteractions)
        .filter((interaction) => interaction.isTried)
        .map((interaction) => interaction.stallId),
    [stallInteractions],
  );

  // The share sheet holds only link actions: as tall as they are plus the home-indicator inset.
  const shareSnapPoints = useMemo(() => [150 + insets.bottom + 24], [insets.bottom]);
  const gamificationEnabled = FEATURE_FLAGS.gamificationEnabled;
  const passportEnabled = FEATURE_FLAGS.passportEnabled;
  const storiesEnabled = FEATURE_FLAGS.storiesEnabled;
  const [isTasteShareSheetOpen, setIsTasteShareSheetOpen] = useState(false);
  // A profile photo that fails to load falls back to initials, never a blank circle.
  const [avatarFailed, setAvatarFailed] = useState(false);
  useEffect(() => setAvatarFailed(false), [profile.avatarUrl]);
  const [profilePosts, setProfilePosts] = useState<StallPost[]>([]);
  // Server rows fetched so far (offset for the next page) and whether another page may exist.
  const [loadedPostRows, setLoadedPostRows] = useState(0);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [isLoadingMorePosts, setIsLoadingMorePosts] = useState(false);
  const [postsLoadFailed, setPostsLoadFailed] = useState(false);
  const [postsLoaded, setPostsLoaded] = useState(false);
  const [postsReloadKey, setPostsReloadKey] = useState(0);
  // Bumped when the user deletes a post, so the grid drops it on return.
  const publishedPostsVersion = usePublishedPostStore((state) => state.version);
  /** Own server reviews; null until the first load finishes. */
  const [ownReviews, setOwnReviews, rememberOwnReviews] = useRememberedState<Review[]>(
    hasAccountProfile ? readCacheKey(profile.id, "own-reviews") : null,
  );
  const [entrySummary, setEntrySummary] = useState<{
    userId: string;
    count: number;
    hasPublic: boolean;
  }>();
  const [ownReviewsFailed, setOwnReviewsFailed] = useState(false);
  /** The first page was full, so Review history holds more than the list shows. */
  const [ownReviewsReloadKey, setOwnReviewsReloadKey] = useState(0);
  const ownReviewsLoadedRef = useRef<{ at: number; key: string } | null>(null);
  const ownReviewEditor = useOwnReviewEditor({
    onUpdated: (updated) =>
      setOwnReviews((current) =>
        current ? current.map((review) => (review.id === updated.id ? updated : review)) : current,
      ),
    onDeleted: (reviewId) =>
      setOwnReviews((current) =>
        current ? current.filter((review) => review.id !== reviewId) : current,
      ),
  });
  const rootNavigation = getRootNavigation(navigation as any);

  const [activeShareTab, setActiveShareTab] = useState<"posts" | "reviews">(
    FEATURE_FLAGS.reviewCreationEnabled || !FEATURE_FLAGS.socialFeedEnabled ? "reviews" : "posts",
  );
  const handleReviewsCardPress = useCallback(() => {
    preloadRoute(navigation, "ReviewHistory");
    navigation.navigate("ReviewHistory");
  }, [navigation]);
  // A/B test: signed-in people whose reviews loaded with none see a first-review card under
  // the stats. Only they are exposed (not guests, the loading skeleton or a failed load).
  const firstReviewNudgeEligible =
    hasAccountProfile &&
    FEATURE_FLAGS.reviewCreationEnabled &&
    ownReviews !== null &&
    !ownReviewsFailed &&
    ownReviews.length === 0;
  const firstReviewNudge = useExperimentVariant("profile_first_review_nudge_v1", {
    enabled: firstReviewNudgeEligible,
  });
  const openReviewComposer = useCallback(() => {
    trackAnalyticsEvent("profile_review_nudge_tapped", {});
    rootNavigation.navigate("ReviewStack", { screen: "ReviewMain" });
  }, [rootNavigation]);
  // 76 inside the 80pt ring and its 2pt border on each side.
  const avatarInitials = useMemo(
    () =>
      profile.displayName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join("") || "HU",
    [isAuthenticated, profile.displayName],
  );

  const isFocused = useIsFocused();
  // One event per visit to the tab, not per re-render.
  useEffect(() => {
    if (!isAuthenticated || !isFocused) return;
    trackAnalyticsEvent("profile_viewed", { self: true, source: "tab" });
  }, [isAuthenticated, isFocused]);

  // Load merchant membership on sign-in so the Business entry shows without a deep link.
  useEffect(() => {
    if (!isAuthenticated || !FEATURE_FLAGS.merchantCentreEnabled) {
      return;
    }

    let isMounted = true;
    getHungryService()
      .merchant.getMerchantAccount()
      .then((account) => {
        if (isMounted) setMerchantAccount(account);
      })
      .catch((error) => {
        reportError(error, { screen: "ProfileHome", action: "load_merchant_account" });
      });

    return () => {
      isMounted = false;
    };
  }, [isAuthenticated, profile.id, setMerchantAccount]);

  // Loads run once per account; tried-stall changes only recompute progress (effect below).
  // Waits for the account profile: the "guest-user" placeholder id is not a uuid.
  useEffect(() => {
    if (!hasAccountProfile) return;
    const logLoadError = (label: string) => (error: unknown) => {
      reportError(error, { screen: "ProfileHome", action: `load_${label}` });
    };

    if (storiesEnabled) {
      void Promise.resolve(loadStories()).catch(logLoadError("stories"));
    }

    void loadStallSubmissions().catch(logLoadError("stall_submissions"));

    // Saved stalls feed the Saved count; tried stalls feed the Passport progress below.
    void loadStallInteractions(profile.id).catch(logLoadError("stall_interactions"));

    if (gamificationEnabled) {
      void loadCredProfile(profile.id).catch(logLoadError("FoodCred"));
    }
  }, [
    gamificationEnabled,
    hasAccountProfile,
    loadCredProfile,
    loadStallSubmissions,
    loadStallInteractions,
    loadStories,
    storiesEnabled,
    profile.id,
  ]);

  useEffect(() => {
    if (!isAuthenticated || !passportEnabled) return;
    computePassportProgress(triedStallIds);
  }, [computePassportProgress, passportEnabled, isAuthenticated, triedStallIds]);

  const loadOwnPostsPage = useCallback(
    (offset: number) =>
      getHungryService()
        .social.listUserPosts(profile.id, { limit: OWN_POSTS_PAGE_SIZE, offset })
        .then((bites) => ({
          rowCount: bites.length,
          nextPosts: bites.map((bite) =>
            biteToStallPost(bite, { authorAvatarUrl: bite.authorAvatar }),
          ),
        })),
    [profile.id],
  );

  useEffect(() => {
    if (!hasAccountProfile || !socialFeedEnabled) {
      setProfilePosts([]);
      setHasMorePosts(false);
      setPostsLoadFailed(false);
      return;
    }

    let isMounted = true;

    const loadProfilePosts = async () => {
      // Own posts come from a server read filtered by author id, so older posts are not
      // cut off by the feed window; matching is by id only (display names are not unique).
      // Each source fails on its own, so a failed server read keeps the locally shared posts.
      const [ownPage, sharedPosts] = await Promise.all([
        loadOwnPostsPage(0).catch((error) => {
          reportError(error, { screen: "ProfileHome", action: "load_posts" });
          return null;
        }),
        listSharedStallPosts().catch(() => [] as StallPost[]),
      ]);
      if (!isMounted) return;
      const nextPosts = mergeStallPosts(
        ownPage?.nextPosts ?? [],
        sharedPosts.filter((post) => post.authorId === profile.id),
      );
      setProfilePosts((current) => (haveEqualPosts(current, nextPosts) ? current : nextPosts));
      setPostsLoadFailed(ownPage === null);
      setPostsLoaded(true);
      setLoadedPostRows(ownPage?.rowCount ?? 0);
      setHasMorePosts(ownPage?.rowCount === OWN_POSTS_PAGE_SIZE);
    };

    void loadProfilePosts();

    return () => {
      isMounted = false;
    };
  }, [
    hasAccountProfile,
    loadOwnPostsPage,
    profile.id,
    postsReloadKey,
    publishedPostsVersion,
    socialFeedEnabled,
  ]);

  const loadMoreProfilePosts = () => {
    if (isLoadingMorePosts || !hasMorePosts) return;
    setIsLoadingMorePosts(true);
    void loadOwnPostsPage(loadedPostRows)
      .then(({ nextPosts, rowCount }) => {
        setProfilePosts((current) => mergeStallPosts(current, nextPosts));
        setLoadedPostRows((current) => current + rowCount);
        setHasMorePosts(rowCount === OWN_POSTS_PAGE_SIZE);
      })
      .catch((error) => {
        reportError(error, { screen: "ProfileHome", action: "load_more_posts" });
        showToast({ message: "Couldn't load more posts. Try again.", tone: "error" });
      })
      .finally(() => setIsLoadingMorePosts(false));
  };

  const sortedProfilePosts = useMemo(() => {
    return [...profilePosts].sort((a, b) => {
      if (a.createdAt === b.createdAt) return 0;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [profilePosts]);

  // Own reviews come from the reviews read, not reviewedDishIds (which also holds "tried" taps).
  // Refetched on focus only when stale, or when a review was added or removed since the last read.
  const reviewedDishKey = profile.reviewedDishIds.join(",");
  useEffect(() => {
    if (!hasAccountProfile || !isFocused) return;
    const loadKey = `${profile.id}:${reviewedDishKey}:${ownReviewsReloadKey}`;
    const loaded = ownReviewsLoadedRef.current;
    if (loaded && loaded.key === loadKey && Date.now() - loaded.at < OWN_REVIEWS_STALE_MS) return;
    let isActive = true;
    setOwnReviewsFailed(false);
    void getHungryService()
      .reviews.getUserReviews(profile.id)
      .then((rows) => {
        if (!isActive) return;
        ownReviewsLoadedRef.current = { at: Date.now(), key: loadKey };
        setOwnReviews(rows);
        rememberOwnReviews(rows);
      })
      .catch((error) => {
        reportError(error, { screen: "ProfileHome", action: "load_own_reviews" });
        if (!isActive) return;
        setOwnReviewsFailed(true);
        setOwnReviews((current) => current ?? []);
      });
    return () => {
      isActive = false;
    };
  }, [hasAccountProfile, isFocused, profile.id, reviewedDishKey, ownReviewsReloadKey]);

  // The review cards on this page; their dish names come from one batched read.
  const inlineReviews = useMemo(
    () => (ownReviews ?? []).slice(0, OWN_REVIEWS_INLINE_LIMIT),
    [ownReviews],
  );
  const { infoFor: reviewDishInfo } = useReviewDishDetails(inlineReviews);
  const openReviewedDish = useCallback(
    (review: Review, position: number) => {
      if (!review.dishId) return;
      trackAnalyticsEvent("profile_item_opened", {
        kind: "review",
        position,
        source: "profile_reviews",
      });
      rootNavigation.navigate("DishDetail", { dishId: review.dishId, source: "profile" });
    },
    [rootNavigation],
  );
  // Counts the saved dish ids and saved stalls; Saved itself skips dishes that left the catalog
  // (SAVED4-16). Stalls alone used to read 0 here, because only dishes were counted.
  const savedStallCount = useMemo(
    () => Object.values(stallInteractions).filter((interaction) => interaction.isSaved).length,
    [stallInteractions],
  );
  const savedCount = profile.stats.favouritesCount + savedStallCount;
  const {
    dishIds: pinnedDishIds,
    isLoaded: pinnedDishesLoaded,
    supported: pinnedDishesSupported,
    save: savePinnedDishes,
  } = useProfileFavouriteDishes(profile.id, isAuthenticated);
  // Only dishes you saved or reviewed can be pinned.
  const pinCandidateIds = useMemo(
    () => [...new Set([...profile.favouriteDishIds, ...profile.reviewedDishIds])],
    [profile.favouriteDishIds, profile.reviewedDishIds],
  );
  // Seen by a signed-in diner who has pins, or dishes to pin, on a backend that stores pins.
  const showcaseEligible =
    isAuthenticated &&
    pinnedDishesLoaded &&
    pinnedDishesSupported &&
    (pinnedDishIds.length > 0 || pinCandidateIds.length > 0);
  const showcaseVariant = useExperimentVariant("profile_favourites_showcase_v1", {
    enabled: showcaseEligible,
  });
  const memberSince = profile.createdAt ? formatMemberSince(profile.createdAt) : "";
  // A full first page may be cut off: then the server's counter (distinct dishes reviewed).
  useEffect(() => {
    if (!hasAccountProfile || !isFocused) return;
    let active = true;
    void getHungryService()
      .reviews.getProfileEntrySummary?.(profile.id)
      .then((summary) => {
        if (active) setEntrySummary(summary && { userId: profile.id, ...summary });
      })
      .catch((error: unknown) =>
        reportError(error, { screen: "ProfileHome", action: "load_entry_summary" }),
      );
    return () => {
      active = false;
    };
  }, [hasAccountProfile, isFocused, profile.id, ownReviewsReloadKey, publishedPostsVersion]);

  const summary = entrySummary?.userId === profile.id ? entrySummary : undefined;
  const canShareProfile = summary?.hasPublic === true && profile.profileVisibility === "public";
  const ownReviewCount =
    summary?.count ??
    (ownReviews === null
      ? null
      : ownReviews.length >= OWN_REVIEWS_PAGE_SIZE
        ? Math.max(profile.stats.dishesReviewed, ownReviews.length)
        : ownReviews.length);

  useEffect(() => {
    // Refetched on focus so a follow or a removed follower shows on return, and preloaded when
    // the tab mounts so numbers are ready on first open.
    if (!hasAccountProfile || !FEATURE_FLAGS.followConnectionsEnabled) return;
    let isActive = true;
    void getHungryService()
      .social.getFollowCounts(profile.id)
      .then((counts) => {
        if (!isActive) return;
        if (counts) rememberFollowCounts(counts);
        setFollowCounts(
          counts ?? {
            followersCount: profile.stats.followersCount ?? 0,
            followingCount: profile.stats.followingCount ?? 0,
          },
        );
      })
      .catch((error) => {
        reportError(error, { screen: "ProfileHome", action: "load_follow_counts" });
        if (isActive) setFollowCounts("unavailable");
      });
    return () => {
      isActive = false;
    };
  }, [
    hasAccountProfile,
    isFocused,
    profile.id,
    profile.stats.followersCount,
    profile.stats.followingCount,
  ]);

  useEffect(() => {
    // Refetch on focus so approving/declining on Follow Requests updates the row. Follow
    // requests are archived with followers and following, so nothing is read without the flag.
    if (!FEATURE_FLAGS.followConnectionsEnabled || !hasAccountProfile || !isFocused) return;

    let isActive = true;

    void getHungryService()
      .social.getFollowRequestCount()
      .then((count) => {
        if (!isActive) return;
        setFollowRequestCount(count);
        rememberFollowRequestCount(count);
      })
      .catch((error) => {
        reportError(error, { screen: "ProfileHome", action: "load_follow_request_count" });
      });

    return () => {
      isActive = false;
    };
  }, [hasAccountProfile, isFocused, profile.id]);

  // A skipped quiz leaves every taste at neutral: that is "not built yet", not a result.
  const hasTasteFingerprint = useMemo(
    () => hasTasteSignal(profile.tasteVector),
    [profile.tasteVector],
  );
  const preferenceStateV3 = usePreferenceV3Store(selectPreferencesOwnedBy(profile.id));
  const hasV3Preferences = useMemo(
    () => hasActivePreferenceSignals(preferenceStateV3),
    [preferenceStateV3],
  );
  const avoidCount = useMemo(
    () =>
      Object.keys(preferenceStateV3.penalties.dislikedDishIds).length +
      Object.keys(preferenceStateV3.penalties.avoidedTokens).length +
      Object.keys(preferenceStateV3.penalties.penalizedFamilies).length +
      Object.keys(preferenceStateV3.penalties.axisPenalties).length,
    [preferenceStateV3],
  );

  const handleShareTaste = useCallback(async () => {
    if (!isAuthenticated || !hasTasteFingerprint) return;
    setIsTasteShareSheetOpen(true);
    shareSheetRef.current?.present();
  }, [hasTasteFingerprint, isAuthenticated]);

  const tasteShareMessage = useMemo(
    () => buildTasteShareMessage(profile.tasteVector),
    [profile.tasteVector],
  );

  // Copies the summary with a link to your profile (usehungry.com/user/:id).
  const copyTasteFingerprintLink = useCallback(async () => {
    try {
      await Clipboard.setStringAsync(
        `${tasteShareMessage}\n\n${profileShareUrl(profile.id, "copy_link")}`,
      );
      trackAnalyticsEvent("taste_fingerprint_shared", { channel: "copy_link" });
      AccessibilityInfo.announceForAccessibility("Taste Fingerprint link copied");
      showToast({
        message: "Your Taste Fingerprint and profile link are on the clipboard.",
        tone: "success",
      });
    } catch (error) {
      reportError(error, { screen: "ProfileHome", action: "copy_taste_fingerprint" });
      showToast({ message: "Couldn't copy. Try again, or use Share instead.", tone: "error" });
    }
  }, [profile.id, showToast, tasteShareMessage]);

  const handleShareProfile = useCallback(async () => {
    try {
      await shareProfileLink(profile.id, profile.displayName);
      trackAnalyticsEvent("profile_shared", { channel: "system_share" });
    } catch (error) {
      reportError(error, { screen: "ProfileHome", action: "share_profile" });
      showToast({ message: "Couldn't open sharing. Please try again.", tone: "error" });
    }
  }, [profile.displayName, profile.id, showToast]);

  const palate = useMemo(() => palateSummary(profile.tasteVector), [profile.tasteVector]);
  const tastePersonaSummary = useMemo(
    () => buildTastePersonaSummary(profile.tasteVector),
    [profile.tasteVector],
  );

  const shareTasteProfileOutsideApp = useCallback(async () => {
    try {
      // The link goes with the text so whoever receives it has something to tap.
      await Share.share({
        message: `${tasteShareMessage}\n\n${profileShareUrl(profile.id, "system_share")}`,
      });
      trackAnalyticsEvent("taste_fingerprint_shared", { channel: "system_share" });
    } catch (error) {
      reportError(error, { screen: "ProfileHome", action: "share_taste_fingerprint" });
      showToast({ message: "Couldn't open sharing. Please try again.", tone: "error" });
    }
  }, [profile.id, showToast, tasteShareMessage]);

  const resetShareSheet = useCallback(() => {
    setIsTasteShareSheetOpen(false);
  }, []);

  const [quickPlusVisible, setQuickPlusVisible] = useState(false);
  const [profileHandle, setProfileHandle] = useState<string | null>(null);
  const isHungryPlusMember = useHungryPlusStore((state) => state.isMember);
  const unlockedCostumeCount = useMascotStore((state) => state.unlockedSlugs.length);
  const equippedBaoLook = useMascotStore((state) => state.equippedBaoLook);

  useEffect(() => {
    if (!hasAccountProfile) {
      setProfileHandle(null);
      return;
    }
    let active = true;
    void getOwnProfileHandle(profile.id)
      .then((result) => {
        if (active) setProfileHandle(result);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [hasAccountProfile, profile.id]);

  const pinnedAchievementIds = usePassportStore((state) => state.pinnedAchievementIds);
  const achievementInput = useAchievementInput();
  const pinnedAchievements = useMemo(() => {
    if (!isAuthenticated || !passportEnabled || pinnedAchievementIds.length === 0) return [];
    const rows = computeAchievements(achievementInput);
    return pinnedAchievementIds
      .map((id) => rows.find((row) => row.id === id))
      .filter((row): row is NonNullable<typeof row> => Boolean(row && row.level > 0));
  }, [achievementInput, isAuthenticated, passportEnabled, pinnedAchievementIds]);

  if (!isAuthenticated) {
    // A guest keeps their place: Sign in opens Login on top, and Back or "Not now" returns here.
    return (
      <ProfileScreenShell title="Profile" showBack={false} testID="profile-signed-out">
        <EmptyState
          title="Your Hungry profile"
          body="Sign in to save dishes, follow people and build your Taste Fingerprint."
          icon={
            <AppSymbol name="person" size={36} weight="regular" color={palette.textSecondary} />
          }
          ctaLabel="Sign in"
          onPress={() => {
            setReturnRoute("Profile");
            rootNavigation.navigate("AuthStack", { screen: "Login" });
          }}
        />
      </ProfileScreenShell>
    );
  }

  // With the Activity bell in the header, follow requests are counted there; one badge is
  // enough (HIG, Notifications), so the gear only carries it when the bell is off.
  const followRequestLabel =
    !showActivityBell && (followRequestCount ?? 0) > 0
      ? `${followRequestCount} follow ${followRequestCount === 1 ? "request" : "requests"}`
      : null;
  const followersValue =
    followCounts === "unavailable"
      ? STAT_UNAVAILABLE
      : followCounts
        ? followCounts.followersCount
        : null;
  const followingValue =
    followCounts === "unavailable"
      ? STAT_UNAVAILABLE
      : followCounts
        ? followCounts.followingCount
        : null;
  const stats = [
    FEATURE_FLAGS.favouritesEnabled
      ? {
          key: "saved",
          label: "Saved",
          value: savedCount,
          accessibilityHint: "Opens your saved dishes, stalls and lists",
          onPress: () => rootNavigation.navigate("MainTabs", { screen: "Saved" }),
        }
      : null,
    FEATURE_FLAGS.reviewCreationEnabled
      ? {
          key: "reviews",
          label: pluralLabel(ownReviewCount, "Review"),
          value: ownReviewCount,
          accessibilityHint: "Opens your review history",
          onPressIn: () => preloadRoute(navigation, "ReviewHistory"),
          onPress: handleReviewsCardPress,
        }
      : null,
    FEATURE_FLAGS.followConnectionsEnabled
      ? {
          key: "followers",
          label: pluralLabel(followersValue, "Follower"),
          value: followersValue,
          onPressIn: () => preloadRoute(navigation, "Followers"),
          onPress: () => navigation.navigate("Followers"),
        }
      : null,
    FEATURE_FLAGS.followConnectionsEnabled
      ? {
          key: "following",
          label: "Following",
          value:
            followCounts === "unavailable"
              ? STAT_UNAVAILABLE
              : followCounts
                ? followCounts.followingCount
                : null,
          onPressIn: () => preloadRoute(navigation, "Following"),
          onPress: () => navigation.navigate("Following"),
        }
      : null,
  ].filter(
    (stat): stat is NonNullable<typeof stat> =>
      stat !== null && (stat.key === "followers" || stat.key === "following" || stat.value !== 0),
  );

  const pinnedMedalsStrip =
    pinnedAchievements.length > 0 ? (
      <View style={{ gap: spacing[2] }} testID="profile-pinned-medals">
        <AppText variant="bodySmallBold" tone="secondary">
          Pinned medals
        </AppText>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}>
          {pinnedAchievements.map((medal) => (
            <Pressable
              key={medal.id}
              accessibilityRole="button"
              accessibilityLabel={`${medal.title}, Level ${medal.level}`}
              onPress={() => rootNavigation.navigate("PassportScreen")}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: palette.surface,
                borderColor: palette.border,
                borderRadius: radii.pill,
                borderWidth: 1,
                flexDirection: "row",
                gap: spacing[1.5],
                opacity: pressed ? 0.85 : 1,
                paddingHorizontal: spacing[2.5],
                paddingVertical: spacing[1.5],
              })}
            >
              <AchievementBadgeArt
                icon={medal.icon}
                level={medal.level}
                totalLevels={medal.totalLevels}
                size={26}
              />
              <AppText variant="micro" style={{ fontWeight: "700" }}>
                {medal.title} · Lv {medal.level}
              </AppText>
            </Pressable>
          ))}
        </View>
      </View>
    ) : null;

  const passportCard =
    isAuthenticated && passportEnabled ? (
      <>
        {pinnedMedalsStrip}
        <PassportCard
          onPressIn={() => preloadRoute(rootNavigation, "PassportScreen")}
          onPress={() => rootNavigation.navigate("PassportScreen")}
        />
      </>
    ) : null;

  const tasteCard = (
    <View
      style={[
        shadows.card,
        {
          backgroundColor: palette.surface,
          borderRadius: componentRadii.card,
          gap: spacing[4],
          padding: spacing[4],
        },
      ]}
    >
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          gap: spacing[2],
        }}
      >
        <View
          style={{
            alignItems: "center",
            flex: 1,
            flexDirection: "row",
            gap: spacing[2],
            minWidth: 0,
          }}
        >
          <AppSymbol name="tasteFingerprint" size={20} color={palette.accentText} />
          <AppText
            variant={compactTasteHeader ? "h3" : "h2"}
            numberOfLines={1}
            style={{ flexShrink: 1 }}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
          >
            Taste Fingerprint
          </AppText>
        </View>
        {hasTasteFingerprint ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share Taste Fingerprint"
            accessibilityHint="Opens sharing options for your Taste Fingerprint"
            onPress={handleShareTaste}
            hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              minHeight: 44,
              minWidth: 44,
              justifyContent: "center",
            }}
          >
            <AppSymbol name="send" size={16} color={palette.accentText} />
            {compactTasteHeader ? null : (
              <AppText variant="micro" tone="accent" style={{ fontWeight: "700" }}>
                Share
              </AppText>
            )}
          </Pressable>
        ) : null}
      </View>
      <AppText style={{ fontWeight: "600" }}>{tastePersonaSummary}</AppText>
      {hasTasteFingerprint ? (
        <View style={{ gap: spacing[1] }} testID="profile-palate-summary">
          {palate.mild.length > 0 ? (
            <AppText variant="bodySmall" testID="profile-palate-mild">
              You like it less {joinWithAnd(palate.mild.map((name) => name.toLowerCase()))} than
              most.
            </AppText>
          ) : null}
          <AppText variant="micro" tone="secondary">
            A dish has one standard level for everyone. Your palate decides how strong it tastes to
            you, and dish pages show that.
          </AppText>
        </View>
      ) : null}
      {hasTasteFingerprint ? (
        <View style={{ alignItems: "center", gap: spacing[3] }}>
          <TasteRadar vector={profile.tasteVector} />
          <Button
            label="See your Taste Palette"
            testID="profile-open-taste-palette"
            accessibilityHint="Shows what Hungry has learned about your taste"
            onPress={() => rootNavigation.navigate("TastePalette")}
          />
          <Button
            label="Retake the taste quiz"
            variant="secondary"
            onPress={() =>
              rootNavigation.navigate("OnboardingStack", {
                screen: "TasteQuiz",
                params: { mode: "profile" },
              })
            }
          />
        </View>
      ) : (
        <View style={{ gap: spacing[2] }}>
          {hasV3Preferences ? (
            <Button
              label="See your Taste Palette"
              testID="profile-open-taste-palette"
              accessibilityHint="Shows what Hungry has learned about your taste"
              onPress={() => rootNavigation.navigate("TastePalette")}
            />
          ) : null}
          <Button
            label="Take the taste quiz"
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={() =>
              rootNavigation.navigate("OnboardingStack", {
                screen: "TasteQuiz",
                params: { mode: "profile" },
              })
            }
            style={{ alignSelf: "flex-start", minHeight: 44 }}
          />
        </View>
      )}
    </View>
  );

  return (
    <ProfileScreenShell
      title="Profile"
      showBack={false}
      testID="profile-home-screen"
      headerRight={
        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
          {showActivityBell ? (
            <ActivityBellButton viewerId={profile.id} size={headerActionSize} />
          ) : null}
          <CircularGlassButton
            icon="streak"
            accessibilityLabel="Open Bao Wardrobe"
            onPress={() => rootNavigation.navigate("MascotCustomisation")}
          />
          <PressableScale
            testID="profile-menu"
            accessibilityRole="button"
            accessibilityLabel={
              followRequestLabel ? `Open settings, ${followRequestLabel}` : "Open settings"
            }
            haptic
            onPressIn={() => preloadRoute(navigation, "Settings")}
            onPress={() => navigation.navigate("Settings")}
            hitSlop={2}
            style={{
              alignItems: "center",
              height: componentSizes.touchTarget,
              justifyContent: "center",
              width: componentSizes.touchTarget,
              backgroundColor: palette.surfaceRaised,
              borderColor: palette.border,
              borderWidth: 1,
              borderRadius: radii.pill,
            }}
          >
            <AppSymbol name="settings" size={20} weight="regular" color={palette.text} />
            {followRequestLabel ? (
              <View
                testID="profile-menu-badge"
                style={{
                  alignItems: "center",
                  backgroundColor: palette.orangeControl,
                  borderRadius: radii.pill,
                  height: 18,
                  justifyContent: "center",
                  minWidth: 18,
                  paddingHorizontal: 4,
                  position: "absolute",
                  right: -2,
                  top: -2,
                }}
              >
                <AppText
                  variant="micro"
                  style={{
                    color: palette.textOnPrimary,
                    fontSize: 11,
                    fontWeight: "700",
                    lineHeight: 14,
                  }}
                >
                  {(followRequestCount ?? 0) > 9 ? "9+" : followRequestCount}
                </AppText>
              </View>
            ) : null}
          </PressableScale>
        </View>
      }
    >
      <View style={{ gap: spacing[4], position: "relative" }}>
        <PendingDeletionBanner />
        <View
          style={[
            shadows.card,
            {
              backgroundColor: palette.surface,
              borderRadius: componentRadii.card,
              borderColor: palette.border,
              borderWidth: 1,
              gap: spacing[4],
              padding: spacing[4],
            },
          ]}
        >
          {/* Nudge-style Profile Header Block: bold displayName + PLUS pill + @handle left, floating Munchy right */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: spacing[3],
              marginBottom: 0,
            }}
          >
            <View style={{ flex: 1, gap: spacing[1] }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: spacing[2],
                }}
              >
                <AppText
                  variant="h1"
                  accessibilityRole="header"
                  numberOfLines={2}
                  style={{ color: palette.text }}
                >
                  {profile.displayName}
                </AppText>
                {FEATURE_FLAGS.hungryPlusPaywallEnabled ? (
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel={
                      isHungryPlusMember ? "Hungry+ member benefits" : "Explore Hungry+"
                    }
                    haptic
                    onPress={() => setQuickPlusVisible(true)}
                    style={{
                      backgroundColor: isHungryPlusMember
                        ? palette.orangeControl
                        : palette.orangeLight,
                      borderColor: isHungryPlusMember ? palette.orangeControl : palette.orange,
                      borderWidth: 1,
                      borderRadius: radii.pill,
                      paddingHorizontal: spacing[2.5],
                      paddingVertical: spacing[1],
                      minHeight: 32,
                      justifyContent: "center",
                    }}
                  >
                    <AppText
                      variant="micro"
                      style={{
                        color: isHungryPlusMember ? palette.textOnPrimary : palette.orangeText,
                        fontWeight: "700",
                      }}
                    >
                      + PLUS
                    </AppText>
                  </PressableScale>
                ) : null}
              </View>
              {profileHandle ? (
                <AppText variant="bodySmall" tone="secondary">
                  @{profileHandle}
                </AppText>
              ) : null}
              {profile.bio ? (
                <AppText variant="bodySmall" tone="secondary" testID="profile-bio">
                  {profile.bio}
                </AppText>
              ) : null}
              {memberSince ? (
                <AppText variant="micro" tone="secondary" testID="profile-member-since">
                  Member since {memberSince}
                </AppText>
              ) : null}
              {gamificationEnabled ? <FoodCredBadge size="sm" /> : null}
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: spacing[2],
                  marginTop: spacing[1],
                }}
              >
                <Button
                  label="Edit"
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  onPressIn={() => preloadRoute(navigation, "EditProfile")}
                  onPress={() => navigation.navigate("EditProfile")}
                  style={{ alignSelf: "flex-start", minHeight: 44 }}
                />
                {canShareProfile ? (
                  <Button
                    label="Share profile"
                    variant="secondary"
                    size="sm"
                    fullWidth={false}
                    leftIcon={<AppSymbol name="share" size={16} color={palette.text} />}
                    accessibilityHint="Shares a link to your Hungry profile"
                    onPress={() => void handleShareProfile()}
                    style={{ alignSelf: "flex-start", minHeight: 44 }}
                  />
                ) : null}
              </View>
            </View>

            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Open Bao Wardrobe"
              haptic
              onPress={() => rootNavigation.navigate("MascotCustomisation")}
              style={{ alignItems: "center", justifyContent: "center", gap: spacing[1] }}
            >
              <BaoMascot
                look={equippedBaoLook}
                size={136}
                interactive={false}
                showAura
                entrance="hop"
                testID="profile-bao-mascot"
                accessibilityLabel={`${BAO_LOOK_META[equippedBaoLook].fullName}, tap to open Bao Wardrobe`}
              />
              <Badge label={BAO_LOOK_META[equippedBaoLook].name} tone="orange" />
            </PressableScale>
          </View>

          {/* 2x2 Overview Bento Grid */}
          <View testID="profile-follow-counts" style={{ gap: spacing[2.5] }}>
            <View style={{ flexDirection: "row", gap: spacing[2.5] }}>
              <HeroBentoStatCard
                title="SAVED"
                value={String(savedCount ?? 0)}
                accessibilityLabel={
                  savedCount === null ? "Saved, unavailable" : `Saved ${savedCount}`
                }
                icon="saved"
                iconColor={palette.saved}
                onPress={() => rootNavigation.navigate("MainTabs", { screen: "Saved" })}
              />
              <HeroBentoStatCard
                title="REVIEWS"
                value={String(ownReviewCount ?? 0)}
                icon="review"
                iconColor={palette.orangeText}
                onPress={handleReviewsCardPress}
              />
            </View>
            {FEATURE_FLAGS.followConnectionsEnabled ? (
              <View style={{ flexDirection: "row", gap: spacing[2.5] }}>
                <HeroBentoStatCard
                  title="FOLLOWERS"
                  value={followersValue === null ? "–" : String(followersValue)}
                  accessibilityLabel={
                    followersValue === STAT_UNAVAILABLE
                      ? "Followers, unavailable"
                      : followersValue === 1
                        ? "Follower 1"
                        : `Followers ${followersValue ?? 0}`
                  }
                  icon="profile"
                  iconColor={palette.textSecondary}
                  onPress={() => navigation.navigate("Followers")}
                />
                <HeroBentoStatCard
                  title="FOLLOWING"
                  value={followingValue === null ? "–" : String(followingValue)}
                  accessibilityLabel={
                    followingValue === STAT_UNAVAILABLE
                      ? "Following, unavailable"
                      : `Following ${followingValue ?? 0}`
                  }
                  icon="following"
                  iconColor={palette.textSecondary}
                  onPress={() => navigation.navigate("Following")}
                />
              </View>
            ) : null}
            <View style={{ flexDirection: "row", gap: spacing[2.5] }}>
              <HeroBentoStatCard
                title="TASTE PALETTE"
                value={
                  avoidCount > 0
                    ? `${avoidCount} avoids`
                    : hasTasteFingerprint || hasV3Preferences
                      ? "Active"
                      : "Set up"
                }
                subtitle="Palate & dislikes"
                icon="tasteFingerprint"
                iconColor={palette.accentText}
                onPress={() => rootNavigation.navigate("TastePalette")}
                testID="profile-bento-taste-palette"
              />
              <HeroBentoStatCard
                title="WARDROBE"
                value={`${unlockedCostumeCount}/${SINGAPORE_NOODLE_COLLECTION_01_META.length}`}
                subtitle="20 dishes / costume"
                icon="streak"
                iconColor={palette.warningText}
                onPress={() => rootNavigation.navigate("MascotCustomisation")}
              />
            </View>
            {FEATURE_FLAGS.hungryPlusPaywallEnabled ? (
              <View style={{ flexDirection: "row", gap: spacing[2.5] }}>
                <HeroBentoStatCard
                  title="HUNGRY+"
                  value={isHungryPlusMember ? "Active" : "Free"}
                  icon="passport"
                  iconColor={palette.orangeText}
                  onPress={() => setQuickPlusVisible(true)}
                />
              </View>
            ) : null}
          </View>
          {followRequestLabel ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${followRequestLabel}. Review them`}
              onPress={() => rootNavigation.navigate("FollowRequests")}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: pressed ? palette.bgSoft : palette.orangeLight,
                borderRadius: componentRadii.card,
                flexDirection: "row",
                gap: spacing[3],
                minHeight: 48,
                paddingHorizontal: spacing[3],
              })}
              testID="profile-follow-requests-row"
            >
              <AppSymbol name="followRequests" size={20} color={palette.accentText} />
              <AppText variant="bodyBold" style={{ flex: 1 }}>
                {followRequestLabel}
              </AppText>
              <AppSymbol name="chevronRight" size={14} color={palette.textMuted} />
            </Pressable>
          ) : null}
          {firstReviewNudgeEligible && firstReviewNudge === "test" ? (
            <View
              testID="profile-first-review-nudge"
              style={{
                backgroundColor: palette.orangeLight,
                borderRadius: componentRadii.card,
                gap: spacing[2],
                padding: spacing[4],
              }}
            >
              <AppText variant="h3">Write your first review</AppText>
              <AppText variant="bodySmall" tone="secondary">
                Rate a dish you have eaten lately. Your reviews help other people pick what to order
                and tune your Taste Fingerprint.
              </AppText>
              <Button
                label="Write a review"
                size="sm"
                fullWidth={false}
                leftIcon={<AppSymbol name="compose" size={16} color={palette.textOnOrange} />}
                onPress={openReviewComposer}
                style={{ alignSelf: "flex-end", minHeight: 44 }}
              />
            </View>
          ) : null}
        </View>

        {/* Your posted dishes, top three and stalls (Food Portfolio flag). */}
        {hasAccountProfile && FEATURE_FLAGS.foodPortfolioEnabled ? (
          <FoodPortfolioSection
            userId={profile.id}
            ownerName={profile.displayName}
            isSelf
            navigation={rootNavigation}
            reloadKey={publishedPostsVersion}
          />
        ) : null}

        {showcaseEligible && showcaseVariant === "test" ? (
          <FavouriteDishesRow
            dishIds={pinnedDishIds}
            candidateDishIds={pinCandidateIds}
            onOpenDish={(dishId) =>
              rootNavigation.navigate("DishDetail", { dishId, source: "profile" })
            }
            onSave={async (ids) => {
              const saved = await savePinnedDishes(ids);
              showToast(
                saved
                  ? { message: "Favourite dishes updated.", tone: "success" }
                  : { message: "Couldn't save your favourite dishes.", tone: "error" },
              );
              return saved;
            }}
          />
        ) : null}

        {hasTasteFingerprint ? (
          <>
            {passportCard}
            {tasteCard}
          </>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open Bao Wardrobe"
          onPress={() => rootNavigation.navigate("MascotCustomisation")}
          testID="profile-munchy-wardrobe-card"
          style={{
            alignItems: "center",
            backgroundColor: palette.surface,
            borderColor: palette.border,
            borderRadius: componentRadii.card,
            borderWidth: 1,
            flexDirection: "row",
            gap: spacing[3],
            padding: spacing[4],
          }}
        >
          <View
            style={{
              alignItems: "center",
              backgroundColor: palette.orangeLight,
              borderRadius: radii.pill,
              height: 48,
              justifyContent: "center",
              width: 48,
            }}
          >
            <BaoAvatarStill look={equippedBaoLook} size={42} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyBold">Bao Wardrobe</AppText>
            <AppText tone="secondary" variant="bodySmall">
              Wearing {BAO_LOOK_META[equippedBaoLook].fullName} · {BAO_LOOK_LIST.length} looks ·{" "}
              {unlockedCostumeCount}/{SINGAPORE_NOODLE_COLLECTION_01_META.length} noodle badges
            </AppText>
            <AppText tone="accent" variant="micro">
              Switch Bao&apos;s outfit &amp; milestone flair
            </AppText>
          </View>
          <AppSymbol color={palette.textMuted} name="chevronRight" size={18} />
        </Pressable>
        {FEATURE_FLAGS.hungryPlusPaywallEnabled ? (
          <HungryPlusQuickSheet
            visible={quickPlusVisible}
            onClose={() => setQuickPlusVisible(false)}
            onSeeHungryPlus={() =>
              rootNavigation.navigate("HungryPlusPaywall", { source: "profile" })
            }
          />
        ) : null}

        {/* What you ate comes first: your reviews, with the photos you posted. */}
        <View style={{ gap: spacing[4] }}>
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              justifyContent: "space-between",
            }}
          >
            <AppText variant="h2">{socialFeedEnabled ? "Recent activity" : "Your reviews"}</AppText>
            {FEATURE_FLAGS.reviewCreationEnabled ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="View all reviews"
                onPress={handleReviewsCardPress}
                hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
                style={{ justifyContent: "center", minHeight: 44 }}
              >
                <AppText variant="bodySmall" style={{ color: palette.accentText }}>
                  View all{ownReviewCount !== null ? ` (${ownReviewCount})` : ""}
                </AppText>
              </Pressable>
            ) : null}
          </View>
          {socialFeedEnabled ? (
            <SegmentedPillControl
              options={[
                {
                  label: "Posts",
                  value: "posts" as const,
                  accessibilityLabel: "Show profile posts",
                },
                ...(FEATURE_FLAGS.reviewCreationEnabled
                  ? [
                      {
                        label: "Reviews",
                        value: "reviews" as const,
                        accessibilityLabel: "Show profile reviews",
                      },
                    ]
                  : []),
              ]}
              value={activeShareTab}
              onChange={setActiveShareTab}
            />
          ) : null}
          {activeShareTab === "posts" ? (
            sortedProfilePosts.length ? (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  marginHorizontal: -spacing[4],
                }}
              >
                {sortedProfilePosts.map((post) => {
                  const image = (
                    <View style={{ flex: 1 }}>
                      <AccessibleImage
                        decorative
                        source={{ uri: post.mediaUrl }}
                        style={{ width: "100%", height: "100%" }}
                        contentFit="cover"
                      />
                    </View>
                  );
                  // The post detail lives in Activity; with Activity off a tile is a photo.
                  return FEATURE_FLAGS.activityEnabled ? (
                    <Pressable
                      key={post.id}
                      aria-label={`Open post ${post.caption || post.id}`}
                      accessibilityLabel={`Open post ${post.caption || post.id}`}
                      accessibilityRole="button"
                      role="button"
                      testID={`profile-post-tile-${post.id}`}
                      style={{
                        width: "33.333%",
                        aspectRatio: 1,
                      }}
                      onPress={() =>
                        rootNavigation.navigate("ActivityPostDetail", {
                          postId: post.id,
                        })
                      }
                    >
                      {image}
                    </Pressable>
                  ) : (
                    <View
                      key={post.id}
                      testID={`profile-post-tile-${post.id}`}
                      style={{ width: "33.333%", aspectRatio: 1 }}
                    >
                      {image}
                    </View>
                  );
                })}
              </View>
            ) : !postsLoaded ? (
              <ProfileGridSkeleton />
            ) : postsLoadFailed ? (
              <EmptyState
                title="Couldn't load posts"
                body="Check your connection and try again."
                icon={
                  <AppSymbol
                    name="noPosts"
                    size={36}
                    weight="regular"
                    color={palette.textSecondary}
                  />
                }
                ctaLabel="Retry"
                onPress={() => setPostsReloadKey((key) => key + 1)}
              />
            ) : (
              <EmptyState
                title="No posts yet"
                body="Published posts will appear here."
                icon={
                  <AppSymbol
                    name="noPosts"
                    size={36}
                    weight="regular"
                    color={palette.textSecondary}
                  />
                }
              />
            )
          ) : ownReviews === null ? (
            <ProfileReviewsSkeleton />
          ) : ownReviews.length ? (
            <View style={{ gap: spacing[3] }}>
              {inlineReviews.map((review, index) => (
                <ProfileReviewCard
                  key={review.id}
                  review={review}
                  dish={reviewDishInfo(review.dishId)}
                  onOpenDish={review.dishId ? () => openReviewedDish(review, index) : undefined}
                  menu={
                    ownReviewEditor.enabled ? (
                      <OwnReviewMenuButton onPress={() => ownReviewEditor.openActions(review)} />
                    ) : undefined
                  }
                />
              ))}
              {ownReviews.length > OWN_REVIEWS_INLINE_LIMIT ? (
                <Button
                  label="See all reviews"
                  variant="ghost"
                  size="sm"
                  onPress={handleReviewsCardPress}
                />
              ) : null}
              {ownReviewEditor.dialog}
            </View>
          ) : ownReviewsFailed ? (
            <EmptyState
              title="Couldn't load reviews"
              body="Check your connection and try again."
              icon={
                <AppSymbol
                  name="noPosts"
                  size={36}
                  weight="regular"
                  color={palette.textSecondary}
                />
              }
              ctaLabel="Retry"
              onPress={() => setOwnReviewsReloadKey((key) => key + 1)}
            />
          ) : (
            <EmptyState
              title="No reviews yet"
              body="Rate a dish you've eaten and it will show up here."
              icon={
                <AppSymbol
                  name="noPosts"
                  size={36}
                  weight="regular"
                  color={palette.textSecondary}
                />
              }
            />
          )}
          {activeShareTab === "posts" && hasMorePosts ? (
            <Button
              label="Load more"
              variant="ghost"
              size="sm"
              loading={isLoadingMorePosts}
              onPress={loadMoreProfilePosts}
            />
          ) : null}
        </View>

        <View style={{ gap: spacing[4] }}>
          {hasTasteFingerprint ? null : (
            <>
              {passportCard}
              {tasteCard}
            </>
          )}

          {stallSubmissions.length > 0 ? (
            <Button
              label="See my stall submissions"
              variant="ghost"
              size="sm"
              fullWidth={false}
              onPress={() => navigation.navigate("StallSubmissions")}
              style={{ alignSelf: "flex-start", minHeight: 44 }}
            />
          ) : null}
        </View>

        <BottomSheetModal
          ref={shareSheetRef}
          snapPoints={shareSnapPoints}
          index={0}
          enablePanDownToClose
          accessibilityLabel="Share taste fingerprint"
          accessibilityViewIsModal
          onDismiss={resetShareSheet}
          backdropComponent={(props) => (
            <BottomSheetBackdrop
              {...props}
              appearsOnIndex={0}
              disappearsOnIndex={-1}
              opacity={0.4}
              pressBehavior="close"
              accessibilityRole="button"
              accessibilityLabel="Close share sheet"
              accessibilityHint="Dismisses the taste fingerprint sharing sheet"
            />
          )}
          backgroundStyle={{ backgroundColor: palette.surface }}
          handleIndicatorStyle={{ backgroundColor: palette.border }}
        >
          <BottomSheetView style={{ flex: 1 }}>
            <BottomSheetScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                gap: spacing[3],
                padding: spacing[4],
                paddingBottom: insets.bottom,
              }}
            >
              <ShareLinkCard
                title="Share taste fingerprint link"
                quickActions={[
                  {
                    key: "copy",
                    label: "Copy link",
                    accessibilityLabel: "Copy taste fingerprint with profile link",
                    icon: ({ color, size }) => <AppSymbol name="copy" color={color} size={size} />,
                    onPress: () => void copyTasteFingerprintLink(),
                  },
                  {
                    key: "share",
                    label: "Share",
                    accessibilityLabel: "Share taste fingerprint to another app",
                    icon: ({ color, size }) => <AppSymbol name="share" color={color} size={size} />,
                    onPress: () => void shareTasteProfileOutsideApp(),
                  },
                ]}
              />
            </BottomSheetScrollView>
          </BottomSheetView>
        </BottomSheetModal>
      </View>
    </ProfileScreenShell>
  );
}

/** "spicy", "spicy and sour", "spicy, sour and sweet". */
function joinWithAnd(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
