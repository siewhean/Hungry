import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Pressable,
  View,
  useWindowDimensions,
} from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { DecideCardStack } from "@/components/decide/DecideCardStack";
import type { DecideCardModel } from "@/components/decide/DecideCard";
import { DecideMatchView, type DecideMatchRow } from "@/components/decide/DecideMatchView";
import { LocationGate } from "@/components/discover/LocationGate";
import { AppSymbol, AppText, Button } from "@/components/ui";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { firstDishTimingProps } from "@/lib/analytics/firstDishTiming";
import { reportError } from "@/lib/monitoring/reportError";
import { catalogRequestScope, requireCurrentCatalogScope } from "@/lib/services/catalogReads";
import { isOraclePhoneArea } from "@/lib/services/oraclePhone";
import { isSoldOut } from "@/features/merchant/menuSections";
import { formatDishPrice } from "@/features/detail/dishPrice";
import { findBuildingById } from "@/features/discovery/discovery";
import {
  decideInitialRadiusMeters,
  DECIDE_RADIUS_STEPS_METERS,
  decideTasteScore,
  keepScoreOrder,
  spreadAcrossBuildings,
  instantPickCourse,
  mealFirstCandidates,
  meetsDecidePriceCap,
  preferOpenStalls,
  rankDecideCandidates,
  type OpenAwareCandidates,
} from "@/features/discovery/decideForMeCandidates";
import {
  createDeck,
  decideCardTags,
  decideFoodTypeKey,
  decideMealTitle,
  decideOpenTag,
  decideReasonChip,
  decideWalkMinutes,
  downrankToast,
  matchingStalls,
  rerankDeck,
  swipeDeck,
  undoDeck,
  type DecideSwipeDirection,
  type DeckState,
  type RerankContext,
} from "@/features/discovery/decideDeck";
import { buildStallMapsUrl } from "@/features/detail/stallLocation";
import { openTrustedMapsUrl } from "@/lib/security/safeLinking";
import { shareLink } from "@/features/share/messagingShare";
import { webShareUrl } from "@/constants/links";
import { countNegativeTasteSignals, hasTrustedTasteProfile } from "@/lib/ai/tasteEngine";
import { getNearestSingaporeAreaWithin } from "@/lib/geo/singaporeBuildings";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import { useFoodHistory } from "@/hooks/useFoodHistory";
import { explicitDishHides } from "@/lib/ai/foodHistory";
import { mixByFoodHistory } from "@/lib/ai/exploration";
import { useDiscoveryStore } from "@/store/useDiscoveryStore";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { saveDishAfterSignIn } from "@/features/auth/finishGuestAction";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { OpenState } from "@/utils/operatingHours";
import type {
  Coordinate,
  DietaryFlag,
  DishDetail,
  DishSummary,
  TasteVector,
  VenueSummary,
} from "@/types/domain";

const BACK_BUTTON_SIZE = 44;
const RADIUS_STEPS_METERS = DECIDE_RADIUS_STEPS_METERS;
/** The card is about 340 x 520 on a 390-point-wide phone, and scales with the width. */
const CARD_WIDTH_SHARE = 340 / 390;
const CARD_ASPECT = 520 / 340;
/** Header, buttons, hint and margins around the stack. */
const CHROME_HEIGHT = 300;
type RootNavigation = NativeStackNavigationProp<RootStackParamList>;

function nextRadius(currentRadius: number) {
  return RADIUS_STEPS_METERS.find((value) => value > currentRadius);
}

/** Dishes asked for per search: the server's maximum. */
const DECIDE_POOL_SIZE = 50;
/** Pages of that size read per search, so one busy mall cannot fill the whole pool. */
const DECIDE_POOL_PAGES = 3;
/**
 * Inside a big mall the first pages can all be that mall's dishes. Reading goes on, up to this
 * many pages, until this many dishes from other buildings are in the pool.
 */
const DECIDE_POOL_MAX_PAGES = 8;
const DECIDE_POOL_OUTSIDE_TARGET = 60;

