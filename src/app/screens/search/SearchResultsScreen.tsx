import { FeedbackThumbs } from "@/components/feedback/FeedbackThumbs";
import { PriceWithBasis } from "@/components/dish/PriceLabels";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { BottomSheetScrollView, type BottomSheetModal } from "@gorhom/bottom-sheet";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SavedViewSwitch } from "@/components/saved/SavedViewSwitch";
import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import {
  AppSymbol,
  AppText,
  BottomSheet,
  Button,
  Chip,
  ChipGroup,
  EmptyState,
  IconButton,
  RailScrollView,
  Screen,
  SwipeSections,
  UnderlineTabs,
  useChipInk,
} from "@/components/ui";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { appendUniqueById } from "@/lib/services/catalog/paging";
import type { MoodSearchIntent } from "@/types/domain";
import { ParsedQueryChips } from "@/features/search/ParsedQueryChips";
import { ResultsNotes, type ResultsNote } from "@/features/search/ResultsNotes";
import { SaveHeartButton } from "@/features/search/SaveHeartButton";
import { SearchSupplementalResults } from "@/features/search/SearchSupplementalResults";
import {
  applySingaporeSearchScope,
  parseSingaporeSearchScope,
} from "@/features/search/singaporeSearchScope";
import { SearchEmptyState } from "@/features/search/SearchEmptyState";
import { parseSearchQuery, type ParsedQueryPart } from "@/features/search/queryParser";
import { useExperimentVariant } from "@/lib/experiments/experiments";
import { resolveSearchQueryToIntent } from "@/lib/ai/searchIntentVector";
import {
  RANKING_VERSION,
  resolveConfidenceTier,
  setLastOpenedSlateContext,
} from "@/hooks/useImplicitSignalCollector";
import { useFeedFeedbackStore } from "@/store/useFeedFeedbackStore";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { selectPreferencesOwnedBy, usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import { getCurrentMealSlot } from "@/features/discover/mealTime";
import { activeMutedFoodTypes } from "@/features/discover/personalFeedback";
import { getRailHandoff } from "@/features/discover/railHandoff";
import { rankTopResultsForUser } from "@/features/search/rankTopResultsForUser";
import { buildFoodHistory, normalizeFoodType } from "@/lib/ai/foodHistory";
import { hasActivePreferenceSignals } from "@/lib/ai/preferenceEngineV3";
import { SearchResultRow, SearchResultRowSkeleton } from "@/components/search/SearchResultRow";
import { filterOpenNow, venueIdOfResult, venueIdsToRead } from "@/features/search/openNowFilter";
import type { VenueSummary } from "@/types/domain";
import {
  BROWSE_ALL_FILTER,
  BROWSE_FILTER_IDS,
  BROWSE_SORT_OPTIONS,
  CUISINE_FILTERS,
  SEARCH_SHARE_LINKS_LIVE,
  buildBrowseRequest,
  buildSearchShareUrl,
  cardAccessibilityLabel,
  describeMatchCount,
  describeMoodResults,
  describeResultsSummary,
  effectiveSortLabel,
  formatBrowseDistance,
  isTooShortQuery,
  looksLikeMoodQuery,
  mergeStallOutlets,
  moodIntentIsUseful,
  normalizeQuery,
  parseFilterIds,
  ratingPillText,
  roundCoordinate,
  stallCardDetail,
  toggleFilterId,
  type BrowseFilterId,
  type BrowseItem,
  type BrowseMode,
  type BrowseSortId,
  type StallRow,
} from "@/features/search/browseGrid";
import { usePrefetchAhead } from "@/lib/images/usePrefetchAhead";
import { useFirstLetterMatches } from "@/features/search/useFirstLetterMatches";
import { getCatalogRawService, getHungryService } from "@/lib/services/serviceProvider";
import {
  CATALOG_OFFLINE_RELEASE_ID,
  CATALOG_QUERY_MAX_CHARS,
  CATALOG_QUERY_MIN_CHARS,
  CATALOG_SUGGEST_MIN_CHARS,
  type CatalogPage,
  type CatalogPlace,
  type CatalogRawDishCard,
  type CatalogRawVenueCard,
  withDishTasteVectors,
} from "@/lib/services/catalog";
import {
  CatalogAccessError,
  CatalogRateLimitedError,
  CatalogReleaseExpiredError,
} from "@/lib/services/catalog";
import {
  recordCatalogDiagnostic,
  summarizeCatalogRequest,
} from "@/lib/services/catalog/diagnostics";
import {
  FOOD_GROUP_NAMES,
  foodGroupOf,
  foodTypesInGroup,
  isFoodGroup,
} from "@/features/search/foodTypeGroups";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { selectHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { MoreLikeThisRail } from "@/components/recommendations/MoreLikeThisRail";
import { useTasteSearch, useTrustedPalate } from "@/features/recommendations/tasteSlates";
import { canonicalizeSearchTypo } from "@/features/search/sgAliases";
import { resolveUserQuickBudget } from "@/features/search/budgetPreferences";
import { useProfileStore } from "@/store/useProfileStore";
import { useSearchStore } from "@/store/useSearchStore";
import { useSessionStore } from "@/store/useSessionStore";
import { PeopleSearchResults } from "@/components/social/PeopleSearchResults";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import { prefetchDishPage, prefetchStallPage } from "@/lib/services/detailPrefetch";
import { dishPrefillFrom } from "@/features/detail/dishPrefill";
import { stallPrefillFrom } from "@/features/detail/stallPrefill";

type RootNavigation = NativeStackNavigationProp<RootStackParamList>;
type SearchResultsRoute = RouteProp<RootStackParamList, "SearchResults">;
type SearchSource = NonNullable<NonNullable<RootStackParamList["SearchResults"]>["source"]>;
/** A typed query counts as a search once its results have been on screen this long. */
const SEARCH_SETTLE_MS = 1_500;

function newSearchId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// Japanese and Western stay valid in links but are not offered; the food types below the chips come
// from the release itself (SR4-24).
const RAW_BROWSE_FILTER_OPTIONS = [BROWSE_ALL_FILTER, ...BROWSE_FILTER_IDS]
  .filter((filter) => !CUISINE_FILTERS.has(filter))
  .map((filter) => ({
    id: filter,
    label: filter,
  }));
/** How many of the release's most common food types the Filters sheet offers. */
const FOOD_TYPE_CHIP_COUNT = 8;
/** Food groups offered in the Filters sheet. Noodles and Rice are already chips above. */
const FOOD_GROUP_OPTIONS = FOOD_GROUP_NAMES.filter(
  (group) => !RAW_BROWSE_FILTER_OPTIONS.some((option) => option.id === group),
).map((group) => ({ id: group, label: group }));
/** A rate-limited search can be retried after this long (the limiter counts per minute). */
/** Wait for a pause in typing before asking the server: fewer calls, each one on a settled query. */
const SEARCH_TYPING_DEBOUNCE_MS = 400;
const RATE_LIMIT_RETRY_MS = 10_000;
/** "Search all Singapore" when the 3 km browse radius is empty: wide enough to cover the island. */
const WIDE_RADIUS_METERS = 30_000;
/** Pages Open now reads by itself when every stall so far is closed (24 results a page). */
const OPEN_NOW_LOOKAHEAD_PAGES = 3;

/** Dietary choices are reported as "dietary", not by name (privacy, like onboarding). */
function analyticsFilterName(filter: string) {
  return filter === "Halal" || filter === "Vegetarian" || filter === "Vegan" ? "dietary" : filter;
}

/**
 * Food groups whose dish types the Filters sheet shows: a group that is picked, the group of a
 * picked type, and the Noodles or Rice chip when it is on.
 */
function openFoodGroups(filters: readonly string[], foodTypes: readonly string[]) {
  const open: string[] = [];
  const add = (group: string | null) => {
    if (group && !open.includes(group) && foodTypesInGroup(group).length > 0) open.push(group);
  };
  for (const filter of filters) if (isFoodGroup(filter)) add(filter);
  for (const label of foodTypes) add(isFoodGroup(label) ? label : foodGroupOf(label));
  return open;
}

function BrowseListLoadingState({ mode }: { mode: BrowseMode }) {
  const { spacing } = useHungryTheme();
  return (
    <View
      accessibilityLabel={mode === "dishes" ? "Finding dishes" : "Finding stalls"}
      accessibilityRole="progressbar"
      style={{ gap: spacing[2] }}
    >
      {Array.from({ length: 6 }, (_, index) => (
        <SearchResultRowSkeleton key={index} compact={mode === "stalls"} />
      ))}
    </View>
  );
}

const RawCatalogCard = memo(function RawCatalogCard({
  fallbackRating,
  index,
  item,
  mode,
  onOpen,
  onPressCard,
  onToggleSave,
  saved,
  showDistance,
}: {
  /** Dish cards only: batched stall rating when the dish itself has no rating yet. */
  fallbackRating?: string;
  index: number;
  item: BrowseItem;
  mode: BrowseMode;
  onOpen: (item: BrowseItem, index: number) => void;
  /** Press-in: starts the page's reads before the tap ends. */
  onPressCard?: (item: BrowseItem) => void;
  /** Dish cards only: saves the dish to Want to try. Absent when saving is switched off. */
  onToggleSave?: (dish: CatalogRawDishCard) => void;
  saved: boolean;
  /** False when distances are measured from central Singapore, not from the diner. */
  showDistance: boolean;
}) {
  const dish = mode === "dishes" ? (item as CatalogRawDishCard) : undefined;
  const stall = dish ? undefined : (item as StallRow);
  const outlets = stall?.extraOutlets ?? 0;
  // The label is spoken from the item, so an unreal distance must not reach it either.
  const labelled = showDistance ? item : { ...item, distanceMeters: undefined };

  return (
    <SearchResultRow
      accessibilityLabel={cardAccessibilityLabel(mode, labelled)}
      title={item.name}
      stallName={dish?.venueName || undefined}
      place={
        [
          item.buildingName,
          outlets > 0 ? `+${outlets} ${outlets === 1 ? "outlet" : "outlets"}` : "",
        ]
          .filter(Boolean)
          .join(" · ") || "Singapore"
      }
      distance={
        labelled.distanceMeters !== undefined
          ? formatBrowseDistance(labelled.distanceMeters)
          : undefined
      }
      detail={stall ? stallCardDetail(stall) : undefined}
      price={
        dish?.price !== undefined ? (
          <PriceWithBasis
            dish={{ price: dish.price, priceRange: "", priceBasis: dish.priceBasis }}
          />
        ) : undefined
      }
      // On a stall card the rating is its top dish's; on a dish card, fall back to its stall's real rating.
      rating={
        dish
          ? (ratingPillText(dish.rating, dish.reviewCount) ?? fallbackRating)
          : ratingPillText(stall?.qualityRating, stall?.qualityReviewCount)
      }
      // Approved rows say "Verified"; every other row carries no label.
      verified={item.verificationStatus === "approved"}
      layout={stall ? "list" : "card"}
      imageUrl={stall ? undefined : item.imageUrl}
      logoUrl={stall?.logoUrl}
      onPress={() => onOpen(item, index)}
      onPressIn={onPressCard ? () => onPressCard(item) : undefined}
      testID={`search-card-${mode}-${item.id}`}
      action={
        dish && onToggleSave ? (
          <SaveHeartButton
            accessibilityLabel={saved ? `Remove ${dish.name} from saved` : `Save ${dish.name}`}
            onPress={() => onToggleSave(dish)}
            saved={saved}
            style={{ alignItems: "center", height: 44, justifyContent: "center", width: 44 }}
          />
        ) : undefined
      }
    />
  );
});

const PHOTO_PREFETCH = { initial: 0, ahead: 5 };

/** Rows sit apart from each other and from the screen edges; the list itself has no padding. */
function ResultGap() {
  const { spacing } = useHungryTheme();
  return <View style={{ height: spacing[2] }} />;
}

type SearchSegment = BrowseMode | "reviews" | "people";

const MODE_LABELS = {
  dishes: "Dishes",
  stalls: "Stalls",
  reviews: "Reviews",
  people: "People",
} as const;
const MODE_TABS = (["dishes", "stalls", "reviews", "people"] as const).map((option) => ({
  value: option,
  label: MODE_LABELS[option],
  accessibilityLabel: `Show ${MODE_LABELS[option].toLowerCase()}`,
}));

type BrowsePlace = { id: string; name: string };

function RawCatalogBrowseGrid({
  allowModeSwitch = false,
  countrywide = false,
  hideReviewsTab = false,
  initialFilter,
  initialHandoffKey,
  initialOpenNow = true,
  initialPlace,
  initialSearchQuery = "",
  initialSort,
  initialSource,
  mode: initialMode,
}: {
  allowModeSwitch?: boolean;
  countrywide?: boolean;
  hideReviewsTab?: boolean;
  initialFilter?: string;
  initialHandoffKey?: string;
  initialOpenNow?: boolean;
  initialPlace?: BrowsePlace;
  initialSearchQuery?: string;
  initialSort?: BrowseSortId;
  initialSource?: SearchSource;
  mode: BrowseMode;
}) {
  const navigation = useNavigation<RootNavigation>();
  const insets = useSafeAreaInsets();
  const { palette, radii, spacing } = useHungryTheme();
  const chipInk = useChipInk();
  const permission = useLocationStore((state) => state.permission);
  const currentLocation = useLocationStore((state) => state.currentLocation);
  const manualCoordinate = useLocationStore((state) => state.manualCoordinate);
  const grantLocation = useLocationStore((state) => state.grantLocation);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const allowSearchHistory = useUIStore((state) => state.allowSearchHistory);
  const recordTasteInteraction = useProfileStore((state) => state.recordTasteInteraction);
  const tasteClusters = useProfileStore((state) => state.tasteClusters);
  const foodHistoryRows = useProfileStore((state) => state.foodHistory);
  const likedDishSummaries = useProfileStore((state) => state.likedDishSummaries);
  const reviewedDishIds = useProfileStore((state) => state.profile.reviewedDishIds);
  const mutedFoodTypes = useFeedFeedbackStore((state) => state.mutedFoodTypes);
  const usualMealTimes = useOnboardingAnswersStore((state) => state.mealTimes);
  const searchTrustedPalate = useTrustedPalate();
  const toggleFavourite = useProfileStore((state) => state.toggleFavourite);
  const favouriteDishIds = useProfileStore((state) => state.profile.favouriteDishIds);
  const maxDishBudget = useProfileStore((state) => state.profile.maxDishBudget);
  const profileId = useProfileStore((state) => state.profile.id);
  const preferenceStateV3 = usePreferenceV3Store(selectPreferencesOwnedBy(profileId));
  const browseFilterOptions = useMemo(() => {
    const userBudget = resolveUserQuickBudget(maxDishBudget);
    if (userBudget.filterId === "Under S$6") return RAW_BROWSE_FILTER_OPTIONS;
    return RAW_BROWSE_FILTER_OPTIONS.map((option) =>
      option.id === "Under S$6" ? { id: userBudget.filterId, label: userBudget.label } : option,
    );
  }, [maxDishBudget]);
  const showToast = useUIStore((state) => state.showToast);
  const rememberSearch = useSearchStore((state) => state.rememberSearch);
  const [mode, setMode] = useState(initialMode);
  const [reviewSegment, setReviewSegment] = useState(false);
  const [searchText, setSearchText] = useState(initialSearchQuery);
  // A picked mall, hawker centre or food court: only its stalls and dishes are listed.
  const [place, setPlace] = useState<BrowsePlace | undefined>(initialPlace);
  const initialPlaceId = initialPlace?.id;
  const initialPlaceName = initialPlace?.name;
  const [placeMatches, setPlaceMatches] = useState<{ query: string; items: CatalogPlace[] }>({
    query: "",
    items: [],
  });
  const [filters, setFilters] = useState<readonly BrowseFilterId[]>(() =>
    parseFilterIds(initialFilter),
  );
  // Food types picked from the release's most common ones, on top of the chips.
  const [foodTypes, setFoodTypes] = useState<readonly string[]>([]);
  const [foodTypeOptions, setFoodTypeOptions] = useState<readonly string[]>([]);
  const filterCount = filters.length + foodTypes.length;
  const shownFoodGroups = useMemo(() => openFoodGroups(filters, foodTypes), [filters, foodTypes]);
  // Popular types not already listed under an open group, so no chip shows twice.
  const popularFoodTypes = useMemo(() => {
    const shown = new Set(
      shownFoodGroups.flatMap((group) => foodTypesInGroup(group)).map((t) => t.toLowerCase()),
    );
    return foodTypeOptions.filter(
      (label) => !shown.has(label.toLowerCase()) && !isFoodGroup(label),
    );
  }, [foodTypeOptions, shownFoodGroups]);
  // "Open now" is read from each stall's hours (the stall page's rule), not sent to the catalog, so
  // it hides stalls after the page loads and never changes which page comes next.
  const [openNowOnly, setOpenNowOnly] = useState(initialOpenNow ?? true);
  const openNowVenuesRef = useRef(new Map<string, VenueSummary>());
  const [openNowReads, setOpenNowReads] = useState(0);
  const [openNowFailed, setOpenNowFailed] = useState(false);
  // Pages Open now has fetched by itself for this search while every stall so far was closed.
  const [openNowLookahead, setOpenNowLookahead] = useState({ key: "", pages: 0 });
  const shownFilterCount = filterCount;
  const [sort, setSort] = useState<BrowseSortId>(initialSort ?? "relevance");
  // "Search all Singapore" applies only to the query, filters and place it was tapped for.
  const [widenedScope, setWidenedScope] = useState<string | null>(null);
  const [items, setItems] = useState<BrowseItem[]>([]);
  const [matchCount, setMatchCount] = useState<number | undefined>();
  const [halalUnconfirmedCount, setHalalUnconfirmedCount] = useState<number>();
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A failed next page waits for a tap on Retry instead of re-firing on every scroll.
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  // The text of a submitted search (Enter, a suggestion, a link); only these are logged as zero results.
  const [committedQuery, setCommittedQuery] = useState(() => normalizeQuery(initialSearchQuery));
  // The request whose first page is on screen, so "no results" is never shown for a stale one.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  // The page on screen came from the bundled offline copy, not the live catalog.
  const [isOfflineCopy, setIsOfflineCopy] = useState(false);
  const [didYouMean, setDidYouMean] = useState<{ query: string; label: string } | null>(null);
  // Set when the limiter answered 429: Retry waits until then, because trying again fails again.
  const [retryAvailableAt, setRetryAvailableAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const requestVersion = useRef(0);
  const rawSearchInputRef = useRef<TextInput | null>(null);
  const releaseIdRef = useRef<string | undefined>(undefined);
  const listRef = useRef<FlashListRef<BrowseItem>>(null);
  const filterSheetRef = useRef<BottomSheetModal>(null);
  const lastRecordedQueryRef = useRef("");
  const [recentSubmission, setRecentSubmission] = useState("");
  const rememberSuccessfulQuery = useCallback(
    (resultQuery: string) => {
      if (!recentSubmission || recentSubmission.toLowerCase() !== resultQuery.toLowerCase()) return;
      rememberSearch(recentSubmission);
      setRecentSubmission("");
    },
    [recentSubmission, rememberSearch],
  );
  const loggedZeroKeyRef = useRef("");
  // One id per counted search, carried on its result-opened and zero-results events.
  const searchIdRef = useRef<string | undefined>(undefined);
  const service = getCatalogRawService();
  // The grid is edge to edge: each cell is half the screen. The header and messages keep their own side padding.

  const typedQuery = useMemo(() => normalizeQuery(searchText), [searchText]);
  const handleQuery = allowModeSwitch && typedQuery.startsWith("@");
  const segment: SearchSegment = handleQuery ? "people" : reviewSegment ? "reviews" : mode;
  const supplementalSearch = segment === "reviews" || segment === "people";
  const horizontalChildTouchRef = useRef(false);
  const lockBackSwipe = allowModeSwitch && segment !== "dishes";
  useEffect(() => {
    if (typeof navigation.setOptions !== "function") return;
    const setGestureEnabled = (enabled: boolean) => {
      try {
        navigation.setOptions({ gestureEnabled: enabled });
      } catch {
        // Preloaded placeholder screens throw when setOptions is called before mounting.
      }
    };
    setGestureEnabled(!lockBackSwipe);
    return () => {
      setGestureEnabled(true);
    };
  }, [lockBackSwipe, navigation]);
  // Filters read out of the typed text ("halal laksa under $5"). A chip the user removed puts its
  // words back into the search text; the removal lasts while those words are still typed.
  const [dismissedParts, setDismissedParts] = useState<readonly string[]>([]);
  const parsedFromText = useMemo(
    () => parseSearchQuery(typedQuery, new Set(dismissedParts)),
    [dismissedParts, typedQuery],
  );
  // Typing, clearing and picking a suggestion all go through here, so a removal is forgotten as
  // soon as the words it was for are gone from the text.
  const updateSearchText = useCallback((text: string) => {
    setSearchText(text);
    setDismissedParts((current) => {
      if (current.length === 0) return current;
      const present = new Set(parseSearchQuery(normalizeQuery(text)).parts.map((part) => part.key));
      const kept = current.filter((key) => present.has(key));
      return kept.length === current.length ? current : kept;
    });
  }, []);
  // Exposed only when the parser changes a query of 2+ words; the fallback is the parsed reading.
  const parseVariant = useExperimentVariant("search_query_parsing_v1", {
    enabled: parsedFromText.parts.length > 0 && typedQuery.includes(" "),
  });
  const parsed = useMemo(
    () =>
      parseVariant === "control" && !parsedFromText.dietary.includes("halal")
        ? { text: typedQuery, dietary: [], maxPrice: undefined, parts: [] }
        : parsedFromText,
    [parseVariant, parsedFromText, typedQuery],
  );
  const parsedKey = parsed.parts.map((part) => part.key).join("|");
  // Tags are sparse, so "vegetarian bee hoon" can find nothing as a filtered search while the dish
  // is there. When the parsed reading has no results, the dish words ("bee hoon") are searched with
  // the parsed filters dropped; the chips stay, and removing one starts over. The raw text is never
  // sent: "under" and "5" from "laksa under $5" would be words that must match.
  const [relaxedScope, setRelaxedScope] = useState<string | undefined>();
  const relaxScope = JSON.stringify([
    segment,
    typedQuery,
    filters,
    foodTypes,
    place?.id,
    parsedKey,
  ]);
  const relaxed = relaxedScope === relaxScope;
  const singaporeScope = useMemo(() => parseSingaporeSearchScope(parsed.text), [parsed.text]);
  const query = singaporeScope.terms;
  const scopeKey = [singaporeScope.location?.name, singaporeScope.unitNumber].join("|");
  const requestParsedKey = relaxed ? `${parsedKey}!` : parsedKey;
  const parsedFilters = useMemo(
    () =>
      relaxed
        ? { dietary: parsed.dietary.filter((flag) => flag === "halal"), maxPrice: undefined }
        : { dietary: parsed.dietary, maxPrice: parsed.maxPrice },
    // The key stands for the parts: a new array with the same parts must not reload the grid.
    [requestParsedKey],
  );
  // Plain-language searches ("something soupy and not too spicy") match no dish name. When a
  // submitted query finds nothing, Claude reads dish words, a price cap and dietary needs out of it
  // and the catalog is searched again with those. It holds only while the same text is typed.
  const [moodRead, setMoodRead] = useState<{
    mode: BrowseMode;
    text: string;
    intent: MoodSearchIntent;
  } | null>(null);
  const mood =
    moodRead && moodRead.mode === mode && moodRead.text === typedQuery
      ? moodRead.intent
      : undefined;
  const moodKey = mood ? typedQuery : "";
  const tooShort = !supplementalSearch && isTooShortQuery(query);
  // One letter: instead of "type at least 2 letters", the grid lists the dishes (or stalls) whose
  // name starts with it, ranked by the diner's taste or by what is popular, meals first
  // (catalog_first_letter_search, the same read Search home showed). It applies no filter, place,
  // area or Open now, so with any of those on (picked, or typed as in "halal l") the hint shows as
  // before. Two letters and more are searched in full, as before.
  const firstLetterGrid = useFirstLetterMatches(
    query,
    tooShort &&
      isAuthenticated &&
      filterCount === 0 &&
      parsed.parts.length === 0 &&
      !place &&
      !singaporeScope.location &&
      !singaporeScope.unitNumber,
  );
  const firstLetterItems = useMemo<BrowseItem[]>(
    () =>
      firstLetterGrid.status === "ready" || firstLetterGrid.status === "refining"
        ? mode === "dishes"
          ? firstLetterGrid.dishes
          : firstLetterGrid.stalls
        : [],
    [firstLetterGrid, mode],
  );
  const showFirstLetter = tooShort && firstLetterItems.length > 0;
  const firstLetterLoading = tooShort && firstLetterGrid.status === "loading";
  const showTooShortHint = tooShort && !showFirstLetter && !firstLetterLoading;
  const widenScope = JSON.stringify([
    mode,
    query,
    scopeKey,
    filters,
    foodTypes,
    place?.id,
    requestParsedKey,
  ]);
  const widenRadius = countrywide || widenedScope === widenScope;

  // A link or a new navigation with other params replaces what the grid shows.
  useEffect(() => {
    setMode(initialMode);
    setReviewSegment(false);
  }, [initialMode]);
  useEffect(() => {
    setSearchText(initialSearchQuery);
    setReviewSegment(false);
  }, [initialSearchQuery]);
  useEffect(() => {
    setPlace(initialPlaceId ? { id: initialPlaceId, name: initialPlaceName ?? "" } : undefined);
  }, [initialPlaceId, initialPlaceName]);
  useEffect(() => {
    setFilters(parseFilterIds(initialFilter));
  }, [initialFilter]);
  useEffect(() => {
    setSort(initialSort ?? "relevance");
  }, [initialSort]);
  useEffect(() => {
    setOpenNowOnly(initialOpenNow ?? true);
  }, [initialOpenNow]);

  // A picked area wins over GPS; without either the default point is used and disclosed below.
  const { coordinate: effectiveCoordinate, isApproximate: isUsingDefaultLocation } =
    getEffectiveLocation({ permission, currentLocation, manualCoordinate });
  // With location off the catalog measures from central Singapore: never shown as the diner's own
  // distance. A place named in the search ("laksa near Tampines") is a real starting point.
  const distanceIsReal = !isUsingDefaultLocation || Boolean(singaporeScope.location);
  const liveLatitude = roundCoordinate(effectiveCoordinate.latitude);
  const liveLongitude = roundCoordinate(effectiveCoordinate.longitude);
  // The point the list was searched from. A GPS refresh while the diner scrolls does not reload
  // the list; a new search does, and the first real fix replaces the built-in default point.
  // Otherwise the diner is offered "Update for new location" (SR4-26).
  const locationScope = JSON.stringify([
    segment,
    query,
    scopeKey,
    filters,
    foodTypes,
    place?.id,
    requestParsedKey,
    sort,
    widenRadius,
    moodKey,
  ]);
  const [snapshot, setSnapshot] = useState({
    scope: locationScope,
    latitude: liveLatitude,
    longitude: liveLongitude,
    approximate: isUsingDefaultLocation,
  });
  useEffect(() => {
    if (snapshot.scope !== locationScope || (snapshot.approximate && !isUsingDefaultLocation)) {
      setSnapshot({
        scope: locationScope,
        latitude: liveLatitude,
        longitude: liveLongitude,
        approximate: isUsingDefaultLocation,
      });
    }
  }, [
    isUsingDefaultLocation,
    liveLatitude,
    liveLongitude,
    locationScope,
    snapshot.approximate,
    snapshot.scope,
  ]);
  const latitude = snapshot.latitude;
  const longitude = snapshot.longitude;
  const locationMoved =
    !snapshot.approximate &&
    (snapshot.latitude !== liveLatitude || snapshot.longitude !== liveLongitude);
  const coordinate = useMemo(() => ({ latitude, longitude }), [latitude, longitude]);

  const requestKey = useMemo(
    () =>
      JSON.stringify([
        segment,
        query,
        scopeKey,
        filters,
        foodTypes,
        sort,
        latitude,
        longitude,
        widenRadius,
        place?.id,
        requestParsedKey,
        moodKey,
      ]),
    [
      filters,
      foodTypes,
      latitude,
      longitude,
      segment,
      scopeKey,
      moodKey,
      requestParsedKey,
      place?.id,
      query,
      sort,
      widenRadius,
    ],
  );

  const openNowOnlyRef = useRef(openNowOnly);
  openNowOnlyRef.current = openNowOnly;
  const loadedKeyRef = useRef(loadedKey);
  loadedKeyRef.current = loadedKey;
  const hasPalateRef = useRef(false);
  hasPalateRef.current = Boolean(searchTrustedPalate);
  // Taste vectors that land after their dishes are on screen. Only a tap reads them (what the
  // diner opened teaches their taste profile), so they never reorder or redraw the list.
  const lateTasteRef = useRef(new Map<string, CatalogRawDishCard>());
  const loadPage = useCallback(
    async (cursor?: string, append = false) => {
      if (!isAuthenticated || supplementalSearch) return;
      // While a new search waits out the typing pause the old list is still on screen: its cursor
      // must not be sent with the new words.
      if (append && loadedKeyRef.current !== requestKey) return;
      const startedAt = Date.now();
      const version = requestVersion.current;
      if (append) setIsLoadingMore(true);
      else setIsLoading(true);
      setError(null);
      setRetryAvailableAt(null);
      setLoadMoreFailed(false);
      try {
        const request = applySingaporeSearchScope(
          buildBrowseRequest({
            query,
            filters,
            sort,
            coordinate,
            cursor,
            releaseId: releaseIdRef.current,
            buildingId: place?.id,
            parsed: parsedFilters,
            foodTypes,
            mood,
          }),
          singaporeScope,
          widenRadius,
        );
        if (widenRadius && !request.query && !place) request.radiusMeters = WIDE_RADIUS_METERS;
        // Best match for a diner with a palate is ordered by taste, so it waits for the vectors:
        // the order must not change once shown. Any other list shows without them.
        const ranksByTaste = sort === "relevance" && hasPalateRef.current;
        const page =
          mode === "dishes"
            ? await service.listDishes(request, ranksByTaste ? {} : { tasteVectors: "later" })
            : await service.listVenues(request);
        if (requestVersion.current !== version) return;
        if (!append) lateTasteRef.current.clear();
        if (mode === "dishes" && !ranksByTaste) {
          void withDishTasteVectors(page as CatalogPage<CatalogRawDishCard>).then(({ items }) => {
            for (const card of items) {
              if (card.tasteVector) lateTasteRef.current.set(card.id, card);
            }
          });
        }
        // Defensive dedupe: FlashList keys must stay unique even if a source
        // repeats a row across pages.
        setItems((current) => (append ? appendUniqueById(current, page.items) : page.items));
        setNextCursor(page.nextCursor);
        releaseIdRef.current = page.releaseId || undefined;
        setIsOfflineCopy(page.releaseId === CATALOG_OFFLINE_RELEASE_ID);
        recordCatalogDiagnostic({
          operation:
            mode === "dishes"
              ? query.trim()
                ? "search-dishes"
                : "browse-dishes"
              : query.trim()
                ? "search-stalls"
                : "browse-stalls",
          durationMs: Date.now() - startedAt,
          releaseId: page.releaseId,
          request: summarizeCatalogRequest(request),
          resultCount: page.items.length,
          succeeded: true,
        });
        if (append) {
          trackAnalyticsEvent("search_load_more", { mode, count: page.items.length });
        } else {
          const count = page.matchCount ?? page.items.length;
          setMatchCount(count);
          setHalalUnconfirmedCount(page.halalUnconfirmedCount);
          setLoadedKey(requestKey);
          // New results start at the top, not wherever the old list was scrolled to.
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
          // Screen readers hear the result count when a new set lands. Under Open now that count
          // still holds closed stalls, so the open ones are announced once their hours are read.
          if (!openNowOnlyRef.current) {
            AccessibilityInfo.announceForAccessibility(describeMatchCount(count, mode));
          }
        }
      } catch (loadError) {
        if (
          requestVersion.current === version &&
          append &&
          loadError instanceof CatalogReleaseExpiredError
        ) {
          // The pinned release expired mid-scroll: start again on the active release.
          releaseIdRef.current = undefined;
          setIsLoadingMore(false);
          void loadPageRef.current?.();
          return;
        }
        if (requestVersion.current === version) {
          reportError(loadError, { surface: "catalog_browse", mode });
          if (append) {
            setLoadMoreFailed(true);
          } else {
            setError(
              loadError instanceof Error ? loadError.message : "Could not load the catalog.",
            );
            if (loadError instanceof CatalogRateLimitedError) {
              const retryAt = Date.now() + RATE_LIMIT_RETRY_MS;
              setNow(Date.now());
              setRetryAvailableAt(retryAt);
            }
            setItems([]);
          }
          const request = buildBrowseRequest({
            query,
            filters,
            sort,
            coordinate,
            cursor,
            releaseId: releaseIdRef.current,
            buildingId: place?.id,
            parsed: parsedFilters,
            foodTypes,
            mood,
          });
          recordCatalogDiagnostic({
            operation:
              mode === "dishes"
                ? query.trim()
                  ? "search-dishes"
                  : "browse-dishes"
                : query.trim()
                  ? "search-stalls"
                  : "browse-stalls",
            durationMs: Date.now() - startedAt,
            errorKind:
              loadError instanceof CatalogAccessError
                ? loadError.kind
                : loadError instanceof Error
                  ? loadError.name
                  : "unknown",
            request: summarizeCatalogRequest(request),
            resultCount: 0,
            succeeded: false,
          });
        }
      } finally {
        if (requestVersion.current === version) {
          setIsLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    [
      coordinate,
      filters,
      isAuthenticated,
      mode,
      mood,
      parsedFilters,
      foodTypes,
      place,
      query,
      requestKey,
      service,
      singaporeScope,
      sort,
      supplementalSearch,
      widenRadius,
    ],
  );

  // Ticks once a second while Retry is waiting out the limiter.
  useEffect(() => {
    if (retryAvailableAt === null || Date.now() >= retryAvailableAt) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= retryAvailableAt) clearInterval(timer);
    }, 1_000);
    return () => clearInterval(timer);
  }, [retryAvailableAt]);

  const loadPageRef = useRef<typeof loadPage | undefined>(undefined);
  loadPageRef.current = loadPage;
  // Read when a search is committed, so the parse of the text on screen is logged with it.
  const parsedPartsRef = useRef<readonly ParsedQueryPart[]>(parsed.parts);
  useEffect(() => {
    parsedPartsRef.current = parsed.parts;
  }, [parsed.parts]);

  // A search is committed by Enter, a suggestion or a link, not by typing pauses: one search
  // event, one taste signal and one recent-search entry each, the same for guests and members.
  const recordCommittedQuery = useCallback(
    (
      text: string,
      options: {
        recordTaste: boolean;
        remember: boolean;
        source: SearchSource | "results" | "results_typed";
        fromSearchHome?: boolean;
      },
    ) => {
      const committed = normalizeQuery(text);
      const key = committed.toLowerCase();
      if (key.length < CATALOG_QUERY_MIN_CHARS) return;
      setCommittedQuery(committed);
      if (options.remember) setRecentSubmission(committed);
      if (lastRecordedQueryRef.current === key) return;
      lastRecordedQueryRef.current = key;
      searchIdRef.current = newSearchId();
      trackAnalyticsEvent("search_query", {
        mode,
        filter: filters.map(analyticsFilterName).join(",") || BROWSE_ALL_FILTER,
        query_length: committed.length,
        search_id: searchIdRef.current,
        source: options.source,
      });
      const parts = parsedPartsRef.current;
      if (parts.length > 0) {
        trackAnalyticsEvent("search_parse_applied", {
          mode,
          part_count: parts.length,
          // Kinds only: a religious dietary choice is never reported by name.
          part_kinds: [...new Set(parts.map((part) => part.kind))].join(","),
          search_id: searchIdRef.current,
        });
      }
      if (options.recordTaste) {
        // Search home adds the session signal itself, with its own weight and chip.
        if (!options.fromSearchHome) {
          const resolved = resolveSearchQueryToIntent(key);
          useFeedFeedbackStore.getState().recordSearchIntent({
            query: key,
            foodFamily: resolved?.foodFamily,
            cuisineTag: resolved?.cuisineTag,
            tasteVector: resolved?.tasteVector,
            weight: 0.75,
            source: "search_query",
          });
        }
        recordTasteInteraction({
          type: "search_query",
          surface: "search",
          query: key,
          chipId: filters.length ? filters.join(",") : undefined,
        });
      }
    },
    [filters, mode, recordTasteInteraction],
  );

  // A query that arrives with the screen (Search home, a link, a Discover chip) is a submitted one.
  // Discover chips already logged their taste signal and are not saved as recent searches.
  // Kept per query text: a new search arriving on a screen that is already open (the Map bar, a
  // link) is recorded too, not only the first one of the mount (SR4-30).
  const initialQueryRecordedRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (initialQueryRecordedRef.current === initialSearchQuery) return;
    initialQueryRecordedRef.current = initialSearchQuery;
    const fromDiscoverChip = initialSource === "discover_chip";
    recordCommittedQuery(initialSearchQuery, {
      recordTaste: isAuthenticated && !fromDiscoverChip,
      remember: !fromDiscoverChip,
      source: initialSource ?? "search_typed",
      // Only Search home names a source other than a Discover chip.
      fromSearchHome: Boolean(initialSource) && !fromDiscoverChip,
    });
  }, [initialSearchQuery, initialSource, isAuthenticated, recordCommittedQuery]);

  // The query the screen opened with (a chip tap or recent search) loads at once; only keystrokes wait.
  const openingQueryRef = useRef(query);
  useEffect(() => {
    requestVersion.current += 1;
    releaseIdRef.current = undefined;
    // One typed character matches most of the catalog and is not sent; the hint says why.
    if (tooShort) {
      // Old results must not stay on screen (and tappable) under a query they do not answer.
      setIsLoading(false);
      setItems([]);
      setMatchCount(undefined);
      setNextCursor(undefined);
      // Nothing is loaded for any search now, and an earlier failure is not about this text.
      setLoadedKey(null);
      setError(null);
      setRetryAvailableAt(null);
      return;
    }
    const timer = setTimeout(
      () => {
        void loadPage();
      },
      query && query !== openingQueryRef.current ? SEARCH_TYPING_DEBOUNCE_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [loadPage, query, tooShort]);

  // Typing a mall or hawker centre name offers the place itself, so its stalls can be listed
  // without the fuzzy name matches from other buildings.
  useEffect(() => {
    // Not while the results are still loading: the place lookup is a second heavy read and
    // would slow the one the diner is waiting for.
    if (
      supplementalSearch ||
      place ||
      tooShort ||
      isLoading ||
      query.length < CATALOG_SUGGEST_MIN_CHARS
    )
      return;
    let active = true;
    const timer = setTimeout(() => {
      service
        .listPlaces({ query, coordinate, limit: 3 })
        .then((matches) => {
          if (active) setPlaceMatches({ query, items: matches });
        })
        .catch(() => undefined);
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [coordinate, isLoading, place, query, service, supplementalSearch, tooShort]);
  const offeredPlaces =
    !place && placeMatches.query === query && query.length >= CATALOG_SUGGEST_MIN_CHARS
      ? placeMatches.items
      : [];

  const selectPlace = useCallback(
    (next: BrowsePlace) => {
      Keyboard.dismiss();
      trackAnalyticsEvent("search_place_selected", { mode });
      setItems([]);
      updateSearchText("");
      setPlace(next);
    },
    [mode, updateSearchText],
  );
  const clearPlace = useCallback(() => {
    setItems([]);
    setPlace(undefined);
  }, []);

  // Zero results are logged only for a submitted query, once, with the (capped) text so
  // "what did people fail to find" can be answered. Partial typing is never logged.
  const hasNoResults =
    !supplementalSearch && loadedKey === requestKey && !isLoading && !error && items.length === 0;
  // Switching tab or filter clears the grid a moment before the new request starts: until the
  // results for this request land, show the loading grid, never "no matches".
  const showLoadingGrid =
    isLoading || (!error && !tooShort && loadedKey !== requestKey) || firstLetterLoading;
  // The parsed filters found nothing: search the whole typed text instead (see `relaxed` above).
  // With no dish words left ("halal" alone) there is nothing to relax to: the empty state shows.
  const willRelax =
    hasNoResults &&
    !relaxed &&
    parsed.parts.some((part) => part.label.toLowerCase() !== "halal") &&
    query.length >= CATALOG_QUERY_MIN_CHARS;
  useEffect(() => {
    if (!willRelax) return;
    setRelaxedScope(relaxScope);
    trackAnalyticsEvent("search_parse_relaxed", {
      mode,
      part_count: parsed.parts.length,
      search_id: searchIdRef.current,
    });
  }, [mode, parsed.parts.length, relaxScope, willRelax]);

  // A submitted plain-language query with no results: ask Claude what it means, once per text.
  // Typing pauses never ask (the daily allowance is small); Enter or a suggestion does.
  const moodAskedRef = useRef("");
  const moodAskable =
    hasNoResults &&
    !willRelax &&
    !mood &&
    !singaporeScope.location &&
    !singaporeScope.unitNumber &&
    isAuthenticated &&
    filterCount === 0 &&
    looksLikeMoodQuery(typedQuery) &&
    committedQuery.toLowerCase() === typedQuery.toLowerCase();
  useEffect(() => {
    if (!moodAskable) return;
    const askedKey = `${mode}|${typedQuery.toLowerCase()}`;
    if (moodAskedRef.current === askedKey) return;
    moodAskedRef.current = askedKey;
    getHungryService()
      .ai.parseMoodQuery(typedQuery)
      .then((intent) => {
        // A different text or tab by now makes `mood` ignore the answer, so no cancel is needed.
        if (!moodIntentIsUseful(intent)) return;
        setMoodRead({ mode, text: typedQuery, intent });
        trackAnalyticsEvent("search_mood_applied", {
          mode,
          dish_word_count: intent.keywords.length,
          has_price: Boolean(intent.maxPrice),
          has_dietary: intent.dietaryFlags.length > 0,
          search_id: searchIdRef.current,
        });
      })
      .catch((moodError) => reportError(moodError, { surface: "mood_search", mode }));
  }, [mode, moodAskable, typedQuery]);

  // Results load while the user types, so a typed query that stays on screen is a search too,
  // not only one submitted with Enter. Not saved as a recent and not a taste signal.
  const resultsSettled = !supplementalSearch && loadedKey === requestKey && !isLoading && !error;
  useEffect(() => {
    if (!resultsSettled || query.length < CATALOG_QUERY_MIN_CHARS) return;
    const timer = setTimeout(
      () =>
        recordCommittedQuery(query, {
          recordTaste: false,
          remember: false,
          source: "results_typed",
        }),
      SEARCH_SETTLE_MS,
    );
    return () => clearTimeout(timer);
  }, [query, recordCommittedQuery, resultsSettled]);
  useEffect(() => {
    if (resultsSettled && items.length > 0 && !isOfflineCopy) rememberSuccessfulQuery(typedQuery);
  }, [
    committedQuery,
    isOfflineCopy,
    items.length,
    rememberSuccessfulQuery,
    resultsSettled,
    typedQuery,
  ]);
  useEffect(() => {
    if (!hasNoResults || willRelax || !committedQuery) return;
    if (committedQuery.toLowerCase() !== typedQuery.toLowerCase()) return;
    if (loggedZeroKeyRef.current === requestKey) return;
    loggedZeroKeyRef.current = requestKey;
    trackAnalyticsEvent("search_zero_results", {
      mode,
      filter: filters.map(analyticsFilterName).join(",") || BROWSE_ALL_FILTER,
      // The text itself only when the user allows search history (Settings).
      ...(allowSearchHistory ? { query: committedQuery.slice(0, CATALOG_QUERY_MAX_CHARS) } : {}),
      query_length: committedQuery.length,
      search_id: searchIdRef.current,
    });
  }, [
    allowSearchHistory,
    committedQuery,
    filters,
    hasNoResults,
    mode,
    requestKey,
    typedQuery,
    willRelax,
  ]);

  // "Did you mean": the closest food type for a typed query with no results. With filters on,
  // the filters are the likelier cause, so "Clear filters" is offered instead.
  useEffect(() => {
    if (
      !hasNoResults ||
      filterCount > 0 ||
      parsed.parts.length > 0 ||
      query.length < CATALOG_QUERY_MIN_CHARS
    ) {
      return;
    }
    let active = true;
    service
      .suggest(query)
      .then((suggestions) => {
        const match = suggestions.find(
          (suggestion) =>
            suggestion.kind === "food_type" &&
            suggestion.label.toLowerCase() !== query.toLowerCase(),
        );
        if (active && match) setDidYouMean({ query, label: match.label });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [filterCount, hasNoResults, parsed.parts.length, query, service]);

  // An empty Dishes tab can still have stalls with that name (and the other way round): one
  // single-row count request tells the empty state to offer the other tab. It asks for what that
  // tab will show, with the same filters, typed words and area: a count without them would send
  // the diner to a tab that is empty too, and back again.
  const otherMode: BrowseMode = mode === "dishes" ? "stalls" : "dishes";
  const [otherModeCount, setOtherModeCount] = useState<{
    count: number;
    mode: BrowseMode;
    /** The search that came up empty here; a count for another one is never shown. */
    key: string;
  } | null>(null);
  useEffect(() => {
    if (!hasNoResults || willRelax || !allowModeSwitch || query.length < CATALOG_QUERY_MIN_CHARS) {
      return;
    }
    let active = true;
    const request = {
      ...applySingaporeSearchScope(
        buildBrowseRequest({
          query,
          filters,
          foodTypes,
          parsed: parsedFilters,
          sort: "relevance",
          coordinate,
          buildingId: place?.id,
        }),
        singaporeScope,
        countrywide,
      ),
      limit: 1,
    };
    (otherMode === "dishes"
      ? service.listDishes(request, { tasteVectors: "later" })
      : service.listVenues(request)
    )
      .then((page) => {
        if (active) {
          setOtherModeCount({
            count: page.matchCount ?? page.items.length,
            mode: otherMode,
            key: requestKey,
          });
        }
      })
      .catch((countError) =>
        reportError(countError, { surface: "catalog_browse", load: "other_mode_count" }),
      );
    return () => {
      active = false;
    };
  }, [
    allowModeSwitch,
    coordinate,
    countrywide,
    filters,
    foodTypes,
    hasNoResults,
    otherMode,
    parsedFilters,
    place?.id,
    query,
    requestKey,
    service,
    singaporeScope,
    willRelax,
  ]);

  // Android reads the hint's live region; iOS needs it announced.
  useEffect(() => {
    if (showTooShortHint) {
      AccessibilityInfo.announceForAccessibility(
        `Type at least ${CATALOG_QUERY_MIN_CHARS} letters to search.`,
      );
    }
  }, [showTooShortHint]);

  // The most common food types in the release become chips in the Filters sheet.
  useEffect(() => {
    let active = true;
    service
      .suggest("")
      .then((suggestions) => {
        if (!active) return;
        setFoodTypeOptions(
          suggestions
            .filter((suggestion) => suggestion.kind === "food_type")
            .slice(0, FOOD_TYPE_CHIP_COUNT)
            .map((suggestion) => suggestion.label),
        );
      })
      .catch((loadError) =>
        reportError(loadError, { surface: "catalog_browse", load: "food_types" }),
      );
    return () => {
      active = false;
    };
  }, [service]);

  const switchMode = useCallback(
    (option: SearchSegment) => {
      if (option === segment || option === "people") return;
      if (hideReviewsTab && option === "reviews") return;
      if (segment === "people") updateSearchText("");
      setItems([]);
      // The emptied list is not an answer: coming back to a tab reads it again before it can say
      // "no matches" or drop the typed filters.
      setLoadedKey(null);
      setMatchCount(undefined);
      setHalalUnconfirmedCount(undefined);
      setReviewSegment(option === "reviews");
      if (option !== "reviews") setMode(option);
      trackAnalyticsEvent("search_mode_changed", { mode: option });
    },
    [hideReviewsTab, segment, updateSearchText],
  );

  const clearFilters = useCallback(() => {
    setFilters([]);
    setFoodTypes([]);
    setOpenNowOnly(false);
    setOpenNowFailed(false);
  }, []);

  const handleToggleOpenNow = useCallback(() => {
    trackAnalyticsEvent("search_filter_changed", {
      mode,
      filter: "open_now",
      selected: !openNowOnly,
    });
    setOpenNowOnly(!openNowOnly);
    setOpenNowFailed(false);
    setOpenNowLookahead({ key: "", pages: 0 });
  }, [mode, openNowOnly]);

  const handleSelectFoodType = useCallback(
    (label: string) => {
      const selected = !foodTypes.includes(label);
      // Picking a type inside a group narrows to that type, so the group itself comes off;
      // picking a group widens again, so its types come off.
      const group = isFoodGroup(label) ? null : foodGroupOf(label);
      setFoodTypes((current) => {
        if (current.includes(label)) return current.filter((value) => value !== label);
        const kept = current.filter((value) =>
          group ? value.toLowerCase() !== group.toLowerCase() : foodGroupOf(value) !== label,
        );
        return [...kept, label];
      });
      if (selected && group && filters.some((filter) => filter === group)) {
        setFilters(toggleFilterId(filters, group));
      }
      trackAnalyticsEvent("search_filter_changed", { mode, filter: label, selected });
    },
    [filters, foodTypes, mode],
  );

  const handleSelectFilter = useCallback(
    (filter: string) => {
      if (filter === BROWSE_ALL_FILTER) setFoodTypes([]);
      const isBudgetFilter = /^Under S\$\d+$/i.test(filter);
      const baseFilters = isBudgetFilter
        ? filters.filter((id) => !/^Under S\$\d+$/i.test(id) || id === filter)
        : filters;
      const next = toggleFilterId(baseFilters, filter);
      setFilters(next);
      trackAnalyticsEvent("search_filter_changed", {
        mode,
        filter: analyticsFilterName(filter),
        selected: filter !== BROWSE_ALL_FILTER && next.some((id) => id === filter),
      });
    },
    [filters, mode],
  );

  const handleSelectSort = useCallback(
    (next: BrowseSortId) => {
      setSort(next);
      filterSheetRef.current?.dismiss();
      trackAnalyticsEvent("search_sort_changed", { mode, sort: next });
    },
    [mode],
  );

  const handleRemoveParsedPart = useCallback(
    (part: ParsedQueryPart) => {
      setDismissedParts((current) =>
        current.includes(part.key) ? current : [...current, part.key],
      );
      trackAnalyticsEvent("search_parse_removed", {
        mode,
        part_kind: part.kind,
        search_id: searchIdRef.current,
      });
    },
    [mode],
  );

  const handleBack = useCallback(() => {
    // Cold starts and links have nothing to go back to.
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate("MainTabs", { screen: "Discover" });
  }, [navigation]);

  const handleShare = useCallback(() => {
    const url = buildSearchShareUrl({ query: typedQuery, filters, mode, place, sort });
    trackAnalyticsEvent("search_shared", { mode, filter_count: filters.length });
    // iOS sends both message and url, so the link goes only in `url` there.
    const content =
      Platform.OS === "ios"
        ? { message: "Search Hungry", url }
        : { message: `Search Hungry: ${url}` };
    void Share.share(content).catch(() => undefined);
  }, [filters, mode, place, sort, typedQuery]);

  // Cards get one stable press handler; the live query and release are read when a card is tapped.
  const queryRef = useRef(query);
  const modeRef = useRef(mode);
  useEffect(() => {
    queryRef.current = query;
    modeRef.current = mode;
  }, [mode, query]);
  const handleOpen = useCallback(
    (item: BrowseItem, index: number) => {
      const openedMode = modeRef.current;
      // Catalog ids are dish and venue ids: open the dish or stall page.
      if (openedMode === "dishes") {
        navigation.navigate("DishDetail", {
          dishId: item.id,
          source: "search",
          prefill: dishPrefillFrom(item),
        });
      } else {
        navigation.navigate("StallDetail", {
          venueId: item.id,
          prefill: stallPrefillFrom(item as CatalogRawVenueCard),
        });
      }
      trackAnalyticsEvent("search_result_opened", {
        mode: openedMode,
        position: index,
        query_length: queryRef.current.length,
        search_id: searchIdRef.current,
      });
      if (openedMode === "dishes") {
        const dishCard = lateTasteRef.current.get(item.id) ?? (item as CatalogRawDishCard);
        setLastOpenedSlateContext({
          slateId: searchIdRef.current ?? "search-results",
          surface: "search",
          dishId: item.id,
          position: index,
          tasteConfidenceTier: resolveConfidenceTier(dishCard.tasteConfidence),
          rankingVersion: RANKING_VERSION,
        });
        useFeedFeedbackStore.getState().recordSearchIntent({
          query: queryRef.current || undefined,
          foodFamily: dishCard.foodType,
          cuisineTag: dishCard.cuisineTags[0],
          tasteVector: dishCard.tasteVector,
          weight: 1.0,
          source: "search_click",
        });
        const syntheticDish = dishCard.tasteVector
          ? ({
              id: dishCard.id,
              name: dishCard.name,
              venueId: dishCard.venueId,
              venueName: dishCard.venueName,
              buildingId: dishCard.buildingId,
              description: dishCard.description ?? dishCard.name,
              price: dishCard.price ?? 0,
              priceRange: dishCard.priceRange ?? "$",
              distanceMeters: dishCard.distanceMeters ?? 0,
              rating: dishCard.rating ?? 0,
              reviewCount: dishCard.reviewCount ?? 0,
              tasteTags: dishCard.sectionTags ?? [],
              cuisineTags: dishCard.cuisineTags ?? [],
              foodTypeTag: dishCard.foodType,
              dietaryFlags: [],
              tasteVector: dishCard.tasteVector,
              tasteConfidence: dishCard.tasteConfidence,
              imageUrl: dishCard.imageUrl ?? "",
              imageSourceType: dishCard.imageUrl ? "dish" : "local_fallback",
              mustOrder: false,
              gallery: [],
              availabilityFlags: [],
              reviews: [],
            } as unknown as import("@/types/domain").DishDetail)
          : undefined;
        recordTasteInteraction({
          type: "dish_result_click",
          surface: "search",
          dishId: item.id,
          dish: syntheticDish,
          query: queryRef.current || undefined,
          buttonId: "search_result",
        });
      }
    },
    [navigation, recordTasteInteraction],
  );

  // Press-in on a card reads its page ahead (live catalogue only, not the offline copy).
  const handlePressCard = useCallback((item: BrowseItem) => {
    if (releaseIdRef.current?.startsWith("excel-fallback")) return;
    if (modeRef.current === "dishes") {
      prefetchDishPage(item.id, (item as CatalogRawDishCard).venueId);
    } else {
      prefetchStallPage(item.id);
    }
  }, []);

  // The heart on a dish card: one optimistic toggle in the profile store (a single upsert on the
  // server, which ignores a second tap while the first is pending).
  const savedDishIds = useMemo(() => new Set(favouriteDishIds), [favouriteDishIds]);
  // Batched stall rating fallback for dishes that have no dish-level rating yet.
  const venueRatingsRef = useRef(new Map<string, string | undefined>());
  const venueRatingNumbersRef = useRef(new Map<string, number>());
  const [venueRatingsVersion, setVenueRatingsVersion] = useState(0);
  useEffect(() => {
    if (mode !== "dishes" || items.length === 0) return;
    const discovery = getHungryService().discovery;
    if (typeof discovery?.getVenuesByIds !== "function") return;
    const unreadIds = Array.from(
      new Set(
        (items as CatalogRawDishCard[])
          .filter(
            (dish) =>
              Boolean(dish.venueId) &&
              !ratingPillText(dish.rating, dish.reviewCount) &&
              !venueRatingsRef.current.has(dish.venueId),
          )
          .map((dish) => dish.venueId),
      ),
    );
    if (unreadIds.length === 0) return;
    let active = true;
    void discovery
      .getVenuesByIds(unreadIds)
      .then((venues) => {
        if (!active) return;
        let changed = false;
        const foundIds = new Set<string>();
        for (const venue of venues) {
          foundIds.add(venue.id);
          const google =
            venue.googleRating !== undefined && venue.googleRating > 0
              ? venue.googleRating
              : undefined;
          const googlePill = ratingPillText(google, venue.googleReviewCount);
          const label = googlePill ?? (google !== undefined ? google.toFixed(1) : undefined);
          const numeric = google;
          venueRatingsRef.current.set(venue.id, label);
          if (numeric !== undefined) venueRatingNumbersRef.current.set(venue.id, numeric);
          if (label !== undefined) changed = true;
        }
        for (const id of unreadIds) {
          if (!foundIds.has(id)) venueRatingsRef.current.set(id, undefined);
        }
        if (changed) setVenueRatingsVersion((v) => v + 1);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [items, mode]);

  const handleToggleSave = useCallback(
    async (dish: CatalogRawDishCard) => {
      const result = await toggleFavourite(dish, { surface: "search" });
      if (result.status === "failed") {
        // A tap while a toggle is pending changes nothing: no toast for it.
        if (result.reason !== "pending") showToast({ message: result.message, tone: "error" });
        return;
      }
      if (result.status === "saved") {
        void getHungryService().discovery.recordMerchantActionEvent({
          eventType: "save",
          venueId: dish.venueId,
          dishId: dish.id,
          userId: profileId,
        });
      }
      // Removing it needs no toast: the button already changed.
      if (result.status === "saved")
        showToast({ message: "Saved to Want to try.", tone: "success" });
    },
    [profileId, showToast, toggleFavourite],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: BrowseItem; index: number }) => {
      const dish = mode === "dishes" ? (item as CatalogRawDishCard) : undefined;
      return (
        <View style={{ paddingHorizontal: spacing[4] }}>
          <RawCatalogCard
            fallbackRating={dish ? venueRatingsRef.current.get(dish.venueId) : undefined}
            index={index}
            item={item}
            mode={mode}
            onOpen={handleOpen}
            onPressCard={handlePressCard}
            onToggleSave={FEATURE_FLAGS.favouritesEnabled ? handleToggleSave : undefined}
            saved={savedDishIds.has(item.id)}
            showDistance={distanceIsReal}
          />
        </View>
      );
    },
    [
      distanceIsReal,
      handleOpen,
      handlePressCard,
      handleToggleSave,
      mode,
      savedDishIds,
      spacing,
      venueRatingsVersion,
    ],
  );

  const handoffSeedDishes = useMemo<CatalogRawDishCard[]>(() => {
    if (!initialHandoffKey) return [];
    const handoff = getRailHandoff(initialHandoffKey);
    if (!handoff?.seedBites?.length) return [];
    const seen = new Set<string>();
    const out: CatalogRawDishCard[] = [];
    for (const bite of handoff.seedBites) {
      if (!bite.dishId || seen.has(bite.dishId)) continue;
      seen.add(bite.dishId);
      out.push({
        id: bite.dishId,
        venueId: bite.venueId ?? "",
        buildingId: bite.buildingId ?? "",
        name: bite.dishName,
        venueName: bite.venueName,
        buildingName: bite.buildingName,
        price: bite.price > 0 ? bite.price : undefined,
        imageUrl: bite.photoUrl || undefined,
        distanceMeters: bite.distanceMeters,
        rating: bite.rating > 0 ? bite.rating : undefined,
        reviewCount: bite.cravingCount > 0 ? bite.cravingCount : undefined,
        cuisineTags: bite.cuisineTags ?? [],
        dietaryFlags: bite.dietaryFlags ?? [],
        sectionTags: bite.sectionTags ?? [],
        foodType: bite.foodTypeTag,
        foodCategory: bite.foodCategory,
        verificationStatus: "raw",
        menuRightsStatus: "merchant_owned",
        mediaRightsStatus: "merchant_owned",
      });
    }
    return out;
  }, [initialHandoffKey]);

  const userRankingSignals = useMemo(() => {
    const history = buildFoodHistory(foodHistoryRows);
    const likedDishIds = new Set<string>([
      ...history.likedDishIds,
      ...favouriteDishIds,
      ...reviewedDishIds,
    ]);
    const likedFoodTypes = new Set<string>();
    const likedCuisines = new Set<string>();
    for (const summary of Object.values(likedDishSummaries)) {
      const ft = normalizeFoodType(summary.foodTypeTag);
      if (ft) likedFoodTypes.add(ft);
      for (const cuisine of summary.cuisineTags ?? []) {
        const key = cuisine.trim().toLowerCase();
        if (key) likedCuisines.add(key);
      }
    }
    const activeMuted = new Set(
      activeMutedFoodTypes(mutedFoodTypes).map((entry) => entry.foodType),
    );
    const hasPersonalization = Boolean(
      searchTrustedPalate ||
      hasActivePreferenceSignals(preferenceStateV3) ||
      favouriteDishIds.length > 0 ||
      Object.keys(likedDishSummaries).length > 0 ||
      maxDishBudget !== undefined,
    );
    return {
      dismissedDishIds: history.dismissedDishIds,
      likedDishIds,
      likedFoodTypes,
      likedCuisines,
      mutedFoodTypes: activeMuted,
      hasPersonalization,
    };
  }, [
    favouriteDishIds,
    foodHistoryRows,
    likedDishSummaries,
    maxDishBudget,
    mutedFoodTypes,
    preferenceStateV3,
    reviewedDishIds,
    searchTrustedPalate,
  ]);

  const mealSlot = useMemo(() => getCurrentMealSlot({ usualMealTimes }), [usualMealTimes]);

  const useHandoffFirstPaint =
    mode === "dishes" &&
    !query &&
    sort === (initialSort ?? "relevance") &&
    items.length === 0 &&
    isLoading &&
    !error &&
    handoffSeedDishes.length > 0;

  const openNowActive = openNowOnly;
  // Hours go stale: re-check every minute while Open now is on.
  const [clockTick, setClockTick] = useState(0);
  useEffect(() => {
    if (!openNowActive) return;
    const timer = setInterval(() => setClockTick((tick) => tick + 1), 60_000);
    return () => {
      clearInterval(timer);
      // Hours and closure notices change: the next time Open now is turned on they are read fresh.
      openNowVenuesRef.current.clear();
    };
  }, [openNowActive]);
  // Open now looks at every outlet first, so a chain with one open outlet is not hidden behind a
  // closed first one. openNowReads changes whenever new hours arrive, so the cache is read again.
  const openItems = useMemo(
    () => (openNowActive ? filterOpenNow(mode, items, openNowVenuesRef.current) : items),
    [mode, openNowActive, openNowReads, clockTick, items],
  );
  // Chain outlets and duplicate records of one stall show as a single card.
  const rows = useMemo<BrowseItem[]>(() => {
    // One letter: the first-letter answer, in its own order (meals first), instead.
    if (showFirstLetter) {
      return mode === "stalls"
        ? mergeStallOutlets(firstLetterItems as CatalogRawVenueCard[])
        : firstLetterItems;
    }
    if (useHandoffFirstPaint) {
      return handoffSeedDishes;
    }
    if (mode === "stalls") {
      return mergeStallOutlets(openItems as CatalogRawVenueCard[]);
    }
    const dishCards = openItems as CatalogRawDishCard[];
    if (
      sort !== "relevance" ||
      !isAuthenticated ||
      dishCards.length <= 1 ||
      (!searchTrustedPalate && !userRankingSignals.hasPersonalization && Boolean(query))
    ) {
      return dishCards;
    }
    return rankTopResultsForUser(dishCards, {
      hasQuery: Boolean(query),
      trustedPalate: searchTrustedPalate,
      tasteClusters,
      preferenceStateV3,
      dismissedDishIds: userRankingSignals.dismissedDishIds,
      mutedFoodTypes: userRankingSignals.mutedFoodTypes,
      likedDishIds: userRankingSignals.likedDishIds,
      likedFoodTypes: userRankingSignals.likedFoodTypes,
      likedCuisines: userRankingSignals.likedCuisines,
      maxDishBudget,
      mealSlot,
      venueRatingsById: venueRatingNumbersRef.current,
    });
  }, [
    firstLetterItems,
    handoffSeedDishes,
    isAuthenticated,
    maxDishBudget,
    mealSlot,
    mode,
    openItems,
    preferenceStateV3,
    query,
    searchTrustedPalate,
    showFirstLetter,
    sort,
    tasteClusters,
    useHandoffFirstPaint,
    userRankingSignals,
    venueRatingsVersion,
  ]);

  // The cards on screen ask for their own photos first; only the next few rows load ahead.
  const prefetchAhead = usePrefetchAhead(
    rows,
    (item) => [mode === "dishes" ? item.imageUrl : (item as StallRow).logoUrl],
    PHOTO_PREFETCH,
  );
  useEffect(() => {
    if (!openNowActive) return;
    const unread = venueIdsToRead(mode, items, openNowVenuesRef.current);
    if (unread.length === 0) return;
    let active = true;
    getHungryService()
      .discovery.getVenuesByIds(unread)
      .then((venues) => {
        if (!active) return;
        for (const venue of venues) openNowVenuesRef.current.set(venue.id, venue);
        // A stall the read could not return would be asked for again forever: count it as read.
        for (const id of unread) {
          if (!openNowVenuesRef.current.has(id)) {
            openNowVenuesRef.current.set(id, {
              id,
              operatingHours: "",
              isOpen: true,
            } as VenueSummary);
          }
        }
        setOpenNowReads((count) => count + 1);
      })
      .catch((hoursError: unknown) => {
        reportError(hoursError, { surface: "catalog_browse", load: "open_now_hours" });
        if (!active) return;
        // Without hours the filter cannot be honest: turn it off and say so.
        setOpenNowOnly(false);
        setOpenNowFailed(true);
      });
    return () => {
      active = false;
    };
  }, [mode, openNowActive, openNowReads, items]);
  // A page whose stalls are all closed leaves no row to scroll to, so no end-reached call would
  // ever fetch the next one: look a few pages ahead for an open stall, then stop and ask.
  const nothingOpenYet = openNowActive && items.length > 0 && rows.length === 0;
  const lookaheadPages = openNowLookahead.key === requestKey ? openNowLookahead.pages : 0;
  const canLookAhead = Boolean(nextCursor) && lookaheadPages < OPEN_NOW_LOOKAHEAD_PAGES;
  const isCheckingOpenNow =
    nothingOpenYet && !loadMoreFailed && (isLoading || isLoadingMore || canLookAhead);
  useEffect(() => {
    if (!openNowActive || rows.length > 0 || items.length === 0) return;
    if (loadedKey !== requestKey) return;
    if (nextCursor && canLookAhead && !isLoading && !isLoadingMore && !loadMoreFailed) {
      setOpenNowLookahead({ key: requestKey, pages: lookaheadPages + 1 });
      void loadPage(nextCursor, true);
    }
  }, [
    openNowActive,
    rows.length,
    items.length,
    nextCursor,
    isLoading,
    isLoadingMore,
    loadMoreFailed,
    loadPage,
    canLookAhead,
    lookaheadPages,
    loadedKey,
    requestKey,
  ]);
  const isRefreshing = isLoading && items.length > 0;
  // The server's count holds closed stalls too, so Open now counts the open results on screen.
  const openCount = openNowActive
    ? rows.filter((item) => openNowVenuesRef.current.has(venueIdOfResult(mode, item))).length
    : 0;
  const openCountSettled = openCount > 0 && loadedKey === requestKey && !isLoading;
  useEffect(() => {
    if (openCountSettled) {
      AccessibilityInfo.announceForAccessibility(`${describeMatchCount(openCount, mode)} open now`);
    }
    // Once per search: more results while scrolling are not announced, as without the filter.
  }, [openCountSettled, requestKey]);
  const summary =
    matchCount !== undefined &&
    (!openNowActive || openCount > 0 || matchCount === 0) &&
    !error &&
    loadedKey === requestKey
      ? describeResultsSummary({
          count: matchCount,
          mode,
          openNow:
            openNowActive && matchCount > 0
              ? { count: openCount, more: Boolean(nextCursor) }
              : undefined,
          hasQuery: Boolean(query || singaporeScope.unitNumber),
          query: [query, singaporeScope.unitNumber].filter(Boolean).join(" "),
          placeName: place?.name ?? singaporeScope.location?.name,
          widened: widenRadius,
          fromCentre: !distanceIsReal,
        })
      : undefined;
  const isPersonalizedTopResults =
    mode === "dishes" &&
    sort === "relevance" &&
    isAuthenticated &&
    (Boolean(query) ||
      distanceIsReal ||
      (userRankingSignals.hasPersonalization && rows.length > 0));
  const orderLabel = effectiveSortLabel(
    sort,
    Boolean(query),
    Boolean(place),
    isPersonalizedTopResults,
  );
  const sortLabel = orderLabel === "Nearest" && !distanceIsReal ? "Nearest to centre" : orderLabel;
  const suggestedQuery =
    didYouMean && didYouMean.query === query && filterCount === 0 && parsed.parts.length === 0
      ? didYouMean.label
      : undefined;
  // A place lists its whole building with no radius, so there is nothing to widen.
  const radiusInPlay =
    !widenRadius &&
    !place &&
    (!query || Boolean(singaporeScope.location || singaporeScope.unitNumber));

  // One note shows at a time, most important first. The location note is a chip in the rail below.
  const notes: ResultsNote[] = [];
  // Claimed only when there are results to claim it for; an empty fallback shows the empty state.
  if (relaxed && loadedKey === requestKey && !isLoading && items.length > 0) {
    notes.push({
      id: "relaxed",
      testID: "search-parsed-relaxed-note",
      text: `Nothing matched with ${parsed.parts.map((part) => part.label).join(", ")}, so these results are for "${query}". Remove a chip to search without it.`,
    });
  }
  if (mood && loadedKey === requestKey && !isLoading && items.length > 0) {
    notes.push({
      id: "mood",
      testID: "search-mood-note",
      text: describeMoodResults(mood),
    });
  }
  if (isOfflineCopy) {
    notes.push({
      id: "offline",
      testID: "search-offline-copy",
      text: "You're seeing a saved copy of the catalog. It may be out of date.",
    });
  }
  if (
    mode === "dishes" &&
    resultsSettled &&
    (filters.includes("Halal") || parsed.dietary.includes("halal"))
  ) {
    const unknown = halalUnconfirmedCount;
    notes.push({
      id: "halal",
      testID: "search-halal-note",
      text:
        unknown === undefined
          ? "Showing confirmed Halal dishes only. Halal tags are not all MUIS-certified."
          : `Showing confirmed Halal dishes only. ${unknown} matching ${unknown === 1 ? "dish has" : "dishes have"} unconfirmed Halal status. Halal tags are not all MUIS-certified.`,
    });
  }
  // The two filters most diners need, one tap away; the sheet holds the rest.
  const quickFilters = [
    resolveUserQuickBudget(maxDishBudget).filterId,
    "Halal",
  ] as BrowseFilterId[];
  const turnOnLocation = () => {
    void grantLocation().then((granted) => {
      if (!granted) {
        showToast({
          message: "Location access is off. Turn it on in Settings to use your location.",
          tone: "info",
        });
      }
    });
  };

  // Everything above the first card scrolls away with the list; only the search row stays put.
  // Search by taste: the typed words ranked by a trusted palate, above the full list. Only for
  // dishes, outside a picked place, and only when three or more fit.
  const trustedPalate = useTrustedPalate();
  const dietaryPreferences = useProfileStore((state) => state.profile.dietaryPreferences);
  const tasteSearchPoint = useMemo(
    () => ({ latitude: liveLatitude, longitude: liveLongitude }),
    [liveLatitude, liveLongitude],
  );
  const hasConfirmedHalalFilter = filters.includes("Halal") || parsed.dietary.includes("halal");
  const effectiveSearchDietary = useMemo(() => {
    const merged = new Set(dietaryPreferences);
    for (const flag of parsed.dietary) merged.add(flag);
    return Array.from(merged);
  }, [dietaryPreferences, parsed.dietary]);
  const tasteSearch = useTasteSearch(
    mode === "dishes" && !place && !hasConfirmedHalalFilter ? trustedPalate : undefined,
    canonicalizeSearchTypo(parsed.text || query) || query,
    tasteSearchPoint,
    effectiveSearchDietary,
  );
  const listHeader = (
    <View style={{ gap: spacing[3], paddingHorizontal: spacing[4], paddingBottom: spacing[2] }}>
      {/* Hidden under Open now: its dishes are not checked against the stalls' hours. */}
      {tasteSearch.length >= 3 && !openNowActive ? (
        <View
          onTouchStart={() => {
            horizontalChildTouchRef.current = true;
          }}
          onTouchEnd={() => {
            horizontalChildTouchRef.current = false;
          }}
          onTouchCancel={() => {
            horizontalChildTouchRef.current = false;
          }}
        >
          <MoreLikeThisRail
            title="Closest to your taste"
            subtitle={`"${query}" dishes ranked by what you like`}
            items={tasteSearch}
            mode="dish"
            venueNameOf={(dish) => dish.venueName}
            testID="search-taste-rail"
            onOpen={(dish, position) => {
              trackAnalyticsEvent("taste_search_opened", { dish_id: dish.id, position });
              navigation.navigate("DishDetail", {
                dishId: dish.id,
                source: "search_taste",
                prefill: dishPrefillFrom(dish),
              });
            }}
          />
        </View>
      ) : null}
      {place ? (
        <Chip
          label={place.name}
          accessibilityLabel={`Showing only ${place.name}. Tap to show everywhere`}
          leftIcon={<AppSymbol name="nearYou" color={chipInk(true)} size={14} />}
          selected
          removable
          onPress={clearPlace}
          style={{ alignSelf: "flex-start" }}
        />
      ) : null}
      {offeredPlaces.length > 0 ? (
        <View accessibilityLabel="Places" style={{ gap: spacing[1] }}>
          <AppText tone="secondary" variant="micro">
            Malls, hawker centres and food courts
          </AppText>
          {offeredPlaces.map((offered) => (
            <Pressable
              key={offered.id}
              accessibilityRole="button"
              accessibilityLabel={`Show stalls at ${offered.name}`}
              onPress={() => selectPlace({ id: offered.id, name: offered.name })}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: pressed ? palette.surfaceRaised : "transparent",
                borderRadius: radii.md,
                flexDirection: "row",
                gap: spacing[2],
                minHeight: 44,
              })}
            >
              <AppSymbol name="nearYou" color={palette.orange} size={18} />
              <View style={{ flex: 1 }}>
                <AppText numberOfLines={1} variant="bodyBold">
                  {offered.name}
                </AppText>
                <AppText tone="secondary" variant="micro">
                  {`${offered.venueCount} stalls`}
                  {distanceIsReal && offered.distanceMeters !== undefined
                    ? ` · ${formatBrowseDistance(offered.distanceMeters)}`
                    : ""}
                </AppText>
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}
      <PeopleSearchResults
        query={query}
        enabled={
          isAuthenticated &&
          FEATURE_FLAGS.followConnectionsEnabled &&
          FEATURE_FLAGS.foodPortfolioEnabled
        }
        onOpen={(person) =>
          navigation.navigate("UserProfile", {
            authorId: person.userId,
            authorName: person.displayName,
            authorAvatarUrl: person.avatarUrl,
          })
        }
      />
      {/* One rail: the filters read from the text, the ones chosen in the sheet, the quick ones, then
          the location action. A quick filter keeps its place when it is switched on, so nothing
          jumps and all three stay on screen. */}
      <RailScrollView
        horizontal
        testID="search-results-filter-rail"
        showsHorizontalScrollIndicator={false}
        onTouchStart={() => {
          horizontalChildTouchRef.current = true;
        }}
        onTouchEnd={() => {
          horizontalChildTouchRef.current = false;
        }}
        onTouchCancel={() => {
          horizontalChildTouchRef.current = false;
        }}
        style={{ marginHorizontal: -spacing[4], marginTop: spacing[1], marginVertical: -5 }}
        contentContainerStyle={{
          alignItems: "center",
          gap: spacing[2],
          paddingHorizontal: spacing[4],
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
      >
        <ParsedQueryChips parts={parsed.parts} onRemove={handleRemoveParsedPart} />
        {filters
          .filter((filter) => !quickFilters.includes(filter))
          .map((filter) => (
            <Chip
              key={filter}
              label={filter}
              accessibilityLabel={`Remove ${filter} filter`}
              selected
              removable
              onPress={() => handleSelectFilter(filter)}
            />
          ))}
        {foodTypes.map((label) => (
          <Chip
            key={`food:${label}`}
            label={label}
            accessibilityLabel={`Remove ${label} filter`}
            selected
            removable
            onPress={() => handleSelectFoodType(label)}
          />
        ))}
        <Chip
          label="Open now"
          accessibilityLabel={openNowOnly ? "Remove Open now filter" : "Open now"}
          selected={openNowOnly}
          removable
          onPress={handleToggleOpenNow}
        />
        {quickFilters.map((filter) => (
          <Chip
            key={filter}
            label={filter}
            accessibilityLabel={filters.includes(filter) ? `Remove ${filter} filter` : filter}
            selected={filters.includes(filter)}
            removable
            onPress={() => handleSelectFilter(filter)}
          />
        ))}
        {isUsingDefaultLocation ? (
          <Chip
            label="Use my location"
            accessibilityLabel="Use my location. Distances are hidden because location is off"
            tone="action"
            leftIcon={<AppSymbol name="location" color={chipInk(false, "action")} size={14} />}
            onPress={turnOnLocation}
            testID="search-location-chip"
          />
        ) : null}
      </RailScrollView>
      <ResultsNotes notes={notes} />
      {openNowFailed ? (
        <AppText tone="secondary" variant="micro">
          {"We couldn't check opening hours, so Open now is off."}
        </AppText>
      ) : null}
      {locationMoved ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Update for new location"
          onPress={() =>
            setSnapshot({
              scope: locationScope,
              latitude: liveLatitude,
              longitude: liveLongitude,
              approximate: false,
            })
          }
          style={{ alignItems: "center", flexDirection: "row", gap: spacing[2], minHeight: 44 }}
        >
          <AppSymbol name="location" color={palette.orangeText} size={16} />
          <AppText tone="secondary" variant="micro" style={{ flex: 1 }}>
            {"You've moved, so distances may have changed. "}
            <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "600" }}>
              Update for new location
            </AppText>
          </AppText>
        </Pressable>
      ) : null}
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: spacing[2],
          justifyContent: "space-between",
        }}
      >
        <AppText accessibilityRole="text" tone="secondary" variant="bodySmall" style={{ flex: 1 }}>
          {summary ?? " "}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Sort by, ${sortLabel}`}
          onPress={() => filterSheetRef.current?.present()}
          style={{ alignItems: "center", flexDirection: "row", gap: spacing[1], minHeight: 44 }}
        >
          <AppText variant="bodySmall">{sortLabel}</AppText>
          <AppSymbol name="chevronDown" color={palette.textMuted} size={16} />
        </Pressable>
      </View>
    </View>
  );

  const visibleModeTabs = useMemo(
    () =>
      MODE_TABS.filter((tab) => {
        if (!handleQuery && tab.value === "people") return false;
        if (hideReviewsTab && tab.value === "reviews") return false;
        return true;
      }),
    [handleQuery, hideReviewsTab],
  );

  return (
    <Screen scroll={false} fullWidth style={{ backgroundColor: palette.bg }}>
      <View style={{ flex: 1, backgroundColor: palette.bg }}>
        <View
          style={{
            gap: spacing[1],
            paddingBottom: spacing[2],
            paddingHorizontal: spacing[4],
            paddingTop: spacing[3],
          }}
        >
          <View
            testID="search-sticky-row"
            style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}
          >
            <IconButton
              variant="ghost"
              accessibilityLabel="Go back"
              onPress={handleBack}
              icon={<AppSymbol name="back" color={palette.text} size={22} />}
            />
            <View style={{ flex: 1, justifyContent: "center" }}>
              <TextInput
                ref={rawSearchInputRef}
                accessibilityLabel={`Search ${segment}`}
                autoCorrect={false}
                maxLength={CATALOG_QUERY_MAX_CHARS}
                onChangeText={updateSearchText}
                onSubmitEditing={() =>
                  recordCommittedQuery(searchText, {
                    recordTaste: true,
                    remember: true,
                    source: "results",
                  })
                }
                placeholder={
                  place
                    ? `Search ${mode} at ${place.name}`
                    : mode === "dishes"
                      ? "Search all dishes"
                      : "Search all stalls"
                }
                placeholderTextColor={palette.textMuted}
                returnKeyType="search"
                testID="browse-results-search-input"
                style={[
                  browseStyles.textInput,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                    borderRadius: radii.lg,
                    borderWidth: 1,
                    color: palette.text,
                    // minHeight, not height: the text must be able to grow with the system font size.
                    minHeight: 48,
                    paddingLeft: spacing[3],
                    paddingRight: searchText ? 48 : spacing[3],
                    paddingVertical: spacing[2],
                  },
                ]}
                value={searchText}
              />
              {searchText ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  hitSlop={8}
                  onPress={() => {
                    updateSearchText("");
                    rawSearchInputRef.current?.focus();
                  }}
                  style={browseStyles.clearButton}
                >
                  <AppSymbol name="clear" color={palette.textMuted} size={20} weight="regular" />
                </Pressable>
              ) : null}
            </View>
            {!reviewSegment && segment !== "people" ? (
              <View>
                <IconButton
                  variant="ghost"
                  accessibilityLabel={
                    shownFilterCount > 0
                      ? `Filters and sort, ${shownFilterCount} on`
                      : "Filters and sort"
                  }
                  onPress={() => filterSheetRef.current?.present()}
                  icon={<AppSymbol name="filters" color={palette.text} size={22} />}
                />
                {shownFilterCount > 0 ? (
                  <View
                    pointerEvents="none"
                    testID="search-filters-badge"
                    style={{
                      alignItems: "center",
                      backgroundColor: palette.orangeControl,
                      borderRadius: radii.pill,
                      height: 18,
                      justifyContent: "center",
                      minWidth: 18,
                      position: "absolute",
                      right: 2,
                      top: 2,
                    }}
                  >
                    <AppText variant="micro" style={{ color: palette.textOnPrimary }}>
                      {shownFilterCount}
                    </AppText>
                  </View>
                ) : null}
              </View>
            ) : null}
            {FEATURE_FLAGS.mapEnabled && !reviewSegment && segment !== "people" ? (
              <IconButton
                variant="ghost"
                accessibilityLabel="Open map"
                onPress={() => navigation.navigate("DiscoverMap")}
                icon={<AppSymbol name="mapView" color={palette.text} size={20} />}
              />
            ) : null}
            {SEARCH_SHARE_LINKS_LIVE ? (
              <IconButton
                variant="ghost"
                accessibilityLabel="Share this search"
                onPress={handleShare}
                icon={<AppSymbol name="share" color={palette.text} size={20} />}
              />
            ) : null}
          </View>
          {showTooShortHint ? (
            <AppText
              accessibilityLiveRegion="polite"
              accessibilityRole="text"
              tone="secondary"
              variant="micro"
            >
              {`Type at least ${CATALOG_QUERY_MIN_CHARS} letters to search.`}
            </AppText>
          ) : showFirstLetter ? (
            <AppText
              accessibilityRole="text"
              testID="search-first-letter-note"
              tone="secondary"
              variant="micro"
            >
              {mode === "stalls"
                ? `Popular stalls starting with “${query}”. Keep typing to search everything.`
                : firstLetterGrid.basis === "taste"
                  ? `Dishes for you starting with “${query}”. Keep typing to search everything.`
                  : `Popular dishes starting with “${query}”. Keep typing to search everything.`}
            </AppText>
          ) : null}
        </View>
        {allowModeSwitch ? (
          <UnderlineTabs
            accessibilityLabel="Search results"
            fill
            tabs={visibleModeTabs}
            value={segment}
            onChange={switchMode}
            style={{ marginHorizontal: spacing[4] }}
          />
        ) : null}
        {/* A swipe sideways over the content switches Dishes / Stalls (/ Reviews when shown).
            On Stalls and Reviews, native back-swipe is disabled so swiping right moves back a tab. */}
        <SwipeSections
          capture
          allowLeftEdgeSwipe={allowModeSwitch && segment !== "dishes"}
          allowRightEdgeSwipe={allowModeSwitch}
          shouldIgnoreCapture={() => horizontalChildTouchRef.current}
          onTouchBeginCapture={() => {
            horizontalChildTouchRef.current = false;
          }}
          style={{ opacity: !supplementalSearch && isRefreshing ? 0.45 : 1 }}
          onSwipeLeft={
            allowModeSwitch && segment === "dishes"
              ? () => switchMode("stalls")
              : allowModeSwitch && !hideReviewsTab && !handleQuery && segment === "stalls"
                ? () => switchMode("reviews")
                : undefined
          }
          onSwipeRight={
            allowModeSwitch && !hideReviewsTab && !handleQuery && segment === "reviews"
              ? () => switchMode("stalls")
              : allowModeSwitch && segment === "stalls"
                ? () => switchMode("dishes")
                : undefined
          }
        >
          {supplementalSearch ? (
            <SearchSupplementalResults
              key={`${segment}:${typedQuery}`}
              segment={segment}
              query={typedQuery}
              onOpenReview={(reviewId) => navigation.navigate("ReviewDetail", { reviewId })}
              onOpenPerson={(person) =>
                navigation.navigate("UserProfile", {
                  authorId: person.id,
                  authorName: person.displayName,
                  authorAvatarUrl: person.avatarUrl ?? undefined,
                })
              }
              onSuccessfulQuery={rememberSuccessfulQuery}
            />
          ) : (
            <>
              <FlashList
                ref={listRef}
                data={rows}
                keyExtractor={(item) => item.id}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                ItemSeparatorComponent={ResultGap}
                scrollEventThrottle={250}
                onScroll={(event) => {
                  if (!nextCursor || isLoadingMore || isLoading || loadMoreFailed) return;
                  if (nothingOpenYet) return;
                  const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
                  if (
                    layoutMeasurement.height > 0 &&
                    contentSize.height - (contentOffset.y + layoutMeasurement.height) <
                      layoutMeasurement.height * 3
                  ) {
                    void loadPage(nextCursor, true);
                  }
                }}
                onEndReached={() => {
                  if (nextCursor && !isLoadingMore && !isLoading && !loadMoreFailed) {
                    // With nothing open yet the look ahead above decides, so its limit holds.
                    if (!nothingOpenYet) void loadPage(nextCursor, true);
                  }
                }}
                onEndReachedThreshold={1.5}
                renderItem={renderItem}
                onViewableItemsChanged={prefetchAhead.onViewableItemsChanged}
                viewabilityConfig={prefetchAhead.viewabilityConfig}
                ListHeaderComponent={listHeader}
                ListEmptyComponent={
                  <View style={{ paddingHorizontal: spacing[4] }}>
                    {!isAuthenticated ? (
                      // A signed-out grid (after a session expiry and a back swipe) loads nothing.
                      <EmptyState
                        title="Sign in to search"
                        body="Sign in again to search dishes and stalls."
                        ctaLabel="Sign in"
                        onPress={() => navigation.navigate("AuthStack", { screen: "Login" })}
                      />
                    ) : showLoadingGrid ? (
                      <BrowseListLoadingState mode={mode} />
                    ) : /* Nothing was searched, so there is no result to report: the hint above says why. */
                    showTooShortHint ? null : error && retryAvailableAt !== null ? (
                      // The limiter said slow down: a connection check would not help, and Retry waits.
                      <View style={{ gap: spacing[2] }}>
                        <EmptyState
                          kind="error"
                          title="Too many searches"
                          body="You're searching faster than we can keep up. Wait a few seconds, then try again."
                        />
                        <View style={{ alignItems: "center" }}>
                          <Button
                            label={
                              now >= retryAvailableAt
                                ? "Try again"
                                : `Try again in ${Math.ceil((retryAvailableAt - now) / 1_000)}s`
                            }
                            disabled={now < retryAvailableAt}
                            onPress={() => void loadPage()}
                          />
                        </View>
                      </View>
                    ) : isCheckingOpenNow ? (
                      <View
                        accessibilityLiveRegion="polite"
                        style={{ alignItems: "center", padding: spacing[4] }}
                      >
                        <AppText tone="secondary">Checking which stalls are open</AppText>
                      </View>
                    ) : nothingOpenYet && nextCursor ? (
                      // A few pages in and all closed: stop, say so, and let the diner go on.
                      <View style={{ gap: spacing[2] }}>
                        <EmptyState
                          title="Nothing open so far"
                          body="The closest matches are closed or have no confirmed hours."
                          ctaLabel="Show closed stalls too"
                          onPress={handleToggleOpenNow}
                        />
                        {loadMoreFailed ? null : (
                          <View style={{ alignItems: "center" }}>
                            <Button
                              label="Check more stalls"
                              variant="secondary"
                              fullWidth={false}
                              onPress={() => setOpenNowLookahead({ key: requestKey, pages: 0 })}
                            />
                          </View>
                        )}
                      </View>
                    ) : nothingOpenYet ? (
                      // Every stall found is closed (hours read), which is not "no matches".
                      <EmptyState
                        title="Nothing open right now"
                        body="The stalls matching this search are closed or have no confirmed hours."
                        ctaLabel="Show closed stalls too"
                        onPress={handleToggleOpenNow}
                      />
                    ) : error ? (
                      <EmptyState
                        kind="error"
                        title="Catalog unavailable"
                        body="We couldn't load the catalog. Check your connection and try again."
                        errorMessage={error}
                        ctaLabel="Retry"
                        onPress={() => void loadPage()}
                      />
                    ) : (
                      <SearchEmptyState
                        body={
                          filterCount || parsed.parts.length
                            ? "Try removing a filter or searching for something else."
                            : "Try another search."
                        }
                        query={typedQuery}
                        onNearest={
                          typedQuery
                            ? () => {
                                setSort("nearby");
                                updateSearchText(singaporeScope.location?.name ?? "");
                              }
                            : undefined
                        }
                        onAddDish={
                          typedQuery
                            ? () => navigation.navigate("ReviewStack", { screen: "ReviewMain" })
                            : undefined
                        }
                        suggestedQuery={suggestedQuery}
                        otherMode={
                          otherModeCount &&
                          otherModeCount.mode === otherMode &&
                          otherModeCount.key === requestKey &&
                          otherModeCount.count > 0
                            ? { mode: otherMode, count: otherModeCount.count }
                            : undefined
                        }
                        onSwitchMode={() => switchMode(otherMode)}
                        onClearFilters={shownFilterCount ? clearFilters : undefined}
                        onWiden={radiusInPlay ? () => setWidenedScope(widenScope) : undefined}
                        popular={foodTypeOptions.filter(
                          (label) => label.toLowerCase() !== query.toLowerCase(),
                        )}
                        onSearch={(text) => {
                          updateSearchText(text);
                          recordCommittedQuery(text, {
                            recordTaste: true,
                            remember: true,
                            source: "results",
                          });
                        }}
                      />
                    )}
                  </View>
                }
                ListFooterComponent={
                  <View style={{ paddingBottom: insets.bottom + spacing[6] }}>
                    {isLoadingMore ? (
                      <View style={{ paddingVertical: spacing[4] }}>
                        <ActivityIndicator color={palette.orange} />
                      </View>
                    ) : loadMoreFailed && nextCursor ? (
                      <View
                        style={{
                          alignItems: "center",
                          gap: spacing[2],
                          paddingVertical: spacing[4],
                        }}
                      >
                        <AppText tone="secondary">{"Couldn't load more."}</AppText>
                        <Button
                          label="Retry"
                          variant="secondary"
                          onPress={() => void loadPage(nextCursor, true)}
                        />
                      </View>
                    ) : !nextCursor && !isLoading && rows.length > 0 && !showFirstLetter ? (
                      <FeedbackThumbs promptId="search_results" />
                    ) : null}
                  </View>
                }
              />
              {isRefreshing ? (
                <View
                  accessibilityLabel="Updating results"
                  accessibilityRole="progressbar"
                  pointerEvents="none"
                  style={browseStyles.refreshIndicator}
                >
                  <ActivityIndicator color={palette.orange} />
                </View>
              ) : null}
            </>
          )}
        </SwipeSections>
      </View>
      <BottomSheet ref={filterSheetRef} accessibilityLabel="Filters and sort" snapPoints={["85%"]}>
        <BottomSheetScrollView
          contentContainerStyle={{ gap: spacing[3], paddingBottom: insets.bottom + spacing[4] }}
        >
          <AppText variant="h2">Filters</AppText>
          <ChipGroup
            options={browseFilterOptions}
            selectedIds={filters.length ? filters : foodTypes.length ? [] : [BROWSE_ALL_FILTER]}
            onSelect={handleSelectFilter}
          />
          <AppText variant="h2">Food type</AppText>
          <ChipGroup
            options={FOOD_GROUP_OPTIONS}
            selectedIds={foodTypes}
            onSelect={handleSelectFoodType}
          />
          {shownFoodGroups.map((group) => (
            <View key={group} style={{ gap: spacing[2] }}>
              <AppText accessibilityRole="header" variant="h3">
                {group}
              </AppText>
              <ChipGroup
                options={foodTypesInGroup(group).map((label) => ({ id: label, label }))}
                selectedIds={foodTypes}
                onSelect={handleSelectFoodType}
              />
            </View>
          ))}
          {popularFoodTypes.length > 0 ? (
            <>
              <AppText accessibilityRole="header" variant="h3">
                Popular
              </AppText>
              <ChipGroup
                options={popularFoodTypes.map((label) => ({ id: label, label }))}
                selectedIds={foodTypes}
                onSelect={handleSelectFoodType}
              />
            </>
          ) : null}
          <AppText variant="h2">Hours</AppText>
          <ChipGroup
            options={[{ id: "open_now", label: "Open now" }]}
            selectedIds={openNowOnly ? ["open_now"] : []}
            onSelect={handleToggleOpenNow}
          />
          <AppText variant="h2">Sort by</AppText>
          <View>
            {BROWSE_SORT_OPTIONS.map((option) => {
              const selected = option.id === sort;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  aria-checked={selected}
                  onPress={() => {
                    selectHaptic();
                    handleSelectSort(option.id);
                  }}
                  style={({ pressed }) => ({
                    alignItems: "center",
                    backgroundColor: pressed ? palette.surfaceRaised : "transparent",
                    borderBottomColor: palette.border,
                    borderBottomWidth: 1,
                    flexDirection: "row",
                    gap: spacing[3],
                    minHeight: 48,
                    paddingVertical: spacing[2],
                  })}
                >
                  <AppText variant="bodyBold" style={{ flex: 1 }}>
                    {option.label}
                  </AppText>
                  {selected ? (
                    <AppSymbol name="selected" color={palette.orangeText} size={18} />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
          <Button label="Done" onPress={() => filterSheetRef.current?.dismiss()} />
        </BottomSheetScrollView>
      </BottomSheet>
    </Screen>
  );
}

const browseStyles = StyleSheet.create({
  clearButton: {
    alignItems: "center",
    height: 44,
    justifyContent: "center",
    position: "absolute",
    right: 2,
    top: 2,
    width: 44,
  },
  refreshIndicator: {
    alignItems: "center",
    left: 0,
    position: "absolute",
    right: 0,
    top: 16,
  },
  textInput: {
    fontSize: 16,
    textAlignVertical: "center",
  },
});

export function BrowseDishesScreen() {
  return <RawCatalogBrowseGrid mode="dishes" />;
}

export function BrowseStallsScreen() {
  return <RawCatalogBrowseGrid mode="stalls" />;
}

export function SearchResultsScreen() {
  const route = useRoute<SearchResultsRoute>();

  // Everything comes from route params, so a search never inherits an older persisted query.
  return (
    <RawCatalogBrowseGrid
      allowModeSwitch
      countrywide={route.params?.countrywide}
      hideReviewsTab={route.params?.hideReviewsTab}
      mode={route.params?.browseMode ?? "dishes"}
      initialFilter={route.params?.initialFilter ?? route.params?.foodTypeTag}
      initialHandoffKey={route.params?.handoffKey}
      initialOpenNow={route.params?.initialOpenNow}
      initialPlace={
        route.params?.placeId
          ? { id: route.params.placeId, name: route.params.placeName ?? "this place" }
          : undefined
      }
      initialSearchQuery={route.params?.initialQuery ?? ""}
      initialSort={route.params?.initialSort}
      initialSource={route.params?.source}
    />
  );
}
