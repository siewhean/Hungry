import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  StyleSheet,
  Pressable,
  TextInput,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewToken,
} from "react-native";
import { Utensils } from "@/components/ui/appSymbolIcons";
import { useNavigation } from "@react-navigation/native";
import { useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FlashList } from "@shopify/flash-list";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import {
  AppSymbol,
  AppText,
  Button,
  PressableScale,
  Screen,
  Skeleton,
  UnderlineTabs,
} from "@/components/ui";
import {
  formatPhotoGridDistance,
  PHOTO_GRID_CARD_RATIO,
  PhotoGridCard,
} from "@/components/discover/PhotoGridCard";
import {
  CyclingGridImage,
  CYCLING_GRID_IMAGE_INTERVAL_MS,
} from "@/components/discover/CyclingGridImage";
import {
  prefetchDishDetail,
  prefetchImages,
  prefetchStallDetail,
  preloadRoute,
} from "@/features/navigation/prefetch";
import { useHungryTheme } from "@/theme";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { getHomeBitesFeed } from "@/features/home/bites";
import type { Bite } from "@/lib/services/types";
import {
  getDataRepository,
  getHungryService,
  getServiceProvider,
} from "@/lib/services/serviceProvider";
import type { CatalogPageRequest, CatalogRawDishCard } from "@/lib/services/catalog";
import { useSearchStore } from "@/store/useSearchStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useFeedFeedbackStore } from "@/store/useFeedFeedbackStore";
import { scheduleIdleWork } from "@/lib/performance/scheduleIdleWork";
import { sanitizeSearchQuery } from "@/lib/security/inputSanitization";
import { reportError } from "@/lib/monitoring/reportError";
import { groupBitesByStall, type QuickBiteStallItem } from "@/features/discover/stallGroups";
import {
  BUDGET_PRICE_CEILING,
  DISCOVER_FEED_LIMIT,
  TOP_RATED_MIN_RATING,
  createFeedDishLookup,
  getDiscoverBiteCollection,
  getDiscoverBiteDistance,
  getDiscoverBites,
  searchResultToDiscoverBite,
  type DiscoverCollection,
  type DiscoverDishLookup,
  type VenueHoursLookup,
} from "@/features/discover/bites";
import { getRailHandoff } from "@/features/discover/railHandoff";
import { useEndlessDishRail, useStablePageOrder } from "@/features/discover/useEndlessDishRail";
import { MEAL_RAILS, bitesForMealPeriod } from "@/features/discover/personalRails";
import { resolveFoodOpenness } from "@/lib/ai/exploration";
import { isDishSafe } from "@/lib/ai/dietaryGate";
import { appendRankedPages, recommendBites } from "@/lib/ai/recommendationEngine";
import type { DishDetail } from "@/types/domain";

/**
 * Live bites already carry the feed's name, price, rating, photo and distance, so the rails
 * look nothing up: the synchronous repository would download whole tables to answer. Until the
 * feed lands nothing is known; after that the feed's own dish rows answer (see loadLiveFeed).
 */
const LIVE_FEED_DISH_LOOKUP: DiscoverDishLookup = { getDishById: () => undefined };

/**
 * The same feed read the Discover rails use (one get_discovery_feed_by_location call), kept with
 * its dish rows. The rows carry the dietary flags, so a diner's needs can filter the live list:
 * without them every bite was unknown and a halal or vegetarian diner saw nothing at all.
 */
async function loadLiveFeed(options: {
  areaName?: string;
  latitude?: number;
  longitude?: number;
  radiusMeters: number;
}): Promise<{
  bites: Bite[];
  venueHours: VenueHoursLookup;
  isFallback: boolean;
  dishLookup: DiscoverDishLookup;
}> {
  const feed = await getHungryService().discovery.listDiscoveryFeedByLocation({
    areaName: options.areaName,
    lat: options.latitude,
    lng: options.longitude,
    radiusMeters: options.radiusMeters,
    limit: DISCOVER_FEED_LIMIT,
  });
  const results = feed?.results ?? [];
  const hoursByVenueId = new Map(
    (feed?.venues ?? []).map((venue) => [venue.id, venue.operatingHours] as const),
  );
  return {
    bites: results.map(searchResultToDiscoverBite),
    venueHours: (venueId) => hoursByVenueId.get(venueId) || undefined,
    isFallback: Boolean(feed?.isFallback),
    dishLookup: createFeedDishLookup(results),
  };
}