/** Dishes in the pool that are not in its busiest building (the mall the diner is probably in). */
function dishesOutsideBusiestBuilding(pool: ReadonlyMap<string, DishDetail>): number {
  const perBuilding = new Map<string, number>();
  for (const dish of pool.values()) {
    perBuilding.set(dish.buildingId, (perBuilding.get(dish.buildingId) ?? 0) + 1);
  }
  return pool.size - Math.max(0, ...perBuilding.values());
}
/** Stalls whose hours are read for the open-now check: one get_venue_summaries call (max 50). */
const MAX_OPEN_STATE_VENUES = 50;

/** The pool the deck is dealt from, and the radius it was found within. */
type LoadedCandidates = OpenAwareCandidates & { radius: number; replay?: boolean };

/**
 * Picks come from the server search (search_dishes in Supabase mode), not the capped local
 * cache, then are ranked by taste and checked against opening hours in one batched read.
 */
async function loadCandidates(
  tasteVector: TasteVector,
  hasTasteProfile: boolean,
  dietaryFlags: DietaryFlag[],
  radius: number,
  location: Coordinate,
  maxDishBudget?: number,
  hours: Map<string, VenueSummary> = new Map(),
): Promise<LoadedCandidates> {
  const service = getHungryService();
  const paired = isOraclePhoneArea(location.latitude, location.longitude);
  const scope = paired ? catalogRequestScope() : undefined;
  // The server returns the best 50 by rating and nearness, so inside a mall they are mostly
  // that mall's dishes. A full page asks for the next one, so the area's food is in the pool too.
  const pool = new Map<string, DishDetail>();
  let cursor: { score: number; dishId: string } | undefined;
  const seenIds = new Set<string>();
  for (let page = 0; page < DECIDE_POOL_MAX_PAGES; page += 1) {
    if (
      page >= DECIDE_POOL_PAGES &&
      dishesOutsideBusiestBuilding(pool) >= DECIDE_POOL_OUTSIDE_TARGET
    ) {
      break;
    }
    // n-plus-one-ok: each page starts after the last row of the one before, at most eight reads
    const results = await service.discovery.searchDishes(
      {
        query: "",
        categories: [],
        dietaryFlags,
        tasteValues: tasteVector,
        radius,
        latitude: location.latitude,
        longitude: location.longitude,
        limit: DECIDE_POOL_SIZE,
        cursor,
      },
      tasteVector,
    );
    const before = seenIds.size;
    results.forEach(({ dish, decideEvidence }) => {
      seenIds.add(dish.id);
      if (paired && maxDishBudget !== undefined) {
        if (decideEvidence?.venue.id !== dish.venueId) return;
        const priced = { ...dish, priceCheckedAt: decideEvidence.catalogPriceCheckedAt };
        if (!meetsDecidePriceCap(priced, maxDishBudget, Date.now())) return;
        pool.set(dish.id, priced);
      } else {
        pool.set(dish.id, dish);
      }
      if (paired && decideEvidence?.venue.id === dish.venueId) {
        const age = Date.now() - decideEvidence.checkedAtMs;
        if (age >= 0 && age <= 10 * 60_000) hours.set(dish.venueId, decideEvidence.venue);
      }
    });
    const last = results[results.length - 1];
    // A short page is the end; a page of dishes already seen means the backend ignores cursors.
    if (results.length < DECIDE_POOL_SIZE || seenIds.size === before || !last) break;
    cursor = { score: last.score, dishId: last.dish.id };
  }
  // One building (the mall the diner is in) never takes more than 40% of the picks ahead of
  // the food around it.
  const dishes = [...pool.values()];
  const eligible = paired
    ? dishes.filter(
        (dish) =>
          !isSoldOut(dish.availabilityFlags) &&
          dietaryFlags.every((flag) => dish.dietaryFlags.includes(flag)),
      )
    : dishes;
  const ranked = spreadAcrossBuildings(
    rankDecideCandidates(eligible, {
      tasteVector,
      hasTasteProfile,
      dietaryFlags,
      radiusMeters: radius,
      maxDishBudget,
    }),
  );
  const venueIds = [...new Set(ranked.map((dish) => dish.venueId))].slice(0, MAX_OPEN_STATE_VENUES);
  // Hours are read once per visit: a wider ring only asks for the stalls not seen.
  const unread = venueIds.filter((id) => !hours.has(id));
  // The venue batch reads the legacy catalogue. Missing Oracle hours remain unknown.
  if (!paired && unread.length > 0) {
    const venues = await service.discovery.getVenuesByIds(unread).catch((error: unknown) => {
      reportError(error, { screen: "DecideForMeResult", action: "load_venue_hours" });
      return [];
    });
    for (const venue of venues) hours.set(venue.id, venue);
  }
  if (scope !== undefined) requireCurrentCatalogScope(scope);
  const ordered = preferOpenStalls(ranked, hours);
  if (!paired) return { ...ordered, radius };
  const open = ordered.candidates.filter(
    (dish) => ordered.openStateByVenueId.get(dish.venueId)?.status === "open",
  );
  return { ...ordered, candidates: open, onlyClosed: false, radius };
}

