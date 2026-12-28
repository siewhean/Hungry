/**
 * ReviewFeedScreen — the Reviews page.
 * Diners' reviews as cards: everyone's, those of people you follow, or the ones that suit your
 * taste, sorted by newest, most liked or nearest and filtered by a kind of food or an area.
 * Photos are optional, so the dish, the stars and the words carry the card. While there are only
 * a few reviews the chips are hidden and the list ends with dishes to review next.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, FlatList, Keyboard, RefreshControl, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import type { RecentReviewFeedEntry, SortedReviewsOptions } from "@/lib/services/types";
import {
  AppHeader,
  AppText,
  EmptyState,
  ExpandableSearchLauncher,
  FilterChipRail,
  Skeleton,
  SwipeSections,
  UnderlineTabs,
  useChipInk,
  type UnderlineTab,
} from "@/components/ui";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { askChoice } from "@/store/useChoiceSheetStore";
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
import {
  REVIEW_PAGE_SORTS,
  reviewSortLabel,
  sortReviewItems,
  type ReviewPageSort,
} from "@/features/review/reviewSort";
import { useReviewBrowse, type ReviewBrowse } from "@/features/review/useReviewBrowse";
import { usePrefetchAhead } from "@/lib/images/usePrefetchAhead";
import {
  buildReviewExploreChips,
  filterReviewExplore,
  NEAR_YOU_MAX_METERS,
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
import { ReviewersRail, type RailReviewer } from "@/components/review/ReviewersRail";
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

/** Below this many reviews in all, chips have nothing to do and the list looks unfinished. */
const FEW_REVIEWS = 8;
/** People to follow come after this many reviews, so the page opens on a review. */
const REVIEWS_BEFORE_PEOPLE = 3;
const SORT_CHIP_ID = "sort";
const POST_SIZE = 48;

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

type ReviewSection = "everyone" | "following" | "taste";