type EndlessRequest = Omit<CatalogPageRequest, "cursor" | "limit">;

/** The dietary tags the catalogue indexes; asking it for any other would return nothing. */
const SERVER_DIETARY_FLAGS = new Set(["halal", "vegetarian", "vegan"]);

/**
 * The catalogue pages behind the feed ask the server for the needs it indexes, so a page is not
 * mostly dishes the diner cannot eat. Vegan is the stricter tag: asking for vegetarian too would
 * miss vegan dishes not also tagged vegetarian. Every need is still checked on each card
 * (`meetsDietaryNeeds`), because the cards become bites with no flags of their own.
 */
export function withDietaryNeeds(
  request: EndlessRequest | null,
  needs: readonly string[],
): EndlessRequest | null {
  if (!request || needs.length === 0) return request;
  let flags = [...new Set([...(request.dietaryFlags ?? []), ...needs])].filter((flag) =>
    SERVER_DIETARY_FLAGS.has(flag),
  );
  if (flags.includes("vegan")) flags = flags.filter((flag) => flag !== "vegetarian");
  return flags.length ? { ...request, dietaryFlags: flags } : request;
}

/** True when a catalogue card carries every dietary need, the same rule as isDishSafe. */
export function meetsDietaryNeeds(
  card: Pick<CatalogRawDishCard, "dietaryFlags">,
  needs: readonly string[],
): boolean {
  return needs.every((flag) => card.dietaryFlags.includes(flag));
}

type RootNavigation = NativeStackNavigationProp<RootStackParamList>;
type QuickBitesRoute = RouteProp<RootStackParamList, "QuickBites">;
type QuickBiteGridItem = Bite & { distance?: number };
type QuickBiteMode = "dishes" | "stalls";
const MODE_TABS: { value: QuickBiteMode; label: string; accessibilityLabel: string }[] = [
  { value: "dishes", label: "Dishes", accessibilityLabel: "Show dishes" },
  { value: "stalls", label: "Stalls", accessibilityLabel: "Show stalls" },
];