/**
 * Decide for me: a full-screen deck of dishes near the diner. Swipe right on what you would eat
 * (a match view says where to get it), left to skip. Every swipe is a taste signal (dish_like or
 * dismissed) that tunes the rest of this deck and, through the profile store, later visits.
 * The deck rules (order, undo, reasons, tags) live in features/discovery/decideDeck.ts.
 */
export function DecideForMeResultScreen() {
  const account = useSessionStore((state) => state.authenticatedUserId);
  const budget = useProfileStore((state) => state.profile.maxDishBudget);
  const dietary = useProfileStore((state) => state.profile.dietaryPreferences);
  const currentLocation = useLocationStore((state) => state.currentLocation);
  const manualCoordinate = useLocationStore((state) => state.manualCoordinate);
  const manualLocation = useLocationStore((state) => state.manualLocation);
  const manualPlaceName = useLocationStore((state) => state.manualPlaceName);
  const locationPermission = useLocationStore((state) => state.permission);
  // Same effective location as the Discover feed: a manual pick wins over GPS.
  const { coordinate: effectiveLocation, isApproximate: isLocationApproximate } =
    getEffectiveLocation({ permission: locationPermission, currentLocation, manualCoordinate });
  // Undo, previews and alternate stalls may only refer to the same eligibility
  // context. Radius widening and changes to taste must preserve this visit.
  const scope = JSON.stringify([
    account,
    budget,
    [...dietary].sort(),
    isLocationApproximate,
    effectiveLocation.latitude,
    effectiveLocation.longitude,
  ]);
  return (
    <DecideVisit
      key={scope}
      effectiveLocation={effectiveLocation}
      isLocationApproximate={isLocationApproximate}
      manualName={manualPlaceName ?? manualLocation}
    />
  );
}

