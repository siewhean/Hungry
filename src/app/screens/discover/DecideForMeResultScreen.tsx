import { startPhonePickTiming } from "@/lib/monitoring/phonePickTiming";
import { usesPhoneSample } from "@/lib/services/oraclePhone";
import { FeedbackThumbs } from "@/components/feedback/FeedbackThumbs";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  View,
  StyleSheet,
  PanResponder,
  Pressable,
  type ScrollView,
  useWindowDimensions,
} from "react-native";
import ReAnimated, {
  Easing as ReEasing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronLeft, Heart, Share2 } from "@/components/ui/appSymbolIcons";
import * as Haptics from "@/lib/haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";

import type { DecideRequirements, RootStackParamList } from "@/app/navigation/navigationTypes";
import { MapPinBowlIllustration } from "@/components/icons/food/PlaceIllustrations";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { firstDishTimingProps } from "@/lib/analytics/firstDishTiming";
import { reportError } from "@/lib/monitoring/reportError";
import { LocationGate } from "@/components/discover/LocationGate";
import { NoDishPhoto } from "@/components/dish/NoDishPhoto";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Badge,
  Button,
  Card,
  ChipGroup,
  EmptyState,
  Screen,
} from "@/components/ui";
import { forYouReason } from "@/features/discover/mallMode";
import { dishPrefillFrom } from "@/features/detail/dishPrefill";
import { formatDishUpdated } from "@/features/detail/dishFreshness";
import { formatDistanceLabel } from "@/features/discovery/distanceLabel";
import { formatDishPrice } from "@/features/detail/dishPrice";
import {
  applyDecideAnswers,
  decideServerFilters,
  describeDecideAnswers,
  type DecideAnswers,
} from "@/features/discovery/decideQuiz";
import { findBuildingById } from "@/features/discovery/discovery";
import {
  decideInitialRadiusMeters,
  instantPickCourse,
  mealFirstCandidates,
  DECIDE_RADIUS_STEPS_METERS,
  formatOpenLabel,
  decideTasteScore,
  keepScoreOrder,
  meetsDecidePriceCap,
  spreadAcrossBuildings,
  preferOpenStalls,
  rankDecideCandidates,
  type OpenAwareCandidates,
} from "@/features/discovery/decideForMeCandidates";
import { buildStallMapsUrl } from "@/features/detail/stallLocation";
import { isSoldOut } from "@/features/merchant/menuSections";
import { openTrustedMapsUrl } from "@/lib/security/safeLinking";
import { shareLink } from "@/features/share/messagingShare";
import { webShareUrl } from "@/constants/links";
import {
  countNegativeTasteSignals,
  hasTrustedTasteProfile,
  TASTE_LABELS,
  tasteAxisMatchPercent,
  tasteMatchPercent,
} from "@/lib/ai/tasteEngine";
import { canShowTastePercent, tasteTrust } from "@/lib/ai/tasteTrust";
import { filterSafeDishes } from "@/lib/ai/dietaryGate";
import { LIKELY_MATCH_MIN_PERCENT } from "@/features/detail/menuPalate";
import {
  catalogReadOutcome,
  catalogRequestScope,
  requireCurrentCatalogScope,
} from "@/lib/services/catalogReads";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import { useFoodHistory } from "@/hooks/useFoodHistory";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { mixByFoodHistory } from "@/lib/ai/exploration";
import { useDiscoveryStore } from "@/store/useDiscoveryStore";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { saveDishAfterSignIn } from "@/features/auth/finishGuestAction";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type {
  Coordinate,
  DietaryFlag,
  DishDetail,
  TasteVector,
  VenueSummary,
} from "@/types/domain";

