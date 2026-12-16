/**
 * ReviewFeedScreen — the Reviews page.
 * A grid of diners' reviews, like Instagram's explore page: newest first, filtered by the diner's
 * taste, a kind of food or an area. A review with a photo is a photo tile; one without (photos
 * are optional since 2026-11-04) is a text tile with the dish, the stars and its first words.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, FlatList, Keyboard, RefreshControl, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Images } from "@/components/ui/appSymbolIcons";
import { useFocusEffect, useIsFocused, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import type { RecentReviewFeedEntry } from "@/lib/services/types";
import {
  AccessibleImage,
  AppHeader,
  AppSymbol,
  AppText,
  EmptyState,
  ExpandableSearchLauncher,
  FilterChipRail,
  PressableScale,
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
import { useProfileStore } from "@/store/useProfileStore";
import { useStallHistoryStore } from "@/store/useStallHistoryStore";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { useSessionStore } from "@/store/useSessionStore";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { getDistanceMetersFromCoordinates } from "@/lib/geo/distance";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import {
  listReviewFeedItems,
  makeReviewInteractionId,
  type ReviewFeedItem,
} from "@/features/review/reviewFeed";
import { REVIEW_SEARCH_MIN_LENGTH, reviewMatchesQuery } from "@/features/review/reviewSearch";
import {
  getCachedReviewFeedPage,
  setCachedReviewFeedPage,
  subscribeWarmReviewFeed,
} from "@/features/review/warmReviewFeed";
import {
  buildReviewExploreChips,
  filterReviewExplore,
  resolveActiveReviewChip,
  reviewTileHoldAction,
  visibleGridReviews,
  withSelectedReviewChip,
} from "@/features/review/reviewExplore";
import { useOwnReviewEditor } from "@/features/profile/useOwnReviewEditor";
import { useExperimentVariant } from "@/lib/experiments/experiments";
import { reportError } from "@/lib/monitoring/reportError";
import { openTrustedExternalUrl } from "@/lib/security/safeLinking";
import { SUPPORT_EMAIL } from "@/constants/links";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { ZoneFirstReviewDishes } from "@/features/review/ZoneFirstReviewDishes";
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

const GRID_COLUMNS = 3;
const GRID_GAP = 2;

function ReviewFeedSkeleton() {
  const { spacing } = useHungryTheme();
  const { width } = useWindowDimensions();
  const tileSize = (width - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;

  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: GRID_GAP, paddingTop: spacing[2] }}>
      {Array.from({ length: 9 }, (_, index) => (
        <Skeleton key={index} width={tileSize} height={tileSize} borderRadius={0} />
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
}: {
  query: string;
  count: number;
  hasMore: boolean;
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
      {`${count}${hasMore ? "+" : ""} ${count === 1 && !hasMore ? "result" : "results"}`}
    </AppText>
  );
}

// ─── ReviewTile ──────────────────────────────────────────────────────────────

/**
 * One square photo in the grid, its date in the bottom-left corner. With `showLabels`
 * (the review_tile_labels_v1 "labels" arm) the dish name and stars sit over the photo too;
 * control stays photo and date only (sh, 9ae387b).
 */