function QuickBiteStallCard({
  item,
  itemWidth,
  onOpen,
}: {
  item: QuickBiteStallItem;
  itemWidth: number;
  onOpen: (item: QuickBiteStallItem) => void;
}) {
  return (
    <PhotoGridCard
      accessibilityLabel={`Open ${item.venueName}`}
      chipLabel={item.buildingName}
      chipSymbol="nearYou"
      distanceLabel={formatPhotoGridDistance(item.distance)}
      onPress={() => onOpen(item)}
      title={item.venueName}
      width={itemWidth}
    >
      <QuickBiteImagePlaceholder height={itemWidth * PHOTO_GRID_CARD_RATIO} />
      {item.photoUrl.trim() ? (
        <CyclingGridImage
          images={[item.photoUrl]}
          cycleMs={CYCLING_GRID_IMAGE_INTERVAL_MS}
          isAutoCycleActive={false}
          startDelayMs={0}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
    </PhotoGridCard>
  );
}

function QuickBiteImagePlaceholder({ height }: { height: number }) {
  const { palette } = useHungryTheme();

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="Food photo unavailable"
      style={{
        alignItems: "center",
        backgroundColor: palette.surfaceRaised,
        height,
        justifyContent: "center",
        width: "100%",
      }}
    >
      <AppSymbol name="fork.knife" fallback={Utensils} size={28} color={palette.orange} />
    </View>
  );
}

function getQuickBiteImageUrls(item: Bite) {
  return [item.photoUrl, ...(item.mediaUrls ?? [])].filter(
    (imageUrl, index, imageUrls) =>
      imageUrl.trim().length > 0 && imageUrls.indexOf(imageUrl) === index,
  );
}

const QuickBiteGridCard = React.memo(
  function QuickBiteGridCard({
    index,
    item,
    itemWidth,
    isAutoCycleActive,
    onOpen,
    onPrefetch,
  }: {
    index: number;
    item: QuickBiteGridItem;
    itemWidth: number;
    isAutoCycleActive: boolean;
    onOpen: (item: QuickBiteGridItem) => void;
    onPrefetch: (item: QuickBiteGridItem) => void;
  }) {
    // The tile always opens its own dish; only that dish's own photos cycle.
    const imageUrls = useMemo(() => getQuickBiteImageUrls(item), [item]);
    const rating =
      item.cravingCount > 0 && item.rating > 0
        ? `${item.rating.toFixed(1)} (${item.cravingCount})`
        : undefined;

    return (
      <PhotoGridCard
        accessibilityLabel={`Open ${item.dishName} at ${item.venueName}`}
        // The stall, not a person: these are the stall's dishes, not a user's post.
        chipLabel={item.venueName}
        distanceLabel={formatPhotoGridDistance(item.distance)}
        onPress={() => onOpen(item)}
        onPressIn={() => onPrefetch(item)}
        ratingLabel={rating}
        title={item.dishName}
        titleLines={3}
        width={itemWidth}
      >
        <QuickBiteImagePlaceholder height={itemWidth * PHOTO_GRID_CARD_RATIO} />
        <CyclingGridImage
          images={imageUrls.slice(0, 1)}
          cycleMs={CYCLING_GRID_IMAGE_INTERVAL_MS}
          isAutoCycleActive={isAutoCycleActive}
          startDelayMs={0}
          style={StyleSheet.absoluteFill}
        />
      </PhotoGridCard>
    );
  },
  (prev, next) =>
    prev.item.id === next.item.id &&
    prev.item.dishId === next.item.dishId &&
    prev.item.photoUrl === next.item.photoUrl &&
    prev.item.dishName === next.item.dishName &&
    prev.item.venueName === next.item.venueName &&
    prev.item.rating === next.item.rating &&
    prev.item.cravingCount === next.item.cravingCount &&
    prev.item.distance === next.item.distance &&
    prev.itemWidth === next.itemWidth &&
    prev.onOpen === next.onOpen &&
    prev.onPrefetch === next.onPrefetch,
);

/** Same radius the Discover rails read. */
const DISCOVER_AREA_RADIUS_METERS = 3000;

function QuickBitesLoadingGrid({ itemWidth }: { itemWidth: number }) {
  return (
    <View accessibilityLabel="Loading dishes" accessibilityLiveRegion="polite">
      {[0, 1, 2].map((row) => (
        <View key={`quick-bites-loading-${row}`} style={{ flexDirection: "row" }}>
          {[0, 1].map((column) => (
            <Skeleton
              key={`quick-bites-loading-${row}-${column}`}
              width={itemWidth}
              height={itemWidth * 1.35}
              borderRadius={0}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

export const COLLECTION_COPY: Record<
  NonNullable<DiscoverCollection>,
  {
    title: string;
    placeholder: string;
    emptyTitle: string;
    emptyBody: string;
  }
> = {
  quickBites: {
    title: "Dishes near you",
    placeholder: "Find dishes near you...",
    emptyTitle: "No dishes found nearby",
    emptyBody: "Try changing your filters or search query.",
  },
  trending: {
    title: "Most reviewed",
    placeholder: "Find most reviewed dishes...",
    emptyTitle: "No reviewed dishes found nearby",
    emptyBody: "Try another filter or search for a dish.",
  },
  editorChoice: {
    title: "Top rated",
    placeholder: "Find top rated dishes...",
    emptyTitle: "No top rated dishes found nearby",
    emptyBody: "Try another filter or search for a dish.",
  },
  budget: {
    title: "Budget Under S$8",
    placeholder: "Find budget dishes...",
    emptyTitle: "No budget dishes found nearby",
    emptyBody: "Try another filter or search for a dish.",
  },
  lateNight: {
    title: "Late night eats",
    placeholder: "Find late night dishes...",
    emptyTitle: "No late night dishes found nearby",
    emptyBody: "Try another filter or search for a dish.",
  },
};

export function QuickBitesScreen() {
  const navigation = useNavigation<RootNavigation>();
  const route = useRoute<QuickBitesRoute>();
  const { palette, spacing } = useHungryTheme();
  const { width: screenWidth } = useWindowDimensions();
  const gpsLocation = useLocationStore((state) => state.currentLocation);
  const manualCoordinate = useLocationStore((state) => state.manualCoordinate);
  const manualLocation = useLocationStore((state) => state.manualLocation);
  const locationPermission = useLocationStore((state) => state.permission);
  // "See all" from Discover passes its area, so the list matches the rail.
  const areaLatitude = route.params?.latitude;
  const areaLongitude = route.params?.longitude;
  const { coordinate: effectiveCoordinate } = getEffectiveLocation({
    permission: locationPermission,
    currentLocation: gpsLocation,
    manualCoordinate,
  });
  const effectiveLatitude = effectiveCoordinate.latitude;
  const effectiveLongitude = effectiveCoordinate.longitude;
  const currentLocation = useMemo(
    () =>
      typeof areaLatitude === "number" && typeof areaLongitude === "number"
        ? { latitude: areaLatitude, longitude: areaLongitude }
        : { latitude: effectiveLatitude, longitude: effectiveLongitude },
    [areaLatitude, areaLongitude, effectiveLatitude, effectiveLongitude],
  );
  const tasteVector = useProfileStore((state) => state.profile.tasteVector);
  const dietaryPreferences = useProfileStore((state) => state.profile.dietaryPreferences);
  const foodOpenness = useProfileStore((state) => resolveFoodOpenness(state.profile.tasteProfile));
  const collection: DiscoverCollection = route.params?.collection ?? "quickBites";
  const mealPeriod = route.params?.mealPeriod;
  const handoff = useMemo(
    () => (route.params?.handoffKey ? getRailHandoff(route.params.handoffKey) : undefined),
    [route.params?.handoffKey],
  );
  const seedBites = useMemo(() => handoff?.seedBites ?? [], [handoff]);
  const sessionSeed = handoff?.sessionSeed ?? 1;
  const recentImpressions = useMemo(
    () => useFeedFeedbackStore.getState().recentImpressions,

    [sessionSeed],
  );
  const coursePolicy = mealPeriod === "teaTime" ? "teaTime" : "foodFirst";
  const collectionCopy = mealPeriod
    ? {
        ...COLLECTION_COPY[collection],
        title: MEAL_RAILS[mealPeriod].title,
        placeholder: `Find ${MEAL_RAILS[mealPeriod].title.toLowerCase()}...`,
        emptyTitle: `No ${MEAL_RAILS[mealPeriod].title.toLowerCase()} found nearby`,
      }
    : COLLECTION_COPY[collection];

  const isSupabaseDataSource = getServiceProvider().mode === "supabase";
  // Mock and Excel builds fill in from the local data; live builds never read it (HOME-X7).
  const fallbackBites = useMemo(
    () => (isSupabaseDataSource ? [] : getDiscoverBites()),
    [isSupabaseDataSource],
  );
  const [feedLookup, setFeedLookup] = useState<DiscoverDishLookup>(LIVE_FEED_DISH_LOOKUP);
  const dishLookup = isSupabaseDataSource ? feedLookup : undefined;
  // Seed immediately with Home's exact dishes when opened from a Home rail chevron.
  const [bites, setBites] = useState<Bite[]>(() =>
    seedBites.length > 0 ? seedBites : isSupabaseDataSource ? [] : fallbackBites,
  );
  const [isLoading, setIsLoading] = useState(isSupabaseDataSource && seedBites.length === 0);
  const [venueHours, setVenueHours] = useState<VenueHoursLookup>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [fullyVisibleBiteIds, setFullyVisibleBiteIds] = useState<Set<string>>(() => new Set());
  // Raw text stays local so spaces survive typing; it is sanitised only on submit.
  const [searchText, setSearchText] = useState("");
  const [mode, setMode] = useState<QuickBiteMode>("dishes");
  const rememberSearch = useSearchStore((state) => state.rememberSearch);
  const submitSearch = useCallback(() => {
    const query = sanitizeSearchQuery(searchText);
    navigation.navigate("SearchResults", { browseMode: mode, initialQuery: query || undefined });
    if (query) {
      scheduleIdleWork(
        () => {
          rememberSearch(query);
        },
        { timeout: 500, fallbackDelayMs: 80 },
      );
    }
  }, [mode, navigation, rememberSearch, searchText]);

  const prefetchBiteRoute = useCallback(
    (bite: Bite) => {
      prefetchDishDetail(bite.dishId);
      prefetchStallDetail(bite.venueId);
      preloadRoute(navigation, "DishDetail", { dishId: bite.dishId });
    },
    [navigation],
  );

  useEffect(() => {
    let isActive = true;
    // The same feed read the Discover rails use, so "See all" holds the same stalls.
    const loadBites = async () => {
      setLoadFailed(false);
      try {
        if (isSupabaseDataSource) {
          if (seedBites.length === 0) setIsLoading(true);
          const feed = await loadLiveFeed({
            areaName: manualLocation,
            latitude: currentLocation.latitude,
            longitude: currentLocation.longitude,
            radiusMeters: DISCOVER_AREA_RADIUS_METERS,
          });
          if (!isActive) return;
          setFeedLookup(feed.dishLookup);
          setBites(feed.bites);
          setVenueHours(() => feed.venueHours);
          // An empty answer from the offline cache is a failed read, not "nothing nearby".
          setLoadFailed(feed.isFallback && feed.bites.length === 0 && seedBites.length === 0);
          setIsLoading(false);
          return;
        }

        const feed = await getHomeBitesFeed(currentLocation.latitude, currentLocation.longitude);
        if (!isActive) return;
        if (feed && feed.length > 0) {
          const feedIds = new Set(feed.map((bite) => bite.id));
          setBites([...feed, ...fallbackBites.filter((bite) => !feedIds.has(bite.id))]);
        } else {
          setBites(fallbackBites);
        }
      } catch (error) {
        if (!isActive) return;
        reportError(error, { surface: "quick_bites" });
        setBites(isSupabaseDataSource ? seedBites : fallbackBites);
        setLoadFailed(isSupabaseDataSource && seedBites.length === 0);
        setIsLoading(false);
      }
    };
    void loadBites();
    return () => {
      isActive = false;
    };
  }, [currentLocation, fallbackBites, isSupabaseDataSource, manualLocation, reloadKey, seedBites]);

  const endlessRequest = useMemo(() => {
    if (handoff?.endlessRequest !== undefined) return handoff.endlessRequest;
    if (!isSupabaseDataSource) return null;
    const base = {
      coordinate: {
        latitude: currentLocation.latitude,
        longitude: currentLocation.longitude,
      },
      radiusMeters: DISCOVER_AREA_RADIUS_METERS,
    };
    if (mealPeriod) {
      return {
        ...base,
        sort: "quality" as const,
        foodKeywords: [...MEAL_RAILS[mealPeriod].keywords],
      };
    }
    if (collection === "editorChoice" || collection === "trending") {
      return { ...base, sort: "quality" as const };
    }
    if (collection === "budget") {
      return { ...base, sort: "quality" as const, maxPrice: BUDGET_PRICE_CEILING - 0.01 };
    }
    return { ...base, sort: "quality" as const };
  }, [collection, currentLocation, handoff, isSupabaseDataSource, mealPeriod]);

  // Catalogue cards are checked against every need before they become flagless bites.
  const dietaryKeep = useMemo(
    () => ({
      keep: (card: CatalogRawDishCard) => meetsDietaryNeeds(card, dietaryPreferences),
      keepKey: dietaryPreferences.join(","),
    }),
    [dietaryPreferences],
  );
  const endlessRail = useEndlessDishRail(
    withDietaryNeeds(endlessRequest, dietaryPreferences),
    dietaryKeep,
  );
  const hawkerEndlessRequest = useMemo(() => {
    if (!isSupabaseDataSource || mealPeriod) return null;
    if (collection !== "quickBites" && collection !== "budget") return null;
    return {
      coordinate: {
        latitude: currentLocation.latitude,
        longitude: currentLocation.longitude,
      },
      radiusMeters: DISCOVER_AREA_RADIUS_METERS,
      sort: "quality" as const,
      buildingTypes: ["hawker_centre", "coffeeshop", "food_court"],
      ...(collection === "budget" ? { maxPrice: BUDGET_PRICE_CEILING - 0.01 } : {}),
    };
  }, [collection, currentLocation, isSupabaseDataSource, mealPeriod]);
  const hawkerEndlessRail = useEndlessDishRail(
    withDietaryNeeds(hawkerEndlessRequest, dietaryPreferences),
    dietaryKeep,
  );
  const [maxScrolledIndex, setMaxScrolledIndex] = useState(0);
  const quickBiteDishMap = useMemo(() => {
    const map = new Map<string, DishDetail>();
    const repo = isSupabaseDataSource ? undefined : getDataRepository();
    for (const bite of bites) {
      const found = dishLookup?.getDishById(bite.dishId) ?? repo?.getDishById(bite.dishId);
      if (found) map.set(bite.dishId, found);
    }
    return map;
  }, [bites, dishLookup, isSupabaseDataSource]);

  const baseBites = useMemo(() => {
    const all = getDiscoverBiteCollection(collection, bites, dishLookup, venueHours);
    const baseCategoryPool = mealPeriod ? bitesForMealPeriod(all, mealPeriod) : all;
    const rankedArea = recommendBites(baseCategoryPool, quickBiteDishMap, {
      tasteVector,
      dietaryFlags: dietaryPreferences,
      openness: foodOpenness,
      enableDistanceDecay: false,
      sessionSeed,
      coursePolicy,
      mealPeriod,
      recentImpressions,
      reserveFresh: false,
    }).bites;

    // Keep Home's exact seedBites first in exact order, then append the rest of the area feed.
    // A seed the feed knows to clash with the diner's needs is left out, like any other dish.
    const safeSeeds = dietaryPreferences.length
      ? seedBites.filter((bite) => {
          const dish = dishLookup?.getDishById(bite.dishId);
          return !dish || isDishSafe(dish, dietaryPreferences);
        })
      : seedBites;
    const seedIds = new Set(safeSeeds.map((bite) => bite.dishId));
    const merged: Bite[] = [...safeSeeds];
    for (const bite of rankedArea) {
      if (seedIds.has(bite.dishId)) continue;
      seedIds.add(bite.dishId);
      merged.push(bite);
    }
    return merged;
  }, [
    bites,
    collection,
    coursePolicy,
    dietaryPreferences,
    dishLookup,
    quickBiteDishMap,
    foodOpenness,
    mealPeriod,
    recentImpressions,
    seedBites,
    sessionSeed,
    tasteVector,
    venueHours,
  ]);

  const filterEndlessPage = useCallback(
    (page: readonly Bite[]) => {
      let filtered = page;
      if (collection === "editorChoice") {
        filtered = filtered.filter((bite) => bite.rating >= TOP_RATED_MIN_RATING);
      } else if (collection === "budget") {
        filtered = filtered.filter((bite) => bite.price > 0 && bite.price < BUDGET_PRICE_CEILING);
      } else if (collection === "trending") {
        filtered = filtered.filter((bite) => bite.cravingCount > 0);
      }
      if (mealPeriod) {
        filtered = bitesForMealPeriod(filtered, mealPeriod);
      }
      return filtered;
    },
    [collection, mealPeriod],
  );

  const orderedPages = useStablePageOrder(
    [
      { id: "hawker", pages: hawkerEndlessRail.pages.map(filterEndlessPage) },
      { id: "general", pages: endlessRail.pages.map(filterEndlessPage) },
    ],
    `${collection}:${mealPeriod ?? ""}:${sessionSeed}`,
  );

  const collectionBites = useMemo(
    () =>
      appendRankedPages(baseBites, orderedPages, quickBiteDishMap, {
        tasteVector,
        // Every page card already met the diner's needs (dietaryKeep), and the bites carry no
        // flags to check again here: gating them on a missing dish would drop every one.
        dietaryFlags: [],
        openness: foodOpenness,
        enableDistanceDecay: false,
        sessionSeed,
        coursePolicy,
        mealPeriod,
        recentImpressions,
        reserveFresh: false,
      }),
    [
      baseBites,
      coursePolicy,
      quickBiteDishMap,
      foodOpenness,
      mealPeriod,
      orderedPages,
      recentImpressions,
      sessionSeed,
      tasteVector,
    ],
  );

  const stableGridItemsRef = useRef<Map<string, QuickBiteGridItem>>(new Map());
  const filteredBites = useMemo(() => {
    const cache = stableGridItemsRef.current;
    // Reuse identical item references so appending background pages never re-renders visible cards.
    return collectionBites.map((bite) => {
      const distance = getDiscoverBiteDistance(bite, dishLookup);
      const prev = cache.get(bite.id);
      if (
        prev &&
        prev.dishId === bite.dishId &&
        prev.photoUrl === bite.photoUrl &&
        prev.dishName === bite.dishName &&
        prev.venueName === bite.venueName &&
        prev.rating === bite.rating &&
        prev.cravingCount === bite.cravingCount &&
        prev.distance === distance
      ) {
        return prev;
      }
      const next: QuickBiteGridItem = { ...bite, distance };
      cache.set(bite.id, next);
      return next;
    });
  }, [collectionBites, dishLookup]);

  useEffect(() => {
    const start = Math.max(0, maxScrolledIndex);
    prefetchImages(
      filteredBites.slice(start, start + 24).map((bite) => bite.photoUrl),
      24,
    );
  }, [filteredBites, maxScrolledIndex]);

  // Continuous rolling-buffer pre-loading: always keep at least 96 dishes (~2 pages) loaded
  // ahead of the user's scroll position throughout the entire session.
  const ROLLING_BUFFER_ITEMS = 96;
  useEffect(() => {
    if (mode !== "dishes") return;
    const bufferRemaining = filteredBites.length - maxScrolledIndex;
    if (bufferRemaining >= ROLLING_BUFFER_ITEMS) return;
    if (endlessRequest && endlessRail.hasMore && !endlessRail.isLoadingMore) {
      endlessRail.loadMore();
    }
    if (hawkerEndlessRequest && hawkerEndlessRail.hasMore && !hawkerEndlessRail.isLoadingMore) {
      hawkerEndlessRail.loadMore();
    }
  }, [
    endlessRail.hasMore,
    endlessRail.isLoadingMore,
    endlessRail.loadMore,
    endlessRequest,
    filteredBites.length,
    hawkerEndlessRail.hasMore,
    hawkerEndlessRail.isLoadingMore,
    hawkerEndlessRail.loadMore,
    hawkerEndlessRequest,
    maxScrolledIndex,
    mode,
  ]);

  const numColumns = 2;
  const itemWidth = screenWidth / numColumns;
  const estimatedRowHeight = Math.max(180, itemWidth * PHOTO_GRID_CARD_RATIO + 64);
  const handleListScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (mode !== "dishes") return;
      const { contentOffset, layoutMeasurement } = event.nativeEvent;
      const bottomOffset = contentOffset.y + layoutMeasurement.height;
      const nextIndex = Math.max(0, Math.floor(bottomOffset / estimatedRowHeight) * numColumns);
      setMaxScrolledIndex((prev) => (nextIndex > prev + 8 ? nextIndex : prev));
    },
    [estimatedRowHeight, mode, numColumns],
  );
  const fullTileViewabilityConfig = useRef({ itemVisiblePercentThreshold: 100 }).current;
  const handleFullyVisibleBitesChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      const nextIds = viewableItems
        .filter((token) => token.isViewable && token.item)
        .map((token) => (token.item as QuickBiteGridItem).id);
      setFullyVisibleBiteIds((prev) => {
        if (prev.size === nextIds.length && nextIds.every((id) => prev.has(id))) {
          return prev;
        }
        return new Set(nextIds);
      });
    },
  ).current;

  const openBite = useCallback(
    (activeItem: QuickBiteGridItem) =>
      navigation.navigate("DishDetail", { dishId: activeItem.dishId, source: "quick_bites" }),
    [navigation],
  );
  const renderBiteItem = useCallback(
    ({
      item,
      index,
      extraData,
    }: {
      item: QuickBiteGridItem;
      index: number;
      extraData?: ReadonlySet<string>;
    }) => (
      <QuickBiteGridCard
        index={index}
        isAutoCycleActive={Boolean(extraData?.has(item.id))}
        item={item}
        itemWidth={itemWidth}
        onOpen={openBite}
        onPrefetch={prefetchBiteRoute}
      />
    ),
    [itemWidth, openBite, prefetchBiteRoute],
  );

  const stallRows = useMemo(() => groupBitesByStall(filteredBites), [filteredBites]);
  const openStall = useCallback(
    (stall: QuickBiteStallItem) => navigation.navigate("StallDetail", { venueId: stall.venueId }),
    [navigation],
  );
  const renderGridItem = useCallback(
    (info: {
      item: QuickBiteGridItem | QuickBiteStallItem;
      index: number;
      extraData?: ReadonlySet<string>;
    }) =>
      mode === "dishes" ? (
        renderBiteItem({ ...info, item: info.item as QuickBiteGridItem })
      ) : (
        <QuickBiteStallCard
          item={info.item as QuickBiteStallItem}
          itemWidth={itemWidth}
          onOpen={openStall}
        />
      ),
    [itemWidth, mode, openStall, renderBiteItem],
  );
  const shownCount = mode === "dishes" ? filteredBites.length : stallRows.length;
  const [one, many] = mode === "dishes" ? ["dish", "dishes"] : ["stall", "stalls"];
  const countSuffix = mode === "dishes" && endlessRail.hasMore ? "+" : "";
  const summary = isLoading
    ? collectionCopy.title
    : `${collectionCopy.title} · ${shownCount}${countSuffix} ${shownCount === 1 ? one : many}`;
  const insets = useSafeAreaInsets();

  return (
    <Screen scroll={false} fullWidth style={{ backgroundColor: palette.bg }}>
      <View
        style={[
          styles.header,
          {
            paddingHorizontal: spacing[4],
            paddingTop: spacing[2],
            backgroundColor: palette.bg,
            zIndex: 10,
          },
        ]}
      >
        <View style={styles.titleRow}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Go back"
            accessibilityHint="Returns to the previous screen"
            onPress={() => navigation.goBack()}
            style={styles.backBtn}
            hitSlop={8}
          >
            <AppSymbol name="back" size={24} weight="medium" color={palette.text} />
          </PressableScale>
          <View style={styles.searchWrap}>
            <TextInput
              accessibilityLabel={`Search ${mode}`}
              autoCorrect={false}
              onChangeText={setSearchText}
              onSubmitEditing={submitSearch}
              placeholder={`Search all ${mode}`}
              placeholderTextColor={palette.textMuted}
              returnKeyType="search"
              style={[
                styles.searchInput,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                  color: palette.text,
                  paddingRight: searchText.length > 0 ? 44 : 12,
                },
              ]}
              value={searchText}
            />
            {searchText.length > 0 ? (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => setSearchText("")}
                style={styles.clearBtn}
              >
                <AppSymbol name="close" size={16} color={palette.textMuted} />
              </PressableScale>
            ) : null}
          </View>
        </View>
        <UnderlineTabs
          accessibilityLabel="Collection results"
          fill
          tabs={MODE_TABS}
          value={mode}
          onChange={setMode}
        />
      </View>

      <AppText
        accessibilityRole="header"
        tone="secondary"
        variant="bodySmall"
        style={{ paddingHorizontal: spacing[4], paddingVertical: spacing[2] }}
      >
        {summary}
      </AppText>
      <View style={{ flex: 1, width: "100%" }}>
        <FlashList
          key={mode}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          data={
            (mode === "dishes" ? filteredBites : stallRows) as (
              | QuickBiteGridItem
              | QuickBiteStallItem
            )[]
          }
          renderItem={renderGridItem}
          extraData={fullyVisibleBiteIds}
          keyExtractor={(item) => item.id}
          onViewableItemsChanged={handleFullyVisibleBitesChanged}
          viewabilityConfig={fullTileViewabilityConfig}
          // @ts-ignore
          estimatedItemSize={220}
          numColumns={numColumns}
          onScroll={handleListScroll}
          scrollEventThrottle={250}
          onEndReached={
            mode === "dishes" && (endlessRail.hasMore || hawkerEndlessRail.hasMore)
              ? () => {
                  if (endlessRail.hasMore) endlessRail.loadMore();
                  if (hawkerEndlessRail.hasMore) hawkerEndlessRail.loadMore();
                }
              : undefined
          }
          onEndReachedThreshold={1.8}
          contentContainerStyle={{ paddingBottom: insets.bottom + spacing[6] }}
          showsVerticalScrollIndicator={false}
          ListFooterComponent={
            mode === "dishes" && endlessRail.isLoadingMore ? (
              <View style={{ paddingVertical: spacing[4], alignItems: "center" }}>
                <AppText tone="muted" variant="bodySmall">
                  Loading more dishes...
                </AppText>
              </View>
            ) : null
          }
          ListEmptyComponent={
            isLoading ? (
              <QuickBitesLoadingGrid itemWidth={itemWidth} />
            ) : (
              <View
                style={{
                  marginTop: spacing[12],
                  alignItems: "center",
                  gap: spacing[4],
                  width: "100%",
                }}
              >
                <View style={styles.emptyStateIcon}>
                  <AppSymbol name="dish" size={40} color={palette.textMuted} />
                </View>
                <View
                  style={{ alignItems: "center", gap: spacing[1], paddingHorizontal: spacing[8] }}
                >
                  <AppText variant="h3" style={{ textAlign: "center" }}>
                    {loadFailed ? "Couldn't load dishes" : collectionCopy.emptyTitle}
                  </AppText>
                  <AppText tone="muted" style={{ textAlign: "center" }}>
                    {loadFailed ? "Check your connection and try again." : collectionCopy.emptyBody}
                  </AppText>
                </View>
                {loadFailed ? (
                  <Button label="Try again" onPress={() => setReloadKey((key) => key + 1)} />
                ) : null}
              </View>
            )
          }
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { paddingBottom: 12 },
  titleRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    marginBottom: 8,
  },
  backBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  searchWrap: { flex: 1, justifyContent: "center" },
  clearBtn: {
    position: "absolute",
    right: 0,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyStateIcon: {
    alignItems: "center",
    height: 72,
    justifyContent: "center",
    width: 72,
  },
  searchInput: {
    borderRadius: 18,
    borderWidth: 1,
    flex: 1,
    fontSize: 16,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
});