function DecideVisit({
  effectiveLocation,
  isLocationApproximate,
  manualName,
}: {
  effectiveLocation: Coordinate;
  isLocationApproximate: boolean;
  manualName?: string | null;
}) {
  const navigation = useNavigation<RootNavigation>();
  const repository = getDataRepository();
  const { palette, spacing } = useHungryTheme();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const profile = useProfileStore((state) => state.profile);
  const recordTasteInteraction = useProfileStore((state) => state.recordTasteInteraction);
  const toggleFavourite = useProfileStore((state) => state.toggleFavourite);
  const skippedTasteQuiz = useSessionStore((state) => state.hasSkippedTasteQuiz);
  const setDecideForMe = useDiscoveryStore((state) => state.setDecideForMe);
  const showToast = useUIStore((state) => state.showToast);
  const requireAccount = useRequireAccount();
  const [searchRadius, setSearchRadius] = useState(() =>
    // Read once, so a flag that loads later cannot move the ring mid-visit.
    decideInitialRadiusMeters({ expose: true }),
  );
  const route = useRoute<RouteProp<RootStackParamList, "DecideForMeResult">>();
  // Where Decide-for-me was opened from. Discover tracks `decide_for_me_triggered`
  // before navigating; every other entry point is tracked here, once per open.
  const entrySurface = route.params?.surface ?? "direct";
  const [mealTitle] = useState(() => decideMealTitle());

  // The taste vector as it was when the screen opened ranks the pool, so a swipe never refetches
  // it. The live vector (moved by each swipe) reorders the cards still to come.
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

  // A pick left in the store by an earlier visit must not linger: the deck is dealt afresh.
  useEffect(() => {
    setDecideForMe(undefined);
  }, [setDecideForMe]);

  const { history: foodHistory, openness } = useFoodHistory();
  // The deck is dealt from the history as it was when the pool loaded: a swipe updates the
  // history (a left swipe hides the dish for 30 days) and must not re-deal under the finger.
  const foodHistoryRef = useRef(foodHistory);
  foodHistoryRef.current = foodHistory;
  const [candidatePool, setCandidatePool] = useState<LoadedCandidates>();
  const shownRadius = candidatePool?.radius ?? searchRadius;
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const venueCacheRef = useRef(new Map<string, VenueSummary>());
  // Every dish and open state dealt this visit, so undo and the match view need no new reads.
  const dishByIdRef = useRef(new Map<string, DishDetail>());
  const openStateRef = useRef(new Map<string, OpenState>());
  const [deck, setDeck] = useState<DeckState>(() => createDeck([]));
  const deckRef = useRef(deck);
  deckRef.current = deck;
  const [match, setMatch] = useState<{ dishId: string; selectedId: string }>();
  // The pool the deck was last dealt from: until it matches, the new pool is still being dealt.
  const [dealtPool, setDealtPool] = useState<LoadedCandidates>();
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
    const paired = isOraclePhoneArea(locationLatitude, locationLongitude);
    const hours = paired ? new Map<string, VenueSummary>() : venueCacheRef.current;
    loadCandidates(
      tasteVector,
      hasTasteProfile,
      profile.dietaryPreferences,
      searchRadius,
      { latitude: locationLatitude, longitude: locationLongitude },
      profile.maxDishBudget,
      hours,
    ).then(
      (loaded) => {
        if (!active) return;
        const dismissed = foodHistoryRef.current.dismissedDishIds;
        const seen = new Set(deckRef.current.swipes.map((swipe) => swipe.dishId));
        const wider = nextRadius(loaded.radius);
        const { foodHistory, tasteInteractionEvents } = useProfileStore.getState();
        const hidden = explicitDishHides(foodHistory, tasteInteractionEvents);
        const allowed = loaded.candidates.filter((dish) => !hidden.has(dish.id));
        const fresh = allowed.filter((dish) => !seen.has(dish.id) && !dismissed.has(dish.id));
        // Replay only the current, fully checked Oracle pool. A recorded skip is a
        // ranking signal, never a reason to relax location, diet or opening hours.
        const replay = paired && !wider && !fresh.length && allowed.length > 0;
        const pool = paired
          ? {
              ...loaded,
              replay,
              candidates: mealFirstCandidates(replay ? allowed : fresh),
            }
          : loaded;
        if (
          wider &&
          paired &&
          // Fill the visible stack from the same Oracle snapshot before the first skip.
          // Once a meal is available, never extend beyond the 2 km ring for variety.
          (!pool.candidates.some((dish) => instantPickCourse(dish) === "meal") ||
            (wider <= 2000 && pool.candidates.length < 3))
        ) {
          setSearchRadius(wider);
          return;
        }
        if (paired) for (const [id, venue] of hours) venueCacheRef.current.set(id, venue);
        setLoadFailed(false);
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
    profile.dietaryPreferences,
    profile.maxDishBudget,
    hasTasteProfile,
    reloadCount,
    searchRadius,
    tasteVector,
  ]);

  const lookupDish = (dishId: string): DishSummary | undefined =>
    dishByIdRef.current.get(dishId) ?? repository.getDishById(dishId);
  const savedDishes = useMemo(
    () =>
      profile.favouriteDishIds
        .map((dishId) => lookupDish(dishId))
        .filter((item): item is DishSummary => Boolean(item)),
    // The pool adds names the local cache lacks.
    [profile.favouriteDishIds, candidatePool],
  );
  const likedDishes = useMemo(
    () =>
      [...foodHistory.likedDishIds]
        .map((dishId) => lookupDish(dishId))
        .filter((item): item is DishSummary => Boolean(item)),
    [foodHistory, candidatePool],
  );
  // Food types the diner already likes: "new for you" picks come from outside these.
  const knownTypes = useMemo(() => {
    const types = new Set(foodHistory.likedFoodTypes.keys());
    for (const dish of savedDishes) {
      const type = decideFoodTypeKey(dish);
      if (type) types.add(type);
    }
    return types;
  }, [foodHistory, savedDishes]);
  const knownTypesRef = useRef(knownTypes);
  knownTypesRef.current = knownTypes;

  const rerankContext = (state: DeckState): RerankContext => ({
    dishById: dishByIdRef.current,
    tasteVector: useProfileStore.getState().profile.tasteVector,
    useTaste: hasTasteProfile || state.swipes.some((swipe) => swipe.direction === "right"),
    knownTypes: knownTypesRef.current,
    isClosed: (dish) => openStateRef.current.get(dish.venueId)?.status === "closed",
  });

  // Deal the deck when a pool arrives. A wider ring keeps this visit's swipes, undo and learning,
  // and excludes earlier swipes until a fresh Oracle read confirms exhaustion.
  useEffect(() => {
    if (!candidatePool) return;
    for (const dish of candidatePool.candidates) dishByIdRef.current.set(dish.id, dish);
    for (const [venueId, state] of candidatePool.openStateByVenueId) {
      openStateRef.current.set(venueId, state);
    }
    // Openness sets how often a pick is a dish they know versus something new, but a dish never
    // moves above one that matches more than a few points better.
    const ordered = keepScoreOrder(
      mixByFoodHistory(candidatePool.candidates, {
        history: candidatePool.replay
          ? { ...foodHistoryRef.current, dismissedDishIds: new Set<string>() }
          : foodHistoryRef.current,
        openness,
        lookup: (dishId) => repository.getDishById(dishId),
      }),
      (candidate) => (hasTasteProfile ? decideTasteScore(tasteVector, candidate) : 0),
    );
    const current = deckRef.current;
    const swiped = new Set(current.swipes.map((swipe) => swipe.dishId));
    const next = {
      ...current,
      order: ordered.map((dish) => dish.id).filter((id) => candidatePool.replay || !swiped.has(id)),
    };
    const dealt = rerankDeck(next, rerankContext(next));
    if (
      candidatePool.replay &&
      dealt.order.length > 1 &&
      dealt.order[0] === current.swipes.at(-1)?.dishId
    ) {
      dealt.order = [...dealt.order.slice(1), dealt.order[0]];
    }
    deckRef.current = dealt;
    setDeck(dealt);
    setDealtPool(candidatePool);
    // Dealt once per pool; the history and taste read here are this load's snapshot.
  }, [candidatePool]);

  const venueFor = (venueId: string) =>
    venueCacheRef.current.get(venueId) ?? repository.getVenueById(venueId);
  const liveTasteVector = profile.tasteVector;
  const toCard = (dish: DishDetail): DecideCardModel => {
    const venue = venueFor(dish.venueId);
    return {
      dish,
      reason: decideReasonChip(dish, {
        saved: savedDishes,
        liked: likedDishes,
        tasteVector: liveTasteVector,
        hasTasteProfile,
        isExploration: deck.exploration.includes(dish.id),
      }),
      tags: decideCardTags(dish, openStateRef.current.get(dish.venueId)),
      stallName: venue?.name || dish.venueName,
      logoUrl: venue?.logoUrl,
    };
  };
  // Preview the actual next choice, including a food-type demotion on this skip.
  // swipeDeck is pure. Only handleSwipe records a taste signal or impression.
  const skipPreview = useMemo(() => {
    const top = dishByIdRef.current.get(deck.order[0]);
    if (!top) return undefined;
    const skipped = swipeDeck(deck, "left", decideFoodTypeKey(top)).state;
    return rerankDeck(skipped, rerankContext(skipped));
  }, [deck]);
  const visibleOrder = skipPreview
    ? [deck.order[0], ...skipPreview.order.slice(0, 2)]
    : deck.order.slice(0, 3);
  const cards = visibleOrder
    .map((dishId) => dishByIdRef.current.get(dishId))
    .filter((item): item is DishDetail => Boolean(item))
    .map(toCard);
  const topDish = cards[0]?.dish;
  const topDishId = topDish?.id;

  // The card on top is an impression, not a click: logging it as a click trained the taste
  // profile toward whatever the ranking chose. The swipes are the signals.
  useEffect(() => {
    const dish = topDishId ? dishByIdRef.current.get(topDishId) : undefined;
    if (!dish) return;
    void getHungryService()
      .recommendations.recordImpression("decide", [dish.id])
      .catch((error: unknown) =>
        reportError(error, { screen: "DecideForMeResult", action: "record_impression" }),
      );
    trackAnalyticsEvent("decide_for_me_result_shown", {
      dish_id: dish.id,
      ...firstDishTimingProps(),
    });
  }, [topDishId]);

  const hasNoMatch =
    !isLocationApproximate &&
    !isLoadingCandidates &&
    !loadFailed &&
    candidatePool !== undefined &&
    candidatePool.candidates.length === 0 &&
    deck.swipes.length === 0;
  useEffect(() => {
    if (!hasNoMatch) return;
    trackAnalyticsEvent("decide_for_me_no_match", {
      surface: entrySurface,
      radius_m: shownRadius,
    });
  }, [entrySurface, hasNoMatch, shownRadius]);

  const widenRadius = (target: number) => {
    trackAnalyticsEvent("decide_for_me_radius_expanded", {
      surface: entrySurface,
      from_radius_m: shownRadius,
      to_radius_m: target,
    });
    setSearchRadius(target);
  };
  const radiusKm = (shownRadius / 1000).toFixed(1);
  const upcomingRadius = nextRadius(shownRadius);

  // Every card here has been swiped: look one ring further out, keeping this visit's swipes.
  const deckEmpty = deck.order.length === 0;
  useEffect(() => {
    if (!candidatePool || dealtPool !== candidatePool || isLoadingCandidates || match) return;
    const current = deckRef.current;
    if (current.order.length > 0 || current.swipes.length === 0) return;
    if (!upcomingRadius) {
      if (
        !loadFailed &&
        candidatePool.candidates.length &&
        isOraclePhoneArea(locationLatitude, locationLongitude)
      ) {
        setIsLoadingCandidates(true);
        setReloadCount((count) => count + 1);
      }
      return;
    }
    showToast({
      message: `You've seen every pick within ${radiusKm} km. Looking within ${(upcomingRadius / 1000).toFixed(1)} km.`,
      tone: "info",
    });
    widenRadius(upcomingRadius);
  }, [candidatePool, dealtPool, deckEmpty, isLoadingCandidates, match]);

  const handleSwipe = (direction: DecideSwipeDirection) => {
    const current = deckRef.current;
    const dish = current.order[0] ? dishByIdRef.current.get(current.order[0]) : undefined;
    if (!dish) return;
    const result = swipeDeck(current, direction, decideFoodTypeKey(dish));
    if (!result.swipe) return;
    trackAnalyticsEvent("decide_swipe", {
      direction,
      dish_id: dish.id,
      position: result.swipe.position,
      surface: entrySurface,
    });
    // A re-swipe the same way after Undo sends nothing new (see decideDeck.ts).
    if (result.shouldRecord) {
      recordTasteInteraction({
        type: direction === "right" ? "dish_like" : "dismissed",
        surface: "decide",
        dish,
        buttonId: direction === "right" ? "swipe_right" : "swipe_left",
      });
    }
    // The cards still to come are reordered with the taste the swipe just moved.
    const reranked =
      direction === "left" && current === deck && skipPreview
        ? skipPreview
        : rerankDeck(result.state, rerankContext(result.state));
    deckRef.current = reranked;
    setDeck(reranked);
    if (result.newlyDownranked) {
      showToast({ message: downrankToast(result.newlyDownranked), tone: "info" });
    }
    if (direction === "right") {
      setMatch({ dishId: dish.id, selectedId: dish.id });
      trackAnalyticsEvent("decide_match_opened", { dish_id: dish.id, stall_id: dish.venueId });
      return;
    }
    const nextDish = reranked.order[0] ? dishByIdRef.current.get(reranked.order[0]) : undefined;
    if (nextDish) {
      AccessibilityInfo.announceForAccessibility(`Next: ${nextDish.name} at ${nextDish.venueName}`);
    }
  };

  const handleUndo = () => {
    const { state, undone } = undoDeck(deckRef.current);
    if (!undone) return;
    deckRef.current = state;
    setDeck(state);
    trackAnalyticsEvent("decide_undo", {
      dish_id: undone.dishId,
      direction: undone.direction,
      position: undone.position,
    });
  };

  const backToDiscover = () => navigation.navigate("MainTabs", { screen: "Discover" });
  const areaName =
    manualName ??
    (isLocationApproximate
      ? undefined
      : getNearestSingaporeAreaWithin(locationLatitude, locationLongitude));
  const subtitle = areaName ? `Picked for you near ${areaName}` : "Picked for you nearby";

  const header = (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: spacing[3],
        paddingHorizontal: spacing[4],
        paddingTop: insets.top + spacing[2],
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        onPress={() => navigation.goBack()}
        style={{
          alignItems: "center",
          backgroundColor: palette.inverseSurfaceSoft,
          borderRadius: BACK_BUTTON_SIZE / 2,
          height: BACK_BUTTON_SIZE,
          justifyContent: "center",
          width: BACK_BUTTON_SIZE,
        }}
      >
        <AppSymbol name="back" color={palette.textOnDark} size={22} weight="semibold" />
      </Pressable>
      <View style={{ flex: 1 }}>
        <AppText variant="display" accessibilityRole="header" style={{ color: palette.textOnDark }}>
          {mealTitle}
        </AppText>
        <AppText
          variant="bodySmall"
          numberOfLines={1}
          style={{ color: palette.inverseTextSecondary }}
        >
          {subtitle}
        </AppText>
      </View>
    </View>
  );

  const shell = (body: ReactNode) => (
    <View style={{ backgroundColor: palette.navy, flex: 1 }}>
      {header}
      <View
        style={{
          flex: 1,
          gap: spacing[3],
          justifyContent: "center",
          paddingBottom: insets.bottom + spacing[4],
          paddingHorizontal: spacing[4],
        }}
      >
        {body}
      </View>
    </View>
  );
  const message = (title: string, body?: string) => (
    <View style={{ gap: spacing[2], marginBottom: spacing[2] }}>
      <AppText variant="h2" accessibilityRole="header" style={{ color: palette.textOnDark }}>
        {title}
      </AppText>
      {body ? (
        <AppText variant="body" style={{ color: palette.inverseTextSecondary }}>
          {body}
        </AppText>
      ) : null}
    </View>
  );

  if (isLocationApproximate) {
    return shell(
      <>
        <LocationGate
          compact
          source="decide"
          title="Where are you eating?"
          body="Decide for me picks dishes near you, so it needs to know where you are."
        />
        <Button label="Back to Discover" variant="secondary" onPress={backToDiscover} />
      </>,
    );
  }

  if (loadFailed) {
    return shell(
      <>
        {message("Couldn't load picks", "Check your connection and try again.")}
        <Button
          label="Try again"
          loading={isLoadingCandidates}
          labelColor={palette.white}
          onPress={() => setReloadCount((count) => count + 1)}
        />
        <Button label="Back to Discover" variant="secondary" onPress={backToDiscover} />
      </>,
    );
  }

  const matchDish = match ? dishByIdRef.current.get(match.dishId) : undefined;
  if (match && matchDish) {
    const rows: DecideMatchRow[] = matchingStalls(matchDish, [...dishByIdRef.current.values()]).map(
      (dish) => {
        const venue = venueFor(dish.venueId);
        const buildingName = venue?.buildingName ?? findBuildingById(dish.buildingId)?.name;
        const unit = venue?.unitNumber || dish.unitNumber;
        return {
          dish,
          stallName: venue?.name || dish.venueName,
          place: [buildingName, unit ? `#${unit.replace(/^#/, "")}` : undefined]
            .filter(Boolean)
            .join(" · "),
          logoUrl: venue?.logoUrl,
          walkMinutes: decideWalkMinutes(dish.distanceMeters),
          openTag: decideOpenTag(openStateRef.current.get(dish.venueId)),
          price: formatDishPrice(dish),
        };
      },
    );
    const selected = rows.find((row) => row.dish.id === match.selectedId) ?? rows[0];
    const dish = selected.dish;
    const venue = venueFor(dish.venueId);
    // Directions never wait on a stall read: the dish row and its building are enough.
    const directionsUrl = buildStallMapsUrl({
      name: venue?.name || dish.venueName,
      buildingName: venue?.buildingName ?? findBuildingById(dish.buildingId)?.name,
      address: venue?.address,
      postalCode: venue?.postalCode,
    });

    const handleDirections = () => {
      trackAnalyticsEvent("directions_opened", {
        dish_id: dish.id,
        stall_id: dish.venueId,
        source: "decide_for_me",
      });
      trackAnalyticsEvent("decide_directions_tapped", {
        dish_id: dish.id,
        stall_id: dish.venueId,
        walk_minutes: selected.walkMinutes,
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
          message: `${dish.name} at ${selected.stallName}${dish.price > 0 ? `, ${formatDishPrice(dish)}` : ""}`,
          url: webShareUrl("dish", dish.id),
        },
        "system_share",
      );
    };

    return (
      <DecideMatchView
        dish={matchDish}
        rows={rows}
        selectedId={selected.dish.id}
        isSaved={profile.favouriteDishIds.includes(dish.id)}
        onSelect={(selectedId) => setMatch({ dishId: match.dishId, selectedId })}
        onClose={() => setMatch(undefined)}
        onSave={handleSave}
        onShare={handleShare}
        onDirections={handleDirections}
        onSeeMenu={() => {
          recordTasteInteraction({
            type: "food_button_click",
            surface: "decide",
            dish,
            buttonId: "view_stall_details",
          });
          navigation.navigate("StallDetail", { venueId: dish.venueId });
        }}
        onOpenDish={() =>
          navigation.navigate("DishDetail", { dishId: matchDish.id, source: "decide_for_me" })
        }
      />
    );
  }

  if (!topDish && (isLoadingCandidates || !candidatePool || dealtPool !== candidatePool)) {
    return shell(
      <View
        accessible
        accessibilityLabel="Finding a dish near you"
        accessibilityLiveRegion="polite"
        style={{ alignItems: "center", paddingVertical: spacing[8] }}
      >
        <ActivityIndicator color={palette.orange} size="large" />
      </View>,
    );
  }

  if (!topDish) {
    const seenEverything = deck.swipes.length > 0;
    return shell(
      <>
        {message(
          seenEverything ? `You've seen every pick within ${radiusKm} km` : "No match found",
          seenEverything ? undefined : `Nothing to pick within ${radiusKm} km yet.`,
        )}
        {!seenEverything && upcomingRadius ? (
          <Button
            label={`Look within ${(upcomingRadius / 1000).toFixed(1)} km`}
            labelColor={palette.white}
            onPress={() => widenRadius(upcomingRadius)}
          />
        ) : null}
        {seenEverything ? (
          <Button label="Undo last swipe" variant="secondary" onPress={handleUndo} />
        ) : null}
        <Button label="Back to Discover" variant="secondary" onPress={backToDiscover} />
      </>,
    );
  }

  let cardWidth = Math.round(Math.min(screenWidth, 520) * CARD_WIDTH_SHARE);
  let cardHeight = Math.round(cardWidth * CARD_ASPECT);
  const roomForCard = screenHeight - insets.top - insets.bottom - CHROME_HEIGHT;
  if (cardHeight > roomForCard) {
    cardHeight = Math.max(280, roomForCard);
    cardWidth = Math.round(cardHeight / CARD_ASPECT);
  }

  return (
    <View style={{ backgroundColor: palette.navy, flex: 1 }}>
      {header}
      <View
        style={{
          alignItems: "center",
          flex: 1,
          justifyContent: "center",
          paddingBottom: insets.bottom + spacing[3],
        }}
      >
        <DecideCardStack
          cards={cards}
          cardWidth={cardWidth}
          cardHeight={cardHeight}
          canUndo={deck.swipes.length > 0}
          hint={
            candidatePool?.replay
              ? "Showing earlier picks that still match"
              : deck.swipes.length > 0
                ? "Every swipe tunes the next cards"
                : "Swipe right on what you would eat"
          }
          onSwipe={handleSwipe}
          onUndo={handleUndo}
        />
      </View>
    </View>
  );
}
