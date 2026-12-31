import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  LayoutAnimation,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import type { ColorValue, TextStyle } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedScrollHandler,
  useSharedValue,
} from "react-native-reanimated";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { useDetailSaveActions } from "@/features/checklistPortfolio/DetailSaveActions";
import { resolveStallOpenInfo } from "@/features/detail/stallOpenState";
import { useDetailPaint } from "@/features/detail/useDetailPaint";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import {
  recordDishDirectionsSignal,
  recordDishExplicitRejectSignal,
  recordDishMealConfirmedSignal,
  recordDishReviewSignal,
  recordDishSaveSignal,
} from "@/features/discover/topPicksFeedback";
import { useImplicitSignalCollector } from "@/hooks/useImplicitSignalCollector";
import { catalogReadOutcome } from "@/lib/services/catalogReads";
import { TASTE_DIMENSIONS } from "@/constants/taste";
import { createClientReviewId } from "@/features/review/reviewDraft";
import { dishRatingSummary } from "@/features/review/dishRatingSummary";
import type { DishDisplayFacts } from "@/lib/services/types";
import { dinerTasteFromSummary, type DinerTaste } from "@/features/detail/dishTasteSummary";
import {
  formatAwayLabel,
  similarDishTileLabel,
  similarDishQuery,
  useSimilarDishesNearby,
} from "@/features/detail/similarDishes";
import { useMoreLikeThis } from "@/features/recommendations/moreLikeThis";
import { MoreLikeThisRail } from "@/components/recommendations/MoreLikeThisRail";
import { isSoldOut, isStallsPick } from "@/features/merchant/menuSections";
import { CustomerPromotionCard } from "@/components/promotion/CustomerPromotionCard";
import { DeliveryButtonRow } from "@/components/dish/DeliveryPlatformButton";
import {
  DETAIL_ACTION_BAR_CLEARANCE,
  DetailActionBar,
  type DetailAction,
} from "@/components/detail/DetailActionBar";
import { DetailCollapsingHeader } from "@/components/detail/DetailCollapsingHeader";
import { DishTasteCard } from "@/components/dish/DishTasteCard";
import { DishDislikeSheet } from "@/components/dish/DishDislikeSheet";
import {
  getDishFeedbackStatus,
  hasActivePreferenceSignals,
  scoreDishV3,
  type PreferenceDishInput,
} from "@/lib/ai/preferenceEngineV3";
import { explainDishForPalate } from "@/lib/ai/tasteExplanation";
import { tasteTrust } from "@/lib/ai/tasteTrust";
import { dishReason } from "@/features/detail/dishReason";
import { selectPreferencesOwnedBy, usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import { useFeedFeedbackStore } from "@/store/useFeedFeedbackStore";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { topPickMealSlot } from "@/features/discover/topPickMeal";
import * as Haptics from "@/lib/haptics";
import { openTrustedMapsUrl } from "@/lib/security/safeLinking";
import { useVisitCheckInStore } from "@/store/useVisitCheckInStore";
import { PhotoPager } from "@/components/dish/PhotoPager";
import { DetailHeroFade } from "@/components/detail/DetailHeroFade";
import { ReportProblemLink } from "@/components/stall/ReportProblemLink";
import { resolveDishHeroMedia } from "@/features/detail/dishPage";
import {
  MIN_REVIEWS_FOR_SUMMARY,
  buildReviewSummary,
  ratingsHeadline,
} from "@/features/detail/dishReviewSummary";
import { confirmUntickTried } from "@/features/detail/confirmUntickTried";
import { dishPrefillFrom } from "@/features/detail/dishPrefill";
import { getExperimentVariant, useExperimentVariant } from "@/lib/experiments/experiments";
import { useDishReviewActions } from "@/features/detail/useDishReviewActions";
import { TriedFollowUp, type FeltTaste } from "@/features/detail/TriedFollowUp";
import { readNeedsTriedConfirmation } from "@/features/review/reviewEntryGate";
import { formatDishPriceChecked } from "@/features/detail/dishFreshness";
import { formatDietaryFlag } from "@/features/detail/dietaryLabels";
import { stripDeliveryPriceNote } from "@/features/detail/dishDescription";
import { formatDishPrice } from "@/features/detail/dishPrice";
import { DishLoadingPreview } from "@/components/dish/DishLoadingPreview";
import { DishReviewCard } from "@/components/dish/DishReviewCard";
import { DishReviewSummary } from "@/components/dish/DishReviewSummary";
import { NoDishPhoto } from "@/components/dish/NoDishPhoto";
import { PhotoGridCard } from "@/components/discover/PhotoGridCard";
import { DishHeroPlaceholder } from "@/components/dish/DishHeroPlaceholder";
import {
  AddToListSymbol,
  BackSymbol,
  BookmarkSymbol,
  PostDishSymbol,
  ChevronForwardSymbol,
  RatingStarSymbol,
  ShareSymbol,
  StallPinSymbol,
  TriedOffSymbol,
  TriedOnSymbol,
} from "@/components/dish/dishSymbols";
import { DirectionsSymbol } from "@/components/stall/stallSymbols";
import { DietaryFlagChips } from "@/components/dish/DietaryFlagChips";
import { HalalStatusTag, PriceBasisTag } from "@/components/dish/PriceLabels";
import { formatPriceWithBasis, halalStatusCopy } from "@/features/detail/priceBasis";
import { RatingSummary, ReviewPhotoStrip } from "@/components/review";
import { isOwnReview } from "@/features/review/reviewEdit";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { useReviewPortfolioLabels } from "@/features/foodPortfolio/useReviewPortfolioLabels";
import { useWeeklyRanks } from "@/features/leaderboard/boardRanks";
import { resolveThumbnailImageUrl, sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";
import type { StallHeaderRead } from "@/lib/services/types";
import {
  getDataRepository,
  getHungryService,
  getServiceProvider,
} from "@/lib/services/serviceProvider";
import { DISH_OPEN_DWELL_MS, shouldRecordDishOpen } from "@/features/discover/dishOpen";
import { useProfileStore } from "@/store/useProfileStore";
import { useAchievementTallyStore, triedDishFacts } from "@/store/useAchievementTallyStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import { useSessionStore } from "@/store/useSessionStore";
import { markDishTried, type DishTriedResult } from "@/features/auth/finishGuestAction";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { useReviewDraftStore } from "@/store/useReviewDraftStore";
import { useUIStore } from "@/store/useUIStore";
import { useSocialStore } from "@/store/useSocialStore";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Badge,
  Button,
  Dialog,
  EmptyState,
  FeedErrorBoundary,
  InfoPopup,
} from "@/components/ui";
import { PressableScale } from "@/components/ui/PressableScale";
import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useHungryTheme } from "@/theme";
import { ReviewShareSheet, type ReviewShareTarget } from "@/app/screens/review/ReviewShareSheet";
import type {
  DishDetail,
  MerchantPromotion,
  OpeningSchedule,
  PublicMerchantProfile,
  Review,
  TasteKey,
} from "@/types/domain";
import { hasDishTasteSignal, isNeutralTasteVector } from "@/lib/ai/tasteEngine";
import { confirmHaptic, tapHaptic } from "@/lib/haptics";
import { playMilestoneSound } from "@/lib/sounds";
import { openStallFromDish } from "./stallNavigation";
import {
  formatHoursRows,
  getHoursForDay,
  getSingaporeDay,
  getVenueOpenState,
  parseOperatingHours,
} from "@/utils/operatingHours";
import { webShareUrl } from "@/constants/links";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { reportError } from "@/lib/monitoring/reportError";
import { firstDishTimingProps } from "@/lib/analytics/firstDishTiming";
import { getBuildingById } from "@/lib/geo/singaporeBuildings";
import { formatFullStallAddress, getStallPin } from "@/features/detail/stallLocation";
import { ReviewBubblesIllustration } from "@/components/icons/food/PlaceIllustrations";
import { getReviewWriteCount, noteReviewWritten } from "@/features/review/reviewWrites";

/** Reviews shown on the page; "See all" opens the full list. */
const DISH_REVIEW_PREVIEW_COUNT = 3;
/** Longer descriptions are expandable before the text has been measured (and on web). */
const DESCRIPTION_EXPANDABLE_CHARS = 160;
/** The page reads one page of a dish's reviews, newest first: the preview and the summary. */
const DISH_REVIEW_PAGE_SIZE = 50;
/** A return to the page sooner than this keeps the dish and reviews already on screen. */
const DISH_REFOCUS_REFRESH_MS = 60_000;
/** Below this confidence a dish's taste vector is too weak to show as fact. */
const MIN_DISPLAY_TASTE_CONFIDENCE = 0.3;
/** Other dishes from the same stall shown under "More from this stall". */
const MORE_FROM_STALL_COUNT = 4;
/** The hero's height, below the status bar, for a dish with no photo. */
const COMPACT_HERO_HEIGHT = 120;
/** Prices read as a menu, not as code: the body font, with digits of equal width so they line up. */
const DISH_PRICE_FONT: TextStyle = { fontFamily: "Nunito_700Bold", fontVariant: ["tabular-nums"] };

type Props = NativeStackScreenProps<RootStackParamList, "DishDetail">;

/** Other dishes from the same stall; never the dish being viewed. */
function getMoreFromStall(currentDish: DishDetail, venueDishes: DishDetail[]) {
  const byId = new Map<string, DishDetail>();
  venueDishes.forEach((dish) => {
    if (dish.id !== currentDish.id) byId.set(dish.id, dish);
  });
  return Array.from(byId.values()).slice(0, MORE_FROM_STALL_COUNT);
}

