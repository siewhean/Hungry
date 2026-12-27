/**
 * ReviewFeedScreen — the Reviews page.
 * Diners' reviews as cards, newest first, filtered by the diner's taste, a kind of food or an
 * area. Photos are optional, so the dish, the stars and the words carry the card. While there are
 * only a few reviews the filters are hidden and the list ends with dishes to review next.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, FlatList, Keyboard, RefreshControl, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import type { RecentReviewFeedEntry } from "@/lib/services/types";
import {
  AppHeader,
  AppText,
  Button,
  EmptyState,
  ExpandableSearchLauncher,
  FilterChipRail,
  Skeleton,
  SwipeSections,
  UnderlineTabs,
} from "@/components/ui";
import {
  isContentHiddenForSession,
  loadBlockedAuthorsForSession,
  promptReviewSafetyActions,
} from "@/lib/security/communitySafety";
import {
  getDataRepository,
  getHungryService,
  getServiceProvider,
} from "@/lib/services/serviceProvider";
import { useDelayedLoadingSkeleton } from "@/hooks/useDelayedLoadingSkeleton";
import {
  loadReviewFeedFirstPage,
  readRememberedReviewFeed,
  REVIEW_FEED_PAGE_SIZE,
} from "@/features/review/reviewFeedCache";
import { reviewDraftHasContent } from "@/features/review/reviewDraft";
import { useProfileStore } from "@/store/useProfileStore";
import { useStallHistoryStore } from "@/store/useStallHistoryStore";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { useSessionStore } from "@/store/useSessionStore";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { getDistanceMetersFromCoordinates } from "@/lib/geo/distance";
import { useReviewDraftStore } from "@/store/useReviewDraftStore";
import { useUIStore } from "@/store/useUIStore";
import type { ReviewHelpfulState } from "@/features/review/reviewHelpful";
import { useHungryTheme } from "@/theme";
import {
  listReviewFeedItems,
  makeReviewInteractionId,
  type ReviewFeedItem,
} from "@/features/review/reviewFeed";
import { REVIEW_SEARCH_MIN_LENGTH, reviewMatchesQuery } from "@/features/review/reviewSearch";
import {
  getCachedReviewFeedPage,
  getReviewFeedCacheVersion,
  setCachedReviewFeedPage,
  subscribeWarmReviewFeed,
} from "@/features/review/warmReviewFeed";
import { usePrefetchAhead } from "@/lib/images/usePrefetchAhead";
import {
  buildReviewExploreChips,
  filterReviewExplore,
  resolveActiveReviewChip,
  reviewTileHoldAction,
  visibleGridReviews,
  withSelectedReviewChip,
} from "@/features/review/reviewExplore";
import { useOwnReviewEditor } from "@/features/profile/useOwnReviewEditor";
import { reportError } from "@/lib/monitoring/reportError";
import { openTrustedExternalUrl } from "@/lib/security/safeLinking";
import { SUPPORT_EMAIL } from "@/constants/links";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { ZoneFirstReviewDishes } from "@/features/review/ZoneFirstReviewDishes";
import { ReviewFeedCard } from "@/components/review/ReviewFeedCard";
import { ReviewFirstList } from "@/components/review/ReviewFirstList";
import { ReviewersRail } from "@/components/review/ReviewersRail";
import { peopleLinksEnabled } from "@/components/social/PersonFollowPill";
import { useVisitedStalls } from "@/features/saved/useSavedStalls";
import { formatTimeAgo } from "@/lib/date/formatTimeAgo";
import { ReviewBubblesIllustration } from "@/components/icons/food/PlaceIllustrations";
import { PostIconButton } from "@/components/review/PostIconButton";
import { FEATURE_FLAGS } from "@/constants/featureFlags";

// ─── Types ──────────────────────────────────────────────────────────────────

type RootNavigation = NativeStackNavigationProp<RootStackParamList, "Reviews">;

/** A focus refetch runs when the loaded page is older than this (e.g. after posting a review). */
const REVIEW_FEED_STALE_MS = 15_000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** Wait for a pause in typing before asking the server to search every review. */
const REVIEW_SEARCH_DEBOUNCE_MS = 300;

/** One server search: the query it answers, its results so far and where the next page starts. */
interface ReviewSearchState {
  query: string;
  items: ReviewFeedItem[];
  hasMore: boolean;
  cursor?: { before: string; beforeId: string };
  status: "loading" | "ready" | "failed";
}

/** "3h ago" within a week; otherwise the date, with the year when it is not this year. */
function formatReviewDate(createdAt: string): string {
  const timestamp = new Date(createdAt).getTime();
  if (!Number.isFinite(timestamp)) return "";
  const ageMs = Date.now() - timestamp;
  if (ageMs >= 0 && ageMs < WEEK_MS) return formatTimeAgo(createdAt);
  const sameYear = new Date(timestamp).getFullYear() === new Date().getFullYear();
  return new Date(timestamp).toLocaleDateString("en-SG", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

/** Below this many reviews in all, filters have nothing to do and the list looks unfinished. */
const FEW_REVIEWS = 8;

function ReviewFeedSkeleton() {
  const { componentRadii, semanticSpacing, spacing } = useHungryTheme();
  return (
    <View
      style={{
        gap: spacing[3],
        paddingHorizontal: semanticSpacing.screenEdge,
        paddingTop: spacing[2],
      }}
    >
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} height={116} borderRadius={componentRadii.card} />
      ))}
    </View>
  );
}