function TasteMiniBar({
  label,
  userVal,
  dishVal,
  accentColor,
}: {
  label: string;
  userVal: number;
  dishVal: number;
  accentColor: string;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const match = tasteAxisMatchPercent(userVal, dishVal);

  return (
    <View style={{ flex: 1, gap: spacing[1], minWidth: "30%" }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <AppText variant="micro">{label}</AppText>
        <AppText variant="micro" tone="muted">
          {match}%
        </AppText>
      </View>
      <View
        style={{
          backgroundColor: palette.border,
          borderRadius: radii.pill,
          height: 4,
          overflow: "hidden",
        }}
      >
        <View
          style={{
            backgroundColor: match >= 70 ? accentColor : palette.textMuted,
            borderRadius: radii.pill,
            height: "100%",
            width: `${match}%`,
          }}
        />
      </View>
    </View>
  );
}

/** The number is shown as it is: a pick that appears once does not need to count up to it. */
function AnimatedMatchBadge({ percent }: { percent: number }) {
  const { palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  // A new pick fades the badge in from 96% (a strong ease-out, 200 ms). Reduce Motion: no movement.
  const entrance = useSharedValue(1);
  const entranceStyle = useAnimatedStyle(() => ({
    opacity: 0.4 + 0.6 * entrance.value,
    transform: [{ scale: 0.96 + 0.04 * entrance.value }],
  }));

  useEffect(() => {
    if (reduceMotion) {
      entrance.value = 1;
      return;
    }
    entrance.value = 0;
    entrance.value = withTiming(1, { duration: 200, easing: ReEasing.bezier(0.23, 1, 0.32, 1) });
  }, [entrance, percent, reduceMotion]);

  return (
    <ReAnimated.View
      style={[
        {
          alignItems: "center",
          alignSelf: "flex-start",
          backgroundColor: `${palette.orange}22`,
          borderRadius: radii.pill,
          flexDirection: "row",
          gap: spacing[2],
          paddingHorizontal: spacing[3],
          paddingVertical: spacing[4],
        },
        entranceStyle,
      ]}
    >
      {/* accentText, not orange: 19 px semibold orange on the tint is under 4.5:1 in light mode. */}
      <AppText variant="h3" style={{ color: palette.accentText }}>
        {percent}% taste match
      </AppText>
    </ReAnimated.View>
  );
}

const HERO_HEIGHT_RATIO = 0.75;
/** The hero of a pick with no photo, below the status bar. */
const NO_PHOTO_HERO_HEIGHT = 120;
const BACK_BUTTON_SIZE = 44;
/** A swipe left on the photo this far (or faster) asks for another pick. */
const SWIPE_ANOTHER_PICK_DX = -60;
const RADIUS_STEPS_METERS = DECIDE_RADIUS_STEPS_METERS;
type RootNavigation = NativeStackNavigationProp<RootStackParamList>;

/** react-native-web drops aria-selected on buttons, so the label says which radius is on. */
const radiusOptions = (selectedMeters: number) =>
  RADIUS_STEPS_METERS.map((meters) => ({
    id: String(meters),
    label: `${meters / 1000} km`,
    accessibilityLabel: `Search within ${meters / 1000} kilometres${meters === selectedMeters ? ", selected" : ""}`,
  }));

function nextRadius(currentRadius: number) {
  return RADIUS_STEPS_METERS.find((value) => value > currentRadius);
}

/** Dishes asked for per search: the server's maximum, so the quiz answers have a pool to narrow. */
const DECIDE_POOL_SIZE = 50;
/** Pages of that size read per search, so one busy mall cannot fill the whole pool. */
const DECIDE_POOL_PAGES = 3;
/**
 * Inside a big mall the first pages can all be that mall's dishes. Reading goes on, up to this
 * many pages, until this many dishes from other buildings are in the pool.
 */
const DECIDE_POOL_MAX_PAGES = 8;
const DECIDE_POOL_OUTSIDE_TARGET = 60;
/** The hero and two alternatives on the one-tap result. */
const INSTANT_PICK_TARGET = 3;

/** Dishes in the pool that are not in its busiest building (the mall the diner is probably in). */
function dishesOutsideBusiestBuilding(pool: ReadonlyMap<string, DishDetail>): number {
  const perBuilding = new Map<string, number>();
  for (const dish of pool.values()) {
    perBuilding.set(dish.buildingId, (perBuilding.get(dish.buildingId) ?? 0) + 1);
  }
  return pool.size - Math.max(0, ...perBuilding.values());
}
type LoadedCandidates = OpenAwareCandidates & {
  incomplete: boolean;
  dietaryEvidenceMissing: boolean;
  mealFirst: boolean;
  venues: Map<string, VenueSummary>;
};

/** Search inside the selected radius and verify each eligible stall before ranking. */
async function loadCandidates(
  tasteVector: TasteVector,
  hasTasteProfile: boolean,
  dietaryFlags: DietaryFlag[],
  radius: number,
  location: Coordinate,
  maxDishBudget?: number,
  answers?: DecideAnswers,
  requirements?: DecideRequirements,
  venueCache: Map<string, VenueSummary> = new Map(),
  instantPick = false,
): Promise<LoadedCandidates> {
  const scope = catalogRequestScope();
  const service = getHungryService();
  const requiredDiet = [...new Set([...dietaryFlags, ...(requirements?.dietaryFlags ?? [])])];
  const { maxPrice: answerMaxPrice, ...keywords } = decideServerFilters(answers ?? {});
  const prices = [maxDishBudget, answerMaxPrice, requirements?.maxPrice].filter(
    (price) => price !== undefined,
  );
  const maxPrice = prices.length ? Math.min(...prices) : undefined;
  const now = new Date();
  const seenDishIds = new Set<string>();
  const attemptedVenueIds = new Set<string>();
  // Keep bundled evidence local to this load so a radius change rechecks its age.
  const venuesById = new Map(venueCache);
  const eligibleDishes: DishDetail[] = [];
  const openDishes = new Map<string, DishDetail>();
  let cursor: { score: number; dishId: string } | undefined;
  let exhaustedSearch = false;

  // A later outage cannot invalidate a verified pick from this same account.
  // Never consume a cancellation, denial, rate limit or malformed response.
  const recoverPartial = (error: unknown) => {
    requireCurrentCatalogScope(scope);
    const reason = catalogReadOutcome(error);
    if (
      !instantPick ||
      !openDishes.size ||
      (reason !== "timeout" && reason !== "network" && reason !== "server")
    ) {
      throw error;
    }
    reportError(error, { screen: "DecideForMeResult", action: "load_more_candidates" });
    return undefined;
  };

  let sampled = false;
  for (let page = 0; page < DECIDE_POOL_MAX_PAGES; page += 1) {
    const filters = {
      query: "",
      categories: [],
      dietaryFlags: requiredDiet,
      tasteValues: tasteVector,
      radius,
      latitude: location.latitude,
      longitude: location.longitude,
      maxPrice,
      limit: DECIDE_POOL_SIZE,
      cursor,
      ...keywords,
    };
    sampled = usesPhoneSample(filters);
    // n-plus-one-ok: each page starts after the last row of the previous page
    const results = await service.discovery
      .searchDishes(filters, tasteVector)
      .catch(recoverPartial);
    requireCurrentCatalogScope(scope);
    if (!results) break;
    const bundled = new Map<string, DishDetail>();
    const newDishes = results.flatMap(({ dish, decideEvidence }) => {
      if (seenDishIds.has(dish.id)) return [];
      seenDishIds.add(dish.id);
      if (decideEvidence && decideEvidence.venue.id === dish.venueId) {
        const age = Date.now() - decideEvidence.checkedAtMs;
        if (age >= 0 && age <= 5 * 60_000) {
          venuesById.set(dish.venueId, decideEvidence.venue);
          // Preserve the original counter/menu check date for capped picks.
          bundled.set(dish.id, { ...dish, priceCheckedAt: decideEvidence.catalogPriceCheckedAt });
        }
      }
      return [dish];
    });

    const nearbyDishes = filterSafeDishes(newDishes, requiredDiet).filter(
      (dish) =>
        dish.distanceMeters <= radius &&
        (!requirements?.buildingId || dish.buildingId === requirements.buildingId) &&
        !isSoldOut(dish.availabilityFlags),
    );
    let dishesWithPriceEvidence = nearbyDishes;
    if (maxPrice !== undefined && nearbyDishes.length && service.discovery.getDishPriceEvidence) {
      const missing = nearbyDishes.filter((dish) => !bundled.has(dish.id));
      // n-plus-one-ok: at most one batched evidence read per search page
      const evidence = missing.length
        ? await service.discovery
            .getDishPriceEvidence(missing.map((dish) => dish.id))
            .catch(recoverPartial)
        : [];
      requireCurrentCatalogScope(scope);
      if (!evidence) break;
      const priceByDish = new Map(evidence.map((facts) => [facts.id, facts]));
      dishesWithPriceEvidence = nearbyDishes.flatMap((dish) => {
        const snapshot = bundled.get(dish.id);
        if (snapshot) return [snapshot];
        const facts = priceByDish.get(dish.id);
        return facts ? [{ ...dish, ...facts }] : [];
      });
    }
    const matchesAnswers = applyDecideAnswers(dishesWithPriceEvidence, answers ?? {}, {
      strict: true,
    }).dishes;
    const eligible = matchesAnswers.filter((dish) => meetsDecidePriceCap(dish, maxPrice, now));
    eligibleDishes.push(...eligible);
    const unreadIds = [...new Set(eligible.map((dish) => dish.venueId))].filter(
      (id) => !venuesById.has(id) && !attemptedVenueIds.has(id),
    );
    if (unreadIds.length) {
      for (const id of unreadIds) attemptedVenueIds.add(id);
      // n-plus-one-ok: one hours batch per search page, up to 50 unique stalls
      const venues = await service.discovery.getVenuesByIds(unreadIds).catch((error: unknown) => {
        if (instantPick) return recoverPartial(error);
        reportError(error, { screen: "DecideForMeResult", action: "load_venue_hours" });
        return [];
      });
      requireCurrentCatalogScope(scope);
      if (!venues) break;
      for (const venue of venues) {
        venuesById.set(venue.id, venue);
        venueCache.set(venue.id, venue);
      }
    }
    for (const dish of preferOpenStalls(eligible, venuesById, now).candidates) {
      openDishes.set(dish.id, dish);
    }

    const last = results.at(-1);
    if (results.length < DECIDE_POOL_SIZE || !last) {
      exhaustedSearch = true;
      break;
    }
    // Three nearby drinks should not prevent a meal later in this same snapshot.
    if (
      instantPick &&
      openDishes.size >= INSTANT_PICK_TARGET &&
      (!sampled ||
        Array.from(openDishes.values()).some((dish) => instantPickCourse(dish) === "meal"))
    )
      break;
    // A repeated full page means the service cannot advance its cursor.
    if (!newDishes.length) break;
    if (
      !(sampled && instantPick) &&
      page + 1 >= DECIDE_POOL_PAGES &&
      dishesOutsideBusiestBuilding(openDishes) >= DECIDE_POOL_OUTSIDE_TARGET
    ) {
      break;
    }
    cursor = { score: last.score, dishId: last.dish.id };
  }

  // A bounded pilot sample cannot establish that every match is closed.
  if (sampled) exhaustedSearch = false;
  const openAware = preferOpenStalls(eligibleDishes, venuesById, now);
  const mealFirst = sampled && instantPick;
  return {
    ...openAware,
    mealFirst,
    venues: venuesById,
    onlyClosed: exhaustedSearch && openAware.onlyClosed,
    incomplete: !exhaustedSearch,
    dietaryEvidenceMissing: sampled && requiredDiet.length > 0 && !seenDishIds.size,
    candidates: spreadAcrossBuildings(
      rankDecideCandidates(
        mealFirst ? mealFirstCandidates(openAware.candidates) : openAware.candidates,
        {
          tasteVector,
          hasTasteProfile,
          dietaryFlags: requiredDiet,
          radiusMeters: radius,
        },
      ),
    ),
  };
}

function formatDistance(distanceMeters: number) {
  return formatDistanceLabel(distanceMeters, { away: true });
}

const PICK_REASON_DIMS: { key: keyof TasteVector; label: string }[] = [
  { key: "sweet", label: "Sweet" },
  { key: "spicy", label: "Spicy" },
  { key: "sour", label: "Sour" },
  { key: "salty", label: "Salty" },
  { key: "rich", label: "Rich" },
  { key: "aromatic", label: "Aroma" },
];

function buildPickReason(
  userVector: TasteVector,
  dish: DishDetail,
  match: number,
  hasProfile: boolean,
  estimatedTaste = false,
) {
  // A guest who skipped the quiz has no profile to be "dialled in" to.
  if (!hasProfile) return "Popular nearby. Take the taste quiz to get picks tuned to you.";
  const sortedDims = PICK_REASON_DIMS.map((dimension) => ({
    ...dimension,
    diff: Math.abs(userVector[dimension.key] - dish.tasteVector[dimension.key]),
  })).sort((left, right) => left.diff - right.diff);
  const topMatch = sortedDims[0];
  // An estimated taste is a guess from dishes like it, so the reason says so.
  if (estimatedTaste) {
    return match >= LIKELY_MATCH_MIN_PERCENT
      ? `${forYouReason(dish, userVector)}. Taste is estimated.`
      : "A nearby pick. Its taste is an estimate until someone reviews it.";
  }
  return match >= 80
    ? `This dish is dialled in to your taste profile — especially the ${topMatch.label.toLowerCase()}.`
    : match >= 60
      ? `A strong pick based on your ${topMatch.label.toLowerCase()} and ${sortedDims[1].label.toLowerCase()} preferences.`
      : `A nearby pick that still aligns with your strongest taste dimensions.`;
}

/** Why a backup beats (or differs from) the current pick, in the signals the diner can check. */
function buildAlternativeReason(pick: DishDetail, current: DishDetail, matchPercent?: number) {
  const reasons: string[] = [];
  if (matchPercent !== undefined) reasons.push(`${matchPercent}% match`);
  if (pick.distanceMeters > 0 && pick.distanceMeters < current.distanceMeters - 50) {
    reasons.push("Closer");
  }
  if (pick.price > 0 && current.price > 0 && pick.price < current.price) reasons.push("Cheaper");
  if (pick.reviewCount > 0 && pick.rating >= current.rating + 0.2) reasons.push("Higher rated");
  return reasons.length ? reasons.join(" · ") : "Another good option nearby";
}

/** The next two distinct candidates after the current pick, shown as backups. */
function getOtherPicks(candidates: DishDetail[], currentIndex: number) {
  const current = candidates[currentIndex];
  const picks: DishDetail[] = [];
  for (let offset = 1; offset < candidates.length && picks.length < 2; offset += 1) {
    const candidate = candidates[(currentIndex + offset) % candidates.length];
    if (
      candidate &&
      candidate.id !== current?.id &&
      !picks.some((pick) => pick.id === candidate.id)
    ) {
      picks.push(candidate);
    }
  }
  return picks;
}

export function DecideForMeResultScreen() {
  const [recordPick] = useState(startPhonePickTiming);
  const navigation = useNavigation<RootNavigation>();
  const repository = getDataRepository();
  const { palette, spacing, radii } = useHungryTheme();
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const profile = useProfileStore((state) => state.profile);
  const recordTasteInteraction = useProfileStore((state) => state.recordTasteInteraction);
  const toggleFavourite = useProfileStore((state) => state.toggleFavourite);
  const skippedTasteQuiz = useSessionStore((state) => state.hasSkippedTasteQuiz);
  const storedPick = useDiscoveryStore((state) => state.decideForMe);
  const setDecideForMe = useDiscoveryStore((state) => state.setDecideForMe);
  const showToast = useUIStore((state) => state.showToast);
  const requireAccount = useRequireAccount();
  const currentLocation = useLocationStore((state) => state.currentLocation);
  const manualCoordinate = useLocationStore((state) => state.manualCoordinate);
  const locationPermission = useLocationStore((state) => state.permission);
  // Same effective location as the Discover feed: a manual pick wins over GPS.
  const { coordinate: effectiveLocation, isApproximate: isLocationApproximate } =
    getEffectiveLocation({ permission: locationPermission, currentLocation, manualCoordinate });
  const [searchRadius, setSearchRadius] = useState(() =>
    // Read once, as the quiz does, so a flag that loads later cannot move the ring mid-visit.
    decideInitialRadiusMeters({ expose: true }),
  );
  const radiusChosen = useRef(false);
  const [resultIndex, setResultIndex] = useState(0);
  const route = useRoute<RouteProp<RootStackParamList, "DecideForMeResult">>();
  // Where Decide-for-me was opened from. Discover tracks `decide_for_me_triggered`
  // before navigating; every other entry point is tracked here, once per open.
  const entrySurface = route.params?.surface ?? "direct";
  const answers = route.params?.answers;
  const requirements = route.params?.requirements;

  // The taste vector as it was when the screen opened. Every tap here records a taste signal
  // that moves the stored vector; reading it live would refetch the pool, restart the match
  // counter and reorder "Other picks" under the person's finger.
  const [tasteVector] = useState(() => profile.tasteVector);
  const [hasTasteProfile] = useState(() =>
    hasTrustedTasteProfile(profile.tasteVector, {
      skippedTasteQuiz,
      signalCount: profile.recommendationSignals?.signalCount,
      negativeSignalCount: countNegativeTasteSignals(
        useProfileStore.getState().tasteInteractionEvents,
      ),
    }),
  );

  useEffect(() => {
    if (entrySurface === "discover") return; // Discover tracks the trigger itself.
    trackAnalyticsEvent("decide_for_me_triggered", {
      surface: entrySurface,
      radius_m: decideInitialRadiusMeters(),
    });
  }, [entrySurface]);

  // A pick left in the store by an earlier visit (a push or Home open does not clear it) must
  // not be shown, logged or kept: this screen picks afresh every time it opens.
  useEffect(() => {
    setDecideForMe(undefined);
  }, [setDecideForMe]);

  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<ScrollView>(null);
  // The swipe handler is built once; it calls whatever "Another pick" does on the latest render.
  const anotherPickRef = useRef<() => void>(() => undefined);
  const swipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        Math.abs(gesture.dx) > 16 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dx <= SWIPE_ANOTHER_PICK_DX) anotherPickRef.current();
      },
    }),
  ).current;

  const { history: foodHistory, openness } = useFoodHistory();
  const [candidatePool, setCandidatePool] = useState<LoadedCandidates>();
  const shownRadius = searchRadius;
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const venueCacheRef = useRef(new Map<string, VenueSummary>());
  // Rerolled dishes are skipped only for the current result visit.
  const [seenIds, setSeenIds] = useState<ReadonlySet<string>>(() => new Set());
  const locationLatitude = effectiveLocation.latitude;
  const locationLongitude = effectiveLocation.longitude;
  useEffect(() => {
    // No GPS fix and no area picked: the coordinate is only the Maxwell default, so
    // nothing is picked until the person chooses an area (see the prompt below).
    if (isLocationApproximate) {
      setIsLoadingCandidates(false);
      return;
    }
    let active = true;
    setIsLoadingCandidates(true);
    setLoadFailed(false);
    setCandidatePool(undefined);
    loadCandidates(
      tasteVector,
      hasTasteProfile,
      profile.dietaryPreferences,
      searchRadius,
      { latitude: locationLatitude, longitude: locationLongitude },
      profile.maxDishBudget,
      answers,
      requirements,
      venueCacheRef.current,
      (entrySurface === "discover" || entrySurface === "push") && answers === undefined,
    ).then(
      (pool) => {
        if (!active) return;
        // Seek a meal before offering a side, drink or unclassified item. Reuse the
        // same paired snapshot, keeping explicit radius and dietary choices intact.
        const wider = nextRadius(searchRadius);
        if (
          wider &&
          !radiusChosen.current &&
          pool.mealFirst &&
          !pool.candidates.some((dish) => instantPickCourse(dish) === "meal") &&
          !requirements?.buildingId &&
          answers === undefined &&
          (entrySurface === "discover" || entrySurface === "push")
        ) {
          setSearchRadius(wider);
          return;
        }
        setCandidatePool(pool);
        setIsLoadingCandidates(false);
      },
      (error: unknown) => {
        if (!active) return;
        // An error is not "no dish nearby": say so and offer a retry.
        reportError(error, { screen: "DecideForMeResult", action: "loadCandidates" });
        setLoadFailed(true);
        setIsLoadingCandidates(false);
      },
    );
    return () => {
      active = false;
    };
  }, [
    isLocationApproximate,
    locationLatitude,
    locationLongitude,
    entrySurface,
    answers,
    profile.dietaryPreferences,
    profile.maxDishBudget,
    hasTasteProfile,
    requirements,
    reloadCount,
    searchRadius,
    tasteVector,
  ]);
  const matchingCandidates = useMemo(() => {
    // Openness sets how often a pick is a dish they know versus something new, but a dish never
    // moves above one that matches more than a few points better: the order follows the match.
    return keepScoreOrder(
      mixByFoodHistory(candidatePool?.candidates ?? [], {
        history: foodHistory,
        openness,
        lookup: (dishId) => repository.getDishById(dishId),
      }),
      (candidate) => (hasTasteProfile ? decideTasteScore(tasteVector, candidate) : 0),
    );
  }, [candidatePool, foodHistory, hasTasteProfile, openness, repository, tasteVector]);
  const candidates = useMemo(
    () => matchingCandidates.filter((candidate) => !seenIds.has(candidate.id)),
    [seenIds, matchingCandidates],
  );
  // The stored pick only counts once this visit's pool has loaded (see the clear above).
  const selectedDish = candidates.find((candidate) => candidate.id === storedPick?.id);

  useEffect(() => {
    // Nothing is decided until the first load finishes.
    if (!candidatePool) return;
    if (!candidates.length) {
      setResultIndex(0);
      if (storedPick) setDecideForMe(undefined);
      return;
    }

    if (selectedDish) {
      const selectedIndex = candidates.findIndex((dish) => dish.id === selectedDish.id);
      if (selectedIndex >= 0) {
        setResultIndex(selectedIndex);
        return;
      }
    }

    setResultIndex((current) => Math.min(current, candidates.length - 1));
    const nextDish = candidates[Math.min(resultIndex, candidates.length - 1)];
    if (nextDish && nextDish.id !== selectedDish?.id) {
      setDecideForMe(nextDish);
    }
  }, [candidatePool, candidates, resultIndex, selectedDish, setDecideForMe, storedPick]);

  const dish =
    isLocationApproximate || loadFailed ? undefined : (candidates[resultIndex] ?? candidates[0]);
  const dishVenueId = dish?.venueId;
  // The Supabase venue cache is partial, so fetch the stall when it is not cached.
  const cachedVenue = dishVenueId
    ? (candidatePool?.venues.get(dishVenueId) ?? repository.getVenueById(dishVenueId))
    : undefined;
  const [fetchedVenue, setFetchedVenue] = useState<VenueSummary>();

  useEffect(() => {
    if (!dishVenueId || cachedVenue) return;
    let active = true;
    void getHungryService()
      .discovery.getVenue(dishVenueId)
      .then((nextVenue) => {
        if (active) setFetchedVenue(nextVenue);
      })
      .catch((error: unknown) =>
        reportError(error, { screen: "DecideForMeResult", action: "load_venue" }),
      );
    return () => {
      active = false;
    };
  }, [cachedVenue, dishVenueId]);

  // The app's own pick is an impression, not a click: logging it as a click trained the taste
  // profile toward whatever the ranking chose. Clicks are Directions, Save, View stall and
  // Other picks below.
  useEffect(() => {
    if (!dish) return;
    void getHungryService()
      .recommendations.recordImpression("decide", [dish.id])
      .catch((error: unknown) =>
        reportError(error, { screen: "DecideForMeResult", action: "record_impression" }),
      );
  }, [dish?.id]);
  const shownDishId = dish?.id;

  useEffect(() => {
    if (!shownDishId) return;
    trackAnalyticsEvent("decide_for_me_result_shown", {
      dish_id: shownDishId,
      ...firstDishTimingProps(),
    });
  }, [shownDishId]);
  const match = dish ? tasteMatchPercent(tasteVector, dish.tasteVector) : 0;
  // One trust rule (tasteTrust): a percentage only for verified tags; an estimate is a reason.
  const dishTrust = dish ? tasteTrust(dish) : "unknown";
  const showMatchPercent = hasTasteProfile && dishTrust === "verified";
  const showLikelyTaste =
    hasTasteProfile && dishTrust === "estimated" && match >= LIKELY_MATCH_MIN_PERCENT;

  // Short enough that the dish name, price and stall sit above the fold on a 390 x 844 screen.
  // Without a photo the hero shrinks to a slim plate under the back button, so the answer
  // (dish, price, Directions) sits higher instead of under an empty block.
  const HERO_HEIGHT = dish?.imageUrl
    ? screenWidth * HERO_HEIGHT_RATIO
    : insets.top + NO_PHOTO_HERO_HEIGHT;

  const heroStyle = {
    transform: [
      {
        scale: scrollY.interpolate({
          inputRange: [-100, 0],
          outputRange: [1.2, 1],
          extrapolate: "clamp",
        }),
      },
      {
        translateY: scrollY.interpolate({
          inputRange: [0, HERO_HEIGHT],
          outputRange: [0, HERO_HEIGHT / 2],
          extrapolate: "clamp",
        }),
      },
    ],
  };

  const hasSeenEveryMatch =
    !candidatePool?.incomplete && Boolean(candidatePool?.candidates.length) && !candidates.length;
  // A cold open (such as the meal-time push) waits for the server instead of saying "no match".
  const hasNoMatch =
    !isLocationApproximate &&
    !isLoadingCandidates &&
    !loadFailed &&
    candidatePool !== undefined &&
    !candidatePool.incomplete &&
    !candidatePool.hasUnverifiedHours &&
    !candidatePool.candidates.length &&
    !selectedDish;
  useEffect(() => {
    if (!hasNoMatch) return;
    trackAnalyticsEvent("decide_for_me_no_match", {
      surface: entrySurface,
      radius_m: shownRadius,
    });
  }, [entrySurface, hasNoMatch, shownRadius]);

  const pickRadius = (id: string) => {
    radiusChosen.current = true;
    const target = Number(id);
    trackAnalyticsEvent("decide_for_me_radius_picked", {
      surface: entrySurface,
      from_radius_m: shownRadius,
      to_radius_m: target,
    });
    if (target === searchRadius) setReloadCount((count) => count + 1);
    setSearchRadius(target);
  };

  const widenRadius = (target: number) => {
    radiusChosen.current = true;
    trackAnalyticsEvent("decide_for_me_radius_expanded", {
      surface: entrySurface,
      from_radius_m: shownRadius,
      to_radius_m: target,
    });
    setSearchRadius(target);
  };

  const expandRadius = () => {
    const target = nextRadius(shownRadius);
    if (!target) {
      showToast({ message: "Already searching the widest radius.", tone: "info" });
      return;
    }
    widenRadius(target);
  };

  const retryCandidates = () => {
    venueCacheRef.current.clear();
    setReloadCount((count) => count + 1);
  };

  const radiusKm = (shownRadius / 1000).toFixed(1);

  // A new pick starts at the top of the screen and is read out, so the change is not silent.
  const showNewPick = (nextDish: DishDetail | undefined) => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    if (nextDish) {
      AccessibilityInfo.announceForAccessibility(
        `New pick: ${nextDish.name} at ${nextDish.venueName}`,
      );
    }
  };

  const advancePick = () => {
    if (!dish) return;
    setSeenIds((current) => new Set(current).add(dish.id));
    const remaining = candidates.filter((candidate) => candidate.id !== dish.id);
    if (!remaining.length) {
      setDecideForMe(undefined);
      return;
    }
    // The dish after the current one moves into its place once the current one is removed.
    const nextIndex = Math.min(resultIndex, remaining.length - 1);
    setResultIndex(nextIndex);
    setDecideForMe(remaining[nextIndex]);
    showNewPick(remaining[nextIndex]);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  };

  const handleTryAnother = () => {
    if (!dish) return;
    trackAnalyticsEvent("decide_reroll", { surface: entrySurface, seen: seenIds.size + 1 });
    advancePick();
  };

  const handleNotForMe = () => {
    if (!dish) return;
    recordTasteInteraction({ type: "dismissed", surface: "decide", dish });
    advancePick();
  };

  anotherPickRef.current = handleTryAnother;

  // Start a new quiz and clear the visit’s reroll history.
  const startOver = () => {
    navigation.replace("DecideForMeQuiz", requirements ? { requirements } : {});
  };

  const changeAnswers = () => {
    navigation.replace("DecideForMeQuiz", { answers, ...(requirements ? { requirements } : {}) });
  };

  useEffect(() => {
    if (isLocationApproximate) recordPick?.("location");
    else if (loadFailed) recordPick?.("error");
    else if (!isLoadingCandidates && candidatePool && !dish) recordPick?.("empty");
  }, [candidatePool, dish, isLoadingCandidates, isLocationApproximate, loadFailed, recordPick]);

  if (isLocationApproximate) {
    return (
      <Screen title="Your pick">
        <LocationGate
          source="decide"
          title="Where are you eating?"
          body="Decide for me picks a dish near you, so it needs to know where you are."
        />
        <Button
          label="Back to Discover"
          variant="ghost"
          onPress={() => navigation.navigate("MainTabs", { screen: "Discover" })}
        />
      </Screen>
    );
  }

  if (loadFailed) {
    return (
      <Screen title="Your pick">
        <EmptyState title="Couldn't load picks" body="Check your connection and try again." />
        <Button label="Try again" onPress={() => setReloadCount((count) => count + 1)} />
        <Button
          label="Back to Discover"
          variant="secondary"
          onPress={() => navigation.navigate("MainTabs", { screen: "Discover" })}
        />
      </Screen>
    );
  }

  const pickHeader = (
    <View style={[styles.navOverlay, { top: insets.top, zIndex: 10 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        onPress={() => navigation.goBack()}
        style={[styles.navBtn, { backgroundColor: palette.surfaceTranslucent }]}
      >
        <AppSymbol
          name="chevron.backward"
          fallback={ChevronLeft}
          color={palette.text}
          size={22}
          weight="semibold"
        />
      </Pressable>
      <AppText variant="h3" style={{ flex: 1, textAlign: "center", marginRight: BACK_BUTTON_SIZE }}>
        Your pick
      </AppText>
    </View>
  );
  if (!dish && isLoadingCandidates) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.bg, justifyContent: "center" }}>
        {pickHeader}
        <View
          accessible
          accessibilityLabel="Finding a dish near you"
          accessibilityLiveRegion="polite"
          style={{ alignItems: "center", paddingVertical: spacing[8] }}
        >
          <ActivityIndicator color={palette.orange} size="large" />
        </View>
      </View>
    );
  }

  if (!dish) {
    const upcomingRadius = nextRadius(shownRadius);
    const missingDiet = candidatePool?.dietaryEvidenceMissing;
    return (
      <Screen title="Your pick">
        {/* One line says it once: the header and the buttons carry the rest. */}
        <EmptyState
          title={
            missingDiet
              ? "No verified dietary match nearby"
              : candidatePool?.onlyClosed
                ? `Matching stalls within ${radiusKm} km are closed right now`
                : candidatePool?.hasUnverifiedHours && candidatePool.candidates.length === 0
                  ? "Couldn’t verify opening hours nearby"
                  : hasSeenEveryMatch
                    ? `You've seen every match within ${radiusKm} km`
                    : candidatePool?.incomplete
                      ? "Couldn’t check every nearby match"
                      : "No match found"
          }
          body={
            missingDiet
              ? "We couldn’t confirm your dietary needs from the available menus. Your preferences are still applied."
              : undefined
          }
          icon={<MapPinBowlIllustration testID="decide-empty-art" />}
        />
        {missingDiet && profile.dietaryPreferences.length ? (
          <Button
            label="View dietary preferences"
            variant="secondary"
            onPress={() =>
              navigation.navigate("OnboardingStack", {
                screen: "TasteQuiz",
                params: { mode: "profile", initialPhase: "dietary", source: "home" },
              })
            }
          />
        ) : null}
        {!missingDiet &&
        !hasSeenEveryMatch &&
        (candidatePool?.incomplete || candidatePool?.hasUnverifiedHours) ? (
          <Button label="Try again" onPress={retryCandidates} />
        ) : null}
        {upcomingRadius ? (
          <Button
            label={`Expand radius to ${(upcomingRadius / 1000).toFixed(1)} km`}
            onPress={expandRadius}
          />
        ) : null}
        {answers ? (
          <Button
            label={
              describeDecideAnswers(answers).length ? "Change answers" : "Answer a few questions"
            }
            variant="secondary"
            onPress={changeAnswers}
          />
        ) : null}
        {hasSeenEveryMatch ? (
          <Button label="Start over" variant="ghost" onPress={startOver} />
        ) : null}
        <Button
          label="Back to Discover"
          variant={upcomingRadius ? "secondary" : "primary"}
          onPress={() => navigation.navigate("MainTabs", { screen: "Discover" })}
        />
      </Screen>
    );
  }

  const venue = cachedVenue ?? (fetchedVenue?.id === dish.venueId ? fetchedVenue : undefined);
  const stallLine = [venue?.name || dish.venueName, venue?.unitNumber || dish.unitNumber]
    .filter(Boolean)
    .join(" · ");
  const building = findBuildingById(dish.buildingId);
  // Directions never wait on the stall read: the dish row and its building are enough.
  const directionsUrl = buildStallMapsUrl({
    name: venue?.name || dish.venueName,
    buildingName: venue?.buildingName ?? building?.name,
    address: venue?.address,
    postalCode: venue?.postalCode,
  });
  // Distance from the built-in default point is not distance from the user.
  const distanceLabel = isLocationApproximate ? undefined : formatDistance(dish.distanceMeters);
  const isSaved = profile.favouriteDishIds.includes(dish.id);
  // Open now in Singapore time, based on the loaded stall hours.
  const openState = candidatePool?.openStateByVenueId.get(dish.venueId);
  const openLabel = formatOpenLabel(openState);

  const openDish = () =>
    navigation.navigate("DishDetail", {
      dishId: dish.id,
      source: "decide_for_me",
      prefill: dishPrefillFrom(dish),
    });
  const openStall = () => {
    recordTasteInteraction({
      type: "food_button_click",
      surface: "decide",
      dish,
      buttonId: "view_stall_details",
    });
    navigation.navigate("StallDetail", {
      venueId: dish.venueId,
      prefill: { venueId: dish.venueId, name: venue?.name || dish.venueName },
    });
  };

  const handleDirections = () => {
    trackAnalyticsEvent("directions_opened", {
      dish_id: dish.id,
      stall_id: dish.venueId,
      source: "decide_for_me",
    });
    recordTasteInteraction({
      type: "food_button_click",
      surface: "decide",
      dish,
      buttonId: "directions",
    });
    void openTrustedMapsUrl(directionsUrl);
  };

  const handleSave = () => {
    // The shared sign-in sheet finishes the save once the guest is signed in.
    if (
      !requireAccount(`Sign in to save ${dish.name}`, { name: "DecideForMeResult" }, () =>
        saveDishAfterSignIn(dish),
      )
    ) {
      return;
    }
    toggleFavourite(dish);
  };

  const handleShare = () => {
    void shareLink(
      {
        kind: "dish",
        id: dish.id,
        message: `${dish.name}${venue?.name ? ` at ${venue.name}` : ""}${dish.price > 0 ? `, ${formatDishPrice(dish)}` : ""}`,
        url: webShareUrl("dish", dish.id),
      },
      "system_share",
    );
  };
  const course = candidatePool?.mealFirst ? instantPickCourse(dish) : undefined;
  const explanation =
    course === "side"
      ? "Side or snack. I couldn’t confirm a main course in this selection."
      : course === "drink"
        ? "Drink only. I couldn’t confirm a main course in this selection."
        : course === "unknown"
          ? "Menu suggestion. Check the portion size before choosing it as a meal."
          : buildPickReason(tasteVector, dish, match, hasTasteProfile, dishTrust === "estimated");
  const updatedLabel = formatDishUpdated(dish.updatedAt);
  const otherPicks = getOtherPicks(candidates, resultIndex);
  const answerChips = answers ? describeDecideAnswers(answers) : [];

  const handleOtherPick = (pick: DishDetail) => {
    trackAnalyticsEvent("decide_other_pick", {
      surface: entrySurface,
      position: otherPicks.findIndex((candidate) => candidate.id === pick.id),
    });
    recordTasteInteraction({
      type: "food_button_click",
      surface: "decide",
      dish: pick,
      buttonId: "other_pick",
    });
    const pickIndex = candidates.findIndex((candidate) => candidate.id === pick.id);
    if (pickIndex >= 0) setResultIndex(pickIndex);
    setDecideForMe(pick);
    showNewPick(pick);
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      {pickHeader}
      <Animated.ScrollView
        ref={scrollRef as never}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        })}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing[6] }}
      >
        {/* Parallax Hero */}
        <Animated.View
          {...swipeResponder.panHandlers}
          style={[styles.heroContainer, { height: HERO_HEIGHT }, heroStyle]}
        >
          {dish.imageUrl ? (
            <AccessibleImage
              source={{ uri: dish.imageUrl }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              accessibilityLabel={`${dish.name} photo`}
              fallback={
                <NoDishPhoto
                  designed
                  dishName={dish.name}
                  logoUrl={venue?.logoUrl}
                  style={StyleSheet.absoluteFill}
                  iconSize={48}
                />
              }
            />
          ) : (
            <NoDishPhoto
              designed
              dishName={dish.name}
              logoUrl={venue?.logoUrl}
              style={[
                StyleSheet.absoluteFill,
                { alignItems: "flex-end", paddingRight: spacing[4], paddingTop: insets.top },
              ]}
              iconSize={48}
            />
          )}
          <LinearGradient
            colors={["transparent", palette.mediaScrimSubtle, palette.bg]}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        {/* Content */}
        <View style={{ paddingHorizontal: spacing[4], gap: spacing[6], marginTop: -40 }}>
          {/* What and where come first: the name, price and stall sit above the fold. */}
          <View style={{ gap: spacing[2] }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View dish details for ${dish.name}`}
              onPress={openDish}
            >
              <AppText variant="displayBold">{dish.name}</AppText>
            </Pressable>
            <AppText variant="h2" tone="secondary" style={{ color: palette.accentText }}>
              {formatDishPrice(dish)}
            </AppText>
            {stallLine ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`View stall details for ${stallLine}`}
                hitSlop={{ top: spacing[2], bottom: spacing[2] }}
                onPress={openStall}
              >
                <AppText variant="bodyLarge" tone="secondary">
                  {stallLine}
                </AppText>
              </Pressable>
            ) : null}
            {distanceLabel || updatedLabel ? (
              <AppText variant="body" tone="muted">
                {[distanceLabel, updatedLabel].filter(Boolean).join(" · ")}
              </AppText>
            ) : null}
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                flexWrap: "wrap",
                gap: spacing[2],
              }}
            >
              {openLabel ? (
                <Badge
                  label={openLabel}
                  tone={openState?.status === "open" ? "success" : "warning"}
                />
              ) : null}
              {dish.mustOrder && <Badge label="Must order" tone="amber" />}
            </View>
          </View>

          {showMatchPercent ? (
            <AnimatedMatchBadge percent={match} />
          ) : showLikelyTaste ? (
            <Badge label="Likely your taste" tone="amber" />
          ) : !hasTasteProfile ? (
            <Badge label="Popular nearby" tone="neutral" />
          ) : null}

          {answers ? (
            <View style={{ gap: spacing[2] }} testID="decide-answers">
              {answerChips.length ? (
                <View
                  accessible
                  accessibilityLabel={`Your answers: ${answerChips.map((chip) => chip.label).join(", ")}`}
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}
                >
                  {answerChips.map((chip) => (
                    <Badge key={chip.questionId} label={chip.label} tone="neutral" />
                  ))}
                </View>
              ) : null}

              <Button
                label={answerChips.length ? "Change answers" : "Answer a few questions"}
                variant="ghost"
                fullWidth={false}
                style={{ alignSelf: "flex-start" }}
                onPress={changeAnswers}
              />
            </View>
          ) : null}

          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              flexWrap: "wrap",
              gap: spacing[2],
            }}
          >
            <AppText variant="bodySmall" tone="secondary">
              Within
            </AppText>
            <ChipGroup
              options={radiusOptions(shownRadius)}
              selectedId={String(shownRadius)}
              onSelect={pickRadius}
              style={{ flexShrink: 1, gap: spacing[1] }}
            />
            {isLoadingCandidates ? (
              // A wider radius is loading; the current pick stays until it arrives.
              <View
                accessible
                accessibilityLabel={`Looking within ${radiusKm} km`}
                accessibilityLiveRegion="polite"
                testID="decide-radius-loading"
              >
                <ActivityIndicator color={palette.orange} size="small" />
              </View>
            ) : null}
          </View>

          {/* Why this dish? */}
          <Card
            style={{
              backgroundColor: palette.bgSoft,
              borderLeftColor: palette.orange,
              borderLeftWidth: 4,
              padding: spacing[4],
            }}
          >
            <AppText
              variant="micro"
              style={{ color: palette.accentText, fontWeight: "800", marginBottom: 4 }}
            >
              Why this dish?
            </AppText>
            <AppText variant="body" style={{ lineHeight: 22 }}>
              {explanation}
            </AppText>
            {process.env.EXPO_PUBLIC_ORACLE_PHONE === "1" &&
            profile.dietaryPreferences.includes("beef_free") &&
            dish.dietaryFlags.includes("beef_free") ? (
              <AppText variant="micro" style={{ color: palette.textSecondary }}>
                No beef listed on the menu. Shared preparation is possible.
              </AppText>
            ) : null}
          </Card>

          {/* Taste Breakdown: only meaningful against a real profile and verified dish tags. */}
          {showMatchPercent ? (
            <View style={{ gap: spacing[3] }}>
              <AppText variant="h3">Palate match</AppText>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[3] }}>
                {PICK_REASON_DIMS.map((dimension) => (
                  <TasteMiniBar
                    key={dimension.key}
                    label={TASTE_LABELS[dimension.key]}
                    userVal={tasteVector[dimension.key]}
                    dishVal={dish.tasteVector[dimension.key]}
                    accentColor={palette.orange}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {dish.description?.trim() ? (
            <View style={{ gap: spacing[2] }}>
              <AppText variant="h3">Description</AppText>
              <AppText variant="body" tone="secondary" style={{ lineHeight: 24 }}>
                {dish.description}
              </AppText>
            </View>
          ) : null}

          <View style={{ gap: spacing[3] }}>
            <Button
              label="Share with friends"
              variant="secondary"
              leftIcon={
                <AppSymbol
                  name="square.and.arrow.up"
                  fallback={Share2}
                  size={18}
                  color={palette.text}
                />
              }
              onPress={handleShare}
            />
            <Button label="View stall details" variant="secondary" onPress={openStall} />
            <Button label="See the dish and its reviews" variant="ghost" onPress={openDish} />
            {FEATURE_FLAGS.foodPortfolioEnabled ? (
              <Button
                label="Ate it? Post this dish"
                variant="ghost"
                onPress={() =>
                  navigation.navigate("Post", { dishId: dish.id, venueId: dish.venueId })
                }
              />
            ) : null}
          </View>

          {otherPicks.length ? (
            <View style={{ gap: spacing[3] }}>
              <AppText variant="h3">Other picks</AppText>
              {otherPicks.map((pick) => {
                const pickMatch =
                  hasTasteProfile && canShowTastePercent(pick)
                    ? tasteMatchPercent(tasteVector, pick.tasteVector)
                    : undefined;
                // Same rule as the main pick: no distance from the default point.
                const pickDistance = isLocationApproximate
                  ? undefined
                  : formatDistance(pick.distanceMeters);
                return (
                  <Pressable
                    key={pick.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Pick ${pick.name} at ${pick.venueName}, ${formatDishPrice(pick)}`}
                    onPress={() => handleOtherPick(pick)}
                    style={({ pressed }) => [
                      {
                        alignItems: "center",
                        backgroundColor: palette.bgSoft,
                        borderRadius: radii.md,
                        flexDirection: "row",
                        gap: spacing[3],
                        opacity: pressed ? 0.85 : 1,
                        padding: spacing[3],
                      },
                    ]}
                  >
                    {pick.imageUrl ? (
                      <AccessibleImage
                        source={{ uri: pick.imageUrl }}
                        style={{ borderRadius: radii.sm, height: 56, width: 56 }}
                        contentFit="cover"
                        decorative
                        fallback={
                          <NoDishPhoto
                            dishName={pick.name}
                            style={{ borderRadius: radii.sm, height: 56, width: 56 }}
                            iconSize={20}
                          />
                        }
                      />
                    ) : (
                      <NoDishPhoto
                        dishName={pick.name}
                        style={{ borderRadius: radii.sm, height: 56, width: 56 }}
                        iconSize={20}
                      />
                    )}
                    <View style={{ flex: 1, gap: 2 }}>
                      <AppText variant="body" style={{ fontWeight: "800" }} numberOfLines={1}>
                        {pick.name}
                      </AppText>
                      <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
                        {[pick.venueName, formatDishPrice(pick), pickDistance]
                          .filter(Boolean)
                          .join(" · ")}
                      </AppText>
                      <AppText variant="bodySmall" tone="muted" numberOfLines={2}>
                        {buildAlternativeReason(pick, dish, pickMatch)}
                      </AppText>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <Button label="Not for me" variant="ghost" onPress={handleNotForMe} />
          <FeedbackThumbs promptId="decide_pick" />
        </View>
      </Animated.ScrollView>

      {/* Action Dock */}
      <View
        onLayout={recordPick ? () => recordPick("layout") : undefined}
        style={[
          styles.actionDock,
          {
            backgroundColor: palette.surface,
            borderTopColor: palette.inverseSurfaceBarely,
            paddingBottom: Math.max(insets.bottom, spacing[4]),
          },
        ]}
      >
        {/* No ordering exists yet: the main actions are getting there or asking for another pick. */}
        <View style={{ flexDirection: "row", gap: spacing[3] }}>
          <Button
            label="Directions"
            variant="primary"
            fullWidth={false}
            style={{ flex: 1, paddingHorizontal: spacing[2] }}
            labelNumberOfLines={1}
            labelColor={palette.white}
            onPress={handleDirections}
          />
          <Button
            label="Another pick"
            variant="secondary"
            fullWidth={false}
            style={{ flex: 1, paddingHorizontal: spacing[2] }}
            labelNumberOfLines={1}
            accessibilityLabel={`Another pick instead of ${dish.name}`}
            onPress={handleTryAnother}
          />
          {/* Icon only, so the two actions above keep their full labels on a 390 pt screen. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isSaved ? `Remove ${dish.name} from saved` : `Save ${dish.name}`}
            accessibilityState={{ selected: isSaved }}
            onPress={handleSave}
            style={{
              alignItems: "center",
              backgroundColor: palette.surface,
              borderColor: palette.border,
              borderRadius: radii.md,
              borderWidth: 1,
              height: 52,
              justifyContent: "center",
              width: 52,
            }}
          >
            <AppSymbol
              name={isSaved ? "heart.fill" : "heart"}
              fallback={Heart}
              filled={isSaved}
              size={22}
              color={isSaved ? palette.orange : palette.text}
            />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  navOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    paddingHorizontal: 16,
    height: 60,
    alignItems: "center",
  },
  navBtn: {
    width: BACK_BUTTON_SIZE,
    height: BACK_BUTTON_SIZE,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  heroContainer: {
    width: "100%",
    overflow: "hidden",
  },
  actionDock: {
    padding: 16,
    borderTopWidth: 1,
  },
});