export function DishDetailScreenV2({ navigation, route }: Props) {
  // Drives the photo fading out as the page scrolls.
  const heroScrollY = useSharedValue(0);
  const onHeroScroll = useAnimatedScrollHandler((event) => {
    heroScrollY.value = event.contentOffset.y;
  });
  const repository = getDataRepository();
  // Live builds read this page through its RPCs only. The synchronous repository's first read
  // downloads whole tables (again every 45 s) and stops at 1,000 rows, so it is never asked.
  const readsLocalData = getServiceProvider().mode !== "supabase";
  const dishId = route.params?.dishId ?? route.params?.id ?? "";
  const { headerLayout, imageDisplayed, report: reportPaint } = useDetailPaint("dish", dishId);
  const discovery = getHungryService().discovery;
  const [listStallMenuPage] = useState(() => discovery.listStallMenuPage?.bind(discovery));
  const cachedDish = useMemo(
    () => (readsLocalData ? repository.getDishById(dishId) : undefined),
    [dishId, readsLocalData, repository],
  );
  const [hydratedDish, setHydratedDish] = useState<DishDetail | undefined>();
  const [hasLoadedDishDetail, setHasLoadedDishDetail] = useState(Boolean(cachedDish));
  const [dishLoadFailed, setDishLoadFailed] = useState(false);
  const [dishReloadKey, setDishReloadKey] = useState(0);
  const dishReadVersion = useRef(0);
  const dish = hydratedDish?.id === dishId ? hydratedDish : cachedDish;
  // What the card knew can paint a preview while the authoritative dish arrives.
  const prefill = route.params?.prefill;
  // The card that opened the page already names the stall, so stall reads could start early,
  // but wait for the authoritative dish first so a strict missing/archived dish never triggers
  // wasted stall or menu requests (d2ff6b1a7 contract).
  const readVenueId = dish?.venueId;
  const { colorScheme, componentCornerCurve, componentRadii, palette, radii, spacing, shadows } =
    useHungryTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const profile = useProfileStore((state) => state.profile);
  const toggleFavourite = useProfileStore((state) => state.toggleFavourite);
  const forgetTriedDish = useAchievementTallyStore((state) => state.forgetTriedDish);
  const setDishTried = useProfileStore((state) => state.setDishTried);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const requireAccount = useRequireAccount();
  const showToast = useUIStore((state) => state.showToast);
  const loadStallInteractions = useStallInteractionStore((state) => state.loadInteractions);
  const incrementShare = useSocialStore((state) => state.incrementShare);
  const [activeShareReview, setActiveShareReview] = useState<ReviewShareTarget | null>(null);
  const shareSheetRef = useRef<BottomSheetModal>(null);
  const lastRecordedDishViewId = useRef<string | null>(null);
  // Save and Tried show the new state the moment they are tapped; the write follows. Both are
  // cleared when it settles, so a failed write drops back to what the store says.
  const [optimisticSaved, setOptimisticSaved] = useState<boolean | null>(null);
  const [optimisticTried, setOptimisticTried] = useState<boolean | null>(null);
  const savingRef = useRef(false);
  // Set synchronously: a second tap in the same frame never runs a second Tried write.
  const tryingFoodRef = useRef(false);
  // After marking a dish tried: the follow-up (rate-it popup, or a "Rate it" bar button).
  const [triedFollowUpPending, setTriedFollowUpPending] = useState(false);
  // Reviewing a dish away from its stall asks "Did you try it?" on a card before the composer.
  const [triedCardOpen, setTriedCardOpen] = useState(false);
  const [rateItCta, setRateItCta] = useState(false);
  // The "Marked as tried" line, held back while the rate-it popup may be the confirmation.
  const triedMessageRef = useRef("Marked as tried.");
  const triedToastShownRef = useRef(true);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [dietaryExpanded, setDietaryExpanded] = useState(false);
  const [dislikeSheetOpen, setDislikeSheetOpen] = useState(false);
  const prefStateV3 = usePreferenceV3Store(selectPreferencesOwnedBy(profile.id));
  const recordPrefFeedbackV3 = usePreferenceV3Store((state) => state.recordFeedback);
  const clearDishDislikeV3 = usePreferenceV3Store((state) => state.clearDishDislike);
  const reduceMotion = useReduceMotion();
  // Measured line count says whether the description is cut at three lines.
  const [descriptionTruncates, setDescriptionTruncates] = useState<boolean | undefined>();
  // Bumped when the page comes back into view or the diner's own review changes.
  const [dishRefreshKey, setDishRefreshKey] = useState(0);
  const selectReviewDish = useReviewDraftStore((state) => state.selectDish);
  const setReviewRating = useReviewDraftStore((state) => state.setRating);
  const setReviewFeltTaste = useReviewDraftStore((state) => state.setFeltTaste);
  const resetReviewDraft = useReviewDraftStore((state) => state.resetDraft);
  // What diners who rated the taste say, per axis; undefined until 3+ diners rated one.
  const [dinerTaste, setDinerTaste] = useState<DinerTaste>();
  const [displayFacts, setDisplayFacts] = useState<{ dishId: string; facts: DishDisplayFacts }>();
  const [factsRefreshKey, setFactsRefreshKey] = useState(0);
  const [quickRating, setQuickRating] = useState<{
    dishId: string;
    userId: string;
    reviewId: string;
    rating: number;
  }>();
  const quickRatingWrite = useRef<{ dishId: string; userId: string; reviewId: string } | undefined>(
    undefined,
  );
  const ratingInFlight = useRef(false);
  const [isRating, setIsRating] = useState(false);
  const [openingSchedule, setOpeningSchedule] = useState<OpeningSchedule>();
  const [merchantProfile, setMerchantProfile] = useState<PublicMerchantProfile>();
  const [closureCheckedVenueId, setClosureCheckedVenueId] = useState<string>();
  const [dishReviews, setDishReviews] = useState<Review[]>([]);
  const [reviewsDishId, setReviewsDishId] = useState<string>();
  const reviewsDishIdRef = useRef<string | undefined>(undefined);
  const [reviewsStatus, setReviewsStatus] = useState<"loading" | "error" | "ready">("loading");
  const [reviewsReloadKey, setReviewsReloadKey] = useState(0);
  const [hasMoreReviews, setHasMoreReviews] = useState(false);
  const scopedDishReviews = useMemo(
    () => (dish && reviewsDishId === dish.id ? dishReviews : []),
    [dish, dishReviews, reviewsDishId],
  );
  const scopedReviewsStatus: "loading" | "error" | "ready" =
    dish && reviewsDishId !== dish.id && reviewsStatus === "ready" ? "loading" : reviewsStatus;
  // Own review edited or deleted: the rating, count and Tried state come from the server.
  const refreshDish = useCallback(() => setDishRefreshKey((key) => key + 1), []);
  const reviewActions = useDishReviewActions({
    dishId,
    navigation,
    setReviews: setDishReviews,
    onOwnReviewChanged: refreshDish,
  });
  // Review authors get a Follow pill and, in this week's top ten, their rank.
  const reviewFollowsOn =
    FEATURE_FLAGS.followConnectionsEnabled && FEATURE_FLAGS.foodPortfolioEnabled;
  const weeklyRanks = useWeeklyRanks(reviewFollowsOn && scopedDishReviews.length > 0);
  const portfolioLabels = useReviewPortfolioLabels(scopedDishReviews.map((review) => review.id));
  const {
    addToPortfolio,
    collectionOptions,
    collectionsLoading,
    isAddingToPortfolio,
    loadCollections,
    saveToListSheet,
    togglePortfolio,
  } = useDetailSaveActions({
    navigation,
    target: {
      itemType: "dish",
      id: dishId,
      label: dish?.name ?? "This dish",
      venueId: dish?.venueId,
    },
  });

  const cachedVenue = useMemo(
    () => (dish && readsLocalData ? repository.getVenueById(dish.venueId) : undefined),
    [dish, readsLocalData, repository],
  );
  const [hydratedVenue, setHydratedVenue] = useState<StallHeaderRead>();
  // A failed stall read shows a retry row instead of silently dropping the stall sections.
  const [venueLoadFailed, setVenueLoadFailed] = useState(false);
  const [venueReloadKey, setVenueReloadKey] = useState(0);
  const venue: StallHeaderRead | undefined =
    hydratedVenue?.id === readVenueId ? hydratedVenue : cachedVenue;

  // Lead-photo priority: dish's own photos first; when empty, safety-checked public diner review
  // photos scoped strictly to `dish.id` stand in with explicit "Photo by <diner>" attribution.
  const heroMedia = useMemo(
    () => (dish ? resolveDishHeroMedia(dish, scopedDishReviews) : []),
    [dish, scopedDishReviews],
  );
  const heroPhotos = useMemo(() => heroMedia.map((item) => item.url), [heroMedia]);
  const heroAttributions = useMemo(() => heroMedia.map((item) => item.attribution), [heroMedia]);
  const heroImage = heroPhotos[0];
  // "Photos from reviews" rail: newest reviews first, at most 12 photos (480w thumbnails in strip).
  const reviewPhotoEntries = useMemo(() => {
    const items: { full: string; thumb: string }[] = [];
    for (const review of scopedDishReviews) {
      const photos = review.photos ?? [];
      for (let idx = 0; idx < photos.length; idx += 1) {
        const cleanFull = sanitizeCatalogImageUrl(photos[idx]);
        if (!cleanFull) continue;
        const cleanThumb = resolveThumbnailImageUrl(cleanFull, review.photoThumbnails?.[idx]);
        items.push({ full: cleanFull, thumb: cleanThumb ?? cleanFull });
        if (items.length >= 12) return items;
      }
    }
    return items;
  }, [scopedDishReviews]);
  const reviewPhotos = useMemo(
    () => reviewPhotoEntries.map((entry) => entry.full),
    [reviewPhotoEntries],
  );
  const reviewPhotoThumbnails = useMemo(
    () => reviewPhotoEntries.map((entry) => entry.thumb),
    [reviewPhotoEntries],
  );
  const reviewSummary = useMemo(() => buildReviewSummary(scopedDishReviews), [scopedDishReviews]);
  const cachedVenueDishes = useMemo(
    () => (dish && readsLocalData ? repository.listDishesByVenue(dish.venueId) : []),
    [dish, readsLocalData, repository],
  );
  const [fetchedVenueDishes, setFetchedVenueDishes] = useState<DishDetail[] | undefined>();
  const [activePromotions, setActivePromotions] = useState<MerchantPromotion[]>([]);
  useEffect(() => {
    let active = true;
    const promoVenueId = dish?.venueId ?? readVenueId;
    const promoDishId = dish?.id ?? dishId;
    if (!promoVenueId || !promoDishId) {
      setActivePromotions([]);
      return undefined;
    }
    const listPromos = getHungryService().discovery?.listActivePromotionsForTarget;
    if (!listPromos) return undefined;
    void listPromos({ venueId: promoVenueId, dishId: promoDishId })
      .then((promos: MerchantPromotion[]) => {
        if (active) setActivePromotions(promos);
      })
      .catch(() => {
        if (active) setActivePromotions([]);
      });
    return () => {
      active = false;
    };
  }, [dish?.id, dish?.venueId, dishId, readVenueId]);
  const venueDishes = fetchedVenueDishes ?? cachedVenueDishes;
  const moreFromStall = useMemo(
    () => (dish ? getMoreFromStall(dish, venueDishes) : []),
    [dish, venueDishes],
  );
  // "Similar <dish> nearby": the same kind of dish at other stalls around this one.
  const similarSearchPoint = useMemo(() => {
    if (!venue) return undefined;
    const buildingPoint = getBuildingById(venue.buildingId)?.coordinate;
    return getStallPin(venue, buildingPoint) ?? buildingPoint;
  }, [venue]);
  const similarNearby = useSimilarDishesNearby(dish, similarSearchPoint);
  // Different dishes with the same character nearby; never one already in the rail above.
  const similarNearbyIds = useMemo(() => similarNearby.map((item) => item.id), [similarNearby]);
  const moreLikeThis = useMoreLikeThis(dish, similarSearchPoint, {
    dietaryFlags: profile.dietaryPreferences,
    excludeDishIds: similarNearbyIds,
  });
  // A rail where no dish has a photo drops the grey photo block: text tiles read as complete.
  const similarHasPhotos = similarNearby.some((item) => sanitizeCatalogImageUrl(item.imageUrl));
  const similarDishHeading = dish ? similarDishQuery(dish.name) || dish.name : "dishes";

  // One shared helper decides open/closed for both pages: the owner's temporary closure,
  // then the weekly schedule with special hours, then the listed hours text.
  const openInfo = useMemo(
    () =>
      venue && !venue.isFallback
        ? resolveStallOpenInfo({
            venue,
            schedule: openingSchedule,
            temporaryClosure: merchantProfile?.temporaryClosure,
          })
        : undefined,
    [merchantProfile?.temporaryClosure, openingSchedule, venue],
  );

  useEffect(() => {
    let active = true;
    const version = ++dishReadVersion.current;
    setHydratedDish(undefined);
    setDishLoadFailed(false);
    setHasLoadedDishDetail(Boolean(cachedDish));
    if (!dishId || cachedDish) {
      return () => {
        active = false;
      };
    }

    void (discovery.getDishDetail ? discovery.getDishDetail(dishId) : discovery.getDish(dishId))
      .then((nextDish) => {
        if (!active || version !== dishReadVersion.current) return;
        setHydratedDish(nextDish);
        setHasLoadedDishDetail(true);
        if (!nextDish) reportPaint("actionable", "missing");
      })
      .catch((error) => {
        if (!active || version !== dishReadVersion.current) return;
        reportError(error, { screen: "DishDetail", action: "load_dish", dishId });
        reportPaint("actionable", catalogReadOutcome(error));
        setDishLoadFailed(true);
        setHasLoadedDishDetail(true);
      });

    return () => {
      active = false;
    };
  }, [cachedDish, discovery, dishId, dishReloadKey, reportPaint]);

  // Back on screen (after writing, editing or deleting a review): read the dish again even
  // with a warm cache, so the rating, review count and Tried state are current.
  useEffect(() => {
    if (!dishRefreshKey || !dishId) return;
    let active = true;
    const version = ++dishReadVersion.current;
    void (discovery.getDishDetail ? discovery.getDishDetail(dishId) : discovery.getDish(dishId))
      .then((nextDish) => {
        if (!active || version !== dishReadVersion.current) return;
        if (nextDish || !readsLocalData) setHydratedDish(nextDish);
        setDishLoadFailed(false);
        setHasLoadedDishDetail(true);
        if (!nextDish && !readsLocalData) reportPaint("actionable", "missing");
      })
      .catch((error) => {
        if (!active || version !== dishReadVersion.current) return;
        const outcome = catalogReadOutcome(error);
        if (outcome === "auth") setHydratedDish(undefined);
        reportError(error, { screen: "DishDetail", action: "refresh_dish", dishId });
        reportPaint("actionable", outcome);
        setDishLoadFailed(true);
        setHasLoadedDishDetail(true);
      });
    return () => {
      active = false;
    };
  }, [discovery, dishId, dishRefreshKey, readsLocalData, reportPaint]);

  // The first focus is the mount, which already loads everything.
  // Coming back within a minute (a quick look at the stall, then back) reuses what is on screen;
  // a longer absence, such as writing a review, reads the dish and its reviews again.
  const hasFocusedRef = useRef(false);
  const lastFocusReadAt = useRef(Date.now());
  const reviewWritesSeen = useRef(getReviewWriteCount());
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedRef.current) {
        hasFocusedRef.current = true;
        return;
      }
      const wroteReview = getReviewWriteCount() !== reviewWritesSeen.current;
      if (
        !wroteReview &&
        hasLoadedDishDetail &&
        !dishLoadFailed &&
        dish &&
        Date.now() - lastFocusReadAt.current < DISH_REFOCUS_REFRESH_MS
      ) {
        return;
      }
      reviewWritesSeen.current = getReviewWriteCount();
      lastFocusReadAt.current = Date.now();
      setDishRefreshKey((key) => key + 1);
      setReviewsReloadKey((key) => key + 1);
    }, [dish, dishLoadFailed, hasLoadedDishDetail]),
  );

  // The rail needs only a single menu page after the stall header is available.
  const venueIdForMenu = venue?.id;
  const needsVenueMenu = cachedVenueDishes.filter((item) => item.id !== dish?.id).length === 0;
  useEffect(() => {
    let active = true;
    setFetchedVenueDishes(undefined);
    if (!venueIdForMenu || !needsVenueMenu) {
      return () => {
        active = false;
      };
    }
    const firstPage =
      listStallMenuPage?.(venueIdForMenu) ??
      discovery.getStallLegacyMenuPage?.(venueIdForMenu) ??
      discovery.listDishesByVenuePage?.(venueIdForMenu);
    const menu = firstPage
      ? firstPage.then((page) => page.dishes)
      : discovery.listDishesByVenue(venueIdForMenu);
    void menu
      .then((nextDishes) => {
        if (active) setFetchedVenueDishes(nextDishes);
      })
      .catch((error) => {
        // "More from" just stays hidden.
        reportError(error, { screen: "DishDetail", action: "load_venue_menu" });
      });
    return () => {
      active = false;
    };
  }, [discovery, listStallMenuPage, needsVenueMenu, venueIdForMenu]);

  useEffect(() => {
    let active = true;
    setHydratedVenue(undefined);
    setVenueLoadFailed(false);
    if (!readVenueId || cachedVenue) {
      return () => {
        active = false;
      };
    }

    void (
      discovery.getStallHeader
        ? discovery.getStallHeader(readVenueId, { legacy: !listStallMenuPage })
        : discovery.getVenue(readVenueId)
    )
      .then((nextVenue) => {
        if (!active) return;
        setHydratedVenue(nextVenue);
      })
      .catch((error) => {
        reportError(error, { screen: "DishDetail", action: "load_venue" });
        if (!active) return;
        setVenueLoadFailed(true);
      });

    return () => {
      active = false;
    };
  }, [cachedVenue, discovery, listStallMenuPage, readVenueId, venueReloadKey]);

  // The saved/visited map loads here too, so "Tried" never re-marks a stall already visited.
  useEffect(() => {
    if (isAuthenticated) {
      void loadStallInteractions(profile.id).catch((error) => {
        reportError(error, { screen: "DishDetail", action: "load_stall_interactions" });
      });
    }
  }, [isAuthenticated, loadStallInteractions, profile.id]);

  useEffect(() => {
    const currentDishId = dish?.id ?? dishId;
    if (!currentDishId || !discovery.getDishDisplayFacts) return;
    let active = true;
    void discovery
      .getDishDisplayFacts(currentDishId)
      .then((facts) => {
        if (active && facts) setDisplayFacts({ dishId: currentDishId, facts });
      })
      .catch((error: unknown) => {
        if (active) reportError(error, { screen: "DishDetail", action: "load_display_facts" });
      });
    return () => {
      active = false;
    };
  }, [discovery, dish?.id, dishId, factsRefreshKey]);

  // Diner taste ratings sit on top of the catalog estimate. The read is for signed-in diners;
  // a failure keeps the estimate and is reported once.
  const tasteDishId = dish?.id ?? dishId;
  useEffect(() => {
    let active = true;
    setDinerTaste(undefined);
    if (!tasteDishId || !isAuthenticated) {
      return () => {
        active = false;
      };
    }
    void getHungryService()
      .discovery.getDishTasteRatingSummary(tasteDishId)
      .then((summary) => {
        if (active) setDinerTaste(dinerTasteFromSummary(summary));
      })
      .catch((error) => {
        reportError(error, { screen: "DishDetail", action: "load_taste_summary" });
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, tasteDishId]);

  // Both tests expose only a diner who has the block on screen: a dish with 3+ written reviews,
  // a dish where 3+ diners rated a taste axis.
  const summaryVariant = useExperimentVariant("dish_review_summary_v1", {
    enabled: scopedReviewsStatus === "ready" && scopedDishReviews.length >= MIN_REVIEWS_FOR_SUMMARY,
  });

  // The owner's schedule (special hours) and temporary closure decide "Open now", as on the stall page.
  const hoursVenueId = venue?.id;
  // Known when the stall read carried the schedule column (get_stall_header, get_venue_detail),
  // even as "no schedule": asking venues?select=opening_schedule again would only repeat it.
  const venueScheduleKnown = Boolean(venue?.openingSchedule) || venue?.openingScheduleRead === true;
  useEffect(() => {
    let active = true;
    setOpeningSchedule(undefined);
    if (!hoursVenueId || venueScheduleKnown) {
      return () => {
        active = false;
      };
    }
    void getHungryService()
      .discovery.getVenueOpeningSchedule(hoursVenueId)
      .then((schedule) => {
        if (active) setOpeningSchedule(schedule);
      })
      .catch((error) => {
        // Open state falls back to the listed hours.
        reportError(error, { screen: "DishDetail", action: "load_opening_schedule" });
      });
    return () => {
      active = false;
    };
  }, [hoursVenueId, venueScheduleKnown]);

  useEffect(() => {
    let active = true;
    setMerchantProfile(undefined);
    setClosureCheckedVenueId(undefined);
    if (!hoursVenueId) {
      return () => {
        active = false;
      };
    }
    void getHungryService()
      .discovery.getPublicMerchantProfile(hoursVenueId)
      .then((nextProfile) => {
        if (!active) return;
        setMerchantProfile(nextProfile);
        setClosureCheckedVenueId(hoursVenueId);
      })
      .catch((error) => {
        reportError(error, { screen: "DishDetail", action: "load_merchant_profile" });
      });
    return () => {
      active = false;
    };
  }, [hoursVenueId]);

  // The cached dish carries no reviews, so always read them from the reviews service.
  // Reviews start with the dish read, from the id the page opened with.
  const reviewDishId = dish?.id ?? (dishId || undefined);
  useEffect(() => {
    let active = true;
    if (!reviewDishId) {
      return () => {
        active = false;
      };
    }
    // A refresh on return for the same dish keeps the list on screen until the new one lands;
    // navigating to a different dish enters loading and never reuses the previous dish's reviews.
    const sameDishRefresh = reviewsDishIdRef.current === reviewDishId;
    setReviewsStatus((current) => (current === "ready" && sameDishRefresh ? current : "loading"));
    getHungryService()
      .reviews.listRecentReviews({ dishIds: [reviewDishId], limit: DISH_REVIEW_PAGE_SIZE })
      .then((entries) => {
        if (!active) return;
        reviewsDishIdRef.current = reviewDishId;
        setReviewsDishId(reviewDishId);
        setDishReviews(entries.map((entry) => entry.review));
        setHasMoreReviews(entries.length >= DISH_REVIEW_PAGE_SIZE);
        setReviewsStatus("ready");
      })
      .catch((error) => {
        reportError(error, { screen: "DishDetail", action: "load_reviews" });
        if (active) {
          setReviewsStatus((current) =>
            current === "ready" && sameDishRefresh ? current : "error",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [reviewDishId, reviewsReloadKey]);

  useEffect(() => {
    if (!dish || lastRecordedDishViewId.current === dish.id) return;
    lastRecordedDishViewId.current = dish.id;
    trackAnalyticsEvent(
      "dish_viewed",
      {
        dish_id: dish.id,
        venue_id: dish.venueId,
        source: route.params?.source ?? "unknown",
        ...firstDishTimingProps(),
      },
      isAuthenticated ? { userId: profile.id } : undefined,
    );
    void getHungryService().discovery.recordDishView(dish.id, {
      userId: isAuthenticated ? profile.id : undefined,
    });
  }, [dish, isAuthenticated, profile.id]);

  // Opening a dish counts as interest once the page has stayed open a moment, whichever list or
  // link it came from. A click the list already recorded is not counted twice.
  const dishIdForOpen = dish?.id;
  const dishForOpenRef = useRef(dish);
  dishForOpenRef.current = dish;
  const { trackDishView } = useImplicitSignalCollector();
  useEffect(() => {
    if (!dishIdForOpen) return;
    const stopDwell = trackDishView(dishIdForOpen, dishForOpenRef.current?.tasteConfidence);
    const timer = setTimeout(() => {
      const { tasteInteractionEvents, recordTasteInteraction } = useProfileStore.getState();
      if (!shouldRecordDishOpen(tasteInteractionEvents, dishIdForOpen)) return;
      recordTasteInteraction({
        type: "dish_result_click",
        surface: "dish_detail",
        dishId: dishIdForOpen,
        dish: dishForOpenRef.current ?? undefined,
        buttonId: "dish_detail_open",
      });
    }, DISH_OPEN_DWELL_MS);
    return () => {
      clearTimeout(timer);
      stopDwell();
    };
  }, [dishIdForOpen, trackDishView]);

  // Deep links can open a missing dish with no history; never leave a dead end.
  const leaveDetail = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate("MainTabs", { screen: "Discover" });
  };

  // The dish renders as soon as it arrives; stall-only sections fill in when the venue read lands.
  const isDetailLoading = Boolean(dishId) && !dish && !hasLoadedDishDetail;
  if (isDetailLoading && prefill) {
    return <DishLoadingPreview prefill={prefill} onBack={leaveDetail} />;
  }

  if (isDetailLoading) {
    return (
      <SafeAreaView
        style={{
          alignItems: "center",
          backgroundColor: palette.bg,
          flex: 1,
          justifyContent: "center",
          padding: spacing[6],
        }}
        edges={["top", "left", "right"]}
      >
        <ActivityIndicator color={palette.orange} />
        <AppText variant="bodySmall" tone="secondary" style={{ marginTop: spacing[3] }}>
          Loading dish details...
        </AppText>
      </SafeAreaView>
    );
  }

  if (!dish) {
    return (
      <FeedErrorBoundary
        title="Dish details unavailable"
        body="Couldn't load this dish — try again."
      >
        <SafeAreaView style={{ backgroundColor: palette.bg, flex: 1 }} edges={["top"]}>
          <View style={{ paddingHorizontal: spacing[4], paddingTop: spacing[3] }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={12}
              onPress={leaveDetail}
              style={{ alignSelf: "flex-start" }}
            >
              <BackSymbol color={palette.text} size={24} />
            </Pressable>
          </View>
          {dishLoadFailed ? (
            <EmptyState
              kind="error"
              title="Couldn't load this dish"
              body="Check your connection and try again."
              ctaLabel="Try again"
              onPress={() => setDishReloadKey((key) => key + 1)}
            />
          ) : (
            <EmptyState
              kind="search"
              title="We can't find this dish"
              body="It may have been removed or renamed by the stall. Try searching for it instead."
              ctaLabel="Search dishes"
              onPress={() =>
                // The name the card knew (if any) is searched; otherwise the search page opens.
                prefill?.name
                  ? navigation.navigate("SearchResults", {
                      browseMode: "dishes",
                      initialQuery: prefill.name,
                    })
                  : navigation.navigate("SearchHome")
              }
            />
          )}
          <View style={{ paddingHorizontal: spacing[6], paddingBottom: spacing[6] }}>
            <Button
              label={navigation.canGoBack() ? "Go back" : "Go to Home"}
              variant="secondary"
              onPress={leaveDetail}
            />
          </View>
        </SafeAreaView>
      </FeedErrorBoundary>
    );
  }

  const isSaved = optimisticSaved ?? profile.favouriteDishIds.includes(dish.id);
  // The venue read can fail on its own: keep the dish page and drop venue-only sections.
  const venueName = venue?.name ?? dish.venueName ?? "This stall";
  const venueUnit = venue?.unitNumber?.trim();
  const openUnconfirmed =
    listStallMenuPage && openInfo?.isOpen && closureCheckedVenueId !== venue?.id;
  const openState = (!openUnconfirmed && openInfo?.openState) || { status: "unknown" as const };
  const openStatusLabel = openUnconfirmed
    ? "Check listed hours"
    : (openInfo?.statusLabel ?? "Hours not confirmed");
  const deliveryLinks = venue?.deliveryLinks ?? [];
  const isDishSoldOut = isSoldOut(dish.availabilityFlags);
  const isDishStallsPick = isStallsPick(dish.availabilityFlags);
  const closureNoticeText = venue?.closureNotice || merchantProfile?.temporaryClosure || undefined;
  const building = venue ? getBuildingById(venue.buildingId) : undefined;
  const stallAddress = venue
    ? formatFullStallAddress(venue, {
        name: venue.buildingName ?? building?.name,
        address: venue.address ?? (building as { address?: string } | undefined)?.address,
        postalCode:
          venue.postalCode ?? (building as { postalCode?: string } | undefined)?.postalCode,
      })
    : "";
  // Untagged dishes carry a neutral placeholder vector: never show it as fact.
  const hasTasteSignal =
    hasDishTasteSignal(dish) && (dish.tasteConfidence ?? 1) >= MIN_DISPLAY_TASTE_CONFIDENCE;
  // A diner who has not set a taste palette still sees the standard level, never a made-up one.
  const hasPersonalPalate = !isNeutralTasteVector(profile.tasteVector);
  const currentFacts = displayFacts?.dishId === dish.id ? displayFacts.facts : undefined;
  const verifiedTaste =
    currentFacts?.tasteVerified === true && !isNeutralTasteVector(dish.tasteVector);
  // A partial diner summary cannot draw the remaining axes unless the catalog vector is verified.
  const eligibleDinerTaste =
    dinerTaste &&
    dinerTaste.raters >= 3 &&
    (verifiedTaste || TASTE_DIMENSIONS.every(({ key }) => dinerTaste.levels[key] !== undefined))
      ? dinerTaste
      : undefined;
  const estimateTraits = dish.tasteTags
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 2);
  const primaryEstimate = hasDishTasteSignal(dish)
    ? [...TASTE_DIMENSIONS]
        .sort((left, right) => dish.tasteVector[right.key] - dish.tasteVector[left.key])[0]
        .label.toLowerCase()
    : undefined;
  const tasteEstimate =
    estimateTraits.length > 0
      ? `Taste estimate: ${estimateTraits.join(" and ")}.`
      : primaryEstimate
        ? `Taste estimate: mainly ${primaryEstimate}.`
        : "Taste hasn’t been confirmed yet.";
  const savedCount = currentFacts?.savedCount ?? dish.savedCount ?? 0;
  const ratingSummary = dishRatingSummary(dish.rating, dish.reviewCount);
  const priceCheckedLabel = formatDishPriceChecked(
    discovery.getDishDisplayFacts ? currentFacts?.priceCheckedAt : dish.priceCheckedAt,
  );
  const savedCountLabel =
    savedCount > 0 ? `${savedCount} ${savedCount === 1 ? "person" : "people"} saved this` : null;
  // 4:3, so a typical food photo shows whole instead of a cropped strip. The no-photo
  // placeholder keeps the same height, so the page does not jump when a photo loads.
  // Square on a phone so the photo shows tall; capped so a tablet does not get a wall of food.
  const heroPhotoHeight = Math.min(width, 480);
  // No photo listed (none do in production yet): a compact header under the status bar, not a
  // 300pt empty tile. A photo that fails after the page opened keeps its height, so nothing jumps.
  const heroHeight = heroPhotos.length > 0 ? heroPhotoHeight : insets.top + COMPACT_HERO_HEIGHT;
  const railHasPhotos = moreFromStall.some((item) => resolveThumbnailImageUrl(item.imageUrl));
  const signatureGridItemWidth = Math.min(width * 0.56, 220);
  const canonicalDishUrl = webShareUrl("dish", dish.id);
  const heroGradientColors: readonly [ColorValue, ColorValue, ColorValue] = [
    palette.detailHeroGradientStart,
    palette.detailHeroGradientMid,
    palette.bg,
  ];
  const dishPriceShown = formatPriceWithBasis(dish, "long");
  const dishPrice = dishPriceShown.text;
  // The halal status line replaces the halal chip, so halal is not shown twice.
  const halalStatus = dish.halalStatus ?? "unknown";
  const dietaryChipFlags = dish.dietaryFlags.filter((flag) => flag !== "halal");
  const cleanDescription = stripDeliveryPriceNote(dish.description);
  const shareReviewTarget: ReviewShareTarget = {
    kind: "dish",
    reviewId: `dish-${dish.id}`,
    postId: "",
    title: dish.name,
    subtitle: [venueName, venueUnit].filter(Boolean).join(" · "),
    imageUrl: heroImage ?? "",
    authorName: profile.displayName,
    message: `${dish.name} at ${venueName}.${dish.price > 0 ? ` ${dishPrice}.` : ""}`,
    link: canonicalDishUrl,
    venueName,
  };

  // The merchant "share" counts a completed share, not an opened sheet.
  const recordMerchantShare = () => {
    void getHungryService().discovery.recordMerchantActionEvent({
      eventType: "share",
      venueId: dish.venueId,
      dishId: dish.id,
      userId: isAuthenticated ? profile.id : undefined,
    });
  };

  const openShareSheet = () => {
    setActiveShareReview(shareReviewTarget);
    requestAnimationFrame(() => {
      shareSheetRef.current?.present();
    });
  };

  const handleSave = async () => {
    if (
      !requireAccount(
        `Sign in to save ${dish.name}`,
        { name: "DishDetail", params: { dishId: dish.id } },
        { kind: "save-dish", targetId: dish.id },
      )
    ) {
      return;
    }

    if (savingRef.current) return;
    savingRef.current = true;
    setOptimisticSaved(!isSaved);
    let result: Awaited<ReturnType<typeof toggleFavourite>>;
    try {
      result = await toggleFavourite(dish);
    } finally {
      savingRef.current = false;
      setOptimisticSaved(null);
    }
    if (result.status === "failed") {
      // A tap while a toggle is pending changes nothing: no toast for it.
      if (result.reason !== "pending") showToast({ message: result.message, tone: "error" });
      return;
    }
    if (result.status === "saved") {
      recordDishSaveSignal(dish, venue ?? undefined);
      void getHungryService().discovery.recordMerchantActionEvent({
        eventType: "save",
        venueId: dish.venueId,
        dishId: dish.id,
        userId: profile.id,
      });
      showToast({
        message: "Saved to Want to try.",
        tone: "success",
        ...(FEATURE_FLAGS.portfoliosEnabled
          ? {
              duration: 5000,
              action: { label: "Add to a list", onPress: () => void addToPortfolio() },
            }
          : {}),
      });
    }
    setFactsRefreshKey((key) => key + 1);
    // Removing it needs no toast: the button already changed.
  };

  const currentQuickRating =
    quickRating?.dishId === dish.id &&
    quickRating.userId === profile.id &&
    !dishReviews.some(
      (review) =>
        review.id === quickRating.reviewId && (review.text.trim() || review.photos.length > 0),
    )
      ? quickRating
      : undefined;
  const handleReview = (options?: {
    existingReviewId?: string;
    initialRating?: number;
    openPhoto?: boolean;
  }) => {
    if (FEATURE_FLAGS.release01CoreOnly || !FEATURE_FLAGS.reviewCreationEnabled) return;
    trackAnalyticsEvent("review_cta_tapped", {
      dish_id: dish.id,
      stall_id: dish.venueId,
      source_screen: "DishDetail",
    });
    const params = {
      screen: "ReviewMain" as const,
      params: {
        venueId: dish.venueId,
        dishId: dish.id,
        ...(currentQuickRating?.reviewId ? { existingReviewId: currentQuickRating.reviewId } : {}),
        ...(currentQuickRating?.rating != null ? { initialRating: currentQuickRating.rating } : {}),
        ...options,
      },
    };
    if (!requireAccount("Sign in to add a dish.", { name: "ReviewStack", params })) return;

    // Away from the stall, a dish not marked tried asks first; the composer opens after a yes.
    if (
      readNeedsTriedConfirmation({
        isTried: isDishTried,
        hasReviewed,
        stallPoint: similarSearchPoint,
      })
    ) {
      setTriedCardOpen(true);
      return;
    }
    navigation.navigate("ReviewStack", params);
  };

  const openReviewComposer = () => {
    navigation.navigate("ReviewStack", {
      screen: "ReviewMain",
      params: {
        venueId: dish.venueId,
        dishId: dish.id,
        ...(currentQuickRating?.reviewId ? { existingReviewId: currentQuickRating.reviewId } : {}),
        ...(currentQuickRating?.rating != null ? { initialRating: currentQuickRating.rating } : {}),
      },
    });
  };

  // "Yes, I tried it": the dish is marked tried, then the review opens. "No" closes the card and
  // nothing else happens. The card is the confirmation, so no "Marked as tried" toast follows.
  const confirmTriedThenReview = async () => {
    if (tryingFoodRef.current) return;
    tryingFoodRef.current = true;
    setOptimisticTried(true);
    try {
      const result = await markDishTried(dish, triedDishFacts(dish, hasTasteSignal));
      if (!result.saved) {
        showToast({ message: "Couldn't mark this dish as tried. Try again.", ...triedToastStyle });
        return;
      }
      recordDishMealConfirmedSignal(dish, venue ?? undefined);
      confirmHaptic();
      playMilestoneSound("tried");
      openReviewComposer();
    } catch (error) {
      reportError(error, { screen: "DishDetail", action: "mark_tried_before_review" });
      showToast({ message: "Couldn't mark this dish as tried. Try again.", ...triedToastStyle });
    } finally {
      tryingFoodRef.current = false;
      setOptimisticTried(null);
    }
  };

  const isDishTried = optimisticTried ?? profile.reviewedDishIds.includes(dish.id);
  const hasReviewed = dishReviews.some((review) =>
    isOwnReview(review, isAuthenticated ? profile.id : undefined),
  );

  const submitQuickRating = async (rating: number) => {
    if (FEATURE_FLAGS.release01CoreOnly || ratingInFlight.current || currentQuickRating) return;
    if (
      !requireAccount("Sign in to rate this dish.", {
        name: "ReviewStack",
        params: {
          screen: "ReviewMain",
          params: { venueId: dish.venueId, dishId: dish.id, initialRating: rating },
        },
      })
    )
      return;

    const pending = quickRatingWrite.current;
    const reviewId =
      pending?.dishId === dish.id && pending.userId === profile.id
        ? pending.reviewId
        : createClientReviewId();
    quickRatingWrite.current = { dishId: dish.id, userId: profile.id, reviewId };
    ratingInFlight.current = true;
    setIsRating(true);
    try {
      await getHungryService().reviews.submitReview({
        dishId: dish.id,
        venueId: dish.venueId,
        rating,
        text: "",
        tags: [],
        photos: [],
        wouldRecommend: rating >= 4,
        clientReviewId: reviewId,
      });
      noteReviewWritten();
      if (useProfileStore.getState().profile.id !== profile.id) return;
      setQuickRating({ dishId: dish.id, userId: profile.id, reviewId, rating });
      recordDishReviewSignal(dish, rating, venue ?? undefined);
      refreshDish();
      setReviewsReloadKey((key) => key + 1);
    } catch (error) {
      reportError(error, { screen: "DishDetail", action: "submit_quick_rating" });
      showToast({ message: "Couldn't save your rating. Try again.", tone: "error" });
    } finally {
      ratingInFlight.current = false;
      setIsRating(false);
    }
  };

  // The "you tried it" popup's stars and taste words go into the review draft for this dish.
  // A draft for another dish is left alone so the review screen can ask what to do with it.
  const keepTriedAnswers = (triedRating: number, triedFelt: FeltTaste) => {
    const { draft } = useReviewDraftStore.getState();
    if (!draft.selectedDishId || draft.selectedDishId === dish.id) {
      if (draft.selectedDishId !== dish.id) resetReviewDraft();
      selectReviewDish(dish.venueId, dish.id);
      if (triedRating > 0) setReviewRating(triedRating);
      // The review screen shows these levels and sends them with the review.
      for (const key of Object.keys(triedFelt) as TasteKey[]) {
        setReviewFeltTaste(dish.id, key, triedFelt[key]);
      }
    }
  };

  // From the popup: the review starts with the stars and taste words filled in.
  const continueTriedReview = (triedRating: number, triedFelt: FeltTaste) => {
    setTriedFollowUpPending(false);
    keepTriedAnswers(triedRating, triedFelt);
    // The dish is tried by now, so the review opens without the card.
    openReviewComposer();
  };

  const triedToastStyle = {
    tone: "success" as const,
    backgroundColor: palette.surfaceTranslucent,
    borderColor: palette.orange,
    textColor: palette.text,
    iconColor: palette.text,
    borderWidth: 1,
    duration: 3000,
  };

  // "Tried" is per dish. Trying a dish marks the stall visited the first time;
  // un-marking a dish never clears the stall (other dishes may be tried too).
  const handleTryFood = async () => {
    if (tryingFoodRef.current) return;

    // A guest's tap is finished after sign-in, as Save is, with the same stall mark, tally,
    // event and follow-up as a signed-in tap.
    if (
      !requireAccount(
        `Sign in to mark ${dish.name} as tried`,
        { name: "DishDetail", params: { dishId: dish.id } },
        { kind: "try-dish", targetId: dish.id },
      )
    ) {
      return;
    }

    tryingFoodRef.current = true;
    if (isDishTried) {
      // Un-ticking asks first; a reviewed dish keeps its review.
      if (!(await confirmUntickTried(dish.name, hasReviewed))) {
        tryingFoodRef.current = false;
        return;
      }
      // The button flips now; the write follows and a failure puts it back.
      setOptimisticTried(false);
      try {
        const saved = await setDishTried(dish.id, false);
        if (saved) forgetTriedDish(profile.id, dish.id);
        // Un-marking a dish needs no toast; a failure still says why.
        else {
          showToast({
            message: "Couldn't update your tried dishes. Try again.",
            ...triedToastStyle,
          });
        }
      } finally {
        tryingFoodRef.current = false;
        setOptimisticTried(null);
      }
      return;
    }

    setOptimisticTried(true);
    try {
      holdCredPillForPopup();
      afterTriedMarked(await markDishTried(dish, triedDishFacts(dish, hasTasteSignal)));
    } catch (error) {
      useUIStore.getState().releaseCredToast(true);
      throw error;
    } finally {
      tryingFoodRef.current = false;
      setOptimisticTried(null);
    }
  };

  // The "you tried it" popup follows a Tried mark when the diner can still review the dish.
  const triedPopupEligible =
    !FEATURE_FLAGS.release01CoreOnly && FEATURE_FLAGS.reviewCreationEnabled && !hasReviewed;

  // One confirmation at a time: the Food Cred pill waits for the popup and the popup shows the
  // points. The toast_cta variant has no popup, so its pill comes straight away.
  function holdCredPillForPopup() {
    if (triedPopupEligible && getExperimentVariant("dish_tried_prompt_v1") !== "toast_cta") {
      useUIStore.getState().holdCredToast();
    }
  }

  function afterTriedMarked({ saved, stallMarkFailed }: DishTriedResult) {
    if (!saved) {
      useUIStore.getState().releaseCredToast(true);
      showToast({ message: "Couldn't mark this dish as tried. Try again.", ...triedToastStyle });
      return;
    }
    // The one moment of marking a dish tried: a soft thud and, with Sounds on, a short pluck.
    if (dish) recordDishMealConfirmedSignal(dish, venue ?? undefined);
    confirmHaptic();
    playMilestoneSound("tried");
    const message = stallMarkFailed
      ? "Marked as tried, but couldn't mark the stall visited. Try again from the stall page."
      : "Marked as tried.";
    // Rating only makes sense once the dish is tried; both the stars and the taste are optional.
    // The follow-up mounts only now, so its experiment exposes only diners who reach it.
    const followUp = triedPopupEligible;
    if (!followUp) useUIStore.getState().releaseCredToast(true);
    // One confirmation at a time: the popup is the confirmation when it follows, so the toast
    // waits for the variant that shows no popup. (Food Cred has its own app-wide pill.)
    triedMessageRef.current = message;
    triedToastShownRef.current = !followUp || Boolean(stallMarkFailed);
    if (triedToastShownRef.current) showToast({ message, ...triedToastStyle });
    if (followUp) setTriedFollowUpPending(true);
  }

  // Staging and production are a read-only Release 0.1 catalog experience.
  // Keep deferred write and social controls available for local development,
  // but never render them from a released build even when an unrelated flag
  // is accidentally enabled for targeted QA.
  const showDeferredDetailControls = !FEATURE_FLAGS.release01CoreOnly;

  const setTried = (tried: boolean) => {
    if (tried !== isDishTried) void handleTryFood();
  };

  const openDirections = () => {
    if (!venue) return;
    const query = encodeURIComponent(
      `${venueName} ${venue.address ?? venue.postalCode ?? "Singapore"}`,
    );
    useVisitCheckInStore.getState().recordDirectionsTap({
      dishId: dish.id,
      venueId: venue.id,
      dishName: dish.name,
      venueName,
      tags: dish.tasteTags,
    });
    void openTrustedMapsUrl(`https://www.google.com/maps/search/?api=1&query=${query}`);
  };

  // Tried and Save keep their hold menus in the toolbar. Reviews live in the page.
  const barActions: DetailAction[] = showDeferredDetailControls
    ? [
        {
          id: "tried",
          label: isDishTried ? "Tried" : "Mark tried",
          // Keep the caption stable as the Tried state changes.
          caption: "Tried",
          // Not tried: a plain grey circle. Tried: an orange tick.
          icon: isDishTried ? TriedOnSymbol : TriedOffSymbol,
          active: isDishTried,
          mutedWhenInactive: true,
          role: "checkbox" as const,
          onPress: () => void handleTryFood(),
          accessibilityLabel: "Tried",
          holdTitle: "Have you tried it?",
          holdOptions: [
            {
              id: "tried",
              label: "Tried",
              icon: TriedOnSymbol,
              selected: isDishTried,
              onPress: () => setTried(true),
            },
            {
              id: "not-tried",
              label: "Not tried",
              icon: TriedOffSymbol,
              selected: !isDishTried,
              onPress: () => setTried(false),
            },
          ],
        },
        ...(FEATURE_FLAGS.favouritesEnabled
          ? [
              {
                id: "save",
                label: isSaved ? "Saved" : "Save",
                icon: BookmarkSymbol,
                active: isSaved,
                fillWhenActive: true,
                onPress: () => void handleSave(),
                accessibilityLabel: isSaved ? "Saved" : "Save",
                accessibilityHint: isSaved
                  ? "Removes this dish from Want to try. Hold to pick a collection"
                  : "Hold to pick a collection",
                ...(FEATURE_FLAGS.portfoliosEnabled
                  ? {
                      holdTitle: "Save to",
                      onHoldOpen: () => void loadCollections(),
                      holdLoading: collectionsLoading,
                      holdOptions: [
                        {
                          id: "want-to-try",
                          // The row toggles, so when it is saved it says what a press does.
                          label: isSaved ? "Remove from Want to try" : "Want to try",
                          icon: BookmarkSymbol,
                          onPress: () => void handleSave(),
                        },
                        ...(collectionsLoading
                          ? []
                          : collectionOptions.map(({ option, selected }) => ({
                              id: option.key,
                              label: option.name,
                              icon: AddToListSymbol,
                              selected,
                              onPress: () => void togglePortfolio(option),
                            }))),
                        {
                          id: "all-lists",
                          label: isAddingToPortfolio ? "Adding..." : "New collection",
                          icon: AddToListSymbol,
                          onPress: () => void addToPortfolio(),
                          accessibilityLabel: "Save to a new collection",
                        },
                      ],
                    }
                  : {}),
              },
            ]
          : []),
        // Food Portfolio: post your photo of this dish, with the dish and stall filled in.
        ...(FEATURE_FLAGS.foodPortfolioEnabled
          ? [
              {
                id: "post-dish",
                label: "Add a photo of this dish",
                caption: "Photo",
                icon: PostDishSymbol,
                onPress: () => {
                  trackAnalyticsEvent("food_portfolio_post_tapped", { source: "dish" });
                  handleReview({ openPhoto: true });
                },
                accessibilityHint: "Adds your photo of this dish to your Food Portfolio",
              },
            ]
          : []),
      ]
    : [];

  return (
    <FeedErrorBoundary title="Dish details unavailable" body="Couldn't load this dish — try again.">
      <SafeAreaView style={{ backgroundColor: palette.bg, flex: 1 }} edges={["left", "right"]}>
        <View style={{ flex: 1 }}>
          {/* First in the tree so screen readers reach Back first; the name fades in once the photo has. */}
          <DetailCollapsingHeader
            scrollY={heroScrollY}
            heroHeight={heroHeight}
            title={dish.name}
            onBack={leaveDetail}
            onShare={showDeferredDetailControls ? openShareSheet : undefined}
            shareLabel={`Share ${dish.name}`}
            shareIcon={ShareSymbol}
            backIcon={BackSymbol}
          />
          <Animated.ScrollView
            showsVerticalScrollIndicator={false}
            onScroll={onHeroScroll}
            scrollEventThrottle={16}
            contentContainerStyle={{
              paddingBottom:
                Math.max(insets.bottom, spacing[3]) + DETAIL_ACTION_BAR_CLEARANCE + spacing[4],
            }}
          >
            <DetailHeroFade scrollY={heroScrollY} height={heroHeight}>
              {heroPhotos.length > 0 ? (
                <PhotoPager
                  photos={heroPhotos}
                  attributions={heroAttributions}
                  width={width}
                  height={heroHeight}
                  subject={dish.name}
                  onLeadImageDisplay={imageDisplayed}
                  onViewerOpen={(position) =>
                    trackAnalyticsEvent("dish_photo_viewer_opened", {
                      dish_id: dish.id,
                      position,
                      photo_count: heroPhotos.length,
                    })
                  }
                  // Every photo failed to load: the same tile as a dish with no photo, never a blank block.
                  fallback={<DishHeroPlaceholder dishName={dish.name} height={heroHeight} />}
                >
                  <LinearGradient
                    colors={heroGradientColors}
                    locations={[0, 0.58, 1]}
                    style={{
                      bottom: 0,
                      height: heroHeight * 0.45,
                      left: 0,
                      position: "absolute",
                      right: 0,
                    }}
                  />
                </PhotoPager>
              ) : (
                <DishHeroPlaceholder
                  dishName={dish.name}
                  height={heroHeight}
                  onAddPhoto={
                    showDeferredDetailControls && FEATURE_FLAGS.foodPortfolioEnabled
                      ? () => {
                          const postParams = {
                            dishId: dish.id,
                            venueId: dish.venueId,
                          };
                          if (
                            !requireAccount("Sign in to post a dish photo.", {
                              name: "Post",
                              params: postParams,
                            })
                          ) {
                            return;
                          }
                          trackAnalyticsEvent("food_portfolio_post_tapped", {
                            source: "dish_hero_placeholder",
                          });
                          navigation.navigate("Post", postParams);
                        }
                      : undefined
                  }
                />
              )}
            </DetailHeroFade>

            <View
              onLayout={() => headerLayout()}
              style={{
                gap: spacing[5],
                marginTop: spacing[4],
                paddingHorizontal: spacing[4],
              }}
            >
              <View style={{ gap: spacing[3] }}>
                <AppText variant="h1" style={{ fontSize: 28, lineHeight: 34 }}>
                  {dish.name}
                </AppText>

                {/* Compact status & dietary badges */}
                <View
                  testID="dish-price-halal-labels"
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}
                >
                  {dish.mustOrder ? (
                    <View
                      style={{
                        alignSelf: "flex-start",
                        backgroundColor: palette.amberLight,
                        borderRadius: radii.pill,
                        paddingHorizontal: spacing[2],
                        paddingVertical: spacing[0.5],
                      }}
                    >
                      <AppText
                        variant="bodySmall"
                        style={{ color: palette.warningText, fontWeight: "800" }}
                      >
                        Must order
                      </AppText>
                    </View>
                  ) : null}
                  {isDishStallsPick ? (
                    <View testID="dish-detail-stalls-pick">
                      <Badge label="Stall's pick" tone="orange" />
                    </View>
                  ) : null}
                  {isDishSoldOut ? (
                    <View
                      accessible
                      accessibilityRole="text"
                      accessibilityLabel="Sold out today"
                      style={{
                        alignSelf: "flex-start",
                        backgroundColor: palette.bgSoft,
                        borderColor: palette.border,
                        borderRadius: radii.pill,
                        borderWidth: StyleSheet.hairlineWidth,
                        paddingHorizontal: spacing[3],
                        paddingVertical: spacing[1],
                      }}
                    >
                      <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
                        Sold out today
                      </AppText>
                    </View>
                  ) : null}
                  <HalalStatusTag status={halalStatus} />
                </View>
                {halalStatus === "unknown" ? (
                  <AppText variant="bodySmall" tone="secondary">
                    {halalStatusCopy("unknown").body}
                  </AppText>
                ) : null}

                <View
                  testID="dish-fact-card"
                  style={[
                    {
                      backgroundColor: palette.bgSoft,
                      borderColor: palette.border,
                      borderRadius: radii.xl,
                      borderWidth: StyleSheet.hairlineWidth,
                      flexDirection: "row",
                      gap: spacing[3],
                      padding: spacing[3],
                    },
                    componentCornerCurve,
                  ]}
                >
                  {/* Each side starts at the left of its half and is centred top to bottom. */}
                  <View
                    testID="dish-fact-price"
                    style={{
                      alignItems: "flex-start",
                      flex: 1,
                      gap: spacing[0.5],
                      justifyContent: "center",
                    }}
                  >
                    <AppText
                      variant="price"
                      style={[
                        DISH_PRICE_FONT,
                        dish.price > 0
                          ? {
                              color: dishPriceShown.estimated
                                ? palette.warningText
                                : palette.orange,
                              fontSize: 22,
                              lineHeight: 28,
                            }
                          : { color: palette.textSecondary, fontSize: 16, lineHeight: 24 },
                      ]}
                    >
                      {dishPrice}
                    </AppText>
                    {dishPriceShown.listed && dish.priceBasis === "counter" ? (
                      <AppText variant="bodySmall" tone="secondary">
                        Counter price
                      </AppText>
                    ) : dishPriceShown.listed ? (
                      <PriceBasisTag basis={dish.priceBasis} form="long" />
                    ) : null}
                    {priceCheckedLabel ? (
                      <AppText variant="micro" tone="secondary">
                        {priceCheckedLabel}
                      </AppText>
                    ) : null}
                  </View>

                  <View
                    testID="dish-fact-rating"
                    style={{
                      alignItems: "flex-start",
                      flex: 1,
                      gap: spacing[0.5],
                      justifyContent: "center",
                    }}
                  >
                    {ratingSummary.average !== undefined ? (
                      <View
                        accessible
                        accessibilityRole="text"
                        accessibilityLabel={`Rated ${ratingSummary.average.toFixed(1)} out of 5 from ${dish.reviewCount} ratings`}
                        style={{ gap: spacing[0.5] }}
                      >
                        <View
                          style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}
                        >
                          <AppText
                            variant="h2"
                            style={{ fontVariant: ["tabular-nums"], lineHeight: 28 }}
                          >
                            {ratingSummary.average.toFixed(1)}
                          </AppText>
                          <RatingStarSymbol color={palette.starStroke} size={17} />
                        </View>
                        <AppText variant="bodySmall" tone="secondary">
                          {`${dish.reviewCount} ratings`}
                        </AppText>
                      </View>
                    ) : (
                      <AppText variant="bodySmall" tone="secondary" style={{ lineHeight: 28 }}>
                        {ratingSummary.label ?? "No ratings yet"}
                      </AppText>
                    )}
                    {savedCountLabel ? (
                      <View
                        accessible
                        accessibilityRole="text"
                        accessibilityLabel={savedCountLabel}
                        style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}
                      >
                        <BookmarkSymbol color={palette.textSecondary} size={13} />
                        <AppText variant="micro" tone="secondary" numberOfLines={1}>
                          {savedCountLabel}
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                </View>

                {cleanDescription ? (
                  (descriptionTruncates ??
                  cleanDescription.length > DESCRIPTION_EXPANDABLE_CHARS) ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityHint={descriptionExpanded ? "Shows less" : "Shows the full text"}
                      onPress={() => {
                        if (!reduceMotion) {
                          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                        }
                        setDescriptionExpanded((open) => !open);
                      }}
                    >
                      <AppText
                        variant="body"
                        tone="secondary"
                        numberOfLines={descriptionExpanded ? undefined : 3}
                      >
                        {cleanDescription}
                      </AppText>
                    </Pressable>
                  ) : (
                    <AppText variant="body" tone="secondary">
                      {cleanDescription}
                    </AppText>
                  )
                ) : null}
                {cleanDescription ? (
                  // Measures the full text off screen: only a description cut at three lines
                  // is a button.
                  <AppText
                    variant="body"
                    aria-hidden
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    pointerEvents="none"
                    onTextLayout={(event) =>
                      setDescriptionTruncates(event.nativeEvent.lines.length > 3)
                    }
                    style={{ left: 0, opacity: 0, position: "absolute", right: 0 }}
                  >
                    {cleanDescription}
                  </AppText>
                ) : null}
              </View>

              {(() => {
                const distanceLabel =
                  typeof dish.distanceMeters === "number" && dish.distanceMeters > 0
                    ? dish.distanceMeters < 1000
                      ? `${Math.round(dish.distanceMeters)} m away`
                      : `${(dish.distanceMeters / 1000).toFixed(1)} km away`
                    : undefined;
                const stallSubline =
                  [venueUnit, venue?.buildingName ?? building?.name, distanceLabel]
                    .filter(Boolean)
                    .join(" · ") || "View stall";
                return (
                  <View
                    style={[
                      {
                        alignItems: "center",
                        backgroundColor: palette.bgSoft,
                        borderColor: palette.border,
                        borderRadius: radii.xl,
                        borderWidth: StyleSheet.hairlineWidth,
                        flexDirection: "row",
                        gap: spacing[2],
                        padding: spacing[3],
                      },
                      componentCornerCurve,
                    ]}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${venueName} stall details`}
                      onPress={() => {
                        tapHaptic();
                        openStallFromDish(navigation, dish.venueId);
                      }}
                      style={({ pressed }) => ({
                        alignItems: "center",
                        flex: 1,
                        flexDirection: "row",
                        gap: spacing[2.5],
                        opacity: pressed ? 0.78 : 1,
                      })}
                    >
                      <View
                        style={{
                          alignItems: "center",
                          backgroundColor: palette.orangeLight,
                          borderRadius: radii.pill,
                          height: 38,
                          justifyContent: "center",
                          width: 38,
                        }}
                      >
                        <StallPinSymbol color={palette.orange} size={18} />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <AppText variant="bodyBold" numberOfLines={2}>
                          {venueName}
                        </AppText>
                        <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
                          {stallSubline}
                        </AppText>
                        {venue ? (
                          <AppText
                            variant="micro"
                            tone={openState.status === "open" ? "success" : "secondary"}
                            style={{ fontWeight: "700" }}
                          >
                            {openStatusLabel}
                          </AppText>
                        ) : null}
                      </View>
                    </Pressable>
                    {venue ? (
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel={`Directions to ${venueName}`}
                        haptic
                        testID="dish-detail-directions"
                        onPress={() => {
                          const query = encodeURIComponent(
                            `${venueName} ${venue.address ?? venue.postalCode ?? "Singapore"}`,
                          );
                          recordDishDirectionsSignal(dish, venue);
                          void openTrustedMapsUrl(
                            `https://www.google.com/maps/search/?api=1&query=${query}`,
                          );
                        }}
                        style={{
                          alignItems: "center",
                          backgroundColor: palette.orangeControl,
                          borderRadius: radii.pill,
                          flexDirection: "row",
                          gap: spacing[1],
                          minHeight: 36,
                          paddingHorizontal: spacing[3],
                        }}
                      >
                        <AppSymbol color={palette.textOnOrange} name="location" size={14} />
                        <AppText
                          variant="micro"
                          style={{ color: palette.textOnOrange, fontWeight: "700" }}
                        >
                          Directions
                        </AppText>
                      </PressableScale>
                    ) : (
                      <ChevronForwardSymbol color={palette.textMuted} size={18} />
                    )}
                  </View>
                );
              })()}

              {closureNoticeText ? (
                <View
                  testID="dish-detail-closure-warning"
                  style={[
                    {
                      backgroundColor: palette.bgSoft,
                      borderColor: palette.border,
                      borderRadius: radii.lg,
                      borderWidth: 1,
                      padding: spacing[3],
                    },
                    componentCornerCurve,
                  ]}
                >
                  <AppText variant="bodySmallBold">Closure notice</AppText>
                  <AppText tone="secondary" variant="bodySmall">
                    {closureNoticeText}
                  </AppText>
                </View>
              ) : null}

              {activePromotions.length > 0 ? (
                <View style={{ gap: spacing[2] }} testID="dish-detail-promotions">
                  {activePromotions.map((promo) => (
                    <CustomerPromotionCard key={promo.id} promotion={promo} />
                  ))}
                </View>
              ) : null}

              {profile.dietaryPreferences.length > 0 &&
              !profile.dietaryPreferences.every((flag) => dish.dietaryFlags.includes(flag)) ? (
                <View
                  testID="dish-detail-dietary-warning"
                  style={[
                    {
                      backgroundColor: palette.bgSoft,
                      borderColor: palette.border,
                      borderRadius: radii.lg,
                      borderWidth: 1,
                      padding: spacing[3],
                    },
                    componentCornerCurve,
                  ]}
                >
                  <AppText variant="bodySmallBold">Dietary notice</AppText>
                  <AppText tone="secondary" variant="bodySmall">
                    Not confirmed to match all your dietary preferences (
                    {profile.dietaryPreferences.map(formatDietaryFlag).join(", ")}).
                  </AppText>
                </View>
              ) : null}

              {(() => {
                const v3Input: PreferenceDishInput = {
                  id: dish.id,
                  name: dish.name,
                  description: dish.description,
                  venueId: dish.venueId,
                  venueName: dish.venueName,
                  buildingName: venue?.buildingName ?? building?.name,
                  price: dish.price,
                  priceRange: dish.priceRange,
                  distanceMeters: dish.distanceMeters,
                  rating: dish.rating,
                  reviewCount: dish.reviewCount,
                  tasteTags: dish.tasteTags,
                  cuisineTags: dish.cuisineTags,
                  foodTypeTag: dish.foodTypeTag,
                  tasteVector: dish.tasteVector,
                  tasteConfidence: dish.tasteConfidence,
                };
                const hasV3Signals = hasActivePreferenceSignals(prefStateV3);
                const v3Score = scoreDishV3(prefStateV3, v3Input);
                const feedbackStatus = getDishFeedbackStatus(prefStateV3, dish.id);
                const isPenalizedOrAvoided =
                  v3Score.verdict === "Avoided" || v3Score.penaltyReasons.length > 0;

                const palateWhy = explainDishForPalate(dish, profile);
                const topAxes = TASTE_DIMENSIONS.map((axis) => ({
                  key: axis.key,
                  label: axis.label,
                  score: dish.tasteVector?.[axis.key] ?? 0,
                }))
                  .filter((item) => item.score >= 6.0)
                  .sort((a, b) => b.score - a.score)
                  .slice(0, 3);
                const indicators =
                  topAxes.length > 0
                    ? topAxes.map((item) => ({
                        label: item.label,
                        level: item.score >= 8 ? "Strong" : "Moderate",
                        fillRatio: Math.min(1, Math.max(0.4, item.score / 10)),
                      }))
                    : palateWhy.chips.slice(0, 3).map((chip) => ({
                        label: chip,
                        level: "Tag",
                        fillRatio: 0.78,
                      }));
                const summaryLine = isPenalizedOrAvoided
                  ? v3Score.penaltyReasons.join(" · ")
                  : hasV3Signals && v3Score.positiveReasons.length > 0
                    ? v3Score.positiveReasons.join(" · ")
                    : hasPersonalPalate
                      ? palateWhy.chips.length > 0
                        ? `Matches your taste for ${palateWhy.chips.join(" & ").toLowerCase()} dishes.`
                        : "Picked for your overall taste profile and nearby ratings."
                      : dish.reviewCount >= 5
                        ? `Standout local pick backed by ${dish.reviewCount} diner ratings.`
                        : "Recommended based on this stall's signature flavour profile.";
                const headlineText = isPenalizedOrAvoided
                  ? "Not a match for your preferences"
                  : hasV3Signals
                    ? `${v3Score.verdict} for you`
                    : palateWhy.headline;
                const badgePercent = isPenalizedOrAvoided
                  ? `${v3Score.matchPercent}% match`
                  : hasV3Signals
                    ? `${v3Score.matchPercent}% match`
                    : palateWhy.matchPercent !== null
                      ? `${palateWhy.matchPercent}% match`
                      : null;
                const sourceNote = verifiedTaste
                  ? "Dish flavour profile · Verified"
                  : eligibleDinerTaste
                    ? "Dish flavour profile · Based on diner ratings"
                    : `Dish flavour profile · ${tasteEstimate}`;
                return (
                  <>
                    <View
                      testID="dish-palate-recommendation"
                      style={[
                        {
                          backgroundColor: isPenalizedOrAvoided
                            ? palette.bgSoft
                            : colorScheme === "dark"
                              ? palette.surfaceRaised
                              : palette.orangeLight,
                          borderColor: isPenalizedOrAvoided
                            ? palette.border
                            : palette.orangeControl,
                          borderRadius: radii.xl,
                          borderWidth: StyleSheet.hairlineWidth,
                          gap: spacing[3],
                          padding: spacing[4],
                        },
                        componentCornerCurve,
                      ]}
                    >
                      <View
                        style={{
                          alignItems: "center",
                          flexDirection: "row",
                          justifyContent: "space-between",
                          gap: spacing[2],
                        }}
                      >
                        <View
                          style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}
                        >
                          <View
                            style={{
                              alignItems: "center",
                              backgroundColor: palette.surface,
                              borderRadius: radii.pill,
                              height: 28,
                              justifyContent: "center",
                              width: 28,
                            }}
                          >
                            <AppSymbol
                              name="tasteFingerprint"
                              size={15}
                              color={isPenalizedOrAvoided ? palette.textMuted : palette.orange}
                            />
                          </View>
                          <AppText
                            variant="micro"
                            style={{
                              color: isPenalizedOrAvoided
                                ? palette.textSecondary
                                : palette.orangeText,
                              fontWeight: "800",
                              letterSpacing: 0.4,
                            }}
                          >
                            {isPenalizedOrAvoided
                              ? "PREFERENCE WARNING"
                              : hasPersonalPalate || hasV3Signals
                                ? "WHY THIS SUITS YOUR PALATE"
                                : "WHY WE RECOMMEND IT"}
                          </AppText>
                        </View>
                        {badgePercent ? (
                          <View
                            style={{
                              backgroundColor: isPenalizedOrAvoided
                                ? palette.surface
                                : palette.orangeControl,
                              borderColor: isPenalizedOrAvoided ? palette.border : "transparent",
                              borderRadius: radii.pill,
                              borderWidth: isPenalizedOrAvoided ? 1 : 0,
                              paddingHorizontal: spacing[2.5],
                              paddingVertical: spacing[0.5],
                            }}
                          >
                            <AppText
                              variant="micro"
                              style={{
                                color: isPenalizedOrAvoided
                                  ? palette.textSecondary
                                  : palette.textOnOrange,
                                fontWeight: "800",
                              }}
                            >
                              {badgePercent}
                            </AppText>
                          </View>
                        ) : null}
                      </View>

                      <View style={{ gap: spacing[1] }}>
                        <AppText variant="h3" style={{ color: palette.text }}>
                          {headlineText}
                        </AppText>
                        <AppText variant="bodySmall" tone="secondary">
                          {summaryLine}
                        </AppText>
                      </View>

                      {indicators.length > 0 ? (
                        <View
                          style={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            gap: spacing[2],
                          }}
                        >
                          {indicators.map((item) => (
                            <View
                              key={item.label}
                              style={{
                                backgroundColor: palette.surface,
                                borderColor: palette.border,
                                borderRadius: radii.lg,
                                borderWidth: StyleSheet.hairlineWidth,
                                flexGrow: 1,
                                gap: spacing[1],
                                minWidth: 96,
                                paddingHorizontal: spacing[2.5],
                                paddingVertical: spacing[2],
                              }}
                            >
                              <View
                                style={{
                                  alignItems: "center",
                                  flexDirection: "row",
                                  justifyContent: "space-between",
                                  gap: spacing[1],
                                }}
                              >
                                <AppText variant="bodySmallBold" numberOfLines={1}>
                                  {item.label}
                                </AppText>
                                <AppText
                                  variant="micro"
                                  style={{ color: palette.textSecondary, fontWeight: "700" }}
                                >
                                  {item.level}
                                </AppText>
                              </View>
                              <View
                                style={{
                                  backgroundColor: palette.bgSoft,
                                  borderRadius: radii.pill,
                                  height: 4,
                                  overflow: "hidden",
                                  width: "100%",
                                }}
                              >
                                <View
                                  style={{
                                    backgroundColor: isPenalizedOrAvoided
                                      ? palette.textMuted
                                      : palette.orangeControl,
                                    borderRadius: radii.pill,
                                    height: "100%",
                                    width: `${Math.round(item.fillRatio * 100)}%`,
                                  }}
                                />
                              </View>
                            </View>
                          ))}
                        </View>
                      ) : null}

                      {/* Direct Like / Not for me learning controls */}
                      <View
                        style={{
                          flexDirection: "row",
                          gap: spacing[2],
                          paddingTop: spacing[1],
                        }}
                      >
                        <Pressable
                          testID="dish-feedback-like"
                          accessibilityRole="button"
                          onPress={() => {
                            void Haptics.selectionAsync();
                            recordPrefFeedbackV3(v3Input, { action: "like" });
                            showToast({
                              message: "Got it — we'll show more dishes like this.",
                              tone: "success",
                            });
                          }}
                          style={({ pressed }) => ({
                            alignItems: "center",
                            backgroundColor:
                              feedbackStatus === "like" || feedbackStatus === "love"
                                ? palette.orangeControl
                                : palette.surface,
                            borderColor:
                              feedbackStatus === "like" || feedbackStatus === "love"
                                ? palette.orangeControl
                                : palette.border,
                            borderRadius: radii.pill,
                            borderWidth: 1,
                            flex: 1,
                            flexDirection: "row",
                            gap: spacing[1.5],
                            justifyContent: "center",
                            minHeight: 38,
                            opacity: pressed ? 0.85 : 1,
                            paddingHorizontal: spacing[3],
                          })}
                        >
                          <AppSymbol
                            name="thumbsUp"
                            size={14}
                            color={
                              feedbackStatus === "like" || feedbackStatus === "love"
                                ? palette.textOnOrange
                                : palette.text
                            }
                          />
                          <AppText
                            variant="micro"
                            style={{
                              color:
                                feedbackStatus === "like" || feedbackStatus === "love"
                                  ? palette.textOnOrange
                                  : palette.text,
                              fontWeight: "700",
                            }}
                          >
                            {feedbackStatus === "like" || feedbackStatus === "love"
                              ? "Liked"
                              : "Sounds good"}
                          </AppText>
                        </Pressable>

                        <Pressable
                          testID="dish-feedback-dislike"
                          accessibilityRole="button"
                          onPress={() => {
                            void Haptics.selectionAsync();
                            if (feedbackStatus === "dislike") {
                              clearDishDislikeV3(dish.id);
                              showToast({ message: "Removed dish dislike.", tone: "info" });
                              return;
                            }
                            setDislikeSheetOpen(true);
                          }}
                          style={({ pressed }) => ({
                            alignItems: "center",
                            backgroundColor:
                              feedbackStatus === "dislike" ? palette.text : palette.surface,
                            borderColor:
                              feedbackStatus === "dislike" ? palette.text : palette.border,
                            borderRadius: radii.pill,
                            borderWidth: 1,
                            flex: 1,
                            flexDirection: "row",
                            gap: spacing[1.5],
                            justifyContent: "center",
                            minHeight: 38,
                            opacity: pressed ? 0.85 : 1,
                            paddingHorizontal: spacing[3],
                          })}
                        >
                          <AppSymbol
                            name="thumbsDown"
                            size={14}
                            color={
                              feedbackStatus === "dislike" ? palette.surface : palette.textSecondary
                            }
                          />
                          <AppText
                            variant="micro"
                            style={{
                              color:
                                feedbackStatus === "dislike"
                                  ? palette.surface
                                  : palette.textSecondary,
                              fontWeight: "700",
                            }}
                          >
                            {feedbackStatus === "dislike" ? "Disliked (undo)" : "Not for me"}
                          </AppText>
                        </Pressable>
                      </View>

                      <AppText variant="micro" tone="muted">
                        {sourceNote}
                      </AppText>
                    </View>

                    <InfoPopup
                      visible={dislikeSheetOpen}
                      label="Tell Hungry why this dish isn't for you"
                      onClose={() => setDislikeSheetOpen(false)}
                    >
                      <DishDislikeSheet
                        dish={v3Input}
                        onClose={() => setDislikeSheetOpen(false)}
                        onSelectFeedback={(fb) => {
                          const currentSlot = topPickMealSlot(
                            new Date(),
                            useOnboardingAnswersStore.getState().mealTimes ?? {},
                          );
                          if (fb.action === "snooze") {
                            useFeedFeedbackStore.getState().snoozeDishForToday(dish.id);
                          } else if (fb.reason === "not_hungry_for_this") {
                            // Scoped until next SGT meal boundary (never a permanent dislike).
                            useFeedFeedbackStore.getState().snoozeDishForThisMeal(dish.id);
                            recordDishExplicitRejectSignal(
                              dish,
                              "not_hungry_for_this",
                              undefined,
                              venue ?? undefined,
                              currentSlot,
                            );
                          } else if (fb.action === "dislike") {
                            recordDishExplicitRejectSignal(
                              dish,
                              fb.reason ?? "general",
                              fb.avoidTokens,
                              venue ?? undefined,
                              currentSlot,
                            );
                          } else {
                            recordPrefFeedbackV3(v3Input, fb);
                          }
                          setDislikeSheetOpen(false);
                          showToast({
                            message:
                              fb.action === "snooze"
                                ? "Got it — snoozed for 24 hours."
                                : fb.reason === "not_hungry_for_this"
                                  ? "Got it — hidden until the next meal."
                                  : fb.reason === "already_eaten_recently"
                                    ? "Marked as eaten recently — we'll rest it for a few days."
                                    : "Updated your preferences.",
                            tone: "info",
                          });
                        }}
                      />
                    </InfoPopup>
                  </>
                );
              })()}

              {dietaryChipFlags.length > 0 ? (
                <View style={{ gap: spacing[2] }}>
                  <Pressable
                    testID="dish-dietary-toggle"
                    accessibilityRole="button"
                    accessibilityLabel={`Dietary and allergen tags, ${dietaryChipFlags.length}`}
                    accessibilityHint={
                      dietaryExpanded ? "Hides dietary tags" : "Shows dietary tags"
                    }
                    accessibilityState={{ expanded: dietaryExpanded }}
                    onPress={() => {
                      if (!reduceMotion) {
                        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                      }
                      setDietaryExpanded((open) => !open);
                    }}
                    style={({ pressed }) => [
                      {
                        alignItems: "center",
                        backgroundColor: pressed ? palette.border : palette.bgSoft,
                        borderColor: palette.border,
                        borderRadius: radii.lg,
                        borderWidth: StyleSheet.hairlineWidth,
                        flexDirection: "row",
                        justifyContent: "space-between",
                        minHeight: 42,
                        paddingHorizontal: spacing[3],
                        paddingVertical: spacing[2],
                      },
                      componentCornerCurve,
                    ]}
                  >
                    <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
                      <AppText variant="bodySmallBold">Dietary & allergen info</AppText>
                      <View
                        style={{
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                          borderRadius: radii.pill,
                          borderWidth: StyleSheet.hairlineWidth,
                          paddingHorizontal: spacing[2],
                          paddingVertical: 1,
                        }}
                      >
                        <AppText variant="micro" tone="secondary">
                          {dietaryChipFlags.length}
                        </AppText>
                      </View>
                    </View>
                    <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
                      <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
                        {dietaryExpanded ? "Hide" : "Show"}
                      </AppText>
                      <AppSymbol
                        name={dietaryExpanded ? "chevronUp" : "chevronDown"}
                        size={15}
                        color={palette.textSecondary}
                      />
                    </View>
                  </Pressable>
                  {dietaryExpanded ? (
                    <Animated.View
                      entering={reduceMotion ? undefined : FadeIn.duration(180)}
                      exiting={reduceMotion ? undefined : FadeOut.duration(120)}
                    >
                      <DietaryFlagChips flags={dietaryChipFlags} />
                    </Animated.View>
                  ) : null}
                </View>
              ) : null}

              {!venue && venueLoadFailed ? (
                <Pressable
                  onPress={() => setVenueReloadKey((key) => key + 1)}
                  accessibilityRole="button"
                  accessibilityLabel="Couldn't load stall details. Retry"
                  style={{ paddingVertical: spacing[3] }}
                >
                  <AppText tone="secondary">
                    Couldn&apos;t load stall details. Tap to retry.
                  </AppText>
                </Pressable>
              ) : null}

              <View style={{ gap: spacing[3] }}>
                <AppText variant="h2">Reviews</AppText>
                {showDeferredDetailControls &&
                showDeferredDetailControls &&
                FEATURE_FLAGS.reviewCreationEnabled &&
                (!hasReviewed || currentQuickRating) ? (
                  <View
                    style={[
                      {
                        alignItems: "center",
                        backgroundColor: palette.bgSoft,
                        borderColor: palette.border,
                        borderRadius: radii.xl,
                        borderWidth: StyleSheet.hairlineWidth,
                        gap: spacing[1.5],
                        padding: spacing[3],
                      },
                      componentCornerCurve,
                    ]}
                  >
                    <AppText variant="bodySmallBold" style={{ textAlign: "center" }}>
                      Rate this dish
                    </AppText>
                    <View
                      style={{
                        alignItems: "center",
                        flexDirection: "row",
                        flexWrap: "wrap",
                        gap: spacing[1],
                        justifyContent: "center",
                      }}
                    >
                      {[1, 2, 3, 4, 5].map((rating) => {
                        const isFilled = rating <= (currentQuickRating?.rating ?? 0);
                        return (
                          <PressableScale
                            key={rating}
                            accessibilityRole="button"
                            accessibilityLabel={`Rate ${rating} ${rating === 1 ? "star" : "stars"}`}
                            accessibilityState={{
                              disabled: isRating || Boolean(currentQuickRating),
                              selected: currentQuickRating?.rating === rating,
                            }}
                            disabled={isRating || Boolean(currentQuickRating)}
                            onPress={() => void submitQuickRating(rating)}
                            style={{
                              minWidth: 44,
                              minHeight: 44,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            {isFilled ? (
                              <RatingStarSymbol color={palette.orange} size={26} />
                            ) : (
                              <AppSymbol name="ratingEmpty" color={palette.textMuted} size={26} />
                            )}
                          </PressableScale>
                        );
                      })}
                    </View>
                    {currentQuickRating ? (
                      <Button
                        label="Add words or a photo"
                        variant="secondary"
                        fullWidth={false}
                        style={{ alignSelf: "center" }}
                        onPress={() =>
                          handleReview({
                            existingReviewId: currentQuickRating.reviewId,
                            initialRating: currentQuickRating.rating,
                          })
                        }
                      />
                    ) : null}
                  </View>
                ) : null}
                {showDeferredDetailControls && FEATURE_FLAGS.reviewCreationEnabled ? (
                  <Button
                    label={rateItCta && !hasReviewed ? "Add a rating or photo" : "Write a review"}
                    onPress={() => handleReview()}
                    variant="secondary"
                    testID="dish-inline-review"
                  />
                ) : null}
                {scopedReviewsStatus === "loading" ? (
                  <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
                    <ActivityIndicator color={palette.orange} />
                    <AppText variant="bodySmall" tone="secondary">
                      Loading reviews...
                    </AppText>
                  </View>
                ) : scopedReviewsStatus === "error" ? (
                  <View style={{ gap: spacing[2] }}>
                    <AppText variant="bodySmall" tone="secondary">
                      Couldn&apos;t load reviews for this dish.
                    </AppText>
                    <Button
                      label="Retry"
                      variant="secondary"
                      onPress={() => setReviewsReloadKey((key) => key + 1)}
                    />
                  </View>
                ) : scopedDishReviews.length > 0 ? (
                  <>
                    <DishReviewSummary
                      rating={dish.rating}
                      ratingCount={dish.reviewCount}
                      summary={reviewSummary}
                      hasMore={hasMoreReviews}
                      sort="newest"
                      onSort={() => undefined}
                      withPhotos={false}
                      onToggleWithPhotos={() => undefined}
                      anyPhotos={false}
                      showTools={false}
                      showBreakdown={summaryVariant === "summary"}
                    />
                    {reviewPhotos.length > 0 ? (
                      <ReviewPhotoStrip
                        heading="Photos from reviews"
                        photos={reviewPhotos}
                        thumbnails={reviewPhotoThumbnails}
                        subject={`${dish.name}, from reviews`}
                        size={96}
                      />
                    ) : null}
                    {scopedDishReviews.slice(0, DISH_REVIEW_PREVIEW_COUNT).map((review) => (
                      <DishReviewCard
                        key={review.id}
                        review={review}
                        dishName={dish.name}
                        isOwn={isOwnReview(review, isAuthenticated ? profile.id : undefined)}
                        returnRoute={reviewActions.returnRoute}
                        onOpenAuthor={reviewActions.openAuthor}
                        onUpdated={(patch) => reviewActions.updateReview(review.id, patch)}
                        onDeleted={() => reviewActions.deleteReview(review.id)}
                        onRemoved={() => reviewActions.removeReview(review.id)}
                        followable={reviewFollowsOn}
                        boardRank={review.authorId ? weeklyRanks.get(review.authorId) : null}
                        portfolioLabel={portfolioLabels.get(review.id) ?? null}
                      />
                    ))}
                    {scopedDishReviews.length > DISH_REVIEW_PREVIEW_COUNT || hasMoreReviews ? (
                      <Button
                        label={
                          hasMoreReviews
                            ? "See all reviews"
                            : `See all ${scopedDishReviews.length} reviews`
                        }
                        variant="secondary"
                        onPress={() => {
                          trackAnalyticsEvent("dish_reviews_opened", {
                            dish_id: dish.id,
                            written_count: scopedDishReviews.length,
                          });
                          navigation.navigate("DishReviews", { dishId: dish.id });
                        }}
                      />
                    ) : null}
                  </>
                ) : dish.reviewCount === 0 ? (
                  <EmptyState
                    title="No reviews yet"
                    body={
                      showDeferredDetailControls
                        ? "Be the first to add one."
                        : "Reviews from diners will appear here when available."
                    }
                    icon={<ReviewBubblesIllustration testID="dish-reviews-empty-art" />}
                  />
                ) : (
                  <AppText variant="bodySmall" tone="secondary">
                    {`${ratingsHeadline(dish.reviewCount, 0)}. No written reviews to show yet.`}
                  </AppText>
                )}
              </View>

              {(() => {
                const v3Input: PreferenceDishInput = {
                  id: dish.id,
                  name: dish.name,
                  description: dish.description,
                  venueId: dish.venueId,
                  venueName: dish.venueName,
                  buildingName: venue?.buildingName ?? building?.name,
                  price: dish.price,
                  priceRange: dish.priceRange,
                  distanceMeters: dish.distanceMeters,
                  rating: dish.rating,
                  reviewCount: dish.reviewCount,
                  tasteTags: dish.tasteTags,
                  cuisineTags: dish.cuisineTags,
                  foodTypeTag: dish.foodTypeTag,
                  tasteVector: dish.tasteVector,
                  tasteConfidence: dish.tasteConfidence,
                };
                const v3Score = scoreDishV3(prefStateV3, v3Input);
                const feedbackStatus = getDishFeedbackStatus(prefStateV3, dish.id);
                const isPenalizedOrAvoided =
                  v3Score.verdict === "Avoided" || v3Score.penaltyReasons.length > 0;

                const reason = dishReason({
                  tasteVector: dish.tasteVector,
                  trust: tasteTrust(dish),
                  showTaste: hasTasteSignal,
                  hasPalate: hasPersonalPalate,
                  palate: explainDishForPalate(dish, profile),
                  preference: hasActivePreferenceSignals(prefStateV3)
                    ? { ...v3Score, avoided: isPenalizedOrAvoided }
                    : undefined,
                  source: verifiedTaste
                    ? "Checked taste profile."
                    : eligibleDinerTaste
                      ? "Based on diner ratings."
                      : tasteEstimate,
                });
                return (
                  <>
                    <DishTasteCard
                      dishVector={dish.tasteVector}
                      hasEstimate={verifiedTaste}
                      palate={hasPersonalPalate ? profile.tasteVector : undefined}
                      diners={eligibleDinerTaste}
                      showTasteChart={Boolean(verifiedTaste || eligibleDinerTaste)}
                      collapsibleRadar
                      reason={reason}
                      liked={feedbackStatus === "like" || feedbackStatus === "love"}
                      disliked={feedbackStatus === "dislike"}
                      onLike={() => {
                        void Haptics.selectionAsync();
                        recordPrefFeedbackV3(v3Input, { action: "like" });
                        showToast({
                          message: "Got it, we'll show more dishes like this.",
                          tone: "success",
                        });
                      }}
                      onDislike={() => {
                        void Haptics.selectionAsync();
                        if (feedbackStatus === "dislike") {
                          clearDishDislikeV3(dish.id);
                          showToast({ message: "Removed dish dislike.", tone: "info" });
                          return;
                        }
                        setDislikeSheetOpen(true);
                      }}
                      onTakeQuiz={() => navigation.navigate("AdaptiveTasteQuiz")}
                    />

                    <InfoPopup
                      visible={dislikeSheetOpen}
                      label="Tell Hungry why this dish isn't for you"
                      onClose={() => setDislikeSheetOpen(false)}
                    >
                      <DishDislikeSheet
                        dish={v3Input}
                        onClose={() => setDislikeSheetOpen(false)}
                        onSelectFeedback={(fb) => {
                          const currentSlot = topPickMealSlot(
                            new Date(),
                            useOnboardingAnswersStore.getState().mealTimes ?? {},
                          );
                          if (fb.action === "snooze") {
                            useFeedFeedbackStore.getState().snoozeDishForToday(dish.id);
                          } else if (fb.reason === "not_hungry_for_this") {
                            // Scoped until next SGT meal boundary (never a permanent dislike).
                            useFeedFeedbackStore.getState().snoozeDishForThisMeal(dish.id);
                            recordDishExplicitRejectSignal(
                              dish,
                              "not_hungry_for_this",
                              undefined,
                              venue ?? undefined,
                              currentSlot,
                            );
                          } else if (fb.action === "dislike") {
                            recordDishExplicitRejectSignal(
                              dish,
                              fb.reason ?? "general",
                              fb.avoidTokens,
                              venue ?? undefined,
                              currentSlot,
                            );
                          } else {
                            recordPrefFeedbackV3(v3Input, fb);
                          }
                          setDislikeSheetOpen(false);
                          showToast({
                            message:
                              fb.action === "snooze"
                                ? "Got it — snoozed for 24 hours."
                                : fb.reason === "not_hungry_for_this"
                                  ? "Got it — hidden until the next meal."
                                  : fb.reason === "already_eaten_recently"
                                    ? "Marked as eaten recently — we'll rest it for a few days."
                                    : "Updated your preferences.",
                            tone: "info",
                          });
                        }}
                      />
                    </InfoPopup>
                  </>
                );
              })()}

              {moreFromStall.length > 0 ? (
                <View style={{ gap: spacing[3] }}>
                  <View style={{ gap: spacing[0.5] }}>
                    <AppText variant="h2" numberOfLines={1}>
                      More from this stall
                    </AppText>
                    <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
                      {venueName}
                    </AppText>
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{
                      marginHorizontal: -spacing[4],
                    }}
                    contentContainerStyle={{ gap: spacing[3], paddingHorizontal: spacing[4] }}
                  >
                    {moreFromStall.map((item) => {
                      const photoUrl = resolveThumbnailImageUrl(item.imageUrl);
                      return (
                        <PhotoGridCard
                          key={item.id}
                          accessibilityLabel={`Open ${item.name}, ${
                            isSoldOut(item.availabilityFlags)
                              ? "sold out today"
                              : formatDishPrice(item)
                          }`}
                          metaLeft={
                            <AppText
                              variant="micro"
                              style={{
                                color: photoUrl ? palette.white : palette.text,
                                fontWeight: "700",
                              }}
                            >
                              {formatDishPrice(item)}
                            </AppText>
                          }
                          // push, not navigate: each dish gets its own screen, so Back returns here.
                          onPress={() => {
                            trackAnalyticsEvent("dish_more_from_opened", {
                              dish_id: dish.id,
                              target_dish_id: item.id,
                            });
                            navigation.push("DishDetail", {
                              dishId: item.id,
                              source: "more_from_stall",
                              prefill: dishPrefillFrom({ ...item, venueName }),
                            });
                          }}
                          title={item.name}
                          hasPhoto={Boolean(photoUrl)}
                          height={railHasPhotos ? undefined : 96}
                          width={signatureGridItemWidth}
                        >
                          {photoUrl ? (
                            <AccessibleImage
                              source={{ uri: photoUrl }}
                              contentFit="cover"
                              style={StyleSheet.absoluteFill}
                              decorative
                            />
                          ) : railHasPhotos ? (
                            <NoDishPhoto dishName={item.name} style={StyleSheet.absoluteFill} />
                          ) : null}
                        </PhotoGridCard>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              {similarNearby.length > 0 ? (
                <View style={{ gap: spacing[3] }}>
                  {/* Under "More from": the same food at other stalls near this one. */}
                  <AppText variant="h2" numberOfLines={2}>
                    {`Other ${similarDishHeading} stalls nearby`}
                  </AppText>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ marginHorizontal: -spacing[4] }}
                    contentContainerStyle={{ gap: spacing[3], paddingHorizontal: spacing[4] }}
                  >
                    {similarNearby.map((item) => {
                      const imageUrl = resolveThumbnailImageUrl(item.imageUrl);
                      const away = formatAwayLabel(item.distanceMeters);
                      return (
                        <Pressable
                          key={item.id}
                          accessibilityRole="button"
                          accessibilityLabel={similarDishTileLabel(item)}
                          onPress={() => {
                            tapHaptic();
                            trackAnalyticsEvent("dish_similar_opened", {
                              dish_id: dish.id,
                              target_dish_id: item.id,
                              distance_meters: item.distanceMeters,
                            });
                            navigation.push("DishDetail", {
                              dishId: item.id,
                              source: "similar_nearby",
                              prefill: dishPrefillFrom(item),
                            });
                          }}
                          style={({ pressed }) => ({
                            backgroundColor: palette.surface,
                            borderColor: palette.border,
                            borderRadius: componentRadii.card,
                            borderWidth: 1,
                            overflow: "hidden",
                            transform: [{ scale: pressed ? 0.98 : 1 }],
                            width: signatureGridItemWidth,
                          })}
                        >
                          <View>
                            {imageUrl ? (
                              <AccessibleImage
                                source={{ uri: imageUrl }}
                                contentFit="cover"
                                style={{ width: "100%", height: signatureGridItemWidth * 0.62 }}
                                decorative
                              />
                            ) : similarHasPhotos ? (
                              <NoDishPhoto
                                dishName={item.name}
                                style={{ width: "100%", height: signatureGridItemWidth * 0.62 }}
                              />
                            ) : null}
                            {away && similarHasPhotos ? (
                              <View
                                style={{
                                  backgroundColor: palette.surface,
                                  borderRadius: radii.pill,
                                  bottom: spacing[2],
                                  left: spacing[2],
                                  paddingHorizontal: spacing[2],
                                  paddingVertical: 2,
                                  position: "absolute",
                                }}
                              >
                                <AppText variant="micro" style={{ fontWeight: "700" }}>
                                  {away}
                                </AppText>
                              </View>
                            ) : null}
                          </View>
                          <View style={{ gap: spacing[0.5], padding: spacing[3] }}>
                            {away && !similarHasPhotos ? (
                              <AppText variant="micro" tone="accent" style={{ fontWeight: "700" }}>
                                {away}
                              </AppText>
                            ) : null}
                            <AppText variant="bodyBold" numberOfLines={1}>
                              {item.venueName}
                            </AppText>
                            <AppText variant="micro" tone="secondary" numberOfLines={1}>
                              {[item.name, item.buildingName].filter(Boolean).join(" · ")}
                            </AppText>
                            <AppText
                              variant="price"
                              style={[DISH_PRICE_FONT, { color: palette.text }]}
                            >
                              {formatDishPrice({
                                price: item.price ?? 0,
                                priceRange: item.priceRange ?? "",
                              })}
                            </AppText>
                            {item.reviewCount && item.rating ? (
                              <View
                                accessible
                                accessibilityRole="text"
                                accessibilityLabel={`Rated ${item.rating.toFixed(1)} from ${
                                  item.reviewCount
                                } ${item.reviewCount === 1 ? "review" : "reviews"}`}
                                style={{ alignItems: "center", flexDirection: "row", gap: 3 }}
                              >
                                <RatingStarSymbol color={palette.starStroke} size={11} />
                                <AppText variant="micro" tone="secondary">
                                  {`${item.rating.toFixed(1)} (${item.reviewCount})`}
                                </AppText>
                              </View>
                            ) : null}
                          </View>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : moreLikeThis.length > 0 ? (
                <MoreLikeThisRail
                  title="More like this"
                  subtitle="Other dishes nearby with a similar taste"
                  items={moreLikeThis}
                  mode="dish"
                  venueNameOf={(item) => item.venueName}
                  testID="dish-more-like-this"
                  onOpen={(item, position) => {
                    trackAnalyticsEvent("more_like_this_opened", {
                      surface: "dish_detail",
                      dish_id: dish.id,
                      target_dish_id: item.id,
                      position,
                    });
                    navigation.push("DishDetail", {
                      dishId: item.id,
                      source: "more_like_this",
                      prefill: dishPrefillFrom(item),
                    });
                  }}
                />
              ) : null}

              {venue && deliveryLinks.length > 0 ? (
                <View style={{ gap: spacing[2] }}>
                  <AppText variant="bodySmallBold" tone="secondary">
                    Order on
                  </AppText>
                  <DeliveryButtonRow links={deliveryLinks} dishId={dish.id} venueId={venue.id} />
                </View>
              ) : null}

              <ReportProblemLink
                venueId={dish.venueId}
                dishId={dish.id}
                subjectName={dish.name}
                returnRoute={{ name: "DishDetail", params: { dishId: dish.id } }}
              />
            </View>
          </Animated.ScrollView>

          <DetailActionBar
            actions={barActions}
            primary={
              venue
                ? {
                    label: "Directions",
                    icon: DirectionsSymbol,
                    onPress: openDirections,
                    accessibilityLabel: `Directions to ${venueName}`,
                    testID: "dish-detail-directions",
                  }
                : undefined
            }
            testID="dish-action-bar"
          />

          {showDeferredDetailControls ? (
            <ReviewShareSheet
              activeReview={activeShareReview}
              innerRef={shareSheetRef}
              bottomInset={insets.bottom}
              onDismiss={() => {
                setActiveShareReview(null);
              }}
              onShared={(postId, channel) => {
                incrementShare(postId, channel);
              }}
              onShareCompleted={recordMerchantShare}
            />
          ) : null}
          {saveToListSheet}

          <Dialog
            visible={triedCardOpen}
            title={`Did you try ${dish.name}?`}
            message={`You're not at ${venueName}. Say yes to add it to the dishes you've tried and review it.`}
            buttons={[
              { text: "Yes, I tried it", onPress: () => void confirmTriedThenReview() },
              { text: "No", style: "cancel" },
            ]}
            onClose={() => setTriedCardOpen(false)}
          />

          {triedFollowUpPending ? (
            <TriedFollowUp
              dish={dish}
              tasteVector={hasTasteSignal ? dish.tasteVector : undefined}
              onWriteReview={continueTriedReview}
              onKeepAnswers={keepTriedAnswers}
              onShowRateIt={() => {
                setRateItCta(true);
                // This variant has no popup: the toast is the confirmation.
                if (!triedToastShownRef.current)
                  showToast({
                    message: `${triedMessageRef.current} Add a rating or photo in Reviews.`,
                    ...triedToastStyle,
                  });
              }}
              onClose={() => setTriedFollowUpPending(false)}
            />
          ) : null}
        </View>
      </SafeAreaView>
    </FeedErrorBoundary>
  );
}