const SECTION_TABS = [
  { value: "all", label: "All", accessibilityLabel: "Show all reviews" },
  { value: "taste", label: "For you", accessibilityLabel: "Show reviews for your taste" },
] as const;

/** One line under the chips while searching: how many reviews matched. */
function ReviewSearchQuerySummary({
  query,
  count,
  hasMore,
  failed,
}: {
  query: string;
  count: number;
  hasMore: boolean;
  failed: boolean;
}) {
  const { spacing } = useHungryTheme();

  if (!query.trim()) {
    return null;
  }

  return (
    <AppText
      variant="micro"
      tone="secondary"
      accessibilityLiveRegion="polite"
      style={{ paddingHorizontal: spacing[1] }}
    >
      {failed
        ? `Couldn't search every review. ${count} found in the latest ones. Pull down to try again.`
        : `${count}${hasMore ? "+" : ""} ${count === 1 && !hasMore ? "result" : "results"}`}
    </AppText>
  );
}

// ─── ReviewFeedScreen ─────────────────────────────────────────────────────────

function toFeedItem(
  repository: ReturnType<typeof getDataRepository>,
  entry: RecentReviewFeedEntry,
): ReviewFeedItem {
  return {
    review: entry.review,
    dish: repository.getDishById(entry.dishId),
    dishId: entry.dishId,
    dishName: entry.dishName,
    venueName: entry.venueName,
    venueId: entry.venueId,
    // Keyed by the review id only: never embed the review text in an id.
    interactionId: makeReviewInteractionId(entry.dishId, entry.review.id, 0),
  };
}