const SECTION_TABS: readonly UnderlineTab<ReviewSection>[] = [
  { value: "everyone", label: "Everyone", accessibilityLabel: "Show everyone's reviews" },
  {
    value: "following",
    label: "Following",
    accessibilityLabel: "Show reviews from people you follow",
  },
  { value: "taste", label: "For you", accessibilityLabel: "Show reviews for your taste" },
];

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
  const chipInk = useChipInk();
  const showPost = FEATURE_FLAGS.reviewCreationEnabled;
  // The native tab bar floats over the list, so the last card needs room to clear it.
  const listBottom = nativeTab
    ? componentSizes.bottomTabBar + insets.bottom + spacing[4]
    : isTab
      ? spacing[4]
      : Math.max(spacing[4], insets.bottom + spacing[2]);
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

  const [section, setSection] = useState<ReviewSection>("everyone");
  const [sort, setSort] = useState<ReviewPageSort>("newest");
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
  const hasFocusedRef = useRef(false);
  /** The sorted, filtered or Following list, for the callbacks written above it. */
  const browseRef = useRef<ReviewBrowse<ReviewFeedItem> | null>(null);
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
  const headerActionSize = spacing[8] + spacing[2.5];
  // The open search box stops beside the Post button.
  const searchBarWidth = screenWidth - spacing[8] - (showPost ? POST_SIZE + spacing[2] : 0);
  const isServiceFeedLoading =
    serviceProviderMode !== "mock" && serviceReviewItems === null && !serviceLoadFailed;
  const showInitialSkeleton = useDelayedLoadingSkeleton(isServiceFeedLoading, 300);
  const reviewHeaderTitle = "Reviews";

  const trackedFiltersRef = useRef({ section, sort, chipId });
  useEffect(() => {
    const before = trackedFiltersRef.current;
    trackedFiltersRef.current = { section, sort, chipId };
    const filter =
      before.section !== section
        ? section
        : before.sort !== sort
          ? `sort_${sort}`
          : before.chipId !== chipId
            ? chipId.split(":")[0]
            : null;
    if (filter) trackAnalyticsEvent("review_feed_filter_changed", { filter });
  }, [chipId, section, sort]);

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
      // Back from someone's profile or a new review: the sorted or Following list may be older.
      if (hasFocusedRef.current) void browseRef.current?.refresh();
      hasFocusedRef.current = true;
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
  // In Following the box looks through the people you follow, whose reviews are on the page.
  const serverSearching =
    serviceProviderMode !== "mock" &&
    section !== "following" &&
    activeQuery.length >= REVIEW_SEARCH_MIN_LENGTH;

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
      const browsing = browseRef.current;
      // While searching, the search results are the list on screen.
      if (serverSearching) {
        await runSearch();
      } else if (browsing && browsing.status !== "idle") {
        const refreshed = await browsing.refresh();
        if (!refreshed) {
          showToast({ message: "Couldn't refresh reviews. Pull to try again.", tone: "warning" });
        }
      } else {
        await loadServiceReviews("replace");
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [loadServiceReviews, runSearch, serverSearching, serviceProviderMode, showToast]);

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
    const browsing = browseRef.current;
    if (browsing && browsing.status !== "idle") {
      if (!browsing.hasMore) return;
      setIsLoadingMore(true);
      try {
        await browsing.loadMore();
      } catch (error) {
        reportError(error, { screen: "ReviewFeedScreen", action: "load_sorted_reviews_more" });
        showToast({ message: "Could not load more reviews.", tone: "warning" });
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
    showToast,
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

  const visibleReviews = useCallback(
    (source: readonly ReviewFeedItem[]): ReviewFeedItem[] =>
      visibleGridReviews(source, {
        viewerId,
        isHidden: (item) =>
          isContentHiddenForSession({ id: item.review.id, authorId: item.review.authorId }),
      }),
    // safetyFilterVersion: a report, block or deletion changes what is hidden.

    [safetyFilterVersion, viewerId],
  );
  // Every review, with or without a photo, newest first.
  const allReviews = useMemo<ReviewFeedItem[]>(
    () =>
      sortReviewItems(
        visibleReviews(
          serviceProviderMode === "mock"
            ? listReviewFeedItems(repository)
            : (serviceReviewItems ?? []),
        ),
        "newest",
      ),
    [repository, serviceProviderMode, serviceReviewItems, visibleReviews],
  );
  // The server's answer for the query in force; null until it arrives (and for short queries).
  const serverSearchItems = useMemo(
    () =>
      serverSearching && searchState?.status === "ready" && searchState.query === activeQuery
        ? visibleReviews(searchState.items)
        : null,
    [activeQuery, searchState, serverSearching, visibleReviews],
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
          // The server knows where every dish is, loaded here or not.
          canLookNear: serviceProviderMode !== "mock" && Boolean(viewerOrigin),
        }),
        chipId,
      ),
    [allReviews, areaOf, chipId, distanceMetersOf, serviceProviderMode, tasteVector, viewerOrigin],
  );
  const activeChip = resolveActiveReviewChip(chips, chipId);
  const pickedChip = activeChip && activeChip.kind !== "all" ? activeChip : undefined;
  const filterChips = chips.filter((chip) => chip.kind !== "all" && chip.kind !== "taste");
  const tabs = SECTION_TABS.filter(
    (tab) =>
      tab.value === "everyone" ||
      (tab.value === "following" && peopleLinksEnabled()) ||
      (tab.value === "taste" && chips.some((chip) => chip.kind === "taste")),
  );
  const activeSection = tabs.some((tab) => tab.value === section) ? section : "everyone";
  const isFollowingTab = activeSection === "following";
  // Location went off after Nearest was picked: newest first, and the chip says so.
  const activeSort: ReviewPageSort = sort === "nearest" && !viewerOrigin ? "newest" : sort;

  // What the newest-first feed cannot answer by itself is asked of the server, over every review.
  const browseView = useMemo<SortedReviewsOptions | undefined>(() => {
    if (activeSection === "taste") return undefined;
    const following = activeSection === "following";
    if (following && !isAuthenticated) return undefined;
    const plain = activeSort === "newest" && !pickedChip;
    if (!following && (plain || serviceProviderMode === "mock")) return undefined;
    const nearChip = pickedChip?.kind === "near";
    return {
      scope: following ? "following" : "everyone",
      sort: activeSort,
      food: pickedChip?.kind === "food" ? pickedChip.value : undefined,
      place: pickedChip?.kind === "area" ? pickedChip.value : undefined,
      // About 10 metres: walking a few steps does not ask for the page again.
      near:
        viewerOrigin && (nearChip || activeSort === "nearest")
          ? {
              latitude: Number(viewerOrigin.latitude.toFixed(4)),
              longitude: Number(viewerOrigin.longitude.toFixed(4)),
            }
          : undefined,
      withinMeters: nearChip && viewerOrigin ? NEAR_YOU_MAX_METERS : undefined,
    };
  }, [activeSection, activeSort, isAuthenticated, pickedChip, serviceProviderMode, viewerOrigin]);
  const browse = useReviewBrowse(browseView, toServiceFeedItem, "ReviewFeedScreen");
  browseRef.current = browse;
  const { patch: patchBrowse } = browse;
  const isFollowingLoading = isFollowingTab && browse.status === "loading";

  const filteredReviews = useMemo(() => {
    // The server's order and its filters stand; a dish it matched may be unknown on the phone.
    if (browse.items && browse.complete && !serverSearchItems) {
      const shown = visibleReviews(browse.items);
      return trimmedQuery ? shown.filter((item) => reviewMatchesQuery(item, trimmedQuery)) : shown;
    }
    // While the answer is on its way, and on a backend that cannot sort, the loaded reviews are
    // sorted and filtered here.
    const source =
      serverSearchItems ??
      (browse.items ? visibleReviews(browse.items) : isFollowingTab ? [] : allReviews);
    const options = { userVector: tasteVector, areaOf, distanceMetersOf };
    const bySection =
      activeSection === "taste"
        ? filterReviewExplore(
            source,
            chips.find((chip) => chip.kind === "taste"),
            options,
          )
        : source;
    const sorted = sortReviewItems(
      filterReviewExplore(bySection, pickedChip, options),
      activeSort,
      distanceMetersOf,
    );
    // The server already matched its results; the loaded pages are matched here.
    if (serverSearchItems || !trimmedQuery) return sorted;
    return sorted.filter((item) => reviewMatchesQuery(item, trimmedQuery));
  }, [
    activeSection,
    activeSort,
    allReviews,
    areaOf,
    browse.complete,
    browse.items,
    chips,
    distanceMetersOf,
    isFollowingTab,
    pickedChip,
    serverSearchItems,
    tasteVector,
    trimmedQuery,
    visibleReviews,
  ]);
  const searchFailed =
    serverSearching && searchState?.query === activeQuery && searchState.status === "failed";
  const searchHasMore = Boolean(serverSearchItems && searchState?.hasMore);
  const railReviews = useMemo(() => allReviews.map((item) => item.review), [allReviews]);

  const ownReviewEditor = useOwnReviewEditor({
    onUpdated: (updated) => {
      const apply = (item: ReviewFeedItem) =>
        item.review.id === updated.id ? { ...item, review: { ...item.review, ...updated } } : item;
      setServiceReviewItems((current) => current?.map(apply) ?? current);
      setSearchState((current) =>
        current ? { ...current, items: current.items.map(apply) } : null,
      );
      patchBrowse((items) => items.map(apply));
    },
    onDeleted: (reviewId) => {
      const keep = (item: ReviewFeedItem) => item.review.id !== reviewId;
      setServiceReviewItems((current) => current?.filter(keep) ?? current);
      setSearchState((current) =>
        current ? { ...current, items: current.items.filter(keep) } : null,
      );
      patchBrowse((items) => items.filter(keep));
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
  const handleLikeChange = useCallback(
    (reviewId: string, state: ReviewHelpfulState) => {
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
      setSearchState((current) =>
        current ? { ...current, items: current.items.map(apply) } : null,
      );
      patchBrowse((items) => items.map(apply));
    },
    [patchBrowse],
  );

  const openReviewer = useCallback(
    (person: RailReviewer) => {
      trackAnalyticsEvent("reviewer_opened", { source: "review_feed" });
      navigation.navigate("UserProfile", {
        authorId: person.userId,
        authorName: person.name,
        authorAvatarUrl: person.avatarUrl,
      });
    },
    [navigation],
  );
  // After the third review, or the last one when there are fewer.
  const peopleIndex =
    peopleLinksEnabled() && !isFollowingTab && !searchQuery
      ? Math.min(REVIEWS_BEFORE_PEOPLE, filteredReviews.length) - 1
      : -1;
  const renderItem = useCallback(
    ({ item, index }: { item: ReviewFeedItem; index: number }) => {
      const card = (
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
      );
      if (index !== peopleIndex) return card;
      return (
        <View style={{ gap: spacing[4] }}>
          {card}
          <View style={{ marginHorizontal: -semanticSpacing.screenEdge }}>
            <ReviewersRail reviews={railReviews} viewerId={viewerId} onOpen={openReviewer} />
          </View>
        </View>
      );
    },
    [
      canEditOwnReviews,
      handleLikeChange,
      handleOpenReview,
      handleSafetyPress,
      isAuthenticated,
      openReviewer,
      peopleIndex,
      railReviews,
      semanticSpacing.screenEdge,
      spacing,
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
  const isPlain = activeSort === "newest" && !pickedChip;
  const showTabs = tabs.length > 1 && allReviews.length > 0;
  const showChips =
    allReviews.length > 0 && !(isShortList && chipId === "all" && activeSort === "newest");
  const pickSort = async () => {
    const choice = await askChoice({
      title: "Sort reviews",
      options: REVIEW_PAGE_SORTS.map((option) => ({
        ...option,
        selected: option.id === activeSort,
      })),
    });
    const next = REVIEW_PAGE_SORTS.find((option) => option.id === choice)?.id;
    if (!next) return;
    if (next === "nearest" && !viewerOrigin) {
      showToast({ message: "Turn on location to sort by nearest.", tone: "info" });
      return;
    }
    setSort(next);
  };
  const sortSelected = activeSort !== "newest";
  const chipOptions = [
    {
      id: SORT_CHIP_ID,
      label: reviewSortLabel(activeSort),
      accessibilityLabel: `Sort: ${reviewSortLabel(activeSort)}`,
      rightIcon: <AppSymbol name="chevronDown" color={chipInk(sortSelected)} size={14} />,
    },
    ...filterChips.map((chip) => ({ id: chip.id, label: chip.label })),
  ];
  const showEverything = () => {
    setSection("everyone");
    setSort("newest");
    setChipId("all");
  };
  // Said only when the list is not the whole answer.
  const browseNote =
    browse.status === "failed" && filteredReviews.length > 0
      ? "Couldn't look through every review. Pull down to try again."
      : browse.status === "ready" && !browse.complete && browse.hasMore && browse.items && !isPlain
        ? `From the newest ${browse.items.length} reviews.`
        : null;
  const tabIndex = tabs.findIndex((tab) => tab.value === activeSection);
  const goToTab = (step: 1 | -1) => {
    const next = showTabs ? tabs[tabIndex + step] : undefined;
    return next ? () => setSection(next.value) : undefined;
  };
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

  const followingEmpty = !isAuthenticated ? (
    <EmptyState
      title="See what your friends eat"
      body="Sign in and follow people to see their reviews here."
      ctaLabel="Sign in"
      onPress={() => requireAccountForReviewAction("Sign in to follow people.")}
    />
  ) : browse.status === "failed" ? (
    <EmptyState
      kind="error"
      title="Couldn't load reviews"
      body="Check your connection and try again."
      ctaLabel="Try again"
      onPress={() => void browse.refresh()}
    />
  ) : pickedChip ? (
    <EmptyState
      title={`No ${pickedChip.kind === "near" ? "reviews near you" : `${pickedChip.label} reviews`} from people you follow`}
      body="Try another filter, or see everyone's reviews."
      ctaLabel="Show everyone"
      onPress={() => setSection("everyone")}
    />
  ) : (
    <View style={[bleed, { gap: spacing[4] }]}>
      <EmptyState
        title="Follow people to see their reviews"
        body="When someone you follow reviews a dish, it shows here."
        ctaLabel="See everyone's reviews"
        onPress={() => setSection("everyone")}
      />
      <ReviewersRail reviews={railReviews} viewerId={viewerId} onOpen={openReviewer} />
    </View>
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
            <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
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
              {showPost ? (
                <PostIconButton
                  accessibilityLabel="Post a review"
                  size={POST_SIZE}
                  onPress={handleWriteReview}
                />
              ) : null}
            </View>
          }
        />

        {/* Sections like TikTok's tabs: everyone, people you follow, or what fits your taste. */}
        {showTabs ? (
          <UnderlineTabs
            accessibilityLabel="Review sections"
            tabs={tabs}
            value={activeSection}
            onChange={setSection}
          />
        ) : null}

        {/* Sort first, then near you, foods and areas. Tap the chosen one again to clear it. */}
        {showChips ? (
          <FilterChipRail
            options={chipOptions}
            selectedIds={[...(sortSelected ? [SORT_CHIP_ID] : []), pickedChip?.id ?? ""]}
            onSelect={(id) => {
              if (id === SORT_CHIP_ID) void pickSort();
              else setChipId(pickedChip?.id === id ? "all" : id);
            }}
            gap={spacing[2]}
          />
        ) : null}

        {browseNote && !searchQuery ? (
          <AppText variant="micro" tone="secondary" style={{ paddingHorizontal: spacing[1] }}>
            {browseNote}
          </AppText>
        ) : null}

        <ReviewSearchQuerySummary
          query={searchQuery}
          count={filteredReviews.length}
          hasMore={searchHasMore}
          failed={searchFailed}
        />
      </View>

      {showInitialSkeleton || isFollowingLoading ? (
        <ReviewFeedSkeleton />
      ) : (
        <SwipeSections style={{ flex: 1 }} onSwipeLeft={goToTab(1)} onSwipeRight={goToTab(-1)}>
          <FlatList
            data={filteredReviews}
            keyExtractor={keyExtractor}
            renderItem={renderItem}
            onViewableItemsChanged={prefetchAhead.onViewableItemsChanged}
            viewabilityConfig={prefetchAhead.viewabilityConfig}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              gap: spacing[3],
              paddingBottom: listBottom,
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
            ListFooterComponent={
              isShortList && !isFollowingTab && !searchQuery && filteredReviews.length > 0 ? (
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
              isFollowingTab && !searchQuery ? (
                followingEmpty
              ) : serviceLoadFailed ? (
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
              ) : (pickedChip || activeSection === "taste") && allReviews.length > 0 ? (
                <EmptyState
                  title={
                    !pickedChip
                      ? "No reviews for your taste yet"
                      : pickedChip.kind === "near"
                        ? "No reviews near you yet"
                        : `No ${pickedChip.label} reviews here`
                  }
                  body={
                    !pickedChip
                      ? "None of the latest reviews match your taste. See them all instead."
                      : pickedChip.kind === "near"
                        ? "None of the reviews are within 2 km of you. See them all instead."
                        : "Try another filter, or see every review."
                  }
                  ctaLabel="Show all reviews"
                  onPress={showEverything}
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
      {ownReviewEditor.dialog}
    </SafeAreaView>
  );
}
