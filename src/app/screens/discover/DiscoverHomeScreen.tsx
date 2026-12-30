import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "@/lib/haptics";
import {
  useIsFocused,
  useNavigation,
  useRoute,
  useScrollToTop,
  type CompositeNavigationProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { MaterialTopTabNavigationProp } from "@react-navigation/material-top-tabs";

import type { MainTabParamList, RootStackParamList } from "@/app/navigation/navigationTypes";
import {
  AppSymbol,
  AppText,
  Badge,
  Button,
  Chip,
  EmptyState,
  FilterChipRail,
  GlassSurface,
  PressableScale,
  RailScrollView,
  Screen,
  Skeleton,
  NumericText,
  SlideText,
  useChipInk,
} from "@/components/ui";
import { ActivityBellButton } from "@/components/foodPortfolio/ActivityBellButton";
import { SavedViewSwitch } from "@/components/saved/SavedViewSwitch";
import { ForYouCard } from "@/components/discover/ForYouCard";
import { MenuLessStallGroup } from "@/components/discover/MenuLessStallGroup";
import { TrendingList } from "@/components/discover/TrendingList";
import { WhatsHerePanel } from "@/components/discover/WhatsHerePanel";
import { FreshHomeReviews } from "@/components/discover/home/HomeLaunchSections";
import { HOME_LAUNCH_AREA } from "@/features/discover/discoverReadArgs";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { useHomeVarietyStore } from "@/store/useHomeVarietyStore";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { HomeFeedbackCard } from "@/components/feedback/HomeFeedbackCard";
import { WelcomeBackCard } from "@/components/home/WelcomeBackCard";
import { MealPicksCard } from "@/components/home/MealPicksCard";
import { NextStampCard } from "@/components/gamification/NextStampCard";
import { WeeklyRecapCard } from "@/components/gamification/WeeklyRecapCard";
import { MoreLikeThisRail } from "@/components/recommendations/MoreLikeThisRail";
import { useWorthTheTrip } from "@/features/recommendations/tasteSlates";
import { discoverRailCardWidth as getDiscoverRailCardWidth } from "@/components/discover/home/homeLayout";
import {
  sortBudgetBitesByDishPriority,
  DISCOVER_FEED_LIMIT,
  TOP_RATED_MIN_RATING,
  TOP_RATED_MIN_REVIEWS,
  getDiscoverBiteCollections,
  getDiscoverBites,
  getDiscoverCardImage,
  getDishImageCandidates,
  isLateNightHour,
  type DiscoverCardImageCandidate,
} from "@/features/discover/bites";
import {
  resolveUserBudgetRailCeiling,
  resolveUserQuickBudget,
} from "@/features/search/budgetPreferences";
import { stallBuildingLabel } from "@/features/detail/stallLocation";
import { getDiscoverAreaCountLabel } from "@/features/discover/areaCount";
import { useAreaVenueCount } from "@/features/discover/useAreaVenueCount";
import { getFoodFamilyKey } from "@/features/discover/dishCourse";
import { chipsAskForNonMains, isMainDish } from "@/features/discover/mainDishes";
import { appendRailTail, RAIL_PAGE_SIZE, RAIL_POOL_SIZE } from "@/features/discover/railPaging";
import { saveRailHandoff } from "@/features/discover/railHandoff";
import { useEndlessDishRail, useStablePageOrder } from "@/features/discover/useEndlessDishRail";
import {
  appendRankedPages,
  recommendBites,
  type CoursePolicy,
} from "@/lib/ai/recommendationEngine";
import { hasMealPicks, keepMealDishes } from "@/features/discover/mealPicks";
import { PagedRailScrollView } from "@/components/discover/home/PagedRailScrollView";
import { orderHawkerClassics } from "@/features/discover/hawkerClassics";
import { DIETARY_FILTER_FLAGS } from "@/features/search/browseFilters";
import { cheapChipMaxPrice, describeDietaryNeeds } from "@/features/discover/homeFilters";
import { buildBiteLabel } from "@/features/discover/biteLabel";
import {
  dropDishesShownElsewhere,
  pickRailsWithoutRepeats,
  tasteOrderBites,
} from "@/features/discover/homeRanking";
import { boostNetworkBites } from "@/features/discover/networkPicks";
import { rotateFreshOrder, varyOrder } from "@/features/discover/homeVariety";
import { useNetworkStallPicks } from "@/features/discover/useNetworkStallPicks";
import { NetworkPicksSection } from "@/components/discover/home/NetworkPicksSection";
import { WeeklyBoardCard } from "@/components/discover/home/WeeklyBoardCard";
import { PeopleSuggestionsSection } from "@/components/social/PeopleSuggestionsSection";
import { peopleLinksEnabled } from "@/components/social/PersonFollowPill";
import { groupNearbyPlaces, type PlaceBuilding } from "@/features/discover/homeRails";
import { buildHomeSections } from "@/features/discover/homeSections";
import { fitChipsToDiner, kindsOfNames } from "@/features/discover/homeChips";
import { cleanPlaceName } from "@/features/detail/placeNames";
import {
  compareHomeStalls,
  getStallRowOpenLabel,
  isStallClosed,
  isUnprovenStall,
  openStateOf,
} from "@/features/discover/homeStalls";
import { freshSlotsFor, reserveFreshSlots } from "@/features/discover/rankingBalance";
import { formatDistanceLabel } from "@/features/discovery/distanceLabel";
import { rankForYou, type HereStall } from "@/features/discover/mallMode";
import {
  activeMutedFoodTypes,
  applyFeedbackToBites,
  isMutedBite,
  applySessionShift,
  sessionShift,
} from "@/features/discover/personalFeedback";
import { getCurrentMealSlot, MEAL_SLOT_META, matchesMealSlot } from "@/features/discover/mealTime";
import {
  MEAL_RAILS,
  bitesForMealPeriod,
  bitesLikeDish,
  mealPeriodForHour,
  toTitleCase,
} from "@/features/discover/personalRails";
import { roundCoordinate } from "@/features/search/browseGrid";
import { prefetchOpeningResults } from "@/features/search/resultsPrefetch";
import { dedupeNearestVenueCandidates } from "@/features/search/venueDedupe";
import { navigateOnce } from "@/features/navigation/navigateOnce";
import {
  prefetchDishDetail,
  prefetchImages,
  prefetchStallDetail,
  preloadRoute,
} from "@/features/navigation/prefetch";
import { trackAnalyticsEvent } from "@/lib/analytics";
import {
  RANKING_VERSION,
  recordSlateImpressions,
  resolveConfidenceTier,
  setLastOpenedSlateContext,
  useImplicitSignalCollector,
} from "@/hooks/useImplicitSignalCollector";
import { resolveFoodOpenness } from "@/lib/ai/exploration";
import { buildFoodHistory, normalizeFoodType } from "@/lib/ai/foodHistory";
import { useFeedFeedbackStore } from "@/store/useFeedFeedbackStore";
import { askChoice } from "@/store/useChoiceSheetStore";
import { useStallHistoryStore } from "@/store/useStallHistoryStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import { buildStallHistory } from "@/lib/ai/stallHistory";
import { useUIStore } from "@/store/useUIStore";
import { countNegativeTasteSignals, hasTrustedTasteProfile } from "@/lib/ai/tasteEngine";
import { useExperimentVariant } from "@/lib/experiments/experiments";
import { reportError } from "@/lib/monitoring/reportError";
import { markCatalogTap } from "@/lib/monitoring/catalogPerformance";
import { prefetchDishPage, prefetchStallPage } from "@/lib/services/detailPrefetch";
import { getCatalogRawService, getHungryService } from "@/lib/services/serviceProvider";
import type { CatalogPlace } from "@/lib/services/catalog";
import type { Bite } from "@/lib/services/types";
import { foodGroupOf } from "@/features/search/foodTypeGroups";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import {
  CatalogHomeVisibility,
  useCatalogHomeVisibility,
} from "@/features/discover/catalogHomeVisibility";
import { useDiscoverFeed } from "@/features/discover/useDiscoverFeed";
import { useDiscoverFilters, type ChipDish } from "@/features/discover/useDiscoverFilters";
import { useDelayedLoadingSkeleton } from "@/hooks/useDelayedLoadingSkeleton";
import { scheduleIdleWork } from "@/lib/performance/scheduleIdleWork";
import { useDiscoveryStore } from "@/store/useDiscoveryStore";
import { useProfileStore } from "@/store/useProfileStore";
import { selectPreferencesOwnedBy, usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import {
  hasActivePreferenceSignals,
  isDishSuppressedByPreferenceV3,
  type PreferenceDishInput,
} from "@/lib/ai/preferenceEngineV3";
import { useSessionStore } from "@/store/useSessionStore";
import { useSocialStore } from "@/store/useSocialStore";
import { decideInitialRadiusMeters } from "@/features/discovery/decideForMeCandidates";
import { isMerchantModeActive, useMerchantStore } from "@/store/useMerchantStore";
import { useHungryTheme } from "@/theme";
import type { BuildingSummary, DietaryFlag, DishDetail, VenueSummary } from "@/types/domain";
import { dishPrefillFrom } from "@/features/detail/dishPrefill";
import { stallPrefillFrom } from "@/features/detail/stallPrefill";
import { DiscoverBiteRail, DiscoverRailBadge } from "@/components/discover/home/DiscoverBiteRail";
import { TopPicksHeroCard } from "@/components/discover/home/TopPicksHeroCard";
import { StallSpotlightSection } from "@/components/discover/home/StallSpotlightSection";
import { usePhotoRichStallSpotlight } from "@/features/discover/usePhotoRichStallSpotlight";
import { VisitCheckInBanner } from "@/components/detail/VisitCheckInBanner";
import { openTrustedMapsUrl } from "@/lib/security/safeLinking";
import { useVisitCheckInStore } from "@/store/useVisitCheckInStore";
import { DiscoverStallThumbnail } from "@/components/discover/home/DiscoverImages";
import { StallRailCard } from "@/components/discover/home/StallRailCard";
import {
  DiscoverStallListLoadingSkeleton,
  PopularFoodStyleSkeleton,
} from "@/components/discover/home/DiscoverLoadingSkeletons";
import { useDiscoverCardChrome } from "@/components/discover/home/homeCardChrome";
import { DiscoverChipIcon } from "@/components/discover/home/DiscoverChipIcon";
import {
  DiscoverSearchPlaceholder,
  NARROW_SEARCH_WIDTH,
} from "@/components/discover/home/DiscoverSearchPlaceholder";
import {
  DISCOVER_TEXT_LINK_HIT_SLOP,
  FOOD_STYLE_RAIL_INSET,
  railSnapProps,
  type DiscoverRailLayout,
} from "@/components/discover/home/homeLayout";
import {
  PopularFoodStyleItem,
  type PopularFoodStyleItemData,
} from "@/components/discover/home/PopularFoodStyleItem";
import { putFavouritesFirst } from "@/features/discover/favouriteOrder";
import { POPULAR_FOOD_STYLES } from "@/features/discover/popularFoodStyles";
import { tabBarBottomPadding } from "@/app/navigation/tabBarMetrics";
import { RatingStar } from "@/components/ui/RatingStar";

const OptionalBlurView = (() => {
  if (Platform.OS !== "ios") return undefined;
  try {
    return (require("expo-blur") as typeof import("expo-blur")).BlurView;
  } catch {
    return undefined;
  }
})();

function hexColorWithAlpha(hex: string, alpha: number): string {
  const normalized = hex.replace("#", "");
  if (normalized.length !== 6) return hex;
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return hex;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Home suggests people until you follow this many. */
const HOME_PEOPLE_FOLLOW_THRESHOLD = 5;
const DISCOVER_STALL_INITIAL_VISIBLE_COUNT = 10;
const HAWKER_BUILDING_TYPES = ["hawker_centre", "coffeeshop", "food_court"];

/** Stalls a Home row opens on; the rest of its stalls appear as it is scrolled. */
const STALL_RAIL_FIRST_PAGE = 10;
/** A horizontal rail with fewer dishes than this is hidden. */
const MIN_DISCOVER_RAIL_ITEMS = 3;
/** The rows TrendingList shows. */
const TRENDING_LIST_ROWS = 5;
const NO_BITE_REASONS: ReadonlyMap<string, string> = new Map();
const EMPTY_CATALOG_PLACES: CatalogPlace[] = [];

/** A catalogue dish as the filter chips read it. Flags the read did not confirm stay off. */
function biteAsChipDish(bite: Bite): ChipDish {
  return {
    name: bite.dishName,
    venueId: bite.venueId,
    venueName: bite.venueName,
    dietaryFlags: bite.dietaryFlags ?? [],
    tasteVector: bite.tasteStamp,
    price: bite.price,
    foodTypeTag: bite.foodTypeTag,
    availabilityFlags: [],
  };
}

type RootNavigation = CompositeNavigationProp<
  MaterialTopTabNavigationProp<MainTabParamList, "Discover">,
  NativeStackNavigationProp<RootStackParamList>
>;

function DiscoverSkeleton() {
  const { spacing, radii, palette } = useHungryTheme();
  return (
    <View style={{ gap: spacing[6], padding: spacing[4] }}>
      <Skeleton width="40%" height={24} />
      <Skeleton width="100%" height={56} borderRadius={radii.lg} />
      <View style={{ flexDirection: "row", gap: spacing[3] }}>
        <Skeleton width={140} height={120} borderRadius={radii.lg} />
        <Skeleton width={140} height={120} borderRadius={radii.lg} />
      </View>
      <View style={{ gap: spacing[4] }}>
        <Skeleton width="60%" height={28} />
        <View style={{ flexDirection: "row", gap: spacing[4] }}>
          <Skeleton width={200} height={280} borderRadius={radii.xl} />
          <Skeleton width={200} height={280} borderRadius={radii.xl} />
        </View>
      </View>
    </View>
  );
}

export type DiscoverHomeScreenProps = {
  /**
   * Called when the live feed is unavailable and no same-area snapshot can be shown.
   */
  onLiveFeedUnavailable?: () => void;
  /** Called once the live feed has real content on screen. */
  onLiveFeedReady?: () => void;
};

/** The dietary row keeps reading pages until it has this many proper dishes… */
const DIETARY_ROW_MIN_MEALS = 12;
/** …or has read this many pages. */
const DIETARY_ROW_MAX_PAGES = 8;
const TREAT_FOOD_GROUPS = new Set(["Bakery & Desserts", "Drinks"]);
/** Groups people eat for lunch or dinner; the dietary row shows these first. */
const MEAL_FOOD_GROUPS = new Set([
  "Mains",
  "Rice",
  "Noodles",
  "Local Favourites",
  "Western",
  "Asian",
  "Soups & Hotpot",
  "Sets & Bundles",
]);

/** A lunch or dinner dish by its labelled food group (or its type's group). */
export function isMealBite(bite: Pick<Bite, "foodCategory" | "foodTypeTag">): boolean {
  const group = bite.foodCategory ?? (bite.foodTypeTag ? foodGroupOf(bite.foodTypeTag) : null);
  return group ? MEAL_FOOD_GROUPS.has(group) : false;
}

/** Names that are plainly a sweet treat, whatever group the dish was filed under. */
const TREAT_NAME =
  /\b(?:cheese ?cakes?|cupcakes?|cakes?|chiffon|swiss rolls?|tarts?|muffins?|brownies?|cookies?|donuts?|doughnuts?|waffles?|ice ?cream|gelato|sundaes?|puddings?|macarons?|tiramisu|mochi|mille ?crepes?|kueh lapis|ondeh|min jiang kueh|apam balik|ban chang kueh|peanut pancakes?)\b|蛋糕|冰淇淋/i;
/** Savoury dishes whose names still say "cake", like carrot cake or fish cake. */
const SAVOURY_CAKE_NAME =
  /\b(?:carrot|fish|radish|yam|crab|potato|prawn|oyster|turnip|chai tow)\s?cakes?\b|萝卜糕|菜头粿|鱼饼/i;

/** Stalls that mainly sell cakes, bakes or desserts, like Polar Puffs & Cakes or a gelato bar. */
const TREAT_STALL_NAME =
  /\b(?:cakes?|bakery|bakes|bakehouse|p[aâ]tisserie|desserts?|gelato|gelateria|ice ?cream|creamery|donuts?|doughnuts?|confectionery|chocolatier|pancakes?|waffles?)\b/i;

/**
 * A cake, pastry, dessert or drink: by its labelled food group (or its type's group), its name,
 * or a stall that mainly sells them (a cake shop's "DC Signature Bundle" is still a cake).
 */
export function isTreatBite(
  bite: Pick<Bite, "foodCategory" | "foodTypeTag"> & { dishName?: string; venueName?: string },
): boolean {
  const group = bite.foodCategory ?? (bite.foodTypeTag ? foodGroupOf(bite.foodTypeTag) : null);
  if (group && TREAT_FOOD_GROUPS.has(group)) return true;
  // Some cakes and ice creams were filed under Western, Asian or Local Favourites.
  const name = bite.dishName ?? "";
  if (TREAT_NAME.test(name) && !SAVOURY_CAKE_NAME.test(name)) return true;
  const stall = bite.venueName ?? "";
  return TREAT_STALL_NAME.test(stall) && !SAVOURY_CAKE_NAME.test(stall);
}

/** Breads, buns and toast: fine now and then, but not what most people eat for lunch or dinner. */
const BREAD_NAME =
  /\b(?:bread|toast|buns?|baguettes?|loaf|loaves|croissants?|bagels?|brioche|focaccia|danish|scones?)\b|面包|吐司/i;
const BREAD_STALL_NAME = /\bbread|\bbakery\b|\bbakers?\b|\bbaguette\b|\bboulangerie\b/i;

/** A drink, which the dietary dishes row never shows. */
export function isDrinkBite(bite: Pick<Bite, "foodCategory" | "foodTypeTag">): boolean {
  const group = bite.foodCategory ?? (bite.foodTypeTag ? foodGroupOf(bite.foodTypeTag) : null);
  return group === "Drinks";
}

/** A dish people eat for lunch or dinner: a meal group, and not a treat or a bread. */
export function isLunchOrDinnerBite(
  bite: Pick<Bite, "foodCategory" | "foodTypeTag"> & { dishName?: string; venueName?: string },
): boolean {
  if (!isMealBite(bite) || isTreatBite(bite)) return false;
  return !BREAD_NAME.test(bite.dishName ?? "") && !BREAD_STALL_NAME.test(bite.venueName ?? "");
}

/** One bread, dessert or snack after every this many lunch or dinner dishes. */
const DIETARY_ROW_MEALS_PER_EXTRA = 5;
/** At most this many breads, desserts or snacks after the lunch and dinner dishes run out. */
const DIETARY_ROW_TRAILING_EXTRAS = 2;

/**
 * Lunch and dinner dishes first, in the order given, with the odd bread, dessert or snack
 * between them so the row is mostly proper meals.
 */
export function mixMealsFirst<
  T extends Pick<Bite, "foodCategory" | "foodTypeTag" | "dishName" | "venueName">,
>(bites: readonly T[]): T[] {
  const meals = bites.filter(isLunchOrDinnerBite);
  const extras = bites.filter((bite) => !isLunchOrDinnerBite(bite));
  const out: T[] = [];
  let next = 0;
  meals.forEach((meal, index) => {
    out.push(meal);
    if ((index + 1) % DIETARY_ROW_MEALS_PER_EXTRA === 0 && next < extras.length) {
      out.push(extras[next++]);
    }
  });
  return [...out, ...extras.slice(next, next + DIETARY_ROW_TRAILING_EXTRAS)];
}

export function DiscoverHomeScreen({
  onLiveFeedReady,
  onLiveFeedUnavailable,
}: DiscoverHomeScreenProps = {}) {
  const navigation = useNavigation<RootNavigation>();
  const route = useRoute();
  const isFocused = useIsFocused();
  const {
    repository,
    isSupabaseDataSource,
    discoverArgs,
    locationPermission,
    supabaseFeedVenues,
    supabaseFeedResults,
    repositoryLookup,
    supabaseDiscoverBites,
    getVenueHours,
    discoverLocationLatitude,
    discoverLocationLongitude,
    needsDiscoverAreaChoice,
    areaBuildings,
    discoverAreaName,
    discoverLocationLabel,
    discoverAreaPhrase,
    hasManualAreaPick,
    handleUseCurrentLocation,
    currentPlaceId,
    discoverFeedKey,
    discoverHeaderLabel,
    reloadDiscover,
    areaVenues,
    allDiscoverVenues,
    areaDishPool,
    supabaseDiscoveryFeed,
    isSupabaseDiscoveryFeedLoading,
    isFirstPageSettled,
    isDiscoverFeedPartial,
    isDiscoverFeedFirstPageOnly,
    discoverLoadError,
    discoverFailure,
    isDiscoverRefreshing,
    loadedDiscoverFeedKey,
    currentPlace,
  } = useDiscoverFeed();
  const isFeedFull = supabaseFeedVenues.length >= DISCOVER_FEED_LIMIT;
  const areaVenueCount = useAreaVenueCount(
    discoverArgs,
    isSupabaseDataSource &&
      supabaseDiscoveryFeed !== null &&
      !supabaseDiscoveryFeed.isFallback &&
      (isFeedFull || isDiscoverFeedPartial || isDiscoverFeedFirstPageOnly),
  );
  const {
    deferredDiscoverChipIds,
    activeDiscoverChipSignature,
    isPopularFoodFilterPending,
    isDiscoverFiltering,
    sortedChips: baseChips,
    chipContext,
    toggleDiscoverChip,
    matchesDiscoverChipSelection,
    clearDiscoverFilters,
    activeDiscoverChipIds,
    currentHour,
  } = useDiscoverFilters({
    getVenueHours,
    // No dietary needs saved yet: the chip opens where they are set, instead of doing nothing.
    onSetUpDietaryNeeds: () =>
      navigation.navigate("OnboardingStack", {
        screen: "TasteQuiz",
        params: { mode: "profile", initialPhase: "dietary", source: "home" },
      }),
  });
  const scrollRef = useRef<ScrollView>(null);
  const catalogVisibility = useCatalogHomeVisibility({
    focused: isSupabaseDataSource && isFocused,
    scope: discoverFeedKey,
    viewport: scrollRef,
    stale: Boolean(supabaseDiscoveryFeed?.isFallback),
    terminal: discoverLoadError
      ? discoverFailure
      : supabaseDiscoveryFeed && !isDiscoverFeedPartial && supabaseFeedResults.length === 0
        ? "empty"
        : undefined,
  });
  useScrollToTop(scrollRef);
  const { height: screenHeight, width: screenWidth } = useWindowDimensions();
  const {
    componentSizes,
    componentRadii,
    palette,
    radii,
    reducedTransparency,
    spacing,
    semanticSpacing,
    shadows,
    colorScheme,
    typography,
  } = useHungryTheme();
  const chipInk = useChipInk();
  const discoverCardChrome = useDiscoverCardChrome();
  const insets = useSafeAreaInsets();
  const [locationHydrated, setLocationHydrated] = useState(() =>
    useLocationStore.persist.hasHydrated(),
  );
  useEffect(() => {
    if (locationHydrated) return undefined;
    return useLocationStore.persist.onFinishHydration(() => setLocationHydrated(true));
  }, [locationHydrated]);
  const discoverSectionGap = spacing[4];
  const discoverContentGap = spacing[2];
  const decisionCardGap = discoverContentGap;
  const decisionCardInnerGap = spacing[2];
  const discoverRailCardWidth = getDiscoverRailCardWidth(screenWidth);
  const decisionCardWidth = (screenWidth - semanticSpacing.screenEdge * 2 - decisionCardGap) / 2;
  const decisionCardPadding = spacing[2];
  const decisionCardIconSize = 36;
  const decisionCardIconGraphicSize = 19;
  const decisionCardLabelFontSize = Math.max(15, typography.bodySmallBold.fontSize + 1);
  const decisionCardLabelLineHeight = decisionCardLabelFontSize + spacing[1];
  // On the narrowest phones the label needs the whole button to stay on one line.
  const showDecisionIcons = screenWidth >= NARROW_SEARCH_WIDTH;
  const decisionCardLabelMaxWidth = Math.max(
    76,
    decisionCardWidth -
      decisionCardPadding * 2 -
      (showDecisionIcons ? decisionCardIconSize + decisionCardInnerGap : 0),
  );
  const bottomTabVisibleHeight =
    componentSizes.bottomTabBar + tabBarBottomPadding(insets.bottom, spacing[2]);
  // The iPhone's own tab bar floats over the page, and its automatic scroll inset misses this
  // nested ScrollView, so the page keeps the bar's height free at the bottom itself.
  const tabBarOverlap =
    Platform.OS === "ios" && FEATURE_FLAGS.nativeTabBarEnabled ? bottomTabVisibleHeight : 0;
  // The row runs from screen edge to screen edge, so a card slides off the glass instead of
  // being cut at the page margin; the first card still starts flush with the title.
  const edgeToEdgeHorizontalScrollStyle = {
    marginLeft: -semanticSpacing.screenEdge,
    width: screenWidth,
  };
  const edgeToEdgeRailContent = { paddingHorizontal: semanticSpacing.screenEdge };
  // A row inside the scroller, pulled back so the first bowl is flush with the page margin.
  const foodStyleRowStyle = {
    flexDirection: "row" as const,
    gap: spacing[2],
    marginLeft: -FOOD_STYLE_RAIL_INSET,
  };
  const profile = useProfileStore((state) => state.profile);
  const recordTasteInteraction = useProfileStore((state) => state.recordTasteInteraction);
  const isDeveloperMode = useMerchantStore((state) => state.developerMerchantMode);
  const isMerchantMode = useMerchantStore(isMerchantModeActive);
  const isUserMode = !isDeveloperMode && !isMerchantMode;

  useEffect(() => {
    const cancelWarmup = scheduleIdleWork(
      () => {
        preloadRoute(navigation, "FoodStyles");
      },
      { timeout: 1_200, fallbackDelayMs: 500 },
    );

    return cancelWarmup;
  }, [navigation, repository]);

  const setDecideForMe = useDiscoveryStore((state) => state.setDecideForMe);
  const searchIconSize = 28;
  const openSearchHome = useCallback(() => {
    trackAnalyticsEvent("discover_search_opened", { surface: "home" });
    navigation.navigate("SearchHome");
  }, [navigation]);

  const wheelCtaLabel = FEATURE_FLAGS.wheelPartyEnabled ? "With friends" : "Spin the wheel";

  const themeTints = useMemo(() => {
    const isDark = colorScheme === "dark";
    return {
      bg: palette.bg,
      text: palette.text,
      cardBg: palette.surface,
      secondaryText: palette.textSecondary,
      isDark,
    };
  }, [palette, colorScheme]);

  const isLateNightMakanVisible = isLateNightHour(currentHour);
  const areaVenueIds = useMemo(() => new Set(areaVenues.map((venue) => venue.id)), [areaVenues]);
  // Home's dish rows are meals that suit the time of day (or, without those, proper dishes); sides,
  // desserts and drinks come back only when a Dessert or Drinks chip asks for them.
  const showsNonMains = chipsAskForNonMains(deferredDiscoverChipIds);
  const feedDishById = useMemo(
    () => new Map(supabaseFeedResults.map(({ dish }) => [dish.id, dish])),
    [supabaseFeedResults],
  );
  const readBiteKind = useCallback(
    (bite: Bite) => {
      const dish = feedDishById.get(bite.dishId);
      return { name: bite.dishName, course: dish?.course, mealScore: dish?.mealScore };
    },
    [feedDishById],
  );
  const areaBites = useMemo(
    () =>
      (isSupabaseDataSource ? supabaseDiscoverBites : getDiscoverBites(repository)).filter(
        (bite) => !areaVenueIds.size || areaVenueIds.has(bite.venueId),
      ),
    [areaVenueIds, isSupabaseDataSource, repository, supabaseDiscoverBites],
  );
  const discoverBaseBites = useMemo(
    () => keepMealDishes(areaBites, readBiteKind, showsNonMains),
    [areaBites, readBiteKind, showsNonMains],
  );
  const biteDishLookup = isSupabaseDataSource ? repositoryLookup : repository;
  // The Budget rail keeps to the diner's own dish budget, as its title says.
  const userBudgetRailCeiling = resolveUserBudgetRailCeiling(profile.maxDishBudget);
  const allBiteCollections = useMemo(
    () =>
      getDiscoverBiteCollections(discoverBaseBites, biteDishLookup, getVenueHours, {
        preferBuildingId: currentPlaceId,
        budgetCeiling: userBudgetRailCeiling,
      }),
    [biteDishLookup, currentPlaceId, discoverBaseBites, getVenueHours, userBudgetRailCeiling],
  );
  const discoverDishById = useMemo(() => {
    const dishById = new Map<string, DishDetail>();
    supabaseFeedResults.forEach((result) => {
      dishById.set(result.dish.id, result.dish);
    });
    discoverBaseBites.forEach((bite) => {
      const dish = repositoryLookup.getDishById(bite.dishId);
      if (dish) {
        dishById.set(bite.dishId, dish);
      }
    });
    return dishById;
  }, [discoverBaseBites, repositoryLookup, supabaseFeedResults]);
  const getBiteDish = useCallback(
    (bite: Bite) => discoverDishById.get(bite.dishId),
    [discoverDishById],
  );
  // What the diner told Home: dishes marked "Not for me" are gone (they stay hidden for 30 days),
  // and food types they asked to see less of drop to the end of every rail.
  const foodHistoryRows = useProfileStore((state) => state.foodHistory);
  const stallHistoryRows = useStallHistoryStore((state) => state.rows);
  const recordStallSignal = useStallHistoryStore((state) => state.record);
  const stallHistory = useMemo(() => buildStallHistory(stallHistoryRows), [stallHistoryRows]);
  const stallInteractions = useStallInteractionStore((state) => state.interactions);
  // Next to try: stalls the diner keeps coming back to or saved, but has not been to yet.
  const nextToTryVenueIds = useMemo(
    () => stallHistory.likedVenueIds.filter((id) => !stallInteractions[id]?.isTried),
    [stallHistory, stallInteractions],
  );
  const mutedFoodTypes = useFeedFeedbackStore((state) => state.mutedFoodTypes);
  const favouriteFoodStyleIds = useFeedFeedbackStore((state) => state.favouriteFoodStyleIds);
  const sessionActions = useFeedFeedbackStore((state) => state.sessionActions);
  const showToast = useUIStore((state) => state.showToast);
  const isOffline = useUIStore((state) => state.isOffline);
  const dismissedDishIds = useMemo(
    () => buildFoodHistory(foodHistoryRows).dismissedDishIds,
    [foodHistoryRows],
  );
  const skippedTasteQuiz = useSessionStore((state) => state.hasSkippedTasteQuiz);
  const tasteInteractionEvents = useProfileStore((state) => state.tasteInteractionEvents);
  const preferenceStateV3 = usePreferenceV3Store(selectPreferencesOwnedBy(profile.id));
  const hasV3Preferences = useMemo(
    () => hasActivePreferenceSignals(preferenceStateV3),
    [preferenceStateV3],
  );
  const isBiteSuppressedByV3 = useCallback(
    (bite: Bite): boolean => {
      if (!hasV3Preferences) return false;
      const dish = discoverDishById.get(bite.dishId);
      const input: PreferenceDishInput = dish ?? {
        id: bite.dishId,
        name: bite.dishName,
        price: bite.price,
        priceRange: bite.price <= 6 ? "$" : bite.price <= 15 ? "$$" : "$$$",
        distanceMeters: bite.distanceMeters ?? 0,
        rating: bite.rating,
        reviewCount: bite.cravingCount,
        tasteTags: bite.tags ?? [],
        cuisineTags: [],
        tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
      };
      return isDishSuppressedByPreferenceV3(preferenceStateV3, input);
    },
    [discoverDishById, hasV3Preferences, preferenceStateV3],
  );
  const feedbackOptions = useMemo(
    () => ({
      dismissedDishIds,
      mutedFoodTypes: new Set(activeMutedFoodTypes(mutedFoodTypes).map((item) => item.foodType)),
      foodTypeOf: (dishId: string) => normalizeFoodType(discoverDishById.get(dishId)?.foodTypeTag),
    }),
    [discoverDishById, dismissedDishIds, mutedFoodTypes],
  );
  // Every rail goes through this, the feed's own dishes and the catalogue pages after them.
  const applyDinerFeedback = useCallback(
    (list: Bite[]) => {
      const options = feedbackOptions;
      const afterFeedback =
        options.dismissedDishIds.size === 0 && options.mutedFoodTypes.size === 0
          ? list
          : applyFeedbackToBites(list, options);
      return hasV3Preferences
        ? afterFeedback.filter((bite) => !isBiteSuppressedByV3(bite))
        : afterFeedback;
    },
    [feedbackOptions, hasV3Preferences, isBiteSuppressedByV3],
  );
  const discoverBiteCollections = useMemo(() => {
    return {
      quickBites: applyDinerFeedback(allBiteCollections.quickBites),
      budget: applyDinerFeedback(allBiteCollections.budget),
      editorChoice: applyDinerFeedback(allBiteCollections.editorChoice),
      trending: applyDinerFeedback(allBiteCollections.trending),
      lateNight: applyDinerFeedback(allBiteCollections.lateNight),
    };
  }, [allBiteCollections, applyDinerFeedback]);
  const unfilteredQuickBiteCards = useMemo(
    () => discoverBiteCollections.quickBites.slice(0, 6),
    [discoverBiteCollections.quickBites],
  );
  const unfilteredTrendingCards = useMemo(
    () => discoverBiteCollections.trending.slice(0, 6),
    [discoverBiteCollections.trending],
  );
  // Top rated only shows dishes that really are 4.4+; no fallback to trending,
  // so the rail hides instead of labelling lower-rated dishes as 4.4+.
  const unfilteredEditorChoiceCards = useMemo(
    () => discoverBiteCollections.editorChoice.slice(0, 6),
    [discoverBiteCollections.editorChoice],
  );
  const unfilteredBudgetCards = useMemo(
    () => discoverBiteCollections.budget.slice(0, 6),
    [discoverBiteCollections.budget],
  );
  const unfilteredLateNightCards = useMemo(
    () => discoverBiteCollections.lateNight.slice(0, 5),
    [discoverBiteCollections.lateNight],
  );
  const filterDiscoverBites = useCallback(
    (bites: Bite[]) =>
      bites.filter((bite) =>
        // A catalogue dish is not in the feed: the chips read its own card instead.
        matchesDiscoverChipSelection(getBiteDish(bite) ?? biteAsChipDish(bite), [
          bite.dishName,
          bite.venueName,
          bite.caption,
        ]),
      ),
    [getBiteDish, matchesDiscoverChipSelection],
  );
  // "Dishes near you" follows the diner's palate once they have one (home_taste_rank_v1);
  // the control arm keeps photo and feed order. The experiment is read only while Home is on
  // screen, the rail has enough dishes to reorder and there is a palate to rank by.
  const hasTasteProfile = useMemo(
    () =>
      hasV3Preferences ||
      hasTrustedTasteProfile(profile.tasteVector, {
        skippedTasteQuiz,
        signalCount: profile.recommendationSignals?.signalCount,
        negativeSignalCount: countNegativeTasteSignals(tasteInteractionEvents),
      }),
    [
      hasV3Preferences,
      profile.recommendationSignals?.signalCount,
      profile.tasteVector,
      skippedTasteQuiz,
      tasteInteractionEvents,
    ],
  );
  const tasteRankVariant = useExperimentVariant("home_taste_rank_v1", {
    enabled: isFocused && hasTasteProfile && discoverBiteCollections.quickBites.length >= 6,
  });
  const [sessionSeed, setSessionSeed] = useState(() => Math.floor(Math.random() * 1_000_000) + 1);
  // Snapshot impressions per session/refresh so recording rail impressions never re-ranks cards on screen.
  const recentImpressions = useMemo(
    () => useFeedFeedbackStore.getState().recentImpressions,

    [sessionSeed],
  );
  const usualMealTimes = useOnboardingAnswersStore((state) => state.mealTimes);
  const mealPeriod = mealPeriodForHour(currentHour);
  // Read again when Home comes back into focus: a tab can stay open from lunch to dinner.
  const [mealSlot, setMealSlot] = useState(() => getCurrentMealSlot({ usualMealTimes }));
  useEffect(() => {
    if (isFocused) setMealSlot(getCurrentMealSlot({ usualMealTimes }));
  }, [isFocused, usualMealTimes]);
  const openStateByVenueId = useMemo(() => {
    const map = new Map<string, "open" | "unknown" | "closed">();
    for (const venue of areaVenues) {
      map.set(venue.id, openStateOf(venue).status);
    }
    return map;
  }, [areaVenues]);
  // Time-of-day rows only show stalls that can serve now: Late night and Supper need the stall
  // open right now, the meal rows leave out stalls whose hours say they are closed.
  const isMealSlotStrict = mealSlot === "supper" || mealPeriod === "lateNight";
  const servesNow = useCallback(
    (venueId: string, strict: boolean) => {
      const state = openStateByVenueId.get(venueId);
      return strict ? state === "open" : state !== "closed";
    },
    [openStateByVenueId],
  );
  const { sessionLikedFamilies, sessionHiddenFamilies } = useMemo(() => {
    const liked = new Set<string>();
    const hidden = new Set<string>();
    for (const action of sessionActions) {
      const dish = discoverDishById.get(action.dishId);
      if (!dish) continue;
      const family = getFoodFamilyKey({ dishName: dish.name, foodTypeTag: dish.foodTypeTag }, dish);
      if (action.kind === "hide") {
        hidden.add(family);
      } else {
        liked.add(family);
      }
    }
    return { sessionLikedFamilies: liked, sessionHiddenFamilies: hidden };
  }, [discoverDishById, sessionActions]);
  const rankByTaste = tasteRankVariant === "taste" && hasTasteProfile;
  const distanceDecay = false;
  const endlessArea = useMemo(
    () =>
      isSupabaseDataSource
        ? {
            coordinate: {
              latitude: discoverArgs.geoCellLatitude,
              longitude: discoverArgs.geoCellLongitude,
            },
            radiusMeters: discoverArgs.radiusMeters,
          }
        : null,
    [
      discoverArgs.geoCellLatitude,
      discoverArgs.geoCellLongitude,
      discoverArgs.radiusMeters,
      isSupabaseDataSource,
    ],
  );
  const vegetarianChipOn = activeDiscoverChipIds.includes("vegetarian");
  const catalogDietaryFlags = useMemo(
    () => [
      ...new Set([
        ...(vegetarianChipOn ? ["vegetarian"] : []),
        ...(activeDiscoverChipIds.includes("halal") ? ["halal"] : []),
        ...(activeDiscoverChipIds.includes("dietary") ? profile.dietaryPreferences : []),
      ]),
    ],
    [activeDiscoverChipIds, profile.dietaryPreferences, vegetarianChipOn],
  );
  const endlessDietaryFilter = useMemo(
    () => (catalogDietaryFlags.length > 0 ? { dietaryFlags: catalogDietaryFlags } : {}),
    [catalogDietaryFlags],
  );
  const hawkerEndlessRequest = useMemo(
    () =>
      endlessArea
        ? {
            ...endlessArea,
            ...endlessDietaryFilter,
            sort: "quality" as const,
            buildingTypes: HAWKER_BUILDING_TYPES,
          }
        : null,
    [endlessArea, endlessDietaryFilter],
  );
  const budgetHawkerEndlessRequest = useMemo(
    () =>
      endlessArea
        ? {
            ...endlessArea,
            ...endlessDietaryFilter,
            sort: "quality" as const,
            buildingTypes: HAWKER_BUILDING_TYPES,
            maxPrice: userBudgetRailCeiling,
          }
        : null,
    [endlessArea, endlessDietaryFilter, userBudgetRailCeiling],
  );
  // Home shows one featured dish per stall, so the Vegetarian chip alone found almost nothing.
  // With it on, Home also reads vegetarian dishes near the diner from the catalogue (drinks are
  // left out there) and adds them to the filtered dishes (owner, 2026-12-16).
  // A diner who saved Vegetarian (or another need) sees it as the "dietary" chip, labelled with
  // that need, instead of the plain Vegetarian chip, so both ask the catalogue for those dishes.
  const vegetarianOnlyWithPrice = activeDiscoverChipIds.every(
    (id) => id === "vegetarian" || id === "cheap" || id === "dietary",
  );
  const vegetarianEndlessRequest = useMemo(
    () =>
      isSupabaseDataSource &&
      catalogDietaryFlags.length > 0 &&
      vegetarianOnlyWithPrice &&
      !needsDiscoverAreaChoice
        ? {
            coordinate: {
              latitude: discoverArgs.geoCellLatitude,
              longitude: discoverArgs.geoCellLongitude,
            },
            radiusMeters: discoverArgs.radiusMeters,
            sort: "nearby" as const,
            dietaryFlags: catalogDietaryFlags,
            ...(activeDiscoverChipIds.includes("cheap")
              ? { maxPrice: cheapChipMaxPrice(profile.maxDishBudget) }
              : {}),
          }
        : null,
    [
      activeDiscoverChipIds,
      catalogDietaryFlags,
      discoverArgs.geoCellLatitude,
      discoverArgs.geoCellLongitude,
      discoverArgs.radiusMeters,
      isSupabaseDataSource,
      needsDiscoverAreaChoice,
      profile.maxDishBudget,
      vegetarianOnlyWithPrice,
    ],
  );
  const moreVegetarian = useEndlessDishRail(vegetarianEndlessRequest);
  const vegetarianRequestKey = vegetarianEndlessRequest
    ? JSON.stringify(vegetarianEndlessRequest)
    : null;
  useEffect(() => {
    if (vegetarianRequestKey) moreVegetarian.loadMore();
    // Load the first page once per request; loadMore keeps its own guard.
  }, [vegetarianRequestKey]);
  const moreHawker = useEndlessDishRail(hawkerEndlessRequest);
  const moreBudgetHawker = useEndlessDishRail(budgetHawkerEndlessRequest);
  const seededHawkerAreaRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isFirstPageSettled || !endlessArea || seededHawkerAreaRef.current === discoverFeedKey) {
      return;
    }
    seededHawkerAreaRef.current = discoverFeedKey;
    moreHawker.loadMore();
    moreBudgetHawker.loadMore();
  }, [discoverFeedKey, endlessArea, isFirstPageSettled, moreBudgetHawker, moreHawker]);

  // A chip filters the whole nearby pool first; only then do the cards get cut to the rail size.
  const quickBitePool = useMemo(() => {
    if (!isDiscoverFiltering) return discoverBiteCollections.quickBites;
    return filterDiscoverBites(discoverBiteCollections.quickBites);
  }, [discoverBiteCollections.quickBites, filterDiscoverBites, isDiscoverFiltering]);
  // The palate Home ranks by: the saved one, nudged by what the diner did in the last half hour.
  const rankingTasteVector = useMemo(
    () =>
      applySessionShift(
        profile.tasteVector,
        sessionShift(sessionActions, profile.tasteVector, (dishId) => discoverDishById.get(dishId)),
      ),
    [discoverDishById, profile.tasteVector, sessionActions],
  );
  const likedDishSummaries = useProfileStore((state) => state.likedDishSummaries);
  const tasteClusters = useProfileStore((state) => state.tasteClusters);
  const sessionIntents = useFeedFeedbackStore((state) => state.sessionIntents);
  const snoozedDishIds = useFeedFeedbackStore((state) => state.snoozedDishIds);
  const allowSearchHistory = useUIStore((state) => state.allowSearchHistory);

  // The dishes the diner saved, tried or reviewed well. A returning diner's rails follow these
  // tags as well as the palate; cross-area likes fall back to likedDishSummaries so they persist
  // across neighborhoods.
  const likedDishes = useMemo(() => {
    const { likedDishIds } = buildFoodHistory(foodHistoryRows);
    const ids = new Set([...likedDishIds, ...profile.favouriteDishIds, ...profile.reviewedDishIds]);
    return [...ids].flatMap((dishId) => {
      const dish = discoverDishById.get(dishId);
      if (dish) return [dish];
      const summary = likedDishSummaries[dishId];
      if (!summary) return [];
      return [
        {
          id: summary.dishId,
          name: summary.name,
          venueId: "",
          venueName: "",
          buildingId: "",
          buildingName: "",
          description: "",
          price: 0,
          priceRange: "$",
          distanceMeters: 0,
          rating: 4.5,
          reviewCount: 1,
          tasteTags: [],
          cuisineTags: summary.cuisineTags,
          foodTypeTag: summary.foodTypeTag,
          dietaryFlags: [],
          tasteVector: summary.tasteVector,
          tasteConfidence: summary.tasteConfidence,
          imageUrl: "",
          imageSourceType: "local_fallback",
          mustOrder: false,
          gallery: [],
          availabilityFlags: [],
          reviews: [],
        } as unknown as DishDetail,
      ];
    });
  }, [
    discoverDishById,
    foodHistoryRows,
    likedDishSummaries,
    profile.favouriteDishIds,
    profile.reviewedDishIds,
  ]);
  // "Favourites" follows liked dishes closely, "adventurous" mixes in new food (Settings > Food openness).
  const rankingOpenness = resolveFoodOpenness(profile.tasteProfile);
  const varietySeed = useHomeVarietyStore((state) => state.seed);
  const effectiveSessionSeed = varietySeed === 0 ? 0 : sessionSeed;
  const palateOrdered = useMemo(
    () =>
      rankByTaste
        ? tasteOrderBites(quickBitePool, discoverDishById, {
            tasteVector: rankingTasteVector,
            preferBuildingId: currentPlaceId,
            likedDishes,
            openness: rankingOpenness,
            distanceDecay,
            sessionSeed: effectiveSessionSeed,
            coursePolicy: "foodFirst",
            mealPeriod,
            mealSlot,
            openStateByVenueId,
            recentImpressions,
            sessionLikedFamilies,
            sessionHiddenFamilies,
            tasteClusters,
            sessionIntents: allowSearchHistory ? sessionIntents : undefined,
            snoozedDishIds,
            preferenceStateV3,
          })
        : { bites: quickBitePool, reasons: NO_BITE_REASONS },
    [
      currentPlaceId,
      discoverDishById,
      distanceDecay,
      effectiveSessionSeed,
      likedDishes,
      mealPeriod,
      mealSlot,
      openStateByVenueId,
      preferenceStateV3,
      quickBitePool,
      rankByTaste,
      rankingOpenness,
      rankingTasteVector,
      recentImpressions,
      sessionHiddenFamilies,
      sessionIntents,
      sessionLikedFamilies,
      snoozedDishIds,
      tasteClusters,
      allowSearchHistory,
    ],
  );
  // Stalls the diner's follows loved lately: their own Home rail, and a capped lift (two dishes)
  // in the rail above with a reason naming who.
  const isSignedIn = useSessionStore((state) => state.isAuthenticated);
  // People you follow: Home's weekly board card waits for at least one.
  const followedCount = useSocialStore(
    (state) => Object.values(state.followedUserIds).filter(Boolean).length,
  );
  const [networkReloadKey, setNetworkReloadKey] = useState(0);
  const networkPicks = useNetworkStallPicks(
    isUserMode && isSignedIn && FEATURE_FLAGS.followConnectionsEnabled,
    networkReloadKey,
  );
  const rankedTasteOrdered = useMemo(
    () => boostNetworkBites(palateOrdered.bites, palateOrdered.reasons, networkPicks),
    [networkPicks, palateOrdered],
  );
  useImplicitSignalCollector();
  const homeSlateId = useMemo(
    () => `home-${discoverFeedKey}-${effectiveSessionSeed}`,
    [discoverFeedKey, effectiveSessionSeed],
  );
  useEffect(() => {
    if (rankedTasteOrdered.bites.length === 0) return;
    recordSlateImpressions({
      slateId: homeSlateId,
      surface: "home",
      items: rankedTasteOrdered.bites.slice(0, 12).map((bite, position) => ({
        dishId: bite.dishId,
        position,
        tasteConfidence: discoverDishById.get(bite.dishId)?.tasteConfidence ?? bite.tasteConfidence,
      })),
    });
  }, [discoverDishById, homeSlateId, rankedTasteOrdered.bites]);
  const recommendRailPool = useCallback(
    (bites: readonly Bite[], coursePolicy: CoursePolicy = "foodFirst") =>
      recommendBites(bites, discoverDishById, {
        tasteVector: rankingTasteVector,
        preferBuildingId: currentPlaceId,
        likedDishes,
        openness: rankingOpenness,
        enableDistanceDecay: false,
        sessionSeed: effectiveSessionSeed,
        coursePolicy,
        mealPeriod,
        mealSlot,
        openStateByVenueId,
        recentImpressions,
        sessionLikedFamilies,
        sessionHiddenFamilies,
        tasteClusters,
        sessionIntents: allowSearchHistory ? sessionIntents : undefined,
        snoozedDishIds,
        reserveFresh: false,
      }).bites,
    [
      currentPlaceId,
      discoverDishById,
      effectiveSessionSeed,
      likedDishes,
      mealPeriod,
      mealSlot,
      openStateByVenueId,
      rankingOpenness,
      rankingTasteVector,
      recentImpressions,
      sessionHiddenFamilies,
      sessionIntents,
      sessionLikedFamilies,
      snoozedDishIds,
      tasteClusters,
      allowSearchHistory,
    ],
  );
  // Each visit deals the same ranked dishes a little differently, and what was shown last time
  // moves down, so Home is not the same every time (homeVariety.ts). The seed holds all visit;
  // explicit refreshes switch to strict unseen-first rotation (Instagram-style seen-state suppression).
  const varietyAvoidIds = useHomeVarietyStore((state) => state.avoidIds);
  const refreshEpoch = useHomeVarietyStore((state) => state.refreshEpoch);
  const varietyAvoid = useMemo(() => new Set(varietyAvoidIds), [varietyAvoidIds]);
  const varyBites = useCallback(
    (bites: readonly Bite[]) => {
      if (varietySeed === 0 || bites.length < 2) return [...bites];
      if (refreshEpoch > 0) {
        return rotateFreshOrder(bites, (bite) => bite.dishId, {
          seed: varietySeed,
          seenOrder: varietyAvoidIds,
        });
      }
      return varyOrder(bites, (bite) => bite.dishId, { seed: varietySeed, avoid: varietyAvoid });
    },
    [refreshEpoch, varietyAvoid, varietyAvoidIds, varietySeed],
  );
  // Preserve objective review-count / rating order on initial load; on explicit refresh, rotate
  // through unseen qualified dishes first so Most reviewed & Top rated also feel fresh.
  const trendingPool = useMemo(() => {
    const base = isDiscoverFiltering
      ? filterDiscoverBites(discoverBiteCollections.trending)
      : discoverBiteCollections.trending;
    return refreshEpoch > 0 ? varyBites(base) : base;
  }, [
    discoverBiteCollections.trending,
    filterDiscoverBites,
    isDiscoverFiltering,
    refreshEpoch,
    varyBites,
  ]);
  const editorChoicePool = useMemo(() => {
    const base = isDiscoverFiltering
      ? filterDiscoverBites(discoverBiteCollections.editorChoice)
      : discoverBiteCollections.editorChoice;
    return refreshEpoch > 0 ? varyBites(base) : base;
  }, [
    discoverBiteCollections.editorChoice,
    filterDiscoverBites,
    isDiscoverFiltering,
    refreshEpoch,
    varyBites,
  ]);
  const budgetPool = useMemo(
    () =>
      varyBites(
        recommendRailPool(
          isDiscoverFiltering
            ? filterDiscoverBites(discoverBiteCollections.budget)
            : discoverBiteCollections.budget,
        ),
      ),
    [
      discoverBiteCollections.budget,
      filterDiscoverBites,
      isDiscoverFiltering,
      recommendRailPool,
      varyBites,
    ],
  );
  const lateNightPool = useMemo(
    () =>
      varyBites(
        recommendRailPool(
          (isDiscoverFiltering
            ? filterDiscoverBites(discoverBiteCollections.lateNight)
            : discoverBiteCollections.lateNight
          ).filter((bite) => servesNow(bite.venueId, true)),
        ),
      ),
    [
      discoverBiteCollections.lateNight,
      filterDiscoverBites,
      isDiscoverFiltering,
      recommendRailPool,
      servesNow,
      varyBites,
    ],
  );
  const tasteOrdered = useMemo(
    () => ({ bites: varyBites(rankedTasteOrdered.bites), reasons: rankedTasteOrdered.reasons }),
    [rankedTasteOrdered, varyBites],
  );
  // A dish shows in the first rail (top to bottom) it qualifies for, not in all of them.
  const [quickBiteCards, pickedTrendingCards, editorChoiceCards, budgetCards, lateNightCards] =
    useMemo(
      () =>
        pickRailsWithoutRepeats(
          [
            { bites: tasteOrdered.bites, max: 6, keepWhenThin: true },
            { bites: trendingPool, max: TRENDING_LIST_ROWS },
            { bites: editorChoicePool, max: 6 },
            { bites: budgetPool, max: 6 },
            { bites: lateNightPool, max: 5 },
          ],
          isDiscoverFiltering ? 1 : MIN_DISCOVER_RAIL_ITEMS,
        ),
      [
        budgetPool,
        editorChoicePool,
        isDiscoverFiltering,
        lateNightPool,
        tasteOrdered.bites,
        trendingPool,
      ],
    );
  // The main rail keeps its dishes when it is thin, so "Most reviewed" yields the ones both would
  // show; with fewer than a rail's worth left it is hidden rather than repeat the first rail.
  const trendingCards = useMemo(
    () =>
      quickBiteCards.length >= (isDiscoverFiltering ? 1 : MIN_DISCOVER_RAIL_ITEMS)
        ? dropDishesShownElsewhere(
            pickedTrendingCards,
            quickBiteCards,
            isDiscoverFiltering ? 1 : MIN_DISCOVER_RAIL_ITEMS,
          )
        : pickedTrendingCards,
    [isDiscoverFiltering, pickedTrendingCards, quickBiteCards],
  );
  // A coming-back diner after a long gap gets a new deal; leaving Home starts the gap's clock.
  useEffect(() => {
    if (!isFocused) return undefined;
    useHomeVarietyStore.getState().beginVisit();
    return () => useHomeVarietyStore.getState().endVisit();
  }, [isFocused]);
  // What is on the rails now is remembered, so next visit it moves down and other dishes lead.
  const shownInOtherRails = useMemo(
    () =>
      new Set([
        ...quickBiteCards.map((bite) => bite.dishId),
        ...trendingCards.map((bite) => bite.dishId),
        ...editorChoiceCards.map((bite) => bite.dishId),
        ...budgetCards.map((bite) => bite.dishId),
        ...lateNightCards.map((bite) => bite.dishId),
      ]),
    [budgetCards, editorChoiceCards, lateNightCards, quickBiteCards, trendingCards],
  );
  const topPicksHeroBites = useMemo(
    () => tasteOrdered.bites.filter((bite) => !shownInOtherRails.has(bite.dishId)),
    [shownInOtherRails, tasteOrdered.bites],
  );
  const shownDishIdsKey = [
    ...topPicksHeroBites.slice(0, 3),
    ...trendingCards,
    ...quickBiteCards,
    ...editorChoiceCards,
    ...budgetCards,
    ...lateNightCards,
  ]
    .map((bite) => bite.dishId)
    .join("\u001f");
  useEffect(() => {
    if (!isFocused || !shownDishIdsKey) return;
    useHomeVarietyStore.getState().recordShown(shownDishIdsKey.split("\u001f"));
  }, [isFocused, shownDishIdsKey]);
  // Live builds read the names of saved and reviewed dishes in one batched call (at most 200).
  const familiarDishIdsKey = [
    ...new Set([...profile.favouriteDishIds, ...profile.reviewedDishIds]),
  ].join("\u001f");
  const [liveFamiliarDishNames, setLiveFamiliarDishNames] = useState<readonly string[]>([]);
  useEffect(() => {
    const dishIds = familiarDishIdsKey ? familiarDishIdsKey.split("\u001f").slice(0, 200) : [];
    if (!isSupabaseDataSource || dishIds.length === 0) {
      setLiveFamiliarDishNames([]);
      return;
    }
    let isActive = true;
    void getHungryService()
      .discovery.getItemDetails({ dishIds, stallIds: [] })
      .then((rows) => {
        if (!isActive) return;
        setLiveFamiliarDishNames(
          rows.flatMap((row) => (row.dishId && row.name ? [row.name.toLowerCase()] : [])),
        );
      })
      .catch((error) => {
        // Only the order of Hawker classics depends on it.
        reportError(error, { surface: "discover_home_familiar_dishes" });
      });
    return () => {
      isActive = false;
    };
  }, [familiarDishIdsKey, isSupabaseDataSource]);
  const familiarDishNames = useMemo(
    () =>
      isSupabaseDataSource
        ? liveFamiliarDishNames
        : [...profile.favouriteDishIds, ...profile.reviewedDishIds].flatMap((dishId) => {
            const name = repositoryLookup.getDishById(dishId)?.name;
            return name ? [name.toLowerCase()] : [];
          }),
    [
      isSupabaseDataSource,
      liveFamiliarDishNames,
      profile.favouriteDishIds,
      profile.reviewedDishIds,
      repositoryLookup,
    ],
  );
  // Two rails that follow the diner: what suits this time of day, and more of a dish they saved or
  // reviewed. Both skip dishes the rails above already show, and hide when fewer than a rail's worth
  // remain.
  const personalRailMin = isDiscoverFiltering ? 1 : MIN_DISCOVER_RAIL_ITEMS;
  // The server already picked meals for this hour; otherwise the dish name decides.
  const mealRailPool = useMemo(
    () =>
      (mealPeriod !== "lateNight" && hasMealPicks(tasteOrdered.bites.map(readBiteKind))
        ? tasteOrdered.bites
        : bitesForMealPeriod(tasteOrdered.bites, mealPeriod)
      ).filter((bite) => servesNow(bite.venueId, isMealSlotStrict)),
    [isMealSlotStrict, mealPeriod, readBiteKind, servesNow, tasteOrdered.bites],
  );
  const mealRailCards = useMemo(() => {
    const shown = [
      ...pickedTrendingCards,
      ...quickBiteCards,
      ...editorChoiceCards,
      ...budgetCards,
      ...lateNightCards,
    ];
    return dropDishesShownElsewhere(
      // More than a rail's worth: the row above shows the same picks first.
      mealRailPool.slice(0, 18),
      shown,
      personalRailMin,
    ).slice(0, 6);
  }, [
    budgetCards,
    editorChoiceCards,
    lateNightCards,
    mealRailPool,
    personalRailMin,
    pickedTrendingCards,
    quickBiteCards,
  ]);
  const similarRail = useMemo(() => {
    const shown = [
      ...pickedTrendingCards,
      ...quickBiteCards,
      ...editorChoiceCards,
      ...budgetCards,
      ...lateNightCards,
      ...mealRailCards,
    ];
    for (const dishName of familiarDishNames) {
      const cards = dropDishesShownElsewhere(
        bitesLikeDish(tasteOrdered.bites, dishName),
        shown,
        personalRailMin,
      ).slice(0, 6);
      if (cards.length >= personalRailMin) return { dishName, cards };
    }
    return null;
  }, [
    budgetCards,
    editorChoiceCards,
    familiarDishNames,
    lateNightCards,
    mealRailCards,
    personalRailMin,
    pickedTrendingCards,
    quickBiteCards,
    tasteOrdered.bites,
  ]);
  // Each row opens on the cards above and, as it is scrolled, shows more of what suits it from the
  // same feed (Netflix style); a dish never repeats inside one row.
  const biteKey = (bite: Bite) => bite.id;
  const withChips = (bites: Bite[]) => (isDiscoverFiltering ? filterDiscoverBites(bites) : bites);
  // What the first screen of any row already shows: a row's tail never repeats it.
  const firstPageIds = useMemo(
    () =>
      new Set(
        [
          ...trendingCards,
          ...quickBiteCards,
          ...editorChoiceCards,
          ...budgetCards,
          ...lateNightCards,
          ...mealRailCards,
          ...(similarRail?.cards ?? []),
        ].map(biteKey),
      ),
    [
      budgetCards,
      editorChoiceCards,
      lateNightCards,
      mealRailCards,
      quickBiteCards,
      similarRail,
      trendingCards,
    ],
  );
  const railTail = useCallback(
    (first: Bite[], candidates: Bite[]) =>
      first.length
        ? appendRailTail(
            first,
            candidates.filter((bite) => !firstPageIds.has(bite.id)),
            biteKey,
          )
        : first,
    [firstPageIds],
  );
  const trendingRailCards = useMemo(
    () => railTail(trendingCards, trendingPool),
    [railTail, trendingCards, trendingPool],
  );
  const quickBiteRailCards = useMemo(
    () => railTail(quickBiteCards, tasteOrdered.bites),
    [quickBiteCards, railTail, tasteOrdered.bites],
  );
  const editorChoiceRailCards = useMemo(
    () => railTail(editorChoiceCards, editorChoicePool),
    [editorChoiceCards, editorChoicePool, railTail],
  );
  const budgetRailCards = useMemo(
    () => railTail(budgetCards, budgetPool),
    [budgetCards, budgetPool, railTail],
  );
  const lateNightRailCards = useMemo(
    () => railTail(lateNightCards, lateNightPool),
    [lateNightCards, lateNightPool, railTail],
  );
  // Past the feed's own dishes, the near-you, top rated and budget rows keep going with catalogue
  // dishes from around here, page by page as the diner scrolls (off while chips filter Home).
  const nearbyEndlessRequest = useMemo(
    () =>
      endlessArea ? { ...endlessArea, ...endlessDietaryFilter, sort: "quality" as const } : null,
    [endlessArea, endlessDietaryFilter],
  );
  const topRatedEndlessRequest = useMemo(
    () =>
      endlessArea ? { ...endlessArea, ...endlessDietaryFilter, sort: "quality" as const } : null,
    [endlessArea, endlessDietaryFilter],
  );
  const budgetEndlessRequest = useMemo(
    () =>
      endlessArea
        ? {
            ...endlessArea,
            ...endlessDietaryFilter,
            sort: "quality" as const,
            maxPrice: userBudgetRailCeiling,
          }
        : null,
    [endlessArea, endlessDietaryFilter, userBudgetRailCeiling],
  );
  const mealEndlessRequest = useMemo(
    () =>
      endlessArea
        ? {
            ...endlessArea,
            ...endlessDietaryFilter,
            sort: "quality" as const,
            foodKeywords: [...MEAL_SLOT_META[mealSlot].keywords],
          }
        : null,
    [endlessArea, endlessDietaryFilter, mealSlot],
  );
  const similarEndlessRequest = useMemo(
    () =>
      endlessArea && similarRail
        ? {
            ...endlessArea,
            ...endlessDietaryFilter,
            sort: "quality" as const,
            foodKeywords: [similarRail.dishName],
          }
        : null,
    [endlessArea, endlessDietaryFilter, similarRail],
  );
  const moreNearby = useEndlessDishRail(nearbyEndlessRequest);
  const moreTopRated = useEndlessDishRail(topRatedEndlessRequest);
  const moreBudget = useEndlessDishRail(budgetEndlessRequest);
  const moreTrending = useEndlessDishRail(topRatedEndlessRequest);
  const moreMeal = useEndlessDishRail(mealEndlessRequest);
  const moreLateNight = useEndlessDishRail(nearbyEndlessRequest);
  const moreSimilar = useEndlessDishRail(similarEndlessRequest);

  const appendRankedPagesTail = useCallback(
    (
      rail: Bite[],
      pages: readonly (readonly Bite[])[],
      coursePolicy: CoursePolicy = "foodFirst",
    ) => {
      if (!pages.length) return rail;
      const filteredPages = pages.flatMap((rawPage) => {
        // Food-first rows keep catalogue sides, desserts and drinks out unless a chip asks for them.
        const page =
          coursePolicy === "foodFirst" && !showsNonMains
            ? rawPage.filter((bite) => isMainDish({ name: bite.dishName }))
            : rawPage;
        const chipFiltered = isDiscoverFiltering ? filterDiscoverBites([...page]) : page;
        const kept = applyDinerFeedback([...chipFiltered]);
        if (feedbackOptions.mutedFoodTypes.size === 0) return [kept];
        // Each part is ranked by itself, so food the diner wants less of stays at the page's end.
        return [
          kept.filter((bite) => !isMutedBite(bite, feedbackOptions)),
          kept.filter((bite) => isMutedBite(bite, feedbackOptions)),
        ];
      });
      return appendRankedPages(rail, filteredPages, discoverDishById, {
        tasteVector: rankingTasteVector,
        preferBuildingId: currentPlaceId,
        likedDishes,
        openness: rankingOpenness,
        enableDistanceDecay: false,
        sessionSeed,
        coursePolicy,
        mealPeriod,
        recentImpressions,
        sessionLikedFamilies,
        preferenceStateV3,
      });
    },
    [
      applyDinerFeedback,
      currentPlaceId,
      discoverDishById,
      feedbackOptions,
      filterDiscoverBites,
      isDiscoverFiltering,
      likedDishes,
      mealPeriod,
      preferenceStateV3,
      rankingOpenness,
      rankingTasteVector,
      recentImpressions,
      sessionLikedFamilies,
      sessionSeed,
      showsNonMains,
    ],
  );
  const quickBiteOrderedPages = useStablePageOrder(
    [
      { id: "hawker", pages: moreHawker.pages },
      { id: "nearby", pages: moreNearby.pages },
    ],
    `${discoverFeedKey}:${activeDiscoverChipSignature}:${sessionSeed}`,
  );
  const quickBiteEndlessCards = useMemo(
    () => appendRankedPagesTail(quickBiteRailCards, quickBiteOrderedPages, "foodFirst"),
    [appendRankedPagesTail, quickBiteOrderedPages, quickBiteRailCards],
  );
  const editorChoiceEndlessCards = useMemo(
    () =>
      appendRankedPagesTail(
        editorChoiceRailCards,
        // The row promises 4.4+ with >= 3 reviews, so catalogue dishes below that stay out of it.
        moreTopRated.pages.map((page) =>
          page.filter(
            (bite) =>
              bite.rating >= TOP_RATED_MIN_RATING && bite.cravingCount >= TOP_RATED_MIN_REVIEWS,
          ),
        ),
        "foodFirst",
      ),
    [appendRankedPagesTail, editorChoiceRailCards, moreTopRated.pages],
  );
  const budgetOrderedPages = useStablePageOrder(
    [
      {
        id: "hawker",
        pages: moreBudgetHawker.pages.map((page) =>
          page.filter((bite) => bite.price > 0 && bite.price <= userBudgetRailCeiling),
        ),
      },
      {
        id: "budget",
        pages: moreBudget.pages.map((page) =>
          page.filter((bite) => bite.price > 0 && bite.price <= userBudgetRailCeiling),
        ),
      },
    ],
    `${discoverFeedKey}:${activeDiscoverChipSignature}:${sessionSeed}:${userBudgetRailCeiling}`,
  );
  const budgetEndlessCards = useMemo(
    () => appendRankedPagesTail(budgetRailCards, budgetOrderedPages, "foodFirst"),
    [appendRankedPagesTail, budgetOrderedPages, budgetRailCards],
  );
  const trendingEndlessCards = useMemo(
    () =>
      appendRankedPagesTail(
        trendingRailCards,
        moreTrending.pages.map((page) => page.filter((bite) => bite.cravingCount > 0)),
        "foodFirst",
      ),
    [appendRankedPagesTail, moreTrending.pages, trendingRailCards],
  );
  const mealRailPagedCards = useMemo(
    () =>
      railTail(
        mealRailCards,
        tasteOrdered.bites.filter(
          (bite) =>
            matchesMealSlot(bite, discoverDishById.get(bite.dishId), mealSlot) &&
            servesNow(bite.venueId, isMealSlotStrict),
        ),
      ),
    [
      discoverDishById,
      isMealSlotStrict,
      mealRailCards,
      mealSlot,
      railTail,
      servesNow,
      tasteOrdered.bites,
    ],
  );
  const mealRailEndlessCards = useMemo(
    () =>
      appendRankedPagesTail(
        mealRailPagedCards,
        moreMeal.pages.map((page) =>
          page.filter((bite) => {
            if (!matchesMealSlot(bite, discoverDishById.get(bite.dishId), mealSlot)) return false;
            return servesNow(bite.venueId, isMealSlotStrict);
          }),
        ),
        "foodFirst",
      ),
    [
      appendRankedPagesTail,
      discoverDishById,
      isMealSlotStrict,
      mealRailPagedCards,
      mealSlot,
      moreMeal.pages,
      servesNow,
    ],
  );
  // The extra pages are nearby dishes with no hours check of their own, so only stalls known to be
  // open right now carry on the Late night row.
  const lateNightEndlessCards = useMemo(
    () =>
      appendRankedPagesTail(
        lateNightRailCards,
        moreLateNight.pages.map((page) => page.filter((bite) => servesNow(bite.venueId, true))),
        "foodFirst",
      ),
    [appendRankedPagesTail, lateNightRailCards, moreLateNight.pages, servesNow],
  );
  const similarRailPagedCards = useMemo(
    () =>
      similarRail
        ? railTail(similarRail.cards, bitesLikeDish(tasteOrdered.bites, similarRail.dishName))
        : [],
    [railTail, similarRail, tasteOrdered.bites],
  );
  const similarRailEndlessCards = useMemo(
    () => appendRankedPagesTail(similarRailPagedCards, moreSimilar.pages, "foodFirst"),
    [appendRankedPagesTail, moreSimilar.pages, similarRailPagedCards],
  );
  const foodOpenness = profile.tasteProfile?.foodOpenness;
  const unfilteredPopularFoodStyleItems = useMemo(
    () =>
      orderHawkerClassics(POPULAR_FOOD_STYLES, {
        openness: foodOpenness,
        isFamiliar: (style) =>
          familiarDishNames.some((name) => name.includes(style.query.toLowerCase())),
      })
        .map((style) => {
          const normalizedQuery = style.query.toLowerCase();
          const dish =
            areaDishPool.find((candidate) =>
              candidate.name.toLowerCase().includes(normalizedQuery),
            ) ?? (style.dishId ? repositoryLookup.getDishById(style.dishId) : undefined);
          const image = getDiscoverCardImage(dish ? getDishImageCandidates(dish) : []);
          return {
            ...style,
            imageSource: image.imageUrl ? { uri: image.imageUrl } : style.imageSource,
            imageUrl: image.imageUrl || undefined,
            dish,
          };
        })
        .filter((style): style is PopularFoodStyleItemData => Boolean(style.imageSource)),
    [areaDishPool, familiarDishNames, foodOpenness, repositoryLookup],
  );
  const popularFoodStyleItems = useMemo(
    () =>
      putFavouritesFirst(
        isDiscoverFiltering
          ? unfilteredPopularFoodStyleItems.filter((style) => {
              // A classic stays when any dish of that kind nearby passes the filters.
              const query = style.query.toLowerCase();
              const candidates = areaDishPool.filter((dish) =>
                dish.name.toLowerCase().includes(query),
              );
              return (candidates.length ? candidates : [style.dish]).some((dish) =>
                matchesDiscoverChipSelection(dish, [style.label, style.query]),
              );
            })
          : unfilteredPopularFoodStyleItems,
        favouriteFoodStyleIds,
      ),
    [
      areaDishPool,
      favouriteFoodStyleIds,
      isDiscoverFiltering,
      matchesDiscoverChipSelection,
      unfilteredPopularFoodStyleItems,
    ],
  );
  const isWaitingForPopularFoodStyles = !isDiscoverFiltering && popularFoodStyleItems.length === 0;
  const showPopularFoodSkeleton = useDelayedLoadingSkeleton(isWaitingForPopularFoodStyles);
  const showPopularFoodFilterSkeleton = isPopularFoodFilterPending;
  // Skeletons cover the first read and a new area. A pull-to-refresh of the same area keeps the
  // cards on screen until the new ones land.
  const showInitialDiscoverSkeleton =
    isSupabaseDataSource &&
    isSupabaseDiscoveryFeedLoading &&
    (supabaseDiscoveryFeed === null || loadedDiscoverFeedKey !== discoverFeedKey);
  const savedResultsLabel = isSupabaseDiscoveryFeedLoading
    ? "Showing saved results. Updating now."
    : "Showing saved results. Tap to retry.";
  const shouldShowPopularFoodSkeleton =
    showPopularFoodSkeleton || showPopularFoodFilterSkeleton || showInitialDiscoverSkeleton;
  const showDiscoverFilterRailSkeleton =
    showPopularFoodFilterSkeleton || showInitialDiscoverSkeleton;
  // Empty rails collapse instead of each showing its own "nothing found" block; a filter that
  // matches nothing shows one page-level empty state instead. Horizontal rails need a few
  // dishes to look like a rail, so they wait for MIN_DISCOVER_RAIL_ITEMS (one dish is enough
  // once a filter has narrowed them).
  const shouldRenderDiscoverRail = (count: number, minItems = 1) =>
    showDiscoverFilterRailSkeleton || count >= (isDiscoverFiltering ? 1 : minItems);
  const unfilteredAreaStallCards = useMemo(() => {
    if (isSupabaseDataSource) {
      // A stall can have two meal picks and the feed's own dish; the first is its best.
      const dishesByVenueId = new Map<string, DishDetail>();
      for (const { dish } of supabaseFeedResults) {
        if (!dishesByVenueId.has(dish.venueId)) dishesByVenueId.set(dish.venueId, dish);
      }
      return supabaseFeedVenues.map((venue) => {
        const building =
          areaBuildings.find((item) => item.id === venue.buildingId) ??
          ({
            id: venue.buildingId || `area-${discoverLocationLabel}`,
            name: discoverLocationLabel,
            type: "hawker_centre",
            coordinate: {
              latitude: discoverLocationLatitude,
              longitude: discoverLocationLongitude,
            },
            floors: [],
            venueCount: supabaseFeedVenues.length,
            isClosedToday: false,
            heroDishId: venue.topDishId,
          } satisfies BuildingSummary);
        return { building, venue, topDish: dishesByVenueId.get(venue.id) };
      });
    }

    return areaBuildings
      .map((building) => {
        const venues = repositoryLookup.listVenuesByBuilding(building.id);
        const venue = venues[0];
        const topDish = venue ? repositoryLookup.getDishById(venue.topDishId) : undefined;
        return venue ? { building, venue, topDish } : null;
      })
      .filter(Boolean) as {
      building: BuildingSummary;
      venue: VenueSummary;
      topDish: DishDetail | undefined;
    }[];
  }, [
    areaBuildings,
    discoverLocationLabel,
    discoverLocationLatitude,
    discoverLocationLongitude,
    isSupabaseDataSource,
    repositoryLookup,
    supabaseFeedResults,
    supabaseFeedVenues,
  ]);
  const allAreaStallCards = useMemo(() => {
    const filteredCards = isDiscoverFiltering
      ? unfilteredAreaStallCards.filter(({ venue, topDish }) =>
          matchesDiscoverChipSelection(topDish, [venue.name]),
        )
      : unfilteredAreaStallCards;

    const nearestChainCards = dedupeNearestVenueCandidates(
      filteredCards,
      (card) => card.venue,
      (card) => card.venue.distanceMeters ?? card.topDish?.distanceMeters,
    );

    // Stalls in the viewer's own building lead; the rest of the area follows once they run out.
    const isInCurrentPlace = (card: (typeof nearestChainCards)[number]) =>
      Boolean(currentPlaceId) && card.venue.buildingId === currentPlaceId;
    const sorted = [...nearestChainCards].sort((a, b) => {
      const placeOrder = Number(isInCurrentPlace(b)) - Number(isInCurrentPlace(a));
      if (placeOrder !== 0) return placeOrder;
      // Open first, then the best near-and-good stall; closed ones follow the open ones.
      return compareHomeStalls(a, b);
    });
    // New stalls (few reviews) get slots 4, 11, 18... so well-reviewed stalls do not hold the list.
    return reserveFreshSlots(
      sorted,
      (card) => isUnprovenStall(card) && !isStallClosed(card.venue),
      freshSlotsFor(rankingOpenness),
    );
    // currentHour re-sorts when Home comes back into focus: open stalls change with the clock.
  }, [
    currentHour,
    currentPlaceId,
    isDiscoverFiltering,
    matchesDiscoverChipSelection,
    rankingOpenness,
    unfilteredAreaStallCards,
  ]);
  // Stalls whose menus are not in yet (no top dish): with some menus nearby they fold into one
  // row under the stalls that have them; with none, the list stays flat under a single note
  // (home_cold_start_v1; the control arm says "Menu coming soon" on every row).
  const menuLessStallCount = allAreaStallCards.filter((card) => !card.topDish).length;
  const coldStartVariant = useExperimentVariant("home_cold_start_v1", {
    enabled: isFocused && menuLessStallCount > 0,
  });
  const isColdStartGrouped = coldStartVariant === "grouped" && menuLessStallCount > 0;
  const foldMenuLessStalls = isColdStartGrouped && menuLessStallCount < allAreaStallCards.length;
  const listedAreaStallCards = useMemo(
    () =>
      foldMenuLessStalls ? allAreaStallCards.filter((card) => card.topDish) : allAreaStallCards,
    [allAreaStallCards, foldMenuLessStalls],
  );
  const foldedStallCards = useMemo(
    () => (foldMenuLessStalls ? allAreaStallCards.filter((card) => !card.topDish) : []),
    [allAreaStallCards, foldMenuLessStalls],
  );
  // With fewer than a rail's worth of dishes nearby, the classics stand in for the empty
  // rails: they open search for that dish across Singapore.
  const popularFoodTitle =
    coldStartVariant === "grouped" &&
    !isDiscoverFiltering &&
    !showInitialDiscoverSkeleton &&
    quickBiteCards.length < MIN_DISCOVER_RAIL_ITEMS
      ? "Popular dishes in Singapore"
      : "Hawker classics";
  const [isMenuLessGroupOpen, setIsMenuLessGroupOpen] = useState(false);
  const areaStallCards = useMemo(
    () => listedAreaStallCards.slice(0, DISCOVER_STALL_INITIAL_VISIBLE_COUNT),
    [listedAreaStallCards],
  );
  const handleToggleMenuLessGroup = useCallback(() => {
    if (!isMenuLessGroupOpen) {
      trackAnalyticsEvent("home_cold_start_group_opened", {
        surface: "home",
        count: foldedStallCards.length,
      });
    }
    setIsMenuLessGroupOpen((open) => !open);
  }, [foldedStallCards.length, isMenuLessGroupOpen]);
  const isLiveFeedUnavailable =
    isSupabaseDataSource &&
    supabaseFeedVenues.length === 0 &&
    (discoverFailure === "network" ||
      discoverFailure === "timeout" ||
      discoverFailure === "server");
  useEffect(() => {
    if (isLiveFeedUnavailable) onLiveFeedUnavailable?.();
  }, [isLiveFeedUnavailable, onLiveFeedUnavailable]);
  // Content a diner can act on is on screen (not the first skeleton or an error).
  const hasDiscoverContent = isSupabaseDataSource
    ? !showInitialDiscoverSkeleton &&
      supabaseDiscoveryFeed !== null &&
      !isLiveFeedUnavailable &&
      supabaseFeedVenues.length > 0
    : true;
  // The read has ended with something for Home itself to show: stalls, "no stalls here", or its
  // own error with Try again. The offline page waits for this, so it can never hang on a retry.
  const hasLiveFeedSettled =
    isSupabaseDataSource &&
    !isLiveFeedUnavailable &&
    (hasDiscoverContent ||
      discoverLoadError ||
      (supabaseDiscoveryFeed !== null &&
        !isSupabaseDiscoveryFeedLoading &&
        !isDiscoverFeedPartial));
  useEffect(() => {
    if (hasLiveFeedSettled) onLiveFeedReady?.();
  }, [hasLiveFeedSettled, onLiveFeedReady]);
  // "See all" opens QuickBites, which release-01 core-only builds do not register.
  const canOpenDiscoverCollection = !FEATURE_FLAGS.release01CoreOnly;
  // The launch-area distance is from its anchor, so omit it when the diner has no location.
  const trendingListBites = useMemo(
    () =>
      needsDiscoverAreaChoice
        ? trendingEndlessCards.map((bite) => ({ ...bite, distanceMeters: undefined }))
        : trendingEndlessCards,
    [needsDiscoverAreaChoice, trendingEndlessCards],
  );
  // One home_viewed per visit, once there is content to look at: the denominator the Home
  // experiments divide by.
  const homeViewedSentRef = useRef(false);
  const hasAnyDish = trendingCards.length + quickBiteCards.length > 0;
  useEffect(() => {
    if (!isFocused) {
      homeViewedSentRef.current = false;
      return;
    }
    if (!hasDiscoverContent || showDiscoverFilterRailSkeleton || homeViewedSentRef.current) return;
    homeViewedSentRef.current = true;
    trackAnalyticsEvent("home_viewed", {
      surface: "home",
      has_dishes: hasAnyDish,
      stalls: areaStallCards.length,
    });
    // areaStallCards.length is the first-paint count; later reveals do not start a new visit.
  }, [hasAnyDish, hasDiscoverContent, isFocused, showDiscoverFilterRailSkeleton]);
  const areaStallImpressionSentRef = useRef(false);
  const areaStallCount = areaStallCards.length;
  useEffect(() => {
    if (!isFocused) {
      areaStallImpressionSentRef.current = false;
      return;
    }
    if (
      showDiscoverFilterRailSkeleton ||
      areaStallCount === 0 ||
      areaStallImpressionSentRef.current
    ) {
      return;
    }
    areaStallImpressionSentRef.current = true;
    trackAnalyticsEvent("discover_rail_impression", {
      surface: "home",
      rail: "area_stalls",
      count: areaStallCount,
    });
  }, [areaStallCount, isFocused, showDiscoverFilterRailSkeleton]);
  const discoverAreaCountLabel = isSupabaseDataSource
    ? getDiscoverAreaCountLabel({
        isFallback: Boolean(supabaseDiscoveryFeed?.isFallback),
        // A partial feed supplies only a lower bound until the exact count arrives.
        isFeedLoaded: supabaseDiscoveryFeed !== null,
        isFirstPageOnly: isDiscoverFeedPartial || isDiscoverFeedFirstPageOnly,
        feedVenueCount: supabaseFeedVenues.length,
        feedLimit: DISCOVER_FEED_LIMIT,
        rpcCount: areaVenueCount,
      })
    : String(areaVenues.length);
  const shownCountLabel = discoverAreaCountLabel;
  // Cards of the current place sort first, so they are the leading run of the list.
  const placeStallCardCount = currentPlaceId
    ? areaStallCards.filter(({ venue }) => venue.buildingId === currentPlaceId).length
    : 0;
  const trendingAreaPhrase =
    currentPlace && trendingCards.some((bite) => bite.buildingId === currentPlace.id)
      ? `in ${currentPlace.name}`
      : discoverAreaPhrase;
  // Inside a mall: "For you" ranks its dishes by the diner's palate, "What's here" lists its stalls.
  const inMallMode = isUserMode && Boolean(currentPlace);
  const forYouPicks = useMemo(() => {
    if (!inMallMode) return [];
    const picks = rankForYou(
      areaDishPool.filter(
        (dish) =>
          !dismissedDishIds.has(dish.id) &&
          (!hasV3Preferences || !isDishSuppressedByPreferenceV3(preferenceStateV3, dish)),
      ),
      {
        tasteVector: profile.tasteVector,
        dietaryFlags: profile.dietaryPreferences,
        maxDishBudget: profile.maxDishBudget,
        preferBuildingId: currentPlaceId,
        profileTrusted: hasTasteProfile,
        likedDishes,
        reserveFresh: true,
        openness: rankingOpenness,
        mealSlot,
        openStateByVenueId,
      },
    );
    return isDiscoverFiltering
      ? picks.filter((pick) => matchesDiscoverChipSelection(pick.dish))
      : picks;
  }, [
    areaDishPool,
    currentPlaceId,
    dismissedDishIds,
    hasTasteProfile,
    hasV3Preferences,
    inMallMode,
    isDiscoverFiltering,
    likedDishes,
    matchesDiscoverChipSelection,
    mealSlot,
    openStateByVenueId,
    preferenceStateV3,
    rankingOpenness,
    profile.dietaryPreferences,
    profile.maxDishBudget,
    profile.tasteVector,
  ]);
  // The dishes the Vegetarian (or saved needs) chip reads from the catalogue get a row of their
  // own at the top of Home, nearest first; in a mall or food centre, that place's dishes first.
  const { dietaryNearbyCards, dietaryNearbyMealCount } = useMemo(() => {
    if (!vegetarianEndlessRequest)
      return { dietaryNearbyCards: [] as Bite[], dietaryNearbyMealCount: 0 };
    // Some menus list one dish twice ("Veggie Delite" and "Veggie Delite(TM)"): show it once a stall.
    const seen = new Set<string>();
    const bites = applyDinerFeedback(moreVegetarian.bites).filter((bite) => {
      if (isDrinkBite(bite)) return false;
      const key = `${bite.venueId}:${bite.dishName.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const mealCount = bites.filter(isLunchOrDinnerBite).length;
    const maybeRotate = (list: Bite[]) => (refreshEpoch > 0 ? varyBites(list) : list);
    if (!inMallMode) {
      return {
        dietaryNearbyCards: maybeRotate(mixMealsFirst(bites)),
        dietaryNearbyMealCount: mealCount,
      };
    }
    const here = bites.filter((bite) => bite.buildingId === currentPlaceId);
    const nearby = bites.filter((bite) => bite.buildingId !== currentPlaceId);
    return {
      dietaryNearbyCards: [
        ...maybeRotate(mixMealsFirst(here)),
        ...maybeRotate(mixMealsFirst(nearby)),
      ],
      dietaryNearbyMealCount: mealCount,
    };
  }, [
    applyDinerFeedback,
    currentPlaceId,
    inMallMode,
    moreVegetarian.bites,
    refreshEpoch,
    varyBites,
    vegetarianEndlessRequest,
  ]);

  const currentVisibleDishIds = useMemo(
    () => [
      ...new Set(
        [
          ...topPicksHeroBites.slice(0, 3),
          ...quickBiteCards,
          ...mealRailCards,
          ...(similarRail?.cards ?? []),
          ...dietaryNearbyCards.slice(0, 6),
          ...trendingCards,
          ...editorChoiceCards,
          ...budgetCards,
          ...lateNightCards,
        ]
          .map((bite) => bite.dishId)
          .filter(Boolean),
      ),
    ],
    [
      budgetCards,
      dietaryNearbyCards,
      editorChoiceCards,
      lateNightCards,
      mealRailCards,
      quickBiteCards,
      similarRail,
      topPicksHeroBites,
      trendingCards,
    ],
  );
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const manualRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollOffsetYRef = useRef(0);
  const stickySearchThresholdRef = useRef(64);
  const isSearchBarStickyRef = useRef(false);
  const [isSearchBarSticky, setIsSearchBarSticky] = useState(false);

  useEffect(() => {
    return () => {
      if (manualRefreshTimerRef.current) {
        clearTimeout(manualRefreshTimerRef.current);
      }
    };
  }, []);

  const handleRefreshDiscover = useCallback(
    (_source: "pull" | "topPicks" | "tab") => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setIsManualRefreshing(true);
      if (manualRefreshTimerRef.current) {
        clearTimeout(manualRefreshTimerRef.current);
      }
      manualRefreshTimerRef.current = setTimeout(() => {
        setIsManualRefreshing(false);
      }, 450);

      useFeedFeedbackStore.getState().recordRailImpressions(currentVisibleDishIds);
      useHomeVarietyStore.getState().reshuffle(currentVisibleDishIds);
      setSessionSeed((seed) => seed + 1);
      setNetworkReloadKey((key) => key + 1);
      void reloadDiscover();
    },
    [currentVisibleDishIds, reloadDiscover],
  );

  // Instagram-style active-tab tap: when already at top of Home, tapping the Home tab refreshes dishes.
  useEffect(() => {
    if (!isFocused) return undefined;
    const tabNav = navigation as unknown as {
      addListener?: (event: string, cb: () => void) => () => void;
    };
    if (typeof tabNav.addListener !== "function") return undefined;
    return tabNav.addListener("tabPress", () => {
      if (
        scrollOffsetYRef.current <= 24 &&
        varietySeed !== 0 &&
        !isManualRefreshing &&
        !isDiscoverRefreshing
      ) {
        handleRefreshDiscover("tab");
      }
    });
  }, [
    handleRefreshDiscover,
    isDiscoverRefreshing,
    isFocused,
    isManualRefreshing,
    navigation,
    varietySeed,
  ]);
  // The nearest dishes for a need can be mostly cakes and drinks (a bakery next door), which the
  // row leaves out: keep reading pages until it has enough proper dishes or has read a few pages.
  useEffect(() => {
    if (!vegetarianEndlessRequest || !moreVegetarian.hasMore || moreVegetarian.isLoadingMore)
      return;
    if (moreVegetarian.pages.length === 0) return;
    if (dietaryNearbyMealCount >= DIETARY_ROW_MIN_MEALS) return;
    if (moreVegetarian.pages.length >= DIETARY_ROW_MAX_PAGES) return;
    moreVegetarian.loadMore();
  }, [dietaryNearbyMealCount, moreVegetarian, vegetarianEndlessRequest]);
  const hereStalls = useMemo<HereStall[]>(() => {
    if (!inMallMode) return [];
    const dishesByVenueId = new Map<string, DishDetail[]>();
    for (const dish of areaDishPool) {
      const list = dishesByVenueId.get(dish.venueId);
      if (list) list.push(dish);
      else dishesByVenueId.set(dish.venueId, [dish]);
    }
    return unfilteredAreaStallCards
      .filter((card) => card.venue.buildingId === currentPlaceId)
      .map((card) => ({
        venue: card.venue,
        topDish: card.topDish,
        dishes: dishesByVenueId.get(card.venue.id) ?? (card.topDish ? [card.topDish] : []),
      }))
      .flatMap((stall) => {
        if (!isDiscoverFiltering) return [stall];
        // A stall stays when one of its dishes passes the chips, and lists only those.
        const dishes = stall.dishes.filter((dish) =>
          matchesDiscoverChipSelection(dish, [stall.venue.name]),
        );
        return dishes.length ? [{ ...stall, dishes }] : [];
      });
  }, [
    areaDishPool,
    currentPlaceId,
    inMallMode,
    isDiscoverFiltering,
    matchesDiscoverChipSelection,
    unfilteredAreaStallCards,
  ]);
  // The mall's own menus may not be in yet; then "For you" holds dishes from around it and says so.
  const forYouTitle =
    currentPlace && forYouPicks.some((pick) => pick.dish.buildingId === currentPlaceId)
      ? `For you at ${currentPlace.name}`
      : "For you nearby";
  // Inside a mall: the nearest stalls that are not in it, so Home also shows what is around.
  const stallsAroundPlace = useMemo(
    () =>
      inMallMode
        ? unfilteredAreaStallCards
            .filter((card) => card.venue.buildingId !== currentPlaceId)
            .slice(0, 8)
        : [],
    [currentPlaceId, inMallMode, unfilteredAreaStallCards],
  );
  // More to browse than the stalls in one building: sections about the diner and the moment (Just
  // for you, this hour or Late night, Popular in the area, pinned dishes, New and worth a try),
  // never a kind of food, and the malls and hawker centres around. A stall sits in one section
  // only and never repeats the main rail.
  const setManualSelection = useLocationStore((state) => state.setManualSelection);
  const categorySections = useMemo(() => {
    const byId = new Map(unfilteredPopularFoodStyleItems.map((item) => [item.id, item]));
    return buildHomeSections(allAreaStallCards, {
      hour: currentHour,
      maxSections: 3,
      favourites: favouriteFoodStyleIds.flatMap((id) => {
        const item = byId.get(id);
        return item ? [{ id: item.id, label: item.label, query: item.query }] : [];
      }),
      familiarNames: familiarDishNames,
      // Inside a mall the stall list is not shown ("What's here" lists every stall instead), so
      // the sections may hold the mall's stalls, led by them; only "More near" is not repeated.
      excludeVenueIds: new Set(
        (inMallMode ? stallsAroundPlace : areaStallCards).map((card) => card.venue.id),
      ),
      compare: compareHomeStalls,
      isOpenNow: (card) => openStateOf(card.venue).status === "open",
      palate: rankingTasteVector,
      palateTrusted: hasTasteProfile,
      avoidSpicy: chipContext.avoidSpicy,
      preferBuildingId: inMallMode ? currentPlaceId : undefined,
      openness: rankingOpenness,
      mealTimes: usualMealTimes,
      stallScores: stallHistory.scores,
      hiddenVenueIds: stallHistory.hiddenVenueIds,
      lastViewedVenueId: stallHistory.recentVenueIds[0],
      nextToTryVenueIds,
      // More than a row opens on: the rest show as the diner scrolls along it.
      perSection: RAIL_POOL_SIZE / 2,
      claimLimit: STALL_RAIL_FIRST_PAGE,
    });
  }, [
    stallHistory,
    nextToTryVenueIds,
    usualMealTimes,
    allAreaStallCards,
    areaStallCards,
    chipContext.avoidSpicy,
    currentHour,
    currentPlaceId,
    familiarDishNames,
    favouriteFoodStyleIds,
    hasTasteProfile,
    inMallMode,
    rankingOpenness,
    rankingTasteVector,
    stallsAroundPlace,
    unfilteredPopularFoodStyleItems,
  ]);
  // Filters already on when Home opens lead the row, so none is hidden off screen. The order then
  // stays put while the diner taps.
  const [openingChipIds] = useState(activeDiscoverChipIds);
  // Chips that fit this diner now, with the foods they know (had, or pinned) first.
  const sortedChips = useMemo(() => {
    const byId = new Map(unfilteredPopularFoodStyleItems.map((item) => [item.id, item]));
    const knownKinds = kindsOfNames([
      ...familiarDishNames,
      ...favouriteFoodStyleIds.flatMap((id) => {
        const item = byId.get(id);
        return item ? [`${item.label} ${item.query}`] : [];
      }),
    ]);
    const fitted = fitChipsToDiner(baseChips, { ...chipContext, knownKinds });
    const chosenFirst = new Set<string>(openingChipIds);
    return [
      ...fitted.filter((chip) => chosenFirst.has(chip.id)),
      ...fitted.filter((chip) => !chosenFirst.has(chip.id)),
    ];
  }, [
    baseChips,
    chipContext,
    familiarDishNames,
    favouriteFoodStyleIds,
    openingChipIds,
    unfilteredPopularFoodStyleItems,
  ]);
  const directoriesLatitude = discoverLocationLatitude ?? HOME_LAUNCH_AREA.coordinate.latitude;
  const directoriesLongitude = discoverLocationLongitude ?? HOME_LAUNCH_AREA.coordinate.longitude;
  const directoriesAreaKey = `${directoriesLatitude}:${directoriesLongitude}`;
  const [loadedDirectories, setLoadedDirectories] = useState<{
    areaKey: string;
    places: CatalogPlace[];
  }>();
  // After a move, the last area's places are not "near you": wait for the new ones.
  const catalogDirectories =
    loadedDirectories?.areaKey === directoriesAreaKey
      ? loadedDirectories.places
      : EMPTY_CATALOG_PLACES;
  const loadedDirectoriesKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isSupabaseDataSource || isOffline) {
      loadedDirectoriesKeyRef.current = null;
      setLoadedDirectories(undefined);
      return;
    }
    if (!isFocused || !isFirstPageSettled) return;
    const requestKey = `${directoriesAreaKey}:${networkReloadKey}`;
    if (loadedDirectoriesKeyRef.current === requestKey) return;
    let active = true;
    void getCatalogRawService()
      .listPlaces({
        coordinate: {
          latitude: directoriesLatitude,
          longitude: directoriesLongitude,
        },
        radiusMeters: 3000,
        limit: 20,
      })
      .then((places) => {
        if (active) {
          loadedDirectoriesKeyRef.current = requestKey;
          setLoadedDirectories({ areaKey: directoriesAreaKey, places });
        }
      })
      .catch((error: unknown) => {
        if (active) reportError(error, { screen: "DiscoverHome", action: "load_food_directories" });
      });
    return () => {
      active = false;
    };
  }, [
    directoriesAreaKey,
    directoriesLatitude,
    directoriesLongitude,
    isFirstPageSettled,
    isFocused,
    isOffline,
    isSupabaseDataSource,
    networkReloadKey,
  ]);

  // Each building is named by its stalls' own address, not the area the diner is in.
  const nearbyPlaces = useMemo(() => {
    if (isDiscoverFiltering) return [];
    // A building the area list knows has its own name; otherwise the card's building is only a
    // stand-in named after the area the diner is in, which is not where the stall is.
    const knownBuildingIds = new Set(areaBuildings.map((item) => item.id));
    const feedPlaces = groupNearbyPlaces<PlaceBuilding>(
      unfilteredAreaStallCards.flatMap(({ building, venue, topDish }) => {
        const name =
          cleanPlaceName(venue.buildingName) ||
          (knownBuildingIds.has(building.id) ? cleanPlaceName(building.name) : "");
        return name
          ? [
              {
                building: {
                  id: building.id,
                  name,
                  imageUrl: venue.imageUrl,
                },
                venue,
                topDish,
              },
            ]
          : [];
      }),
      currentPlaceId,
      unfilteredAreaStallCards.length,
    );
    if (!catalogDirectories.length) return feedPlaces;
    const images = new Map(feedPlaces.map(({ building }) => [building.id, building]));
    return catalogDirectories.map((place) => ({
      building: { ...images.get(place.id), id: place.id, name: place.name },
      stallCount: place.venueCount,
      distanceMeters: place.distanceMeters,
    }));
  }, [
    areaBuildings,
    catalogDirectories,
    currentPlaceId,
    isDiscoverFiltering,
    unfilteredAreaStallCards,
  ]);
  const prefetchAreaStall = (
    venue: (typeof areaStallCards)[number]["venue"],
    topDish: (typeof areaStallCards)[number]["topDish"],
  ) => {
    prefetchStallDetail(venue.id, repository);
    if (topDish?.id) {
      prefetchDishDetail(topDish.id, repository);
    }
    // Called on press-in only: start the stall page's own reads.
    prefetchStallPage(venue.id);
  };
  // `position` is the stall's place in its list, for the card-opened event.
  const openAreaStall = (venue: (typeof areaStallCards)[number]["venue"], position: number) => {
    trackAnalyticsEvent("discover_card_opened", {
      surface: "home",
      rail: "area_stalls",
      kind: "stall",
      position,
    });
    if (isUserMode) {
      markCatalogTap("stall", venue.id);
      navigation.navigate("StallDetail", { venueId: venue.id, prefill: stallPrefillFrom(venue) });
      return;
    }

    navigation.navigate("MapZoomedIn", {
      buildingId: venue.buildingId,
    });
  };
  // One row of the stall list.
  const renderAreaStallRow = (
    { building, venue, topDish }: (typeof areaStallCards)[number],
    position: number,
  ) => (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`Open ${venue.name} ${isUserMode ? "details" : "in map zoomed view"}`}
      onPressIn={() => prefetchAreaStall(venue, topDish)}
      onPress={() => openAreaStall(venue, position)}
      style={[
        discoverCardChrome.stallRowShell,
        // Closed stalls are dimmed, not hidden: they still open.
        { opacity: isStallClosed(venue) ? 0.7 : 1 },
      ]}
    >
      <DiscoverStallThumbnail venue={venue} />
      <View style={discoverCardChrome.stallRowText}>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: spacing[2],
          }}
        >
          <AppText
            variant="bodySmall"
            style={{ fontWeight: "800", color: themeTints.text, flexShrink: 1 }}
            numberOfLines={1}
          >
            {venue.name}
          </AppText>
          {topDish && topDish.reviewCount > 0 ? (
            <Badge
              label={topDish.rating.toFixed(1)}
              accessibilityLabel={`Rated ${topDish.rating.toFixed(1)}`}
              icon={() => <RatingStar size={11} />}
              style={{ flexShrink: 0 }}
            />
          ) : null}
        </View>
        <AppText variant="micro" style={{ color: themeTints.secondaryText }} numberOfLines={1}>
          {[getStallRowOpenLabel(venue)].filter(Boolean).join(" · ")}
        </AppText>
        {/* Where to walk to: the building and unit get a line of their own so
            the building is never the part that is cut off. */}
        <AppText variant="micro" style={{ color: themeTints.secondaryText }} numberOfLines={1}>
          {[stallBuildingLabel(venue, building), venue.unitNumber].filter(Boolean).join(" · ")}
        </AppText>
        {topDish ? (
          topDish.reviewCount === 0 ? (
            <AppText variant="micro" tone="accent" numberOfLines={1}>
              Be the first to review
            </AppText>
          ) : null
        ) : isColdStartGrouped ? null : (
          <AppText variant="micro" style={{ color: themeTints.secondaryText }} numberOfLines={1}>
            Menu coming soon
          </AppText>
        )}
      </View>
      <AppSymbol name="chevronRight" color={palette.textMuted} size={20} />
    </PressableScale>
  );
  // Filters that leave nothing anywhere on the page get one explanation and one way out,
  // not an empty block per section.
  const isDietaryOnlyFilter =
    deferredDiscoverChipIds.length === 1 && deferredDiscoverChipIds[0] === "dietary";
  const filteredEmptyBody = isDietaryOnlyFilter
    ? `Nothing nearby is confirmed ${describeDietaryNeeds(profile.dietaryPreferences)} yet. More menus are on the way.`
    : "Try removing a filter.";
  const filteredEmptyCtaLabel = isDietaryOnlyFilter ? "Show all dishes" : "Clear filters";
  const isFilteredPageEmpty =
    isDiscoverFiltering &&
    !isSupabaseDiscoveryFeedLoading &&
    !discoverLoadError &&
    !inMallMode &&
    !showDiscoverFilterRailSkeleton &&
    popularFoodStyleItems.length === 0 &&
    trendingCards.length === 0 &&
    quickBiteCards.length === 0 &&
    editorChoiceCards.length === 0 &&
    budgetCards.length === 0 &&
    (!isLateNightMakanVisible || lateNightCards.length === 0) &&
    dietaryNearbyCards.length === 0 &&
    areaStallCards.length === 0;
  // No chips on and the read worked, but nothing is listed around here: say so and offer a move.
  const isAreaEmpty =
    isSupabaseDataSource &&
    !isDiscoverFiltering &&
    !inMallMode &&
    !showDiscoverFilterRailSkeleton &&
    !isLiveFeedUnavailable &&
    !discoverLoadError &&
    hasLiveFeedSettled &&
    supabaseFeedVenues.length === 0;
  const openAreaPicker = () =>
    navigation.navigate("OnboardingStack", {
      screen: "ManualLocationPicker",
      params: { mode: "settings" },
    });
  const handleDecideForMe = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    trackAnalyticsEvent("decide_for_me_triggered", {
      surface: "discover",
      location_granted: locationPermission === "granted",
      radius_m: decideInitialRadiusMeters(),
    });
    // Straight to the swipe deck, picked with the same effective location as this feed.
    setDecideForMe(undefined);
    navigation.navigate("DecideForMeResult", { surface: "discover" });
  };

  const buildActiveSearchFilterParams = useCallback(() => {
    const filterIds: string[] = [];
    if (catalogDietaryFlags.includes("halal") || activeDiscoverChipIds.includes("halal")) {
      filterIds.push("Halal");
    }
    if (
      catalogDietaryFlags.includes("vegetarian") ||
      activeDiscoverChipIds.includes("vegetarian")
    ) {
      filterIds.push("Vegetarian");
    }
    if (catalogDietaryFlags.includes("vegan")) {
      filterIds.push("Vegan");
    }
    if (activeDiscoverChipIds.includes("cheap")) {
      filterIds.push(resolveUserQuickBudget(profile.maxDishBudget).filterId);
    }
    if (activeDiscoverChipIds.includes("western")) filterIds.push("Western");
    if (activeDiscoverChipIds.includes("noodles")) filterIds.push("Noodles");
    if (activeDiscoverChipIds.includes("rice")) filterIds.push("Rice");
    return {
      ...(filterIds.length > 0 ? { initialFilter: filterIds.join(",") } : {}),
      ...(inMallMode && currentPlace
        ? { placeId: currentPlace.id, placeName: currentPlace.name }
        : {}),
    };
  }, [activeDiscoverChipIds, catalogDietaryFlags, currentPlace, inMallMode, profile.maxDishBudget]);

  const handleFoodStylePress = useCallback(
    (item: PopularFoodStyleItemData) => {
      navigation.navigate("SearchResults", {
        browseMode: "dishes",
        initialQuery: item.query,
        ...buildActiveSearchFilterParams(),
        // Discover records the taste signal below; the results grid must not repeat it or
        // save a chip tap as a recent search.
        source: "discover_chip",
      });

      scheduleIdleWork(
        () => {
          recordTasteInteraction({
            type: "search_query",
            surface: "discover",
            dish: item.dish,
            dishId: item.dishId,
            query: item.query,
            chipId: item.id,
            buttonId: "popular_right_now",
          });
        },
        { timeout: 500, fallbackDelayMs: 80 },
      );
    },
    [buildActiveSearchFilterParams, navigation, recordTasteInteraction],
  );

  // Holding a popular dish pins it to the front of the row, or unpins it. No card: the star
  // on the button and a haptic say it happened.
  const toggleFoodStyleFavourite = useCallback((item: PopularFoodStyleItemData) => {
    const { favouriteFoodStyleIds: pinned, toggleFavouriteFoodStyle } =
      useFeedFeedbackStore.getState();
    toggleFavouriteFoodStyle(item.id);
    trackAnalyticsEvent(
      pinned.includes(item.id) ? "home_food_style_unfavourited" : "home_food_style_favourited",
      { surface: "home", food_style: item.id },
    );
  }, []);

  const prefetchFoodStyle = useCallback(
    (item: PopularFoodStyleItemData) => {
      prefetchImages([item.imageUrl], 1);
      if (item.dish?.id) {
        prefetchDishDetail(item.dish.id, repository);
        prefetchStallDetail(item.dish.venueId, repository);
      }
    },
    [repository],
  );
  // A press starts the results page's first request, so it opens with it on its way. The page
  // itself is never preloaded: mounted unseen it would count a search nobody made.
  const pressInFoodStyle = useCallback(
    (item: PopularFoodStyleItemData) => {
      prefetchFoodStyle(item);
      const { initialFilter, placeId } = buildActiveSearchFilterParams();
      // Inside a mall the page asks for that place only, which this request cannot match.
      if (placeId) return;
      const { coordinate } = getEffectiveLocation(useLocationStore.getState());
      prefetchOpeningResults({
        text: item.query,
        category: initialFilter,
        coordinate: {
          latitude: roundCoordinate(coordinate.latitude),
          longitude: roundCoordinate(coordinate.longitude),
        },
        mode: "dishes",
      });
    },
    [buildActiveSearchFilterParams, prefetchFoodStyle],
  );

  useEffect(() => {
    const cancelPrefetch = scheduleIdleWork(
      () => {
        unfilteredPopularFoodStyleItems.slice(0, 4).forEach(prefetchFoodStyle);
      },
      { timeout: 700, fallbackDelayMs: 160 },
    );

    return () => {
      cancelPrefetch();
    };
  }, [prefetchFoodStyle, unfilteredPopularFoodStyleItems]);

  const prefetchBiteCard = useCallback(
    (bite: Bite) => {
      prefetchDishDetail(bite.dishId, repository);
      prefetchStallDetail(bite.venueId, repository);
      preloadRoute(navigation, "DishDetail", { dishId: bite.dishId });
      // A press also starts the dish page's own read (once, within the press budget).
      prefetchDishPage(bite.dishId, bite.venueId);
    },
    [navigation, repository],
  );

  const openBiteDish = useCallback(
    (bite: Bite, buttonId: string) => {
      const biteDish = getBiteDish(bite);
      const pos = rankedTasteOrdered.bites.findIndex((b) => b.dishId === bite.dishId);
      setLastOpenedSlateContext({
        slateId: homeSlateId,
        surface: "home",
        dishId: bite.dishId,
        position: pos >= 0 ? pos : 0,
        tasteConfidenceTier: resolveConfidenceTier(
          biteDish?.tasteConfidence ?? bite.tasteConfidence,
        ),
        rankingVersion: RANKING_VERSION,
      });
      markCatalogTap("dish", bite.dishId);
      navigation.navigate("DishDetail", {
        dishId: bite.dishId,
        source: "home",
        prefill: dishPrefillFrom(
          biteDish ?? {
            name: bite.dishName,
            imageUrl: bite.photoUrl,
            venueId: bite.venueId,
            venueName: bite.venueName,
          },
        ),
      });
      scheduleIdleWork(
        () => {
          recordTasteInteraction({
            type: "dish_result_click",
            surface: "discover",
            dish: biteDish,
            dishId: bite.dishId,
            buttonId,
          });
        },
        { timeout: 500, fallbackDelayMs: 80 },
      );
    },
    [getBiteDish, homeSlateId, navigation, rankedTasteOrdered.bites, recordTasteInteraction],
  );

  const openDiscoverCollection = useCallback(
    (collection: keyof typeof discoverBiteCollections) => {
      trackAnalyticsEvent("discover_see_all_tapped", { surface: "home", collection });
      const railByCollection = {
        quickBites: {
          seedBites: quickBiteEndlessCards,
          reasons: tasteOrdered.reasons,
          endlessRequest: nearbyEndlessRequest,
        },
        editorChoice: {
          seedBites: editorChoiceEndlessCards,
          reasons: NO_BITE_REASONS,
          endlessRequest: topRatedEndlessRequest,
        },
        budget: {
          seedBites: budgetEndlessCards,
          reasons: NO_BITE_REASONS,
          endlessRequest: budgetEndlessRequest,
        },
        trending: {
          seedBites: trendingEndlessCards,
          reasons: NO_BITE_REASONS,
          endlessRequest: topRatedEndlessRequest,
        },
        lateNight: {
          seedBites: lateNightEndlessCards,
          reasons: NO_BITE_REASONS,
          endlessRequest: nearbyEndlessRequest,
        },
      }[collection];
      const handoffKey = saveRailHandoff({
        collection,
        seedBites: railByCollection.seedBites,
        reasons: railByCollection.reasons,
        sessionSeed,
        endlessRequest: railByCollection.endlessRequest,
      });
      // Same area as the rail the viewer was looking at, not a fresh GPS read.
      navigation.navigate("QuickBites", {
        collection,
        latitude: discoverLocationLatitude,
        longitude: discoverLocationLongitude,
        handoffKey,
      });
    },
    [
      budgetEndlessCards,
      budgetEndlessRequest,
      discoverLocationLatitude,
      discoverLocationLongitude,
      editorChoiceEndlessCards,
      lateNightEndlessCards,
      navigation,
      nearbyEndlessRequest,
      quickBiteEndlessCards,
      sessionSeed,
      tasteOrdered.reasons,
      topRatedEndlessRequest,
      trendingEndlessCards,
    ],
  );

  const openMealCollection = useCallback(
    (targetMealPeriod: "breakfast" | "lunch" | "teaTime" | "dinner" | "supper") => {
      trackAnalyticsEvent("discover_see_all_tapped", {
        surface: "home",
        collection: targetMealPeriod,
      });
      const handoffKey = saveRailHandoff({
        collection: "quickBites",
        mealPeriod: targetMealPeriod,
        seedBites: mealRailEndlessCards,
        reasons: tasteOrdered.reasons,
        sessionSeed,
        endlessRequest: mealEndlessRequest,
      });
      navigation.navigate("QuickBites", {
        collection: "quickBites",
        mealPeriod: targetMealPeriod,
        latitude: discoverLocationLatitude,
        longitude: discoverLocationLongitude,
        handoffKey,
      });
    },
    [
      discoverLocationLatitude,
      discoverLocationLongitude,
      mealEndlessRequest,
      mealRailEndlessCards,
      navigation,
      sessionSeed,
      tasteOrdered.reasons,
    ],
  );

  const openDishSearch = useCallback(
    (query: string) => {
      trackAnalyticsEvent("discover_see_all_tapped", { surface: "home", collection: "similar" });
      navigation.navigate("SearchResults", {
        browseMode: "dishes",
        initialQuery: query,
        source: "discover_chip",
      });
    },
    [navigation],
  );

  const prefetchBiteCollectionRoute = useCallback(
    (collection: keyof typeof discoverBiteCollections) => {
      prefetchImages(
        discoverBiteCollections[collection].map((bite) => bite.photoUrl),
        5,
      );
    },
    [discoverBiteCollections],
  );

  useEffect(() => {
    const leadingBites = [
      ...unfilteredQuickBiteCards.slice(0, 3),
      ...unfilteredTrendingCards.slice(0, 3),
      ...unfilteredEditorChoiceCards.slice(0, 2),
    ];
    prefetchImages(
      leadingBites.map((bite) => bite.photoUrl),
      8,
    );
  }, [unfilteredEditorChoiceCards, unfilteredQuickBiteCards, unfilteredTrendingCards]);

  const discoverRailLayout = useMemo<DiscoverRailLayout>(
    () => ({
      contentGap: discoverContentGap,
      screenWidth,
    }),
    [discoverContentGap, screenWidth],
  );
  // Omit distances when the launch area is a default instead of a location the diner picked.
  const getBiteLabel = useCallback(
    (bite: Bite) =>
      buildBiteLabel(needsDiscoverAreaChoice ? { ...bite, distanceMeters: undefined } : bite),
    [needsDiscoverAreaChoice],
  );
  const openBiteOptions = useCallback(
    async (bite: Bite) => {
      const dish = getBiteDish(bite);
      const foodType = normalizeFoodType(dish?.foodTypeTag);
      const choice = await askChoice({
        title: bite.dishName,
        message: "Tell Hungry what to change.",
        options: [
          { id: "hide", label: "Not for me" },
          ...(foodType ? [{ id: "less", label: `Show less ${foodType}` }] : []),
        ],
      });
      if (choice === "hide") {
        recordTasteInteraction({
          type: "dismissed",
          surface: "discover",
          dish,
          dishId: bite.dishId,
          buttonId: "home_not_for_me",
        });
        trackAnalyticsEvent("home_dish_hidden", { surface: "home", dish_id: bite.dishId });
        showToast({ message: `Hidden. You won't see ${bite.dishName} for 30 days.` });
      } else if (choice === "less" && foodType) {
        useFeedFeedbackStore.getState().muteFoodType(foodType);
        trackAnalyticsEvent("home_food_type_muted", { surface: "home", food_type: foodType });
        showToast({ message: `You'll see less ${foodType} for 30 days.` });
      }
    },
    [getBiteDish, recordTasteInteraction, showToast],
  );
  const discoverRailProps = {
    canSeeAll: canOpenDiscoverCollection,
    isLoading: showDiscoverFilterRailSkeleton,
    isVisible: isFocused,
    layout: discoverRailLayout,
    onBiteOptions: openBiteOptions,
    onOpenBite: openBiteDish,
    onPrefetchBite: prefetchBiteCard,
    onPrefetchCollection: prefetchBiteCollectionRoute,
    onSeeAll: openDiscoverCollection,
  };

  // Keep the established ordering for the area and review rails.
  const spotlightCandidateVenues = useMemo(() => {
    const merged = [
      ...allAreaStallCards.map((card) => card.venue),
      ...areaVenues,
      ...allDiscoverVenues,
    ];
    return Array.from(new Map(merged.map((venue) => [venue.id, venue])).values());
  }, [allAreaStallCards, allDiscoverVenues, areaVenues]);
  const spotlightStalls = usePhotoRichStallSpotlight({
    venues: spotlightCandidateVenues,
    dietaryPreferences: profile.dietaryPreferences,
    repositoryLookup,
    isSupabaseDataSource,
    feedKey: discoverFeedKey,
    // Saved requirements turn on the dietary chip automatically. The selector
    // enforces those requirements on every photo, including when the chip is off.
    enabled: hasDiscoverContent && deferredDiscoverChipIds.every((id) => id === "dietary"),
    omitDistance: needsDiscoverAreaChoice,
    limit: 5,
  });
  const featuredStallsSection =
    !showInitialDiscoverSkeleton && spotlightStalls.length > 0 ? (
      <StallSpotlightSection
        items={spotlightStalls}
        cardWidth={screenWidth - semanticSpacing.screenEdge * 2}
        onOpenDish={(dish) => {
          markCatalogTap("dish", dish.id);
          navigation.navigate("DishDetail", {
            dishId: dish.id,
            source: "home",
            prefill: dishPrefillFrom(dish),
          });
        }}
        onOpenVenue={(item) => {
          markCatalogTap("stall", item.venue.id);
          navigation.navigate("StallDetail", {
            venueId: item.venue.id,
            prefill: stallPrefillFrom(item.venue),
          });
        }}
        onPrefetchVenue={(item) => {
          prefetchStallDetail(item.venue.id, repository);
          prefetchStallPage(item.venue.id);
          preloadRoute(navigation, "StallDetail", { venueId: item.venue.id });
        }}
      />
    ) : null;
  const showNearYouRail = shouldRenderDiscoverRail(quickBiteCards.length);
  const personalFirst = !inMallMode && rankByTaste && showNearYouRail;
  const railResetScope = `${discoverFeedKey}:${activeDiscoverChipSignature}:${sessionSeed}`;
  // An area the diner picked by hand is named: they may be nowhere near it.
  const pickedAreaPhrase = hasManualAreaPick ? discoverAreaPhrase : "near you";
  const dietaryNearbyRail =
    dietaryNearbyCards.length > 0 ? (
      <DiscoverBiteRail
        {...discoverRailProps}
        rail="quickBites"
        resetKey={`dietaryNearby:${railResetScope}`}
        title={`${describeDietaryNeeds(catalogDietaryFlags)} dishes ${pickedAreaPhrase}`}
        seeAllLabel={`See all ${describeDietaryNeeds(catalogDietaryFlags)} dishes ${pickedAreaPhrase}`}
        cards={dietaryNearbyCards}
        // See all opens the dish list with the same dietary filter, not the nearby dishes list.
        onSeeAll={() => {
          const filters = Object.entries(DIETARY_FILTER_FLAGS)
            .filter(([, flag]) => flag && catalogDietaryFlags.includes(flag))
            .map(([label]) => label);
          // The chips narrowed this row too (Under S$, Rice...), so they go along.
          const chipFilters = buildActiveSearchFilterParams().initialFilter?.split(",") ?? [];
          const allFilters = [...new Set([...filters, ...chipFilters])];
          navigation.navigate("SearchResults", {
            browseMode: "dishes",
            ...(allFilters.length ? { initialFilter: allFilters.join(",") } : {}),
            source: "discover_chip",
          });
        }}
        onReachEnd={moreVegetarian.loadMore}
        hasMore={moreVegetarian.hasMore}
        isLoadingMore={moreVegetarian.isLoadingMore}
        initialCount={RAIL_PAGE_SIZE}
        variant="rating"
        buttonId="dietary_nearby_bite_card"
        getCardLabel={getBiteLabel}
      />
    ) : null;
  const nearYouRail = showNearYouRail ? (
    <DiscoverBiteRail
      {...discoverRailProps}
      rail="quickBites"
      resetKey={`quickBites:${railResetScope}`}
      title={
        needsDiscoverAreaChoice
          ? `Dishes in ${HOME_LAUNCH_AREA.name}`
          : `Dishes ${pickedAreaPhrase}`
      }
      seeAllLabel={
        needsDiscoverAreaChoice
          ? `See all dishes in ${HOME_LAUNCH_AREA.name}`
          : `See all dishes ${pickedAreaPhrase}`
      }
      cards={quickBiteEndlessCards}
      onReachEnd={() => {
        moreNearby.loadMore();
        moreHawker.loadMore();
      }}
      hasMore={moreNearby.hasMore || moreHawker.hasMore}
      isLoadingMore={moreNearby.isLoadingMore || moreHawker.isLoadingMore}
      initialCount={quickBiteCards.length || RAIL_PAGE_SIZE}
      reasons={tasteOrdered.reasons}
      variant="rating"
      buttonId="quick_bite_card"
      getCardLabel={getBiteLabel}
    />
  ) : null;
  // Its bowls reserve two label lines, so pull the next section up to close the visible gap.
  const classicsSection = (
    <View style={{ gap: discoverContentGap, marginBottom: -spacing[2] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`See all dishes: ${popularFoodTitle}`}
        hitSlop={DISCOVER_TEXT_LINK_HIT_SLOP}
        onPress={() => navigation.navigate("FoodStyles")}
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: spacing[2],
          justifyContent: "space-between",
          minHeight: 44,
        }}
      >
        <AppText variant="h2" style={{ color: themeTints.text, flexShrink: 1 }}>
          {popularFoodTitle}
        </AppText>
        <AppSymbol
          name="chevronRight"
          color={themeTints.isDark ? palette.white : palette.textMuted}
          size={20}
        />
      </Pressable>
      {shouldShowPopularFoodSkeleton ? (
        <RailScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={edgeToEdgeHorizontalScrollStyle}
          contentContainerStyle={{ ...edgeToEdgeRailContent, flexGrow: 0 }}
        >
          <View style={foodStyleRowStyle}>
            <PopularFoodStyleSkeleton />
          </View>
        </RailScrollView>
      ) : popularFoodStyleItems.length ? (
        <PagedRailScrollView
          items={popularFoodStyleItems}
          initialCount={10}
          getItemKey={(item) => item.id}
          resetKey={`classics:${railResetScope}`}
          style={edgeToEdgeHorizontalScrollStyle}
          contentContainerStyle={{
            gap: spacing[2],
            paddingLeft: Math.max(0, semanticSpacing.screenEdge - FOOD_STYLE_RAIL_INSET),
            paddingRight: semanticSpacing.screenEdge,
          }}
          renderItem={(item) => (
            <PopularFoodStyleItem
              key={item.id}
              item={item}
              isFavourite={favouriteFoodStyleIds.includes(item.id)}
              onPrefetch={pressInFoodStyle}
              onPress={handleFoodStylePress}
              onToggleFavourite={toggleFoodStyleFavourite}
            />
          )}
        />
      ) : null}
    </View>
  );

  // Stall cards scroll sideways in a row, one row per section: a picture of the food (or the
  // stall's logo) over the name, rating, opening line and location.
  const mallCardWidth = discoverRailCardWidth;
  const stallRailCardWidth = discoverRailCardWidth;
  // "Not for me" on a recommended stall: hidden from Home's sections for 30 days.
  const openStallOptions = async (venue: (typeof areaStallCards)[number]["venue"]) => {
    const choice = await askChoice({
      title: venue.name,
      message: "Tell Hungry what to change.",
      options: [{ id: "hide", label: "Not for me" }],
    });
    if (choice !== "hide") return;
    recordStallSignal(venue.id, "not_for_me");
    trackAnalyticsEvent("home_stall_hidden", { surface: "home", stall_id: venue.id });
    showToast({ message: `Hidden. You won't see ${venue.name} in recommendations for 30 days.` });
  };
  const renderStallRail = (
    cards: typeof areaStallCards,
    recommended = false,
    railResetKey?: string,
  ) => (
    <PagedRailScrollView
      items={cards}
      initialCount={STALL_RAIL_FIRST_PAGE}
      getItemKey={(card) => card.venue.id}
      resetKey={
        railResetKey ??
        `${isDiscoverFiltering ? "filtered" : "all"}:${discoverLocationLabel}:${cards[0]?.venue.id ?? ""}`
      }
      style={edgeToEdgeHorizontalScrollStyle}
      contentContainerStyle={{ ...edgeToEdgeRailContent, gap: spacing[3] }}
      {...railSnapProps(stallRailCardWidth, spacing[3])}
      renderItem={({ building, venue, topDish }, stallIndex) => {
        const venueCoverUrl = getDiscoverCardImage([
          { imageUrl: venue.imageUrl, imageSourceType: "venue" },
        ]).imageUrl;
        const spreadUrls = venueCoverUrl
          ? []
          : Array.from(
              new Set(
                [...(topDish ? [topDish] : []), ...repositoryLookup.listDishesByVenue(venue.id)]
                  .map((dish) => getDiscoverCardImage(getDishImageCandidates(dish)).imageUrl)
                  .filter((url): url is string => Boolean(url)),
              ),
            ).slice(0, 3);
        return (
          <StallRailCard
            key={venue.id}
            name={venue.name}
            imageUrl={venueCoverUrl ?? undefined}
            spreadImageUrls={spreadUrls.length >= 2 ? spreadUrls : undefined}
            logoUrl={venue.logoUrl}
            rating={topDish && topDish.reviewCount > 0 ? topDish.rating : undefined}
            openLabel={getStallRowOpenLabel(venue)}
            reserveOpenLine
            locationLabel={
              [stallBuildingLabel(venue, building), venue.unitNumber].filter(Boolean).join(" · ") ||
              undefined
            }
            note={
              topDish
                ? topDish.reviewCount === 0
                  ? { text: "Be the first to review", accent: true }
                  : undefined
                : isColdStartGrouped
                  ? undefined
                  : { text: "Menu coming soon" }
            }
            width={stallRailCardWidth}
            dimmed={isStallClosed(venue)}
            accessibilityLabel={`Open ${venue.name} ${isUserMode ? "details" : "in map zoomed view"}`}
            onPressIn={() => prefetchAreaStall(venue, topDish)}
            onPress={() => openAreaStall(venue, stallIndex)}
            onOptions={recommended && isSignedIn ? () => void openStallOptions(venue) : undefined}
          />
        );
      }}
    />
  );

  // Worth the trip: further out than the nearest stalls Home ranks, close to a trusted palate,
  // and well reviewed or a strong verified match. Hidden inside a mall and without a palate.
  const worthTheTripPoint = useMemo(
    () =>
      discoverLocationLatitude !== undefined && discoverLocationLongitude !== undefined
        ? { latitude: discoverLocationLatitude, longitude: discoverLocationLongitude }
        : undefined,
    [discoverLocationLatitude, discoverLocationLongitude],
  );
  const nearbyHomeVenueIds = useMemo(
    () => allAreaStallCards.map((card) => card.venue.id),
    [allAreaStallCards],
  );
  const worthTheTrip = useWorthTheTrip(
    hasTasteProfile && !inMallMode ? rankingTasteVector : undefined,
    worthTheTripPoint,
    nearbyHomeVenueIds,
    profile.dietaryPreferences,
  );
  const worthTheTripRail =
    worthTheTrip.length >= 3 ? (
      <MoreLikeThisRail
        title="Worth the trip"
        subtitle="A little further out, and close to your taste"
        items={worthTheTrip}
        mode="dish"
        cardWidth={discoverRailCardWidth}
        venueNameOf={(dish) => dish.venueName}
        testID="home-worth-the-trip"
        onOpen={(dish, position) => {
          trackAnalyticsEvent("worth_the_trip_opened", { dish_id: dish.id, position });
          markCatalogTap("dish", dish.id);
          navigation.navigate("DishDetail", {
            dishId: dish.id,
            source: "worth_the_trip",
            prefill: dishPrefillFrom(dish),
          });
        }}
      />
    ) : null;
  const moreSections =
    showInitialDiscoverSkeleton ||
    (categorySections.length === 0 && nearbyPlaces.length === 0) ? null : (
      <>
        {categorySections.map((section) => (
          <View key={section.id} style={{ gap: discoverContentGap }} testID={`home-${section.id}`}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`See all: ${section.title}`}
              hitSlop={DISCOVER_TEXT_LINK_HIT_SLOP}
              onPress={() =>
                navigation.navigate(
                  "SearchResults",
                  section.query
                    ? {
                        browseMode: "stalls",
                        initialQuery: section.query,
                        ...buildActiveSearchFilterParams(),
                        source: "discover_chip",
                      }
                    : { browseMode: "stalls", ...buildActiveSearchFilterParams() },
                )
              }
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: spacing[2],
                justifyContent: "space-between",
                minHeight: 44,
              }}
            >
              <AppText
                variant="h2"
                accessibilityRole="header"
                style={{ color: themeTints.text, flexShrink: 1 }}
              >
                {section.title}
              </AppText>
              <AppSymbol
                name="chevronRight"
                color={themeTints.isDark ? palette.white : palette.textMuted}
                size={20}
              />
            </Pressable>
            {renderStallRail(section.cards, true)}
          </View>
        ))}
        {worthTheTripRail}
        {nearbyPlaces.length ? (
          <View style={{ gap: discoverContentGap }} testID="nearby-places">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="See all stalls"
              hitSlop={DISCOVER_TEXT_LINK_HIT_SLOP}
              onPress={() =>
                navigation.navigate("SearchResults", {
                  browseMode: "stalls",
                  ...buildActiveSearchFilterParams(),
                })
              }
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: spacing[2],
                justifyContent: "space-between",
                minHeight: 44,
              }}
            >
              <AppText
                variant="h2"
                accessibilityRole="header"
                style={{ color: themeTints.text, flexShrink: 1 }}
              >
                {`Food directories ${pickedAreaPhrase}`}
              </AppText>
              <AppSymbol
                name="chevronRight"
                color={themeTints.isDark ? palette.white : palette.textMuted}
                size={20}
              />
            </Pressable>
            <PagedRailScrollView
              items={nearbyPlaces}
              initialCount={8}
              getItemKey={(place) => place.building.id}
              resetKey={`places:${railResetScope}`}
              style={edgeToEdgeHorizontalScrollStyle}
              contentContainerStyle={{ ...edgeToEdgeRailContent, gap: spacing[3] }}
              {...railSnapProps(stallRailCardWidth, spacing[3])}
              renderItem={({ building, stallCount, distanceMeters }) => (
                <StallRailCard
                  key={building.id}
                  name={building.name}
                  imageUrl={building.imageUrl}
                  logoUrl={building.logoUrl}
                  locationLabel={[
                    `${stallCount} ${stallCount === 1 ? "stall" : "stalls"}`,
                    formatDistanceLabel(distanceMeters),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  width={stallRailCardWidth}
                  accessibilityLabel={`See stalls at ${building.name}`}
                  onPress={() =>
                    navigation.navigate("SearchResults", {
                      browseMode: "stalls",
                      placeId: building.id,
                      placeName: building.name,
                    })
                  }
                />
              )}
            />
          </View>
        ) : null}
      </>
    );

  const trendingSection =
    trendingCards.length > 0 ? (
      <TrendingList
        title={`Most reviewed ${trendingAreaPhrase}`}
        bites={showInitialDiscoverSkeleton ? [] : trendingListBites}
        initialCount={TRENDING_LIST_ROWS}
        resetKey={`trending:${railResetScope}`}
        onReachEnd={moreTrending.loadMore}
        hasMore={moreTrending.hasMore}
        onOpen={(bite) => {
          trackAnalyticsEvent("discover_card_opened", {
            surface: "home",
            rail: "trending",
            kind: "dish",
            position: Math.max(
              0,
              trendingListBites.findIndex((item) => item.id === bite.id),
            ),
          });
          openBiteDish(bite, "trending_bite_card");
        }}
        onPrefetch={(bite) => prefetchBiteCard(bite)}
        onSeeAll={canOpenDiscoverCollection ? () => openDiscoverCollection("trending") : undefined}
      />
    ) : null;
  // Inside a mall its stalls lead Home, so the classics come right after them.
  const classicsSlot = inMallMode
    ? "afterPlaceStalls"
    : !showInitialDiscoverSkeleton && hasDiscoverContent && !trendingSection && !nearYouRail
      ? "top"
      : trendingSection && !personalFirst
        ? "afterTrending"
        : "afterNearYou";

  const areaUpdates = (
    <>
      {/* welcome_back_v2: mounted below the top dish rail so async hydration never shifts Home. */}
      {hasDiscoverContent ? (
        <WelcomeBackCard
          horizontalPadding={0}
          visible={isFocused}
          onOpenDish={(dishId) => {
            markCatalogTap("dish", dishId);
            navigation.navigate("DishDetail", { dishId, source: "welcome_back" });
          }}
          onOpenSaved={() => navigation.navigate("Favourites")}
          onPickArea={(area) => setManualSelection(area.name, area.coordinate)}
        />
      ) : null}

      {/* The meal-picks push, offered after the first save or tried (not in onboarding). */}
      {hasDiscoverContent ? <MealPicksCard horizontalPadding={0} /> : null}

      {/* Next stamp (or weekly goal): always something within reach. Off with the
          achievements_loop_v1 kill switch or when signed out. */}
      {hasDiscoverContent && isSignedIn && FEATURE_FLAGS.passportEnabled ? (
        <NextStampCard
          visible={isFocused}
          onOpenPassport={() => navigation.navigate("PassportScreen")}
        />
      ) : null}

      {/* Sunday recap: the week's new places and the streak, only when there were some. */}
      {hasDiscoverContent && isSignedIn ? (
        <WeeklyRecapCard onOpenRecap={(week) => navigation.navigate("WeeklyRecap", { week })} />
      ) : null}

      <FreshHomeReviews
        enabled={isFocused && !isDiscoverFiltering && !showInitialDiscoverSkeleton}
        dishes={areaDishPool}
        reloadKey={networkReloadKey}
        onSeeAll={() => navigation.navigate("MainTabs", { screen: "Reviews" })}
        onOpenDish={(dishId) => {
          markCatalogTap("dish", dishId);
          navigation.navigate("DishDetail", { dishId, source: "home" });
        }}
      />

      {hasDiscoverContent && isSignedIn && hasAnyDish && !hasTasteProfile ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Start the one-minute taste quiz"
          onPress={() => navigation.navigate("AdaptiveTasteQuiz")}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: spacing[3],
            backgroundColor: themeTints.cardBg,
            borderColor: palette.border,
            borderWidth: 1,
            borderRadius: componentRadii.card,
            padding: spacing[3],
            opacity: pressed ? 0.75 : 1,
          })}
        >
          <AppSymbol name="yourTaste" color={palette.orange} />
          <View style={{ flex: 1 }}>
            <AppText variant="bodyBold">1-minute taste quiz</AppText>
            <AppText variant="bodySmall" tone="secondary">
              Help Hungry find dishes you like.
            </AppText>
          </View>
          <AppSymbol name="chevronRight" size={16} color={palette.textMuted} />
        </Pressable>
      ) : null}
    </>
  );

  const page = (
    <Screen scroll={false} fullWidth style={{ backgroundColor: themeTints.bg }}>
      <ScrollView
        ref={scrollRef}
        stickyHeaderIndices={[1]}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        {...({ allowTapsWhileScrolling: true } as object)}
        onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => {
          const offsetY = event.nativeEvent.contentOffset.y;
          scrollOffsetYRef.current = offsetY;
          const nextSticky = offsetY > stickySearchThresholdRef.current;
          if (nextSticky !== isSearchBarStickyRef.current) {
            isSearchBarStickyRef.current = nextSticky;
            setIsSearchBarSticky(nextSticky);
          }
        }}
        scrollEventThrottle={16}
        onScrollEndDrag={catalogVisibility.inspect}
        onMomentumScrollEnd={catalogVisibility.inspect}
        contentContainerStyle={{
          gap: discoverSectionGap,
          paddingHorizontal: semanticSpacing.screenEdge,
          paddingBottom: spacing[4] + tabBarOverlap,
        }}
        refreshControl={
          <RefreshControl
            colors={[palette.orange]}
            onRefresh={() => handleRefreshDiscover("pull")}
            refreshing={isDiscoverRefreshing || isManualRefreshing}
            tintColor={palette.orange}
          />
        }
      >
        {/* Where the diner is: scrolls away above the pinned search bar. */}
        <View
          onLayout={(event: LayoutChangeEvent) => {
            const height = event.nativeEvent.layout.height;
            if (height > 0) {
              stickySearchThresholdRef.current = Math.max(24, height - spacing[1]);
            }
          }}
          style={{ paddingTop: spacing[1] }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: spacing[2],
            }}
          >
            <View style={{ flex: 1 }}>
              {/* The place is tappable: search any area, mall or hawker centre to see its food. */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Change location. ${`${hasManualAreaPick || needsDiscoverAreaChoice ? "Showing food in" : "You are at"} ${discoverHeaderLabel}`}`}
                accessibilityHint="Opens a search for an area, mall or hawker centre"
                hitSlop={DISCOVER_TEXT_LINK_HIT_SLOP}
                onPress={openAreaPicker}
                style={{ minHeight: 40, justifyContent: "center" }}
              >
                <AppText variant="bodySmall" style={{ color: themeTints.secondaryText }}>
                  {hasManualAreaPick || needsDiscoverAreaChoice ? "Showing food in" : "You are at"}
                </AppText>
                <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
                  {/* The place slides to the new name when the diner moves or picks another area. */}
                  <SlideText
                    value={discoverHeaderLabel}
                    variant="h1"
                    accessibilityRole="header"
                    style={{ color: themeTints.text }}
                    numberOfLines={1}
                    containerStyle={{ flexShrink: 1 }}
                  />
                  <AppSymbol
                    name="chevronDown"
                    color={themeTints.isDark ? palette.white : palette.textMuted}
                    size={20}
                  />
                </View>
              </Pressable>
              <View
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: spacing[2],
                  marginTop: 2,
                }}
              >
                {shownCountLabel && shownCountLabel !== "0" ? (
                  <View style={{ alignItems: "baseline", flexDirection: "row" }}>
                    <NumericText value={shownCountLabel} variant="micro" tone="secondary" />
                    <AppText variant="micro" tone="secondary">
                      {` stalls ${discoverAreaName ? "in this area" : "near you"}`}
                    </AppText>
                  </View>
                ) : null}
                {hasManualAreaPick ? (
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel="Use current location"
                    accessibilityHint="Returns to your current GPS location"
                    haptic
                    hitSlop={8}
                    onPress={() => void handleUseCurrentLocation()}
                  >
                    <GlassSurface
                      variant="regular"
                      borderRadius={radii.pill}
                      style={{
                        alignItems: "center",
                        height: 32,
                        justifyContent: "center",
                        width: 32,
                      }}
                    >
                      <AppSymbol name="nearMe" size={15} color={palette.orangeText} />
                    </GlassSurface>
                  </PressableScale>
                ) : needsDiscoverAreaChoice && locationHydrated ? (
                  <Chip
                    label="Turn on location"
                    tone="action"
                    leftIcon={
                      <AppSymbol name="nearMe" size={14} color={chipInk(false, "action")} />
                    }
                    onPress={() => void handleUseCurrentLocation()}
                    // The touch area reaches past the header's line instead of pushing it down.
                    style={{ marginVertical: -8 }}
                  />
                ) : null}
              </View>
            </View>
            <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
              {FEATURE_FLAGS.mapEnabled ? (
                <SavedViewSwitch
                  accessibilityLabel="Show Home as a list or on a map"
                  value="list"
                  onPressInMap={() => preloadRoute(navigation, "DiscoverMap")}
                  onChange={() => navigation.navigate("DiscoverMap")}
                />
              ) : null}
              {isSignedIn && FEATURE_FLAGS.activityEnabled ? (
                <ActivityBellButton viewerId={profile.id} size={44} glass />
              ) : null}
            </View>
          </View>
        </View>

        {/* Pinned search bar: stays at top when scrolling down, with a blurred fade along its bottom edge. */}
        <View
          collapsable={false}
          style={{
            marginTop: -discoverSectionGap + spacing[1],
            marginHorizontal: -semanticSpacing.screenEdge,
            paddingHorizontal: semanticSpacing.screenEdge,
            paddingTop: spacing[1],
            paddingBottom: spacing[2],
            zIndex: 10,
            overflow: "visible",
          }}
        >
          {isSearchBarSticky ? (
            <View
              pointerEvents="none"
              testID="discover-sticky-search-backdrop"
              style={StyleSheet.absoluteFill}
            >
              {!reducedTransparency && OptionalBlurView ? (
                <>
                  <OptionalBlurView
                    intensity={themeTints.isDark ? 48 : 56}
                    tint={themeTints.isDark ? "dark" : "light"}
                    style={StyleSheet.absoluteFill}
                  />
                  <View
                    style={[
                      StyleSheet.absoluteFill,
                      {
                        backgroundColor: hexColorWithAlpha(
                          themeTints.bg,
                          themeTints.isDark ? 0.52 : 0.62,
                        ),
                      },
                    ]}
                  />
                </>
              ) : (
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    { backgroundColor: hexColorWithAlpha(themeTints.bg, 0.94) },
                  ]}
                />
              )}
              <View
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  bottom: -20,
                  height: 20,
                }}
              >
                {!reducedTransparency && OptionalBlurView ? (
                  <OptionalBlurView
                    intensity={themeTints.isDark ? 16 : 20}
                    tint={themeTints.isDark ? "dark" : "light"}
                    style={{ height: 10, width: "100%" }}
                  />
                ) : null}
                <LinearGradient
                  colors={[
                    hexColorWithAlpha(themeTints.bg, 0.9),
                    hexColorWithAlpha(themeTints.bg, 0.4),
                    hexColorWithAlpha(themeTints.bg, 0),
                  ]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
              </View>
            </View>
          ) : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: spacing[2] }}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Search dishes, stalls, or hawker centres"
              onPressIn={() => preloadRoute(navigation, "SearchHome")}
              onPress={openSearchHome}
              style={{ flex: 1 }}
              haptic
            >
              <GlassSurface
                variant="elevated"
                borderRadius={componentRadii.search}
                style={{
                  alignSelf: "stretch",
                  height: componentSizes.searchBarHeight,
                  paddingHorizontal: spacing[3],
                  flexDirection: "row",
                  alignItems: "center",
                  ...shadows.card,
                }}
              >
                <View style={{ flex: 1 }}>
                  <DiscoverSearchPlaceholder
                    isActive={isFocused}
                    isNarrow={screenWidth < NARROW_SEARCH_WIDTH}
                  />
                </View>
                <View
                  style={{
                    width: searchIconSize,
                    alignItems: "center",
                    justifyContent: "center",
                    height: componentSizes.searchBarHeight,
                  }}
                >
                  <AppSymbol
                    name="search"
                    color={themeTints.isDark ? palette.white : palette.textMuted}
                    size={19}
                  />
                </View>
              </GlassSurface>
            </PressableScale>
          </View>
        </View>

        {discoverLoadError ? (
          <EmptyState
            title="Couldn't load Discover"
            body={
              discoverFailure === "auth"
                ? "Check that you're signed in and try again."
                : discoverFailure === "rate-limit"
                  ? "Hungry is receiving too many requests. Try again in a moment."
                  : "Check your connection and try again."
            }
            icon={<AppSymbol name="searchEmpty" color={palette.textSecondary} size={28} />}
            ctaLabel="Try again"
            onPress={() => {
              void reloadDiscover();
            }}
          />
        ) : supabaseDiscoveryFeed?.isFallback && !isOffline ? (
          // Keep same-area results visible during a transient interruption. Offline has its own page.
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={savedResultsLabel}
            disabled={isSupabaseDiscoveryFeedLoading}
            onPress={() => {
              void reloadDiscover();
            }}
            style={{
              backgroundColor: palette.warningSoft,
              borderRadius: componentRadii.card,
              minHeight: 44,
              justifyContent: "center",
              paddingHorizontal: spacing[3],
              paddingVertical: spacing[2],
            }}
          >
            <AppText variant="bodySmall" style={{ color: palette.warningText }}>
              {savedResultsLabel}
            </AppText>
          </Pressable>
        ) : null}

        {/* Intent Chips with Icons */}
        <FilterChipRail
          options={sortedChips}
          selectedIds={activeDiscoverChipIds}
          onSelect={toggleDiscoverChip}
          renderLeftIcon={(chip, isActive) => (
            <DiscoverChipIcon chipId={chip.id} color={chipInk(isActive)} />
          )}
        />

        {isAreaEmpty ? (
          <EmptyState
            title="No stalls found here"
            body="Try another area to see food there."
            ctaLabel="Choose an area"
            onPress={openAreaPicker}
          />
        ) : null}
        {isFilteredPageEmpty && !featuredStallsSection ? (
          <EmptyState
            title="No matching results"
            body={filteredEmptyBody}
            icon={<AppSymbol name="searchEmpty" color={palette.textSecondary} size={28} />}
            ctaLabel={filteredEmptyCtaLabel}
            onPress={clearDiscoverFilters}
          />
        ) : null}

        {classicsSlot === "top" ? classicsSection : null}

        {/* Decision action chips */}
        <View style={{ flexDirection: "row", gap: decisionCardGap }}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Decide for me"
            haptic
            onPress={handleDecideForMe}
            style={[
              shadows.card,
              {
                borderRadius: componentRadii.button,
                minHeight: 56,
                width: decisionCardWidth,
              },
            ]}
          >
            <View
              style={{
                alignItems: "center",
                backgroundColor: palette.orangeControl,
                borderRadius: componentRadii.button,
                flexDirection: "row",
                gap: decisionCardInnerGap,
                minHeight: 56,
                justifyContent: "center",
                overflow: "hidden",
                padding: decisionCardPadding,
              }}
            >
              {showDecisionIcons ? (
                <View
                  style={{
                    alignItems: "center",
                    backgroundColor: palette.inverseSurfaceSubtle,
                    borderRadius: radii.pill,
                    height: decisionCardIconSize,
                    justifyContent: "center",
                    width: decisionCardIconSize,
                  }}
                >
                  <AppSymbol
                    name="decideForMe"
                    color={palette.textOnPrimary}
                    size={decisionCardIconGraphicSize}
                  />
                </View>
              ) : null}
              <AppText
                variant="bodyBold"
                numberOfLines={2}
                style={{
                  color: palette.textOnPrimary,
                  includeFontPadding: false,
                  flexShrink: 1,
                  fontSize: decisionCardLabelFontSize,
                  lineHeight: decisionCardLabelLineHeight,
                  maxWidth: decisionCardLabelMaxWidth,
                  minWidth: 0,
                  textAlign: "center",
                  textAlignVertical: "center",
                }}
              >
                Decide for me
              </AppText>
            </View>
          </PressableScale>

          {/* WheelStack is registered only when the wheel ships; party mode is non-production. */}
          {FEATURE_FLAGS.hungryWheelEnabled ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={wheelCtaLabel}
              accessibilityHint={
                FEATURE_FLAGS.wheelPartyEnabled
                  ? "Opens the Hungry Wheel to spin together with your group"
                  : "Opens the Hungry Wheel to pick between a few options"
              }
              onPressIn={() => preloadRoute(navigation, "WheelStack", { screen: "WheelHome" })}
              onPress={() => navigateOnce(navigation, "WheelStack", { screen: "WheelHome" })}
              style={({ pressed }) => [
                {
                  alignItems: "center",
                  backgroundColor: "transparent",
                  borderColor: palette.border,
                  borderRadius: componentRadii.button,
                  borderWidth: 1,
                  flexDirection: "row",
                  gap: decisionCardInnerGap,
                  minHeight: 56,
                  justifyContent: "center",
                  opacity: pressed ? 0.92 : 1,
                  padding: decisionCardPadding,
                  width: decisionCardWidth,
                },
              ]}
            >
              {showDecisionIcons ? (
                <View
                  style={{
                    alignItems: "center",
                    backgroundColor: palette.bgSoft,
                    borderRadius: radii.pill,
                    height: decisionCardIconSize,
                    justifyContent: "center",
                    width: decisionCardIconSize,
                  }}
                >
                  <AppSymbol
                    name="people"
                    color={themeTints.text}
                    size={decisionCardIconGraphicSize}
                  />
                </View>
              ) : null}
              <AppText
                variant="bodyBold"
                numberOfLines={2}
                style={{
                  color: themeTints.text,
                  includeFontPadding: false,
                  flexShrink: 1,
                  fontSize: decisionCardLabelFontSize,
                  lineHeight: decisionCardLabelLineHeight,
                  maxWidth: decisionCardLabelMaxWidth,
                  minWidth: 0,
                  textAlign: "center",
                  textAlignVertical: "center",
                }}
              >
                {wheelCtaLabel}
              </AppText>
            </Pressable>
          ) : null}
        </View>

        {inMallMode && currentPlace ? (
          <>
            {/* In a mall, its stalls lead the page, then "For you": two sections, not two buttons. */}
            {isDiscoverFiltering && hereStalls.length === 0 && !isSupabaseDiscoveryFeedLoading ? (
              <EmptyState
                title="No matching results"
                body="No stalls here match your filters."
                icon={<AppSymbol name="searchEmpty" color={palette.textSecondary} size={28} />}
                ctaLabel="Clear filters"
                onPress={clearDiscoverFilters}
              />
            ) : (
              <WhatsHerePanel
                placeName={currentPlace.name}
                stalls={hereStalls}
                onSeeAll={() =>
                  navigation.navigate("SearchResults", {
                    browseMode: "stalls",
                    placeId: currentPlace.id,
                    placeName: currentPlace.name,
                  })
                }
                renderStalls={(visibleStalls) => {
                  const visibleIds = new Set(visibleStalls.map((stall) => stall.venue.id));
                  return renderStallRail(
                    unfilteredAreaStallCards.filter((card) => visibleIds.has(card.venue.id)),
                  );
                }}
              />
            )}
            {classicsSlot === "afterPlaceStalls" ? classicsSection : null}
            <View style={{ gap: discoverContentGap }} testID="for-you-list">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`See all dishes at ${currentPlace.name}`}
                hitSlop={DISCOVER_TEXT_LINK_HIT_SLOP}
                onPress={() =>
                  navigation.navigate("SearchResults", {
                    browseMode: "dishes",
                    ...buildActiveSearchFilterParams(),
                    placeId: currentPlace.id,
                    placeName: currentPlace.name,
                  })
                }
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  justifyContent: "space-between",
                  gap: spacing[2],
                  minHeight: 44,
                }}
              >
                <AppText variant="h2" style={{ color: themeTints.text, flexShrink: 1 }}>
                  {forYouTitle}
                </AppText>
                <AppSymbol
                  name="chevronRight"
                  color={themeTints.isDark ? palette.white : palette.textMuted}
                  size={20}
                />
              </Pressable>
              {forYouPicks.length ? (
                <PagedRailScrollView
                  items={forYouPicks}
                  initialCount={8}
                  getItemKey={(pick) => pick.dish.id}
                  resetKey={`forYou:${railResetScope}`}
                  style={edgeToEdgeHorizontalScrollStyle}
                  contentContainerStyle={{ ...edgeToEdgeRailContent, gap: spacing[3] }}
                  {...railSnapProps(mallCardWidth, spacing[3])}
                  renderItem={(pick, index) => (
                    <ForYouCard
                      key={pick.dish.id}
                      pick={pick}
                      measureCatalogPaint={index < 3}
                      width={mallCardWidth}
                      onPressIn={() => {
                        prefetchDishDetail(pick.dish.id, repository);
                        prefetchDishPage(pick.dish.id, pick.dish.venueId);
                      }}
                      onPress={() => {
                        markCatalogTap("dish", pick.dish.id);
                        navigation.navigate("DishDetail", {
                          dishId: pick.dish.id,
                          source: "home_pick",
                          prefill: dishPrefillFrom(pick.dish),
                        });
                      }}
                    />
                  )}
                />
              ) : !isSupabaseDiscoveryFeedLoading &&
                !discoverLoadError &&
                dietaryNearbyCards.length === 0 ? (
                isDiscoverFiltering ? (
                  <EmptyState
                    title="Nothing to suggest yet"
                    body="No dishes here match your filters."
                    ctaLabel="Clear filters"
                    onPress={clearDiscoverFilters}
                  />
                ) : (
                  <EmptyState title="Nothing to suggest yet" body="No menus here yet." />
                )
              ) : null}
            </View>
            {dietaryNearbyRail}
          </>
        ) : (
          <>
            {dietaryNearbyRail}
            {personalFirst ? nearYouRail : null}
            {personalFirst && classicsSlot === "afterNearYou" ? classicsSection : null}
            {trendingSection}
            {classicsSlot === "afterTrending" ? classicsSection : null}
          </>
        )}

        {inMallMode && currentPlace ? (
          // The food around the mall too, so being inside one never limits Home to its stalls.
          <>
            <TrendingList
              title={`Most reviewed ${discoverAreaPhrase}`}
              bites={showInitialDiscoverSkeleton ? [] : trendingListBites}
              initialCount={TRENDING_LIST_ROWS}
              resetKey={`trending-mall:${railResetScope}`}
              onReachEnd={moreTrending.loadMore}
              hasMore={moreTrending.hasMore}
              onOpen={(bite) => {
                trackAnalyticsEvent("discover_card_opened", {
                  surface: "home",
                  rail: "trending",
                  kind: "dish",
                  position: Math.max(
                    0,
                    trendingListBites.findIndex((item) => item.id === bite.id),
                  ),
                });
                openBiteDish(bite, "trending_bite_card");
              }}
              onPrefetch={prefetchBiteCard}
              onSeeAll={
                canOpenDiscoverCollection ? () => openDiscoverCollection("trending") : undefined
              }
            />
            {isDiscoverFiltering && hereStalls.length === 0 && !isSupabaseDiscoveryFeedLoading ? (
              <EmptyState
                title="No matching results"
                body="No stalls here match your filters."
                icon={<AppSymbol name="searchEmpty" color={palette.textSecondary} size={28} />}
                ctaLabel="Clear filters"
                onPress={clearDiscoverFilters}
              />
            ) : (
              <WhatsHerePanel
                placeName={currentPlace.name}
                stalls={hereStalls}
                onSeeAll={() =>
                  navigation.navigate("SearchResults", {
                    browseMode: "stalls",
                    ...buildActiveSearchFilterParams(),
                    placeId: currentPlace.id,
                    placeName: currentPlace.name,
                  })
                }
                renderStalls={(visibleStalls) => {
                  const visibleIds = new Set(visibleStalls.map((stall) => stall.venue.id));
                  return renderStallRail(
                    unfilteredAreaStallCards.filter((card) => visibleIds.has(card.venue.id)),
                  );
                }}
              />
            )}
            {stallsAroundPlace.length ? (
              <View style={{ gap: discoverContentGap }} testID="stalls-around-place">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`See more stalls near ${currentPlace.name}`}
                  hitSlop={DISCOVER_TEXT_LINK_HIT_SLOP}
                  onPress={() => navigation.navigate("BrowseStalls")}
                  style={{
                    alignItems: "center",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    gap: spacing[2],
                    minHeight: 44,
                  }}
                >
                  <AppText variant="h2" style={{ color: themeTints.text, flexShrink: 1 }}>
                    {`More near ${currentPlace.name}`}
                  </AppText>
                  <AppSymbol
                    name="chevronRight"
                    color={themeTints.isDark ? palette.white : palette.textMuted}
                    size={20}
                  />
                </Pressable>
                {renderStallRail(stallsAroundPlace)}
              </View>
            ) : null}
          </>
        ) : null}

        {inMallMode ? (
          <>
            {featuredStallsSection}
            {areaUpdates}
          </>
        ) : (
          <>
            {/* Proactive Selection */}
            <View style={{ gap: discoverContentGap }}>
              {/* Daily Crave */}
              {!isUserMode && FEATURE_FLAGS.craveEnabled ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open daily crave"
                  onPressIn={() => preloadRoute(navigation, "Crave")}
                  onPress={() => navigation.navigate("Crave")}
                  style={[
                    shadows.card,
                    {
                      backgroundColor: themeTints.isDark
                        ? palette.inverseSurfaceBarely
                        : palette.bgSoft,
                      borderRadius: componentRadii.button,
                      padding: spacing[4],
                      flexDirection: "row",
                      alignItems: "center",
                      gap: spacing[4],
                      borderWidth: 1,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: radii.pill,
                      backgroundColor: palette.orange,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <AppSymbol name="streak" color={palette.textOnOrange} size={22} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <AppText variant="bodyBold" style={{ color: themeTints.text }}>
                      Daily crave
                    </AppText>
                    <AppText variant="micro" style={{ color: themeTints.secondaryText }}>
                      Swipe to build your taste profile
                    </AppText>
                  </View>
                  <AppSymbol
                    name="chevronRight"
                    color={themeTints.isDark ? palette.white : palette.textMuted}
                    size={20}
                  />
                </Pressable>
              ) : null}
            </View>

            {/* Direct Top 3 picks & post-Directions check-in above the fold */}
            {isUserMode ? <VisitCheckInBanner /> : null}
            {isUserMode &&
            hasTasteProfile &&
            !isDiscoverFiltering &&
            topPicksHeroBites.length >= 3 ? (
              <TopPicksHeroCard
                mealLabel={MEAL_SLOT_META[mealSlot].top3Label}
                mealSlot={mealSlot}
                openStateByVenueId={openStateByVenueId}
                bites={topPicksHeroBites}
                dishById={discoverDishById}
                onOpenBite={(bite) => openBiteDish(bite, "top_picks_hero")}
                onDirections={(bite) => {
                  const query = encodeURIComponent(`${bite.venueName} Singapore`);
                  const url = `https://www.google.com/maps/search/?api=1&query=${query}`;
                  useVisitCheckInStore.getState().recordDirectionsTap({
                    dishId: bite.dishId,
                    venueId: bite.venueId,
                    dishName: bite.dishName,
                    venueName: bite.venueName,
                    tags: bite.tags,
                  });
                  void openTrustedMapsUrl(url);
                }}
                onSwipeMore={() => navigation.navigate("DecideForMeResult", { surface: "home" })}
                onRefreshPicks={(shownIds) => {
                  if (topPicksHeroBites.length <= 3) {
                    handleRefreshDiscover("topPicks");
                  } else {
                    useHomeVarietyStore.getState().recordShown(shownIds);
                  }
                }}
              />
            ) : null}

            {featuredStallsSection}

            {shouldRenderDiscoverRail(mealRailCards.length, personalRailMin) ? (
              <DiscoverBiteRail
                {...discoverRailProps}
                onSeeAll={() => openMealCollection(mealSlot)}
                rail="quickBites"
                resetKey={`meal:${mealSlot}:${railResetScope}`}
                title={MEAL_SLOT_META[mealSlot].railTitle}
                seeAllLabel={MEAL_SLOT_META[mealSlot].seeAllLabel}
                cards={mealRailEndlessCards}
                onReachEnd={moreMeal.loadMore}
                hasMore={moreMeal.hasMore}
                isLoadingMore={moreMeal.isLoadingMore}
                initialCount={RAIL_PAGE_SIZE}
                variant="rating"
                buttonId="meal_time_bite_card"
                getCardLabel={getBiteLabel}
              />
            ) : null}

            {/* Rails: each is the same memoised rail over its own collection. */}
            {!personalFirst ? nearYouRail : null}
            {!personalFirst && classicsSlot === "afterNearYou" ? classicsSection : null}
            {areaUpdates}

            {shouldRenderDiscoverRail(editorChoiceCards.length, MIN_DISCOVER_RAIL_ITEMS) ? (
              <DiscoverBiteRail
                {...discoverRailProps}
                rail="editorChoice"
                resetKey={`editorChoice:${railResetScope}`}
                title="Top rated"
                titleBadge={<DiscoverRailBadge label="4.4+" showStar tone="accent" />}
                seeAllLabel="See all top rated dishes"
                cards={editorChoiceEndlessCards}
                onReachEnd={moreTopRated.loadMore}
                hasMore={moreTopRated.hasMore}
                isLoadingMore={moreTopRated.isLoadingMore}
                initialCount={RAIL_PAGE_SIZE}
                variant="topRated"
                buttonId="editor_choice_bite_card"
                getCardLabel={getBiteLabel}
              />
            ) : null}

            {shouldRenderDiscoverRail(budgetCards.length, MIN_DISCOVER_RAIL_ITEMS) ? (
              <DiscoverBiteRail
                {...discoverRailProps}
                rail="budget"
                resetKey={`budget:${railResetScope}:${userBudgetRailCeiling}`}
                title={`Budget ≤ S$${Math.round(userBudgetRailCeiling)}`}
                titleBadge={<DiscoverRailBadge label="Value" tone="success" />}
                seeAllLabel={`See all budget dishes up to ${Math.round(userBudgetRailCeiling)} dollars`}
                cards={budgetEndlessCards}
                onReachEnd={() => {
                  moreBudget.loadMore();
                  moreBudgetHawker.loadMore();
                }}
                hasMore={moreBudget.hasMore || moreBudgetHawker.hasMore}
                isLoadingMore={moreBudget.isLoadingMore || moreBudgetHawker.isLoadingMore}
                initialCount={RAIL_PAGE_SIZE}
                variant="price"
                buttonId="budget_bite_card"
                getCardLabel={getBiteLabel}
              />
            ) : null}

            {similarRail && shouldRenderDiscoverRail(similarRail.cards.length, personalRailMin) ? (
              <DiscoverBiteRail
                {...discoverRailProps}
                onPrefetchCollection={() => undefined}
                onSeeAll={() => openDishSearch(similarRail.dishName)}
                rail="quickBites"
                resetKey={`similar:${similarRail.dishName}:${railResetScope}`}
                title={`More like ${toTitleCase(similarRail.dishName)}`}
                seeAllLabel={`See dishes like ${similarRail.dishName}`}
                cards={similarRailEndlessCards}
                onReachEnd={moreSimilar.loadMore}
                hasMore={moreSimilar.hasMore}
                isLoadingMore={moreSimilar.isLoadingMore}
                initialCount={RAIL_PAGE_SIZE}
                variant="rating"
                buttonId="similar_dish_bite_card"
                getCardLabel={getBiteLabel}
              />
            ) : null}

            {mealSlot !== "supper" &&
            isLateNightMakanVisible &&
            shouldRenderDiscoverRail(lateNightCards.length, MIN_DISCOVER_RAIL_ITEMS) ? (
              <DiscoverBiteRail
                {...discoverRailProps}
                rail="lateNight"
                resetKey={`lateNight:${railResetScope}`}
                title="Late night eats"
                seeAllLabel="See all late night eats"
                cards={lateNightEndlessCards}
                onReachEnd={moreLateNight.loadMore}
                hasMore={moreLateNight.hasMore}
                isLoadingMore={moreLateNight.isLoadingMore}
                initialCount={RAIL_PAGE_SIZE}
                variant="price"
                buttonId="late_night_bite_card"
                getCardLabel={getBiteLabel}
              />
            ) : null}

            {networkPicks.length > 0 && !isDiscoverFiltering ? (
              <NetworkPicksSection
                picks={networkPicks}
                cardWidth={stallRailCardWidth}
                gap={discoverContentGap}
                scrollStyle={edgeToEdgeHorizontalScrollStyle}
                onOpen={(pick, position) => {
                  trackAnalyticsEvent("network_pick_opened", { source: pick.source, position });
                  markCatalogTap("stall", pick.venueId);
                  navigation.navigate("StallDetail", { venueId: pick.venueId });
                }}
                onOpenFeed={
                  FEATURE_FLAGS.foodPortfolioEnabled
                    ? () => navigation.navigate("FollowingFeed")
                    : undefined
                }
              />
            ) : null}

            {!isDiscoverFiltering ? (
              <WeeklyBoardCard
                enabled={isUserMode && isSignedIn && FEATURE_FLAGS.foodPortfolioEnabled}
                followCount={followedCount}
                onOpen={() => {
                  trackAnalyticsEvent("leaderboard_opened", { source: "home_board_card" });
                  navigation.navigate("Leaderboard");
                }}
              />
            ) : null}

            {!isDiscoverFiltering &&
            isUserMode &&
            isSignedIn &&
            peopleLinksEnabled() &&
            followedCount < HOME_PEOPLE_FOLLOW_THRESHOLD ? (
              <PeopleSuggestionsSection
                tasteMatchesOnly
                minimum={3}
                max={3}
                onOpen={(person) =>
                  navigation.navigate("UserProfile", {
                    authorId: person.userId,
                    authorName: person.displayName,
                    authorAvatarUrl: person.avatarUrl,
                  })
                }
                onSeeAll={() =>
                  navigation.navigate("MainTabs", {
                    screen: "Profile",
                    params: { screen: "Followers" },
                  })
                }
              />
            ) : null}

            {/* Hawker Centres Near You (Horizontal Selection) */}
            {shouldRenderDiscoverRail(areaStallCards.length) ? (
              <View style={{ gap: discoverContentGap }}>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      isUserMode && currentPlace
                        ? `See all stalls in ${currentPlace.name}`
                        : "See all stalls"
                    }
                    hitSlop={DISCOVER_TEXT_LINK_HIT_SLOP}
                    onPress={() =>
                      navigation.navigate(
                        "SearchResults",
                        isUserMode && currentPlace
                          ? {
                              browseMode: "stalls",
                              ...buildActiveSearchFilterParams(),
                              placeId: currentPlace.id,
                              placeName: currentPlace.name,
                            }
                          : { browseMode: "stalls", ...buildActiveSearchFilterParams() },
                      )
                    }
                    style={{
                      alignItems: "center",
                      flex: 1,
                      flexDirection: "row",
                      justifyContent: "space-between",
                      gap: spacing[2],
                      minHeight: 44,
                    }}
                  >
                    <AppText variant="h2" style={{ color: themeTints.text, flexShrink: 1 }}>
                      {placeStallCardCount > 0 && currentPlace
                        ? `Stalls in ${currentPlace.name}`
                        : `Stalls ${discoverAreaPhrase}`}
                    </AppText>
                    <AppSymbol
                      name="chevronRight"
                      color={themeTints.isDark ? palette.white : palette.textMuted}
                      size={20}
                    />
                  </Pressable>
                </View>
                <View style={{ gap: discoverContentGap }}>
                  {showDiscoverFilterRailSkeleton ? (
                    <DiscoverStallListLoadingSkeleton />
                  ) : areaStallCards.length ? (
                    renderStallRail(listedAreaStallCards)
                  ) : null}
                  {foldedStallCards.length && !showDiscoverFilterRailSkeleton ? (
                    <>
                      <MenuLessStallGroup
                        stalls={foldedStallCards.map(({ venue }) => ({
                          id: venue.id,
                          name: venue.name,
                          logoUrl: venue.logoUrl,
                        }))}
                        expanded={isMenuLessGroupOpen}
                        onToggle={handleToggleMenuLessGroup}
                      />
                      {isMenuLessGroupOpen
                        ? foldedStallCards.map((card) => (
                            <Fragment key={card.venue.id}>
                              {renderAreaStallRow(card, listedAreaStallCards.length)}
                            </Fragment>
                          ))
                        : null}
                    </>
                  ) : null}
                </View>
              </View>
            ) : null}
          </>
        )}
        {moreSections}
        {/* The feedback ask comes after the food, so the first screen is all food (round six). */}
        <HomeFeedbackCard />
      </ScrollView>
    </Screen>
  );

  return (
    <CatalogHomeVisibility.Provider value={isSupabaseDataSource ? catalogVisibility : undefined}>
      {page}
    </CatalogHomeVisibility.Provider>
  );
}