export function ReviewFeedScreen({
  isTab = false,
  nativeTab = false,
}: { isTab?: boolean; nativeTab?: boolean } = {}) {
  const navigation = useNavigation<RootNavigation>();
  const { componentSizes, palette, spacing, semanticSpacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  const showPost = FEATURE_FLAGS.reviewCreationEnabled;
  const postSize = 56;
  const postBottom = nativeTab
    ? componentSizes.bottomTabBar + insets.bottom + spacing[2]
    : isTab
      ? spacing[5]
      : Math.max(spacing[5], insets.bottom + spacing[2]);
  const { width: screenWidth } = useWindowDimensions();
  const repository = getDataRepository();
  const serviceProviderMode = getServiceProvider().mode;
  const tasteVector = useProfileStore((state) => state.profile.tasteVector);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const viewerId = useProfileStore((state) => state.profile.id);
  const showToast = useUIStore((state) => state.showToast);

  const initialWarmCache = useMemo(
    () => (serviceProviderMode === "mock" ? null : getCachedReviewFeedPage()),
    // Read once on mount so cached warm reviews render with zero skeleton delay.

    [],
  );
  const initialWarmItems = useMemo(
    () =>
      initialWarmCache?.page.entries.map((entry) => ({
        review: entry.review,
        dish: repository.getDishById(entry.dishId),
        dishId: entry.dishId,
        dishName: entry.dishName,
        venueName: entry.venueName,
        venueId: entry.venueId,
        interactionId: makeReviewInteractionId(entry.dishId, entry.review.id, 0),
      })) ?? null,

    [],
  );

  const [chipId, setChipId] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  // The last first page this account saw fills the list at once; the load on first focus then
  // replaces it with the server's answer.
  const rememberedFeed = useMemo(
    () => (serviceProviderMode === "mock" ? undefined : readRememberedReviewFeed(viewerId)),
    // Read once, when the tab mounts.

    [],
  );
  const [serviceReviewItems, setServiceReviewItems] = useState<ReviewFeedItem[] | null>(
    () =>
      initialWarmItems ??
      (rememberedFeed
        ? rememberedFeed.entries.map((entry) => toFeedItem(repository, entry))
        : null),
  );
  const [serviceLoadFailed, setServiceLoadFailed] = useState(false);
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [searchState, setSearchState] = useState<ReviewSearchState | null>(null);
  const searchLoadIdRef = useRef(0);
  /** The query whose results are on screen, so a failed refresh of it keeps them. */
  const searchReadyRef = useRef<string | null>(null);
  searchReadyRef.current = searchState?.status === "ready" ? searchState.query : null;
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMoreServiceReviews, setHasMoreServiceReviews] = useState(
    initialWarmItems
      ? (initialWarmCache?.page.hasMore ?? false)
      : (rememberedFeed?.hasMore ?? false),
  );
  // Bumped when saved blocks load or a report/block succeeds, so the feed re-filters.
  const [safetyFilterVersion, setSafetyFilterVersion] = useState(0);
  const bumpSafetyFilter = useCallback(() => setSafetyFilterVersion((current) => current + 1), []);
  const serviceLoadIdRef = useRef(0);
  /** The read of newer reviews after coming back to the tab, while it is on its way. */
  const topUpRef = useRef<Promise<void> | null>(null);
  /** True while reviews from the service are on screen (a failed refresh keeps them). */
  const hasLoadedItemsRef = useRef(false);
  hasLoadedItemsRef.current = (serviceReviewItems?.length ?? 0) > 0;
  const lastServiceLoadAtRef = useRef(initialWarmItems ? (initialWarmCache?.fetchedAt ?? 0) : 0);
  const loadedFeedVersionRef = useRef(getReviewFeedCacheVersion());
  /** Where the next older page starts: the last raw row of the last page, not the last shown. */
  const feedCursorRef = useRef<{ before: string; beforeId: string } | undefined>(
    initialWarmItems ? initialWarmCache?.page.nextCursor : rememberedFeed?.nextCursor,
  );
  /** Newest created_at loaded, so a refocus asks only for newer reviews. */
  const newestCreatedAtRef = useRef<string | undefined>(
    initialWarmItems
      ? initialWarmCache?.page.entries[0]?.review.createdAt
      : rememberedFeed?.entries[0]?.review.createdAt,
  );
  const searchBarWidth = screenWidth - spacing[8];
  const headerActionSize = spacing[8] + spacing[2.5];
  const isServiceFeedLoading =
    serviceProviderMode !== "mock" && serviceReviewItems === null && !serviceLoadFailed;
  const showInitialSkeleton = useDelayedLoadingSkeleton(isServiceFeedLoading, 300);
  const reviewHeaderTitle = "Reviews";

  const trackedChipRef = useRef(chipId);
  useEffect(() => {
    if (trackedChipRef.current === chipId) return;
    trackedChipRef.current = chipId;
    trackAnalyticsEvent("review_feed_filter_changed", { filter: chipId.split(":")[0] });
  }, [chipId]);

  useEffect(() => {
    let isMounted = true;
    void loadBlockedAuthorsForSession().then(() => {
      if (isMounted) bumpSafetyFilter();
    });
    return () => {
      isMounted = false;
    };
  }, [bumpSafetyFilter]);

  const toServiceFeedItem = useCallback(
    (entry: RecentReviewFeedEntry): ReviewFeedItem => toFeedItem(repository, entry),
    [repository],
  );

  // One paginated query for the newest reviews instead of one request per catalog dish.
  // "prepend" asks only for reviews newer than the newest loaded and puts them on top, so
  // coming back to the tab keeps the pages already scrolled.
  const loadServiceReviews = useCallback(
    async (
      mode: "replace" | "append" | "prepend",
      cursor?: { before: string; beforeId: string },
    ) => {
      const loadId = ++serviceLoadIdRef.current;
      try {
        // The newest page is shared with Splash's warm-up and remembered for the next launch.
        const page =
          mode === "replace"
            ? await loadReviewFeedFirstPage(viewerId)
            : await getHungryService().reviews.listRecentReviewsPage({
                limit: REVIEW_FEED_PAGE_SIZE,
                ...(mode === "append"
                  ? { before: cursor?.before, beforeId: cursor?.beforeId }
                  : {}),
                ...(mode === "prepend" && newestCreatedAtRef.current
                  ? { after: newestCreatedAtRef.current }
                  : {}),
              });
        if (loadId !== serviceLoadIdRef.current) return;
        lastServiceLoadAtRef.current = Date.now();
        if (mode === "replace") {
          setCachedReviewFeedPage(page);
        }
        const items = page.entries.map(toServiceFeedItem);
        // A full page of new rows may leave a gap before the loaded ones: start over from it.
        const startsOver = mode === "replace" || (mode === "prepend" && page.hasMore);
        if (startsOver) {
          feedCursorRef.current = page.nextCursor;
          newestCreatedAtRef.current = items[0]?.review.createdAt;
          setHasMoreServiceReviews(page.hasMore);
        } else if (mode === "append") {
          feedCursorRef.current = page.nextCursor ?? feedCursorRef.current;
          setHasMoreServiceReviews(page.hasMore);
        } else if (items[0]?.review.createdAt) {
          newestCreatedAtRef.current = items[0].review.createdAt;
        }
        setServiceReviewItems((current) => {
          if (startsOver || !current) return items;
          const known = new Set(current.map((item) => item.review.id));
          const fresh = items.filter((item) => !known.has(item.review.id));
          return mode === "append" ? [...current, ...fresh] : [...fresh, ...current];
        });
        setServiceLoadFailed(false);
      } catch (error) {
        if (loadId !== serviceLoadIdRef.current) return;
        reportError(error, { screen: "ReviewFeedScreen", action: `load_reviews_${mode}` });
        if (mode === "append") {
          showToast({ message: "Could not load more reviews.", tone: "warning" });
          return;
        }
        // A failed top-up keeps what is on screen.
        if (mode !== "replace") return;
        if (hasLoadedItemsRef.current) {
          // A failed pull-to-refresh keeps the list and says so; the error state is only for
          // an empty list.
          showToast({ message: "Couldn't refresh reviews. Pull to try again.", tone: "warning" });
          return;
        }
        setServiceLoadFailed(true);
      }
    },
    [showToast, toServiceFeedItem, viewerId],
  );

  const loadNewerReviews = useCallback(() => {
    const run: Promise<void> = loadServiceReviews("prepend").finally(() => {
      if (topUpRef.current === run) topUpRef.current = null;
    });
    topUpRef.current = run;
  }, [loadServiceReviews]);

  const applyCachedPage = useCallback(
    (cached: {
      page: {
        entries: RecentReviewFeedEntry[];
        hasMore: boolean;
        nextCursor?: { before: string; beforeId: string };
      };
      fetchedAt: number;
    }) => {
      const items = cached.page.entries.map(toServiceFeedItem);
      feedCursorRef.current = cached.page.nextCursor;
      newestCreatedAtRef.current = items[0]?.review.createdAt;
      lastServiceLoadAtRef.current = cached.fetchedAt;
      setHasMoreServiceReviews(cached.page.hasMore);
      setServiceReviewItems(items);
      setServiceLoadFailed(false);
    },
    [toServiceFeedItem],
  );

  // Hydrate immediately if warmReviewFeed() finishes while this tab was preloaded.
  useEffect(() => {
    if (serviceProviderMode === "mock") return undefined;
    return subscribeWarmReviewFeed(() => {
      if (hasLoadedItemsRef.current) return;
      const cached = getCachedReviewFeedPage();
      if (cached) applyCachedPage(cached);
    });
  }, [applyCachedPage, serviceProviderMode]);

  // Loads on first focus. Coming back with a stale page adds only the newer reviews on top,
  // so a review the user just posted shows without losing the pages already scrolled.
  useFocusEffect(
    useCallback(() => {
      // Re-filter on every focus: a review deleted on its own page leaves the loaded pages.
      bumpSafetyFilter();
      // Once per focus: the tab is preloaded, and a preloaded tab is not focused.
      trackAnalyticsEvent("review_feed_viewed", { source: "tab" });
      if (serviceProviderMode === "mock") {
        setServiceReviewItems(null);
        return undefined;
      }
      const currentVersion = getReviewFeedCacheVersion();
      if (currentVersion !== loadedFeedVersionRef.current) {
        loadedFeedVersionRef.current = currentVersion;
        lastServiceLoadAtRef.current = 0;
        void loadServiceReviews("replace");
        return undefined;
      }
      if (lastServiceLoadAtRef.current === 0) {
        const cached = getCachedReviewFeedPage();
        if (cached && !hasLoadedItemsRef.current) {
          applyCachedPage(cached);
        }
        if (cached && cached.fetchedAt > 0) {
          if (Date.now() - cached.fetchedAt > REVIEW_FEED_STALE_MS) {
            loadNewerReviews();
          }
        } else {
          void loadServiceReviews("replace");
        }
      } else if (Date.now() - lastServiceLoadAtRef.current > REVIEW_FEED_STALE_MS) {
        loadNewerReviews();
      }
      return undefined;
    }, [
      applyCachedPage,
      bumpSafetyFilter,
      loadNewerReviews,
      loadServiceReviews,
      serviceProviderMode,
    ]),
  );

  useEffect(
    () => () => {
      serviceLoadIdRef.current += 1;
    },
    [],
  );

  // Search asks the server to look through every review, not only the pages already loaded. The
  // list keeps filtering the loaded pages while the person types and while the answer is on its
  // way, so typing never feels slow.
  const trimmedQuery = searchQuery.trim();
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(trimmedQuery), REVIEW_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [trimmedQuery]);
  // Clearing the box shows the list at once, without waiting out the debounce.
  const activeQuery = trimmedQuery ? debouncedQuery : "";
  const serverSearching =
    serviceProviderMode !== "mock" && activeQuery.length >= REVIEW_SEARCH_MIN_LENGTH;

  const runSearch = useCallback((): Promise<void> => {
    const loadId = ++searchLoadIdRef.current;
    return getHungryService()
      .reviews.searchReviewsPage({
        query: activeQuery,
        limit: REVIEW_FEED_PAGE_SIZE,
        // The list shows reviews without a photo too.
        withPhotos: false,
      })
      .then((page) => {
        if (loadId !== searchLoadIdRef.current) return;
        setSearchState({
          query: activeQuery,
          items: page.entries.map(toServiceFeedItem),
          hasMore: page.hasMore,
          cursor: page.nextCursor,
          status: "ready",
        });
      })
      .catch((error: unknown) => {
        if (loadId !== searchLoadIdRef.current) return;
        reportError(error, { screen: "ReviewFeedScreen", action: "search_reviews" });
        // A failed pull-to-refresh keeps the results on screen and says so.
        if (searchReadyRef.current === activeQuery) {
          showToast({ message: "Couldn't refresh reviews. Pull to try again.", tone: "warning" });
          return;
        }
        setSearchState({ query: activeQuery, items: [], hasMore: false, status: "failed" });
      });
  }, [activeQuery, showToast, toServiceFeedItem]);
  useEffect(() => {
    if (!serverSearching) {
      setSearchState(null);
      return undefined;
    }
    setSearchState((current) =>
      current?.query === activeQuery
        ? current
        : { query: activeQuery, items: [], hasMore: false, status: "loading" },
    );
    void runSearch();
    return () => {
      searchLoadIdRef.current += 1;
    };
  }, [activeQuery, runSearch, serverSearching]);

  const loadMoreSearchResults = useCallback(async () => {
    const current = searchState;
    if (!current || current.status !== "ready" || !current.hasMore || !current.cursor) return;
    const loadId = ++searchLoadIdRef.current;
    try {
      const page = await getHungryService().reviews.searchReviewsPage({
        query: current.query,
        limit: REVIEW_FEED_PAGE_SIZE,
        withPhotos: false,
        before: current.cursor.before,
        beforeId: current.cursor.beforeId,
      });
      if (loadId !== searchLoadIdRef.current) return;
      setSearchState((latest) => {
        if (!latest || latest.query !== current.query) return latest;
        const known = new Set(latest.items.map((item) => item.review.id));
        return {
          ...latest,
          items: [
            ...latest.items,
            ...page.entries.map(toServiceFeedItem).filter((item) => !known.has(item.review.id)),
          ],
          hasMore: page.hasMore,
          cursor: page.nextCursor ?? latest.cursor,
        };
      });
    } catch (error) {
      if (loadId !== searchLoadIdRef.current) return;
      reportError(error, { screen: "ReviewFeedScreen", action: "search_reviews_more" });
      showToast({ message: "Could not load more reviews.", tone: "warning" });
    }
  }, [searchState, showToast, toServiceFeedItem]);

  const handleRefresh = useCallback(async () => {
    if (serviceProviderMode === "mock") return;
    setIsRefreshing(true);
    try {
      // While searching, the search results are the list on screen.
      await (serverSearching ? runSearch() : loadServiceReviews("replace"));
    } finally {
      setIsRefreshing(false);
    }
  }, [loadServiceReviews, runSearch, serverSearching, serviceProviderMode]);

  const handleRetry = useCallback(() => {
    setServiceLoadFailed(false);
    setServiceReviewItems(null);
    void loadServiceReviews("replace");
  }, [loadServiceReviews]);

  const handleLoadMore = useCallback(async () => {
    // A load-more during a refresh would win the shared load id and throw the refresh away.
    if (serviceProviderMode === "mock" || isLoadingMore || isRefreshing) return;
    if (serverSearching) {
      setIsLoadingMore(true);
      try {
        await loadMoreSearchResults();
      } finally {
        setIsLoadingMore(false);
      }
      return;
    }
    if (!hasMoreServiceReviews) return;
    setIsLoadingMore(true);
    try {
      // Newer reviews on their way land first: a later load would throw them away.
      const loadId = serviceLoadIdRef.current;
      await topUpRef.current;
      const cursor = feedCursorRef.current;
      if (!cursor || loadId !== serviceLoadIdRef.current) return;
      await loadServiceReviews("append", cursor);
    } finally {
      setIsLoadingMore(false);
    }
  }, [
    hasMoreServiceReviews,
    isLoadingMore,
    isRefreshing,
    loadMoreSearchResults,
    loadServiceReviews,
    serverSearching,
    serviceProviderMode,
  ]);

  const requireAccount = useRequireAccount();
  const requireAccountForReviewAction = useCallback(
    (message: string, onSignedIn?: () => void) =>
      requireAccount(message, { name: "Reviews" }, onSignedIn),
    [requireAccount],
  );

  // Where a review's dish is: the name of its hawker centre, mall or building.
  const buildingNames = useMemo(
    () => new Map(repository.listBuildings().map((building) => [building.id, building.name])),
    [repository],
  );
  const areaOf = useCallback(
    (item: ReviewFeedItem) => (item.dish ? buildingNames.get(item.dish.buildingId) : undefined),
    [buildingNames],
  );
  // "Near you" needs a real fix (GPS or a picked place), not the built-in default point.
  const permission = useLocationStore((state) => state.permission);
  const currentLocation = useLocationStore((state) => state.currentLocation);
  const manualCoordinate = useLocationStore((state) => state.manualCoordinate);
  const viewerOrigin = useMemo(() => {
    const { coordinate, isApproximate } = getEffectiveLocation({
      permission,
      currentLocation,
      manualCoordinate,
    });
    return isApproximate ? undefined : coordinate;
  }, [currentLocation, manualCoordinate, permission]);
  const buildingCoordinates = useMemo(
    () => new Map(repository.listBuildings().map((building) => [building.id, building.coordinate])),
    [repository],
  );
  const distanceMetersOf = useMemo(
    () =>
      viewerOrigin
        ? (item: ReviewFeedItem) =>
            getDistanceMetersFromCoordinates(
              viewerOrigin,
              item.dish ? buildingCoordinates.get(item.dish.buildingId) : undefined,
            )
        : undefined,
    [buildingCoordinates, viewerOrigin],
  );

  // Every review, with or without a photo, newest first.
  const gridReviews = useCallback(
    (source: readonly ReviewFeedItem[]): ReviewFeedItem[] => {
      const reviews = visibleGridReviews(source, {
        viewerId,
        isHidden: (item) =>
          isContentHiddenForSession({ id: item.review.id, authorId: item.review.authorId }),
      });
      return [...reviews].sort(
        (a, b) => new Date(b.review.createdAt).getTime() - new Date(a.review.createdAt).getTime(),
      );
    },
    // safetyFilterVersion: a report, block or deletion changes what is hidden.

    [safetyFilterVersion, viewerId],
  );
  const allReviews = useMemo<ReviewFeedItem[]>(
    () =>
      gridReviews(
        serviceProviderMode === "mock"
          ? listReviewFeedItems(repository)
          : (serviceReviewItems ?? []),
      ),
    [gridReviews, repository, serviceProviderMode, serviceReviewItems],
  );
  // The server's answer for the query in force; null until it arrives (and for short queries).
  const serverSearchItems = useMemo(
    () =>
      serverSearching && searchState?.status === "ready" && searchState.query === activeQuery
        ? gridReviews(searchState.items)
        : null,
    [activeQuery, gridReviews, searchState, serverSearching],
  );

  // Chips follow the diner's palette, the foods and the areas on the page.
  // The picked food or area stays in the rail even when a reload drops it from the top values.
  const chips = useMemo(
    () =>
      withSelectedReviewChip(
        buildReviewExploreChips(allReviews, {
          userVector: tasteVector,
          areaOf,
          distanceMetersOf,
        }),
        chipId,
      ),
    [allReviews, areaOf, chipId, distanceMetersOf, tasteVector],
  );
  const activeChip = resolveActiveReviewChip(chips, chipId);
  const hasTasteTab = chips.some((chip) => chip.kind === "taste");
  const filterChips = chips.filter((chip) => chip.kind !== "all" && chip.kind !== "taste");

  const filteredReviews = useMemo(() => {
    const byChip = filterReviewExplore(serverSearchItems ?? allReviews, activeChip, {
      userVector: tasteVector,
      areaOf,
      distanceMetersOf,
    });
    // The server already matched its results; the loaded pages are matched here.
    if (serverSearchItems || !trimmedQuery) return byChip;
    return byChip.filter((item) => reviewMatchesQuery(item, trimmedQuery));
  }, [
    activeChip,
    allReviews,
    areaOf,
    distanceMetersOf,
    serverSearchItems,
    tasteVector,
    trimmedQuery,
  ]);
  const searchFailed =
    serverSearching && searchState?.query === activeQuery && searchState.status === "failed";
  const searchHasMore = Boolean(serverSearchItems && searchState?.hasMore);
  const railReviews = useMemo(() => filteredReviews.map((item) => item.review), [filteredReviews]);

  const ownReviewEditor = useOwnReviewEditor({
    onUpdated: (updated) => {
      const apply = (item: ReviewFeedItem) =>
        item.review.id === updated.id ? { ...item, review: { ...item.review, ...updated } } : item;
      setServiceReviewItems((current) => current?.map(apply) ?? current);
      setSearchState((current) =>
        current ? { ...current, items: current.items.map(apply) } : null,
      );
    },
    onDeleted: (reviewId) => {
      const keep = (item: ReviewFeedItem) => item.review.id !== reviewId;
      setServiceReviewItems((current) => current?.filter(keep) ?? current);
      setSearchState((current) =>
        current ? { ...current, items: current.items.filter(keep) } : null,
      );
    },
  });
  const { enabled: canEditOwnReviews, openActions: openOwnReviewActions } = ownReviewEditor;

  const handleSafetyPress = useCallback(
    (targetItem: ReviewFeedItem) => {
      const { review } = targetItem;
      // Your own review: edit or delete it. Reporting or blocking yourself would hide it from
      // you and fail on the server.
      if (isAuthenticated && review.authorId && review.authorId === viewerId) {
        if (canEditOwnReviews) openOwnReviewActions(review);
        return;
      }
      if (!isAuthenticated) {
        // Reporting needs an account, so say so instead of failing after the tap.
        Alert.alert("Report or block", "Sign in to report this review or block its author.", [
          {
            text: "Sign in",
            onPress: () => requireAccountForReviewAction("Sign in to report reviews."),
          },
          {
            text: "Email support",
            onPress: () =>
              void openTrustedExternalUrl(
                `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Report a review")}&body=${encodeURIComponent(`Review reference: ${review.id}`)}`,
              ),
          },
          { text: "Cancel", style: "cancel" },
        ]);
        return;
      }
      promptReviewSafetyActions({
        reviewId: review.id,
        authorName: review.authorName,
        authorId: review.authorId,
        onHidden: bumpSafetyFilter,
        onBlocked: bumpSafetyFilter,
      });
    },
    [
      bumpSafetyFilter,
      canEditOwnReviews,
      isAuthenticated,
      openOwnReviewActions,
      requireAccountForReviewAction,
      viewerId,
    ],
  );
  const recordStallSignal = useStallHistoryStore((state) => state.record);
  const handleOpenReview = useCallback(
    (item: ReviewFeedItem, index: number) => {
      trackAnalyticsEvent("review_opened", {
        review_id: item.review.id,
        dish_id: item.dishId,
        source: "grid",
        position: index,
      });
      recordStallSignal(item.venueId, "review_opened");
      // Mock reviews live on their dish; live reviews open on their own page.
      if (serviceProviderMode === "mock") {
        navigation.navigate("DishDetail", { dishId: item.dishId, source: "review_feed" });
        return;
      }
      navigation.navigate("ReviewDetail", { reviewId: item.review.id });
    },
    [navigation, recordStallSignal, serviceProviderMode],
  );

  // The loaded pages remember a like, so a card scrolled away and back still shows it.
  const handleLikeChange = useCallback((reviewId: string, state: ReviewHelpfulState) => {
    const apply = (item: ReviewFeedItem) =>
      item.review.id === reviewId
        ? {
            ...item,
            review: {
              ...item.review,
              helpfulCount: state.count,
              viewerFoundHelpful: state.helpful,
            },
          }
        : item;
    setServiceReviewItems((current) => current?.map(apply) ?? current);
    setSearchState((current) => (current ? { ...current, items: current.items.map(apply) } : null));
  }, []);

  const renderItem = useCallback(
    ({ item, index }: { item: ReviewFeedItem; index: number }) => (
      <ReviewFeedCard
        item={item}
        index={index}
        dateLabel={formatReviewDate(item.review.createdAt)}
        holdAction={reviewTileHoldAction({
          isOwn: Boolean(
            isAuthenticated && item.review.authorId && item.review.authorId === viewerId,
          ),
          canEditOwnReviews,
        })}
        onPress={handleOpenReview}
        onLongPress={handleSafetyPress}
        isOwn={Boolean(
          isAuthenticated && item.review.authorId && item.review.authorId === viewerId,
        )}
        onLikeChange={handleLikeChange}
      />
    ),
    [
      canEditOwnReviews,
      handleLikeChange,
      handleOpenReview,
      handleSafetyPress,
      isAuthenticated,
      viewerId,
    ],
  );

  // Cards just below the screen load their photos before the user scrolls to them.
  const prefetchAhead = usePrefetchAhead(filteredReviews, (item) => [
    item.review.photoThumbnails?.[0] || item.review.photos[0],
  ]);
  const keyExtractor = useCallback((item: ReviewFeedItem) => item.interactionId, []);
  const isShortList =
    !hasMoreServiceReviews &&
    !isServiceFeedLoading &&
    !serviceLoadFailed &&
    allReviews.length < FEW_REVIEWS;
  const showFilters = !(isShortList && chipId === "all");
  // While there are few reviews the page lists the places the diner has been, to review next.
  const visitedForReview = useVisitedStalls(isShortList && !searchQuery);
  const openComposer = useCallback(
    (params?: { venueId?: string; dishId?: string }) => {
      const destination = { screen: "ReviewMain" as const, ...(params ? { params } : {}) };
      if (
        !requireAccount("Sign in to write a review.", { name: "ReviewStack", params: destination })
      )
        return;
      navigation.navigate("ReviewStack", destination);
    },
    [navigation, requireAccount],
  );
  const handleWriteReview = useCallback(() => {
    if (allReviews.length === 0 && !searchQuery) {
      trackAnalyticsEvent("review_empty_state_cta_pressed", {});
    }
    // An unfinished review opens again (the editor's Cancel promised to keep it).
    const { draft, feltTaste, resetDraft } = useReviewDraftStore.getState();
    if (!reviewDraftHasContent(draft, feltTaste)) resetDraft();
    openComposer();
  }, [allReviews.length, openComposer, searchQuery]);

  /** For blocks that bring their own side padding inside the padded list. */
  const bleed = { marginHorizontal: -semanticSpacing.screenEdge };
  const firstPicks = (
    <>
      <ZoneFirstReviewDishes
        onReview={(dish) => openComposer({ dishId: dish.id, venueId: dish.venueId })}
      />
      <ReviewFirstList
        stalls={visitedForReview.status === "ready" ? visitedForReview.stalls : []}
        onReview={(stall) => {
          trackAnalyticsEvent("review_first_stall_tapped", {});
          openComposer({ venueId: stall.id });
        }}
      />
    </>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }} edges={["top"]}>
      {/* Header */}
      <View
        style={{
          paddingHorizontal: semanticSpacing.screenEdge,
          paddingTop: 0,
          paddingBottom: spacing[1],
          gap: spacing[2],
        }}
      >
        <AppHeader
          title={reviewHeaderTitle}
          showBack={!isTab && (navigation.canGoBack?.() ?? false)}
          right={
            <ExpandableSearchLauncher
              accessibilityLabel="Search reviews"
              query={searchQuery}
              onQueryChange={setSearchQuery}
              onSubmit={() => {
                Keyboard.dismiss();
                if (searchQuery.trim()) {
                  trackAnalyticsEvent("review_feed_searched", {
                    query_length: searchQuery.trim().length,
                    result_count: filteredReviews.length,
                  });
                }
              }}
              onClear={() => setSearchQuery("")}
              placeholder="Search reviews"
              expandedWidth={searchBarWidth}
              iconAlignment="right"
              iconSize={headerActionSize}
              barHeight={headerActionSize}
              borderColor={palette.border}
              backgroundColor={palette.bgSoft}
              textColor={palette.text}
              placeholderColor={palette.textSecondary}
              enableMovingPlaceholder={false}
              showExpandedBacking={false}
            />
          }
        />

        {/* Sections like TikTok's tabs: every review, or the ones that fit your taste. */}
        {showFilters && hasTasteTab ? (
          <UnderlineTabs
            accessibilityLabel="Review sections"
            tabs={SECTION_TABS}
            value={activeChip?.kind === "taste" ? "taste" : "all"}
            onChange={setChipId}
          />
        ) : null}

        {/* Filter chips: near you, foods and areas. Tap the chosen one again to clear it. */}
        {showFilters && filterChips.length > 0 ? (
          <FilterChipRail
            options={filterChips.map((chip) => ({ id: chip.id, label: chip.label }))}
            selectedId={
              activeChip && activeChip.kind !== "all" && activeChip.kind !== "taste"
                ? activeChip.id
                : undefined
            }
            onSelect={(id) => setChipId(activeChip?.id === id ? "all" : id)}
            gap={spacing[2]}
          />
        ) : null}

        <ReviewSearchQuerySummary
          query={searchQuery}
          count={filteredReviews.length}
          hasMore={searchHasMore}
          failed={searchFailed}
        />
      </View>

      {showInitialSkeleton ? (
        <ReviewFeedSkeleton />
      ) : (
        <SwipeSections
          style={{ flex: 1 }}
          onSwipeLeft={
            showFilters && hasTasteTab && activeChip?.kind !== "taste"
              ? () => setChipId("taste")
              : undefined
          }
          onSwipeRight={
            hasTasteTab && activeChip?.kind === "taste" ? () => setChipId("all") : undefined
          }
        >
          <FlatList
            data={filteredReviews}
            keyExtractor={keyExtractor}
            renderItem={renderItem}
            onViewableItemsChanged={prefetchAhead.onViewableItemsChanged}
            viewabilityConfig={prefetchAhead.viewabilityConfig}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              gap: spacing[3],
              paddingBottom: showPost ? postBottom + postSize + spacing[2] : spacing[4],
              paddingHorizontal: semanticSpacing.screenEdge,
              paddingTop: spacing[2],
            }}
            refreshControl={
              serviceProviderMode === "mock" ? undefined : (
                <RefreshControl
                  refreshing={isRefreshing}
                  onRefresh={() => void handleRefresh()}
                  tintColor={palette.orange}
                />
              )
            }
            onEndReached={() => void handleLoadMore()}
            onEndReachedThreshold={0.5}
            ListHeaderComponent={
              peopleLinksEnabled() && !searchQuery ? (
                <View style={bleed}>
                  <ReviewersRail
                    reviews={railReviews}
                    viewerId={viewerId}
                    onOpen={(person) => {
                      trackAnalyticsEvent("reviewer_opened", { source: "review_feed" });
                      navigation.navigate("UserProfile", {
                        authorId: person.userId,
                        authorName: person.name,
                        authorAvatarUrl: person.avatarUrl,
                      });
                    }}
                  />
                </View>
              ) : null
            }
            ListFooterComponent={
              isShortList && !searchQuery && filteredReviews.length > 0 ? (
                <View
                  testID="review-short-list-footer"
                  style={[bleed, { gap: spacing[4], marginTop: semanticSpacing.sectionGap }]}
                >
                  <View style={{ gap: spacing[1], paddingHorizontal: semanticSpacing.screenEdge }}>
                    <AppText accessibilityRole="header" variant="h2">
                      What did you eat lately?
                    </AppText>
                    <AppText variant="bodySmall" tone="secondary">
                      Rate a dish in a few seconds. A photo is optional.
                    </AppText>
                  </View>
                  {firstPicks}
                </View>
              ) : null
            }
            ListEmptyComponent={
              serviceLoadFailed ? (
                <EmptyState
                  kind="error"
                  title="Couldn't load reviews"
                  body="Check your connection and try again."
                  ctaLabel="Try again"
                  onPress={handleRetry}
                />
              ) : searchQuery ? (
                <EmptyState
                  kind="search"
                  title="No reviews found"
                  body={
                    serverSearchItems
                      ? "Try a different dish, stall or taste."
                      : searchFailed
                        ? "Check your connection and try again."
                        : serverSearching
                          ? "Searching every review…"
                          : "Try a different search term."
                  }
                />
              ) : activeChip && activeChip.kind !== "all" && allReviews.length > 0 ? (
                <EmptyState
                  title={
                    activeChip.kind === "taste"
                      ? "No reviews for your taste yet"
                      : activeChip.kind === "near"
                        ? "No reviews near you yet"
                        : `No ${activeChip.label} reviews here`
                  }
                  body={
                    activeChip.kind === "taste"
                      ? "None of the latest reviews match your taste. See them all instead."
                      : activeChip.kind === "near"
                        ? "None of the latest reviews are within 2 km of you. See them all instead."
                        : "Try another filter, or see every review."
                  }
                  ctaLabel="Show all reviews"
                  onPress={() => setChipId("all")}
                />
              ) : (
                <View style={[bleed, { gap: spacing[4] }]}>
                  <EmptyState
                    title="Be the first to review a dish"
                    body="Rate your next meal, with a photo if you like. Reviews show here."
                    icon={<ReviewBubblesIllustration testID="review-feed-empty-art" />}
                  />
                  {firstPicks}
                </View>
              )
            }
          />
        </SwipeSections>
      )}
      {showPost ? (
        <PostIconButton
          accessibilityLabel="Post a review"
          size={postSize}
          onPress={handleWriteReview}
          style={{
            position: "absolute",
            right: semanticSpacing.screenEdge,
            bottom: postBottom,
          }}
        />
      ) : null}
      {ownReviewEditor.dialog}
    </SafeAreaView>
  );
}