const ReviewTile = memo(function ReviewTile({
  item,
  index,
  size,
  holdAction,
  showLabels,
  onPress,
  onLongPress,
}: {
  item: ReviewFeedItem;
  index: number;
  size: number;
  /** What holding the tile does: manage your own review, report someone else's, or nothing. */
  holdAction: "manage" | "report" | null;
  showLabels: boolean;
  onPress: (item: ReviewFeedItem, index: number) => void;
  onLongPress: (item: ReviewFeedItem) => void;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const tilePhoto = item.review.photoThumbnails?.[0] || item.review.photos[0];
  const hasPhoto = Boolean(tilePhoto?.trim());
  const photoCount = item.review.photos.length;
  const dateLabel = formatReviewDate(item.review.createdAt);
  const rating = item.review.rating;
  const hasRating = typeof rating === "number" && rating > 0;
  const holdLabel = holdAction === "manage" ? "Edit or delete" : "Report or block";

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${item.review.authorName}'s review of ${item.dishName} at ${item.venueName}${hasRating ? `, rated ${rating} of 5` : ""}${dateLabel ? `, ${dateLabel}` : ""}`}
      accessibilityHint={
        holdAction === "manage"
          ? "Opens the review. Hold to edit or delete it"
          : holdAction === "report"
            ? "Opens the review. Hold to report it or block its author"
            : "Opens the review"
      }
      accessibilityActions={holdAction ? [{ name: "longpress", label: holdLabel }] : undefined}
      onAccessibilityAction={(event) => {
        if (holdAction && event.nativeEvent.actionName === "longpress") onLongPress(item);
      }}
      testID={`review-tile-${item.review.id}`}
      onPress={() => onPress(item, index)}
      onLongPress={holdAction ? () => onLongPress(item) : undefined}
      style={{ height: size, width: size }}
    >
      {hasPhoto ? (
        <AccessibleImage
          // The small copy keeps a 3-column grid light; older reviews have only the full photo.
          source={{ uri: tilePhoto }}
          recyclingKey={tilePhoto}
          transition={0}
          style={{ backgroundColor: palette.bgSoft, height: size, width: size }}
          contentFit="cover"
          decorative
        />
      ) : (
        // No photo: the dish, the stars and the first words, on a soft tile. The label above
        // already says all of it, so a screen reader hears the tile once.
        <View
          testID="review-text-tile"
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={{
            backgroundColor: palette.orangeLight,
            gap: spacing[1],
            height: size,
            overflow: "hidden",
            padding: spacing[2],
            width: size,
          }}
        >
          <AppText variant="micro" numberOfLines={2} style={{ fontWeight: "700" }}>
            {item.dishName}
          </AppText>
          {hasRating ? (
            <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[0.5] }}>
              <AppSymbol name="rating" size={10} color={palette.starStroke} />
              <AppText variant="micro" tone="secondary">
                {rating}
              </AppText>
            </View>
          ) : null}
          {item.review.text.trim() ? (
            <AppText variant="micro" tone="secondary" numberOfLines={3}>
              {item.review.text.trim()}
            </AppText>
          ) : null}
        </View>
      )}
      {photoCount > 1 ? (
        <View style={{ position: "absolute", right: spacing[1.5], top: spacing[1.5] }}>
          <AppSymbol name="square.on.square" fallback={Images} color={palette.white} size={16} />
        </View>
      ) : null}
      {/* A text tile already names the dish and stars: only a photo needs the labels over it. */}
      {showLabels && hasPhoto ? (
        <View
          testID="review-tile-labels"
          style={{
            backgroundColor: palette.mediaScrimStrong,
            bottom: 0,
            gap: 2,
            left: 0,
            paddingHorizontal: spacing[1.5],
            paddingVertical: spacing[1],
            position: "absolute",
            right: 0,
          }}
        >
          <AppText
            variant="micro"
            numberOfLines={1}
            style={{ color: palette.white, fontWeight: "700" }}
          >
            {item.dishName}
          </AppText>
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[0.5] }}>
            {hasRating ? <AppSymbol name="rating" size={10} color={palette.starStroke} /> : null}
            <AppText variant="micro" numberOfLines={1} style={{ color: palette.white }}>
              {[hasRating ? rating : undefined, dateLabel].filter(Boolean).join(" · ")}
            </AppText>
          </View>
        </View>
      ) : (
        <View
          style={{
            backgroundColor: palette.mediaScrimStrong,
            borderRadius: radii.pill,
            bottom: spacing[1.5],
            left: spacing[1.5],
            paddingHorizontal: spacing[1.5],
            paddingVertical: 2,
            position: "absolute",
          }}
        >
          <AppText variant="micro" style={{ color: palette.white, fontWeight: "700" }}>
            {dateLabel}
          </AppText>
        </View>
      )}
    </PressableScale>
  );
});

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
  const isFocused = useIsFocused();
  const showToast = useUIStore((state) => state.showToast);

  const [chipId, setChipId] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  // The grid starts from what is already on the device, so it never waits on a skeleton when a
  // page is at hand: Splash's warm page first (it is this launch's server answer), otherwise the
  // last first page this account saw. A warm page keeps its fetch time, so first focus only tops
  // it up once it is stale; a remembered page counts as never loaded, so first focus replaces it.
  const initialSeed = useMemo(() => {
    if (serviceProviderMode === "mock") return null;
    const warm = getCachedReviewFeedPage();
    if (warm) return warm;
    const remembered = readRememberedReviewFeed(viewerId);
    return remembered ? { page: remembered, fetchedAt: 0 } : null;
    // Read once, when the tab mounts.
  }, []);
  const [serviceReviewItems, setServiceReviewItems] = useState<ReviewFeedItem[] | null>(() =>
    initialSeed ? initialSeed.page.entries.map((entry) => toFeedItem(repository, entry)) : null,
  );
  const [serviceLoadFailed, setServiceLoadFailed] = useState(false);
  const [debouncedQuery, setDebouncedQuery] = useState("");
  /** Bumped by "Try again" after a failed search, so the same query is asked again. */
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [searchState, setSearchState] = useState<ReviewSearchState | null>(null);
  const searchLoadIdRef = useRef(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMoreServiceReviews, setHasMoreServiceReviews] = useState(
    initialSeed?.page.hasMore ?? false,
  );
  // Bumped when saved blocks load or a report/block succeeds, so the feed re-filters.
  const [safetyFilterVersion, setSafetyFilterVersion] = useState(0);
  const bumpSafetyFilter = useCallback(() => setSafetyFilterVersion((current) => current + 1), []);
  const serviceLoadIdRef = useRef(0);
  /** True while reviews from the service are on screen (a failed refresh keeps them). */
  const hasLoadedItemsRef = useRef(false);
  hasLoadedItemsRef.current = (serviceReviewItems?.length ?? 0) > 0;
  const lastServiceLoadAtRef = useRef(initialSeed?.fetchedAt ?? 0);
  /** Where the next older page starts: the last raw row of the last page, not the last shown. */
  const feedCursorRef = useRef<{ before: string; beforeId: string } | undefined>(
    initialSeed?.page.nextCursor,
  );
  /** Newest created_at loaded, so a refocus asks only for newer reviews. */
  const newestCreatedAtRef = useRef<string | undefined>(
    initialSeed?.page.entries[0]?.review.createdAt,
  );
  const searchBarWidth = screenWidth - spacing[8];
  const tileSize = (screenWidth - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
  const headerActionSize = spacing[8] + spacing[2.5];
  const isServiceFeedLoading =
    serviceProviderMode !== "mock" && serviceReviewItems === null && !serviceLoadFailed;
  const showInitialSkeleton = useDelayedLoadingSkeleton(isServiceFeedLoading, 0);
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
        // A failed top-up keeps what is on screen. With nothing on screen it is a failed load:
        // say so and offer a retry rather than leaving the skeleton up.
        if (mode === "prepend" && hasLoadedItemsRef.current) return;
        if (hasLoadedItemsRef.current) {
          // A failed pull-to-refresh keeps the grid and says so; the error state is only for
          // an empty grid.
          showToast({ message: "Couldn't refresh reviews. Pull to try again.", tone: "warning" });
          return;
        }
        setServiceLoadFailed(true);
      }
    },
    [showToast, toServiceFeedItem, viewerId],
  );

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
      if (lastServiceLoadAtRef.current === 0) {
        const cached = getCachedReviewFeedPage();
        if (cached && !hasLoadedItemsRef.current) {
          applyCachedPage(cached);
        }
        if (cached && cached.fetchedAt > 0) {
          if (Date.now() - cached.fetchedAt > REVIEW_FEED_STALE_MS) {
            void loadServiceReviews("prepend");
          }
        } else {
          void loadServiceReviews("replace");
        }
      } else if (Date.now() - lastServiceLoadAtRef.current > REVIEW_FEED_STALE_MS) {
        void loadServiceReviews("prepend");
      }
      return undefined;
    }, [applyCachedPage, bumpSafetyFilter, loadServiceReviews, serviceProviderMode]),
  );

  useEffect(
    () => () => {
      serviceLoadIdRef.current += 1;
    },
    [],
  );

  // Search asks the server to look through every review, not only the pages already loaded. The
  // grid keeps filtering the loaded pages while the person types and while the answer is on its
  // way, so typing never feels slow.
  const trimmedQuery = searchQuery.trim();
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(trimmedQuery), REVIEW_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [trimmedQuery]);
  // Clearing the box shows the grid at once, without waiting out the debounce. Until the debounce
  // catches up with what is typed, no server query is in force, so a stale answer never shows.
  const activeQuery = trimmedQuery === debouncedQuery ? debouncedQuery : "";
  const serverSearching =
    serviceProviderMode !== "mock" && activeQuery.length >= REVIEW_SEARCH_MIN_LENGTH;

  useEffect(() => {
    const loadId = ++searchLoadIdRef.current;
    if (!serverSearching) {
      setSearchState(null);
      return;
    }
    setSearchState((current) =>
      current?.query === activeQuery
        ? current
        : { query: activeQuery, items: [], hasMore: false, status: "loading" },
    );
    getHungryService()
      .reviews.searchReviewsPage({
        query: activeQuery,
        limit: REVIEW_FEED_PAGE_SIZE,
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
        setSearchState({ query: activeQuery, items: [], hasMore: false, status: "failed" });
      });
    return () => {
      searchLoadIdRef.current += 1;
    };
  }, [activeQuery, searchAttempt, serverSearching, toServiceFeedItem]);

  const loadMoreSearchResults = useCallback(async () => {
    const current = searchState;
    if (!current || current.status !== "ready" || !current.hasMore || !current.cursor) return;
    const loadId = ++searchLoadIdRef.current;
    try {
      const page = await getHungryService().reviews.searchReviewsPage({
        query: current.query,
        limit: REVIEW_FEED_PAGE_SIZE,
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
      await loadServiceReviews("replace");
    } finally {
      setIsRefreshing(false);
    }
  }, [loadServiceReviews, serviceProviderMode]);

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
    const cursor = feedCursorRef.current;
    if (!cursor) return;
    setIsLoadingMore(true);
    try {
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
  // A search that has not answered yet, or that failed, is not "no matches": the grid and the
  // count wait for the server, and a failure offers a retry of the same query.
  const wantsSearch =
    serviceProviderMode !== "mock" && trimmedQuery.length >= REVIEW_SEARCH_MIN_LENGTH;
  const searchFailed =
    wantsSearch && searchState?.query === trimmedQuery && searchState.status === "failed";
  const searchPending = wantsSearch && !searchFailed && !serverSearchItems;
  const searchHasMore = serverSearchItems ? Boolean(searchState?.hasMore) : hasMoreServiceReviews;
  const canDisplayResultCount =
    !searchPending &&
    !searchFailed &&
    (filteredReviews.length > 0 ||
      (!searchHasMore &&
        (serverSearchItems !== null || (!isServiceFeedLoading && !serviceLoadFailed))));
  const retrySearch = useCallback(() => {
    setSearchState(null);
    setSearchAttempt((attempt) => attempt + 1);
  }, []);
  const railReviews = useMemo(() => filteredReviews.map((item) => item.review), [filteredReviews]);

  // review_tile_labels_v1: exposure only once a focused, non-empty live grid is on screen (the
  // tab is preloaded, and mock tiles open the dish page). Latched, so a tab swipe never flips
  // tiles back to control mid-session.
  const [labelsEligible, setLabelsEligible] = useState(false);
  useEffect(() => {
    if (
      !labelsEligible &&
      isFocused &&
      serviceProviderMode !== "mock" &&
      !showInitialSkeleton &&
      filteredReviews.length > 0
    ) {
      setLabelsEligible(true);
    }
  }, [filteredReviews.length, isFocused, labelsEligible, serviceProviderMode, showInitialSkeleton]);
  const tileVariant = useExperimentVariant("review_tile_labels_v1", { enabled: labelsEligible });
  const showTileLabels = tileVariant === "labels";

  const ownReviewEditor = useOwnReviewEditor({
    onUpdated: (updated) =>
      setServiceReviewItems((current) =>
        current
          ? current.map((item) =>
              item.review.id === updated.id
                ? { ...item, review: { ...item.review, ...updated } }
                : item,
            )
          : current,
      ),
    onDeleted: (reviewId) =>
      setServiceReviewItems((current) =>
        current ? current.filter((item) => item.review.id !== reviewId) : current,
      ),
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

  const renderItem = useCallback(
    ({ item, index }: { item: ReviewFeedItem; index: number }) => (
      <ReviewTile
        item={item}
        index={index}
        size={tileSize}
        holdAction={reviewTileHoldAction({
          isOwn: Boolean(
            isAuthenticated && item.review.authorId && item.review.authorId === viewerId,
          ),
          canEditOwnReviews,
        })}
        showLabels={showTileLabels}
        onPress={handleOpenReview}
        onLongPress={handleSafetyPress}
      />
    ),
    [
      canEditOwnReviews,
      handleOpenReview,
      handleSafetyPress,
      isAuthenticated,
      showTileLabels,
      tileSize,
      viewerId,
    ],
  );

  const keyExtractor = useCallback((item: ReviewFeedItem) => item.interactionId, []);
  // Before any review exists the tab lists the places the diner has been, to review first.
  const visitedForReview = useVisitedStalls(allReviews.length === 0 && !searchQuery);
  const openComposer = useCallback(
    (params?: { venueId?: string; dishId?: string }) => {
      const destination = { screen: "ReviewMain" as const, ...(params ? { params } : {}) };
      if (!requireAccount("Sign in to add a dish.", { name: "ReviewStack", params: destination }))
        return;
      navigation.navigate("ReviewStack", destination);
    },
    [navigation, requireAccount],
  );
  const handleWriteReview = useCallback(() => {
    if (allReviews.length === 0 && !searchQuery) {
      trackAnalyticsEvent("review_empty_state_cta_pressed", {});
    }
    openComposer();
  }, [allReviews.length, openComposer, searchQuery]);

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
        {hasTasteTab ? (
          <UnderlineTabs
            accessibilityLabel="Review sections"
            tabs={SECTION_TABS}
            value={activeChip?.kind === "taste" ? "taste" : "all"}
            onChange={setChipId}
          />
        ) : null}

        {/* Filter chips: near you, foods and areas. Tap the chosen one again to clear it. */}
        {filterChips.length > 0 ? (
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

        {searchFailed && filteredReviews.length ? (
          <AppText
            variant="micro"
            tone="secondary"
            accessibilityLiveRegion="polite"
            style={{ paddingHorizontal: spacing[1] }}
          >
            Couldn&apos;t search all reviews. Showing matches from loaded reviews.
          </AppText>
        ) : canDisplayResultCount ? (
          <ReviewSearchQuerySummary
            query={searchQuery}
            count={filteredReviews.length}
            hasMore={searchHasMore}
          />
        ) : null}
      </View>

      {/* Photo grid */}
      {showInitialSkeleton ? (
        <ReviewFeedSkeleton />
      ) : (
        <SwipeSections
          style={{ flex: 1 }}
          onSwipeLeft={
            hasTasteTab && activeChip?.kind !== "taste" ? () => setChipId("taste") : undefined
          }
          onSwipeRight={
            hasTasteTab && activeChip?.kind === "taste" ? () => setChipId("all") : undefined
          }
        >
          <FlatList
            data={filteredReviews}
            key={`grid-${GRID_COLUMNS}`}
            numColumns={GRID_COLUMNS}
            columnWrapperStyle={{ gap: GRID_GAP }}
            keyExtractor={keyExtractor}
            renderItem={renderItem}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              gap: GRID_GAP,
              paddingBottom: showPost ? postBottom + postSize + spacing[2] : spacing[4],
              paddingTop: spacing[2],
            }}
            extraData={showTileLabels}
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
              ) : null
            }
            ListEmptyComponent={
              searchPending ? (
                <AppText
                  variant="bodySmall"
                  tone="secondary"
                  accessibilityLiveRegion="polite"
                  style={{ padding: spacing[4], textAlign: "center" }}
                >
                  Searching reviews…
                </AppText>
              ) : searchFailed ? (
                <EmptyState
                  title="Couldn't search reviews"
                  body="Check your connection and try again."
                  ctaLabel="Try again"
                  onPress={retrySearch}
                />
              ) : serviceLoadFailed && !serverSearchItems ? (
                <EmptyState
                  title="Couldn't load reviews"
                  body="Check your connection and try again."
                  ctaLabel="Try again"
                  onPress={handleRetry}
                />
              ) : trimmedQuery && searchHasMore ? (
                <EmptyState
                  title="No matches in the reviews loaded so far"
                  ctaLabel="Show more reviews"
                  ctaLoading={isLoadingMore}
                  onPress={() => void handleLoadMore()}
                />
              ) : trimmedQuery ? (
                <EmptyState title="No reviews found" body="Try a different dish, stall or taste." />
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
                <View style={{ gap: spacing[4] }}>
                  <EmptyState
                    title="Be the first to review a dish"
                    body="Rate your next meal, with a photo if you like. Reviews show here."
                    icon={<ReviewBubblesIllustration testID="review-feed-empty-art" />}
                  />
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
