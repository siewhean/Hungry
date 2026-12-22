import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  useWindowDimensions,
} from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { BottomSheetModal } from "@gorhom/bottom-sheet";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState, useRef, useMemo, type ReactNode } from "react";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Avatar,
  EmptyState,
  FeedErrorBoundary,
  Button,
  Card,
  GlassSurface,
  InlineSearchField,
  Input,
  Skeleton,
} from "@/components/ui";
import { PhotoPager } from "@/components/dish/PhotoPager";
import { ShareSymbol } from "@/components/dish/dishSymbols";
import {
  ChevronDownSymbol,
  ChevronRightSymbol,
  ChevronUpSymbol,
  DirectionsSymbol,
  EmailSymbol,
  HelpSymbol,
  HoursSymbol,
  PhoneSymbol,
  SavedCountSymbol,
  WebsiteSymbol,
} from "@/components/stall/stallSymbols";
import { PressableScale } from "@/components/ui/PressableScale";
import { DetailHeroFade } from "@/components/detail/DetailHeroFade";
import { DeliveryButtonRow } from "@/components/dish/DeliveryPlatformButton";
import { DetailCollapsingHeader } from "@/components/detail/DetailCollapsingHeader";
import { SegmentedPillControl } from "@/components/ui";
import { FloatingBackButton } from "@/components/detail/FloatingBackButton";
import { NoDishPhoto } from "@/components/dish/NoDishPhoto";
import {
  CaptionPreview,
  OwnReviewActions,
  RatingSummary,
  ReviewPhotoStrip,
  ReviewReaderActions,
} from "@/components/review";
import { summarizeStallDietaryFlags } from "@/features/detail/dietaryLabels";
import { HalalStatusTag } from "@/components/dish/PriceLabels";
import { isOwnReview } from "@/features/review/reviewEdit";
import { ensureAiSearchConsent } from "@/features/privacy/consent";
import { StallReviewCard } from "@/components/stall/StallReviewCard";
import { peopleLinksEnabled } from "@/components/social/PersonFollowPill";
import { FoodDirectorySection } from "@/components/stall/FoodDirectorySection";
import { StallHeroFallback } from "@/components/stall/StallHeroFallback";
import { StallHelpFillCard } from "@/components/stall/StallHelpFillCard";
import { StallLogoMark } from "@/components/stall/StallLogoMark";
import {
  getStallDishPhotos,
  shouldUseMenuList,
  StallMenuDishCard,
  StallMenuDishRow,
} from "@/components/stall/StallMenuDish";
import { prefetchImages } from "@/features/navigation/prefetch";
import { MenuFilterDropdown } from "@/components/stall/MenuFilterDropdown";
import { isPromotablePublicReview } from "@/features/detail/dishPage";
import {
  deriveStallCommunityReviews,
  STALL_COMMUNITY_REVIEW_LIMIT,
} from "@/features/detail/detailTransforms";
import {
  hasPendingClaimForVenue,
  submitClaimFromStall,
} from "@/features/merchantClaim/submitClaimFromStall";
import { formatTimeAgo } from "@/lib/date/formatTimeAgo";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { sectionScrollOffset } from "@/features/detail/scrollToSection";
import { sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";
import { isSupabaseConfigured } from "@/lib/services/supabase/client";
import {
  getCatalogRawService,
  getDataRepository,
  getHungryService,
  getServiceProvider,
} from "@/lib/services/serviceProvider";
import {
  extractChainBrandName,
  filterOtherChainOutlets,
  type ChainOutletCard,
} from "@/features/detail/chainOutlets";
import { getBuildingById } from "@/lib/geo/singaporeBuildings";
import { toDisplayName } from "@/features/detail/stallDisplayName";
import { formatSgPhone } from "@/features/detail/formatSgPhone";
import type {
  MerchantClaimStatus,
  RecentReviewFeedEntry,
  StallHeaderRead,
  StallRefinements,
  VenueMenuCursor,
} from "@/lib/services/types";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { openMerchantProfileLink, openTrustedMapsUrl } from "@/lib/security/safeLinking";
import { isSoldOut, isStallsPick } from "@/features/merchant/menuSections";
import {
  ALL_MENU_CATEGORY,
  compareMenuCategories,
  extractMenuSections,
} from "@/features/detail/menuCategory";
import { filterDirectoryStalls, isFoodDirectoryVenue } from "@/features/detail/foodDirectory";
import {
  buildStallMapsUrl,
  formatDistanceFromUser,
  formatStallPriceBand,
  getStallPin,
  summarizeStallRating,
} from "@/features/detail/stallLocation";
import { DETAIL_ACTION_BAR_CLEARANCE } from "@/components/detail/DetailActionBar";
import { ReportProblemLink } from "@/components/stall/ReportProblemLink";
import { askMediaSource } from "@/lib/permissions/mediaSource";
import { askChoice } from "@/store/useChoiceSheetStore";
import { useProfileStore } from "@/store/useProfileStore";
import { likelyMatchDishIds } from "@/features/detail/menuPalate";
import { countNegativeTasteSignals, hasTrustedTasteProfile } from "@/lib/ai/tasteEngine";
import { useSocialStore } from "@/store/useSocialStore";
import { PopularVisitorsSection } from "@/components/stall/PopularVisitorsSection";
import { FollowsPostedHere } from "@/components/stall/FollowsPostedHere";
import { StallInteractionBar } from "@/components/stall/StallInteractionBar";
import { useLocationStore } from "@/store/useLocationStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { recordVerifiedVisit } from "@/features/passport/verifiedVisit";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { EASE_OUT } from "@/lib/motion/presets";
import { selectHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import { resolveStallOpenInfo } from "@/features/detail/stallOpenState";
import { useDetailPaint } from "@/features/detail/useDetailPaint";
import { catalogReadOutcome } from "@/lib/services/catalogReads";
import { ReviewShareSheet, type ReviewShareTarget } from "@/app/screens/review/ReviewShareSheet";
import { CustomerPromotionCard } from "@/components/promotion/CustomerPromotionCard";
import type {
  DishDetail,
  MerchantPromotion,
  OpeningSchedule,
  PublicMerchantProfile,
  VenueSummary,
} from "@/types/domain";
import { useDetailSaveActions } from "@/features/checklistPortfolio/DetailSaveActions";
import { webShareUrl } from "@/constants/links";
import { STALL_VIEW_DWELL_MS } from "@/lib/ai/stallHistory";
import { MoreLikeThisRail } from "@/components/recommendations/MoreLikeThisRail";
import { useSimilarStalls } from "@/features/recommendations/moreLikeThis";
import { useStallHistoryStore } from "@/store/useStallHistoryStore";
import { dishPrefillFrom } from "@/features/detail/dishPrefill";
import { ReviewBubblesIllustration } from "@/components/icons/food/PlaceIllustrations";

const CLAIM_STATUS_LABELS: Record<MerchantClaimStatus, string> = {
  none: "Claim this stall",
  submitted: "Claim submitted",
  in_review: "Claim in review",
  approved: "Claim approved",
  rejected: "Claim not approved",
};
const INITIAL_MENU_ITEM_COUNT = 10;
const MENU_ITEM_BATCH_SIZE = 10;
const MENU_LOAD_THRESHOLD_PX = 280;
/** Menus longer than this get a search box. */
const MENU_SEARCH_MIN_ITEMS = 20;
/** Reviews loaded per "See more reviews" tap. */
const STALL_REVIEW_PAGE_SIZE = 10;
/** Photos in the hero pager: owner cover, stall photo, dish photos, then review photos. */
const HERO_PHOTO_LIMIT = 8;
/** Menu dish photos warmed when the menu arrives (a page is 20 dishes). */
const MENU_PHOTO_PREFETCH_LIMIT = 40;
const MENU_GRID_COLUMNS = 2;
type StallMenuCursor = VenueMenuCursor | string;

/**
 * A failed read because the diner is offline is not a defect: opening a stall offline would
 * otherwise send one Sentry event per section (venue, menu, claim, merchant, promotions,
 * hours, reviews). Everything else is reported.
 */
function isOfflineReadError(error: unknown): boolean {
  if (useUIStore.getState().isOffline) return true;
  if (!error || typeof error !== "object") return false;
  const { message, name, status } = error as {
    message?: unknown;
    name?: unknown;
    status?: unknown;
  };
  if (status === 0 || name === "AuthRetryableFetchError") return true;
  return (
    typeof message === "string" &&
    /network request failed|failed to fetch|network error|load failed/i.test(message)
  );
}

function reportStallError(error: unknown, action: string) {
  if (isOfflineReadError(error)) return;
  reportError(error, { screen: "StallDetail", action });
}

function StallDetailSkeleton({ onBack }: { onBack: () => void }) {
  const { spacing, radii, palette } = useHungryTheme();
  const { width: screenWidth } = useWindowDimensions();

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <Skeleton width="100%" height={screenWidth * 0.75} borderRadius={0} />
      <View style={{ padding: spacing[4], gap: spacing[6], marginTop: 20 }}>
        <AppText variant="bodyBold" tone="secondary">
          Loading stall
        </AppText>
        <View style={{ gap: spacing[1] }}>
          <Skeleton width={150} height={20} />
          <Skeleton width="70%" height={34} />
          <Skeleton width="40%" height={24} />
        </View>
        <Skeleton width="100%" height={80} borderRadius={radii.lg} />
        <View style={{ gap: spacing[4] }}>
          <Skeleton width={200} height={28} />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[3] }}>
            <Skeleton width="45%" height={160} borderRadius={radii.lg} />
            <Skeleton width="45%" height={160} borderRadius={radii.lg} />
          </View>
        </View>
      </View>
      {/* The screen has no header: a slow or offline open still needs a way out. */}
      <FloatingBackButton onPress={onBack} />
    </View>
  );
}

type Props = NativeStackScreenProps<RootStackParamList, "StallDetail">;

const EMPTY_DISHES: DishDetail[] = [];

/** "https://www.laksa.sg/menu" -> "laksa.sg/menu". */
function formatWebsiteLabel(url: string) {
  return url
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/$/, "");
}

function RelatedStallRail({
  title,
  stalls,
  onOpen,
}: {
  title: string;
  stalls: StallRefinements["neighbors"];
  onOpen: (venueId: string) => void;
}) {
  const { palette, spacing } = useHungryTheme();
  if (stalls.length === 0) return null;
  return (
    <View style={{ gap: spacing[2] }}>
      <AppText variant="h2" accessibilityRole="header">
        {title}
      </AppText>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -spacing[4] }}
        contentContainerStyle={{ gap: spacing[2], paddingHorizontal: spacing[4] }}
      >
        {stalls.map((stall) => (
          <Pressable
            key={stall.id}
            accessibilityRole="button"
            onPress={() => onOpen(stall.id)}
            style={{ width: 152 }}
          >
            <Card style={{ padding: spacing[3], gap: spacing[1], flex: 1 }}>
              <AppText variant="bodySmallBold">{stall.name}</AppText>
              {stall.unitNumber ? (
                <AppText variant="micro" style={{ color: palette.textSecondary }}>
                  {stall.unitNumber}
                </AppText>
              ) : null}
            </Card>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

export function StallDetailScreen({ navigation, route }: Props) {
  // The scroll offset, written on the UI thread: the photo fades and the title bar fades in
  // from it without a React render per scroll event. Loading the next batch of menu items is
  // the only thing that reaches back to JS, once, when the diner nears the end of the menu.
  const heroScrollY = useSharedValue(0);
  const menuLoadAt = useSharedValue(Number.POSITIVE_INFINITY);
  const nearMenuEnd = useSharedValue(false);
  const loadMoreMenuItemsRef = useRef<() => void>(() => undefined);
  const loadMoreMenuItems = useCallback(() => loadMoreMenuItemsRef.current(), []);
  const onScroll = useAnimatedScrollHandler((event) => {
    heroScrollY.value = event.contentOffset.y;
    const reached = event.contentOffset.y + event.layoutMeasurement.height >= menuLoadAt.value;
    if (reached !== nearMenuEnd.value) {
      nearMenuEnd.value = reached;
      if (reached) runOnJS(loadMoreMenuItems)();
    }
  });
  const venueId = route.params?.venueId ?? route.params?.id ?? "";
  const {
    headerLayout,
    menuLayout,
    imageDisplayed,
    report: reportPaint,
  } = useDetailPaint("stall", venueId);
  const repository = getDataRepository();
  const serviceProviderMode = getServiceProvider().mode;
  const discovery = getHungryService().discovery;
  // Keep the request contract for this open even if rollout settings change while scrolling.
  const [listStallMenuPage] = useState(() => discovery.listStallMenuPage?.bind(discovery));
  const usesStallMenuPages = Boolean(listStallMenuPage);
  // Live builds read this page through its RPCs only. The synchronous repository's first read
  // downloads whole tables (again every 45 s) and stops at 1,000 rows, so it is never asked.
  const readsLocalData = serviceProviderMode !== "supabase";
  const cachedVenue = readsLocalData ? repository.getVenueById(venueId) : undefined;
  const [hydratedVenue, setHydratedVenue] = useState<StallHeaderRead>();
  const [hasLoadedVenueDetail, setHasLoadedVenueDetail] = useState(Boolean(cachedVenue));
  // A failed venue read (offline, timeout) is not "Stall not found".
  const [venueLoadFailed, setVenueLoadFailed] = useState(false);
  const [venueReloadKey, setVenueReloadKey] = useState(0);
  const venue = hydratedVenue?.id === venueId ? hydratedVenue : cachedVenue;
  const staleVenue = venue !== undefined && "isFallback" in venue && venue.isFallback === true;

  useEffect(() => {
    let active = true;
    setHydratedVenue((current) =>
      current?.id === venueId && current.isFallback ? current : undefined,
    );
    setVenueLoadFailed(false);
    setHasLoadedVenueDetail(Boolean(cachedVenue));
    // Supabase list caches carry no delivery links, so still read the venue detail
    // in the background while the cached venue renders.
    if (!venueId || (cachedVenue && serviceProviderMode !== "supabase")) {
      return () => {
        active = false;
      };
    }

    void (
      discovery.getStallHeader
        ? discovery.getStallHeader(venueId, { legacy: !usesStallMenuPages })
        : discovery.getVenue(venueId)
    )
      .then((nextVenue) => {
        if (!active) return;
        setHydratedVenue(nextVenue);
        if (!nextVenue) reportPaint("actionable", "missing");
        setHasLoadedVenueDetail(true);
      })
      .catch((error) => {
        reportStallError(error, "load_venue");
        if (!active) return;
        reportPaint("actionable", catalogReadOutcome(error));
        setHydratedVenue(undefined);
        setVenueLoadFailed(true);
        setHasLoadedVenueDetail(true);
      });

    return () => {
      active = false;
    };
  }, [
    cachedVenue,
    discovery,
    reportPaint,
    serviceProviderMode,
    usesStallMenuPages,
    venueId,
    venueReloadKey,
  ]);

  const venueBuildingId = venue?.buildingId;
  // The bundled building list first; mock data's own list only when that misses. Memoised on
  // the building id: the screen re-renders on every menu page, review page and scroll batch.
  const building = useMemo(() => {
    if (!venueBuildingId) return undefined;
    const bundled = getBuildingById(venueBuildingId);
    if (bundled || !readsLocalData) return bundled;
    return repository.listBuildings().find((candidate) => candidate.id === venueBuildingId);
  }, [readsLocalData, repository, venueBuildingId]);
  const cachedDishes = useMemo(
    () => (venue && readsLocalData ? repository.listDishesByVenue(venue.id) : EMPTY_DISHES),
    [readsLocalData, repository, venue],
  );
  const [loadedMenu, setLoadedMenu] = useState<{
    venueId: string;
    dishes: DishDetail[];
    stale: boolean;
  }>();
  const [menuLoadFailed, setMenuLoadFailed] = useState(false);
  const [menuRefreshing, setMenuRefreshing] = useState(false);
  const [menuReloadKey, setMenuReloadKey] = useState(0);
  // Long menus come a page at a time: the first page shows at once, the rest on demand.
  const [menuNextCursor, setMenuNextCursor] = useState<StallMenuCursor>();
  const [menuPageStatus, setMenuPageStatus] = useState<"idle" | "loading" | "error">("idle");
  const [menuPageRequested, setMenuPageRequested] = useState(false);
  const menuGeneration = useRef(0);
  const currentMenu = loadedMenu?.venueId === venue?.id ? loadedMenu : undefined;
  const hydratedDishes = currentMenu?.dishes;
  const staleMenu = currentMenu?.stale === true;
  const dishes =
    hydratedDishes ?? (serviceProviderMode === "supabase" ? EMPTY_DISHES : cachedDishes);
  // Supabase mode has no menu until listDishesByVenue resolves; an error is not an empty menu.
  const menuStatus: "loading" | "error" | "ready" = menuLoadFailed
    ? "error"
    : hydratedDishes === undefined && serviceProviderMode === "supabase"
      ? "loading"
      : "ready";
  const leadDish = dishes[0];
  const isFoodDirectory = isFoodDirectoryVenue(venue, dishes.length);
  const [directoryStalls, setDirectoryStalls] = useState<VenueSummary[]>([]);
  const [directoryStatus, setDirectoryStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );

  const profile = useProfileStore((state) => state.profile);
  const locationPermission = useLocationStore((state) => state.permission);
  const currentLocation = useLocationStore((state) => state.currentLocation);
  const manualCoordinate = useLocationStore((state) => state.manualCoordinate);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const visited = useStallInteractionStore(
    (state) => state.interactions[venueId]?.isTried === true,
  );
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const followedCount = useSocialStore(
    (state) => Object.values(state.followedUserIds).filter(Boolean).length,
  );
  const requireAccount = useRequireAccount();
  const showToast = useUIStore((state) => state.showToast);
  const openSignInPrompt = useUIStore((state) => state.openSignInPrompt);
  const setReturnRoute = useSessionStore((state) => state.setReturnRoute);
  const { componentCornerCurve, componentRadii, palette, radii, spacing } = useHungryTheme();
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const shareSheetRef = useRef<BottomSheetModal>(null);
  const incrementShare = useSocialStore((state) => state.incrementShare);
  const [isSubmittingMenuPhoto, setIsSubmittingMenuPhoto] = useState(false);
  // Menu photos upload from a device file (supply.submitMenuPhoto), so not on web.
  const canSubmitMenuPhoto = isAuthenticated && Platform.OS !== "web";
  const showDeferredDetailControls = !FEATURE_FLAGS.release01CoreOnly;

  const submitMenuPhotoFrom = useCallback(
    async (source: "camera" | "library", kind: "menu" | "stall") => {
      if (!venue) return;
      const permission =
        source === "camera"
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        showToast({
          message:
            source === "camera"
              ? `Camera permission is needed to snap a ${kind} photo.`
              : `Photo library permission is needed to pick a ${kind} photo.`,
          tone: "warning",
        });
        return;
      }
      const pickerOptions: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        quality: 0.8,
        allowsEditing: false,
        exif: false,
      };
      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync(pickerOptions)
          : await ImagePicker.launchImageLibraryAsync(pickerOptions);
      if (result.canceled || result.assets.length === 0) return;
      const asset = result.assets[0];
      // A menu photo is read by Google, so ask first (App Review 5.1.2(i)). Declining still saves it.
      // A stall photo is never sent anywhere, so there is nothing to ask.
      const allowAiReading = kind === "menu" ? await ensureAiSearchConsent() : false;
      setIsSubmittingMenuPhoto(true);
      try {
        await getHungryService().supply.submitMenuPhoto({
          venueId: venue.id,
          photoUri: asset.uri,
          photoMimeType: asset.mimeType ?? undefined,
          photoFileSizeBytes: asset.fileSize ?? undefined,
          photoKind: kind,
          allowAiReading,
        });
        showToast({
          message:
            kind === "stall"
              ? "Thanks, we'll check your stall photo and add it soon."
              : allowAiReading
                ? "Thanks, we'll add the menu soon."
                : "Thanks. Your photo is saved and was not sent to Google.",
          tone: "success",
        });
      } catch (error) {
        reportStallError(error, "submit_menu_photo");
        showToast({
          message:
            error instanceof Error && error.message
              ? error.message
              : `Couldn't upload the ${kind} photo. Please try again.`,
          tone: "error",
        });
      } finally {
        setIsSubmittingMenuPhoto(false);
      }
    },
    [showToast, venue],
  );

  // One button covers both: say what the photo shows, then where it comes from.
  const promptMenuPhoto = useCallback(async () => {
    const kind = await askChoice({
      title: "Add a menu/stall photo",
      message: "What does your photo show?",
      options: [
        { id: "menu", label: "The menu" },
        { id: "stall", label: "The stall or its food" },
      ],
    });
    if (kind !== "menu" && kind !== "stall") return;
    const source = await askMediaSource(kind === "menu" ? "Menu photo" : "Stall photo");
    if (source) void submitMenuPhotoFrom(source, kind);
  }, [submitMenuPhotoFrom]);
  const [isSubmittingClaim, setIsSubmittingClaim] = useState(false);
  const [isClaimPending, setIsClaimPending] = useState(() =>
    hasPendingClaimForVenue(profile.id, venueId),
  );
  const [claimStatus, setClaimStatus] = useState<MerchantClaimStatus>(() =>
    hasPendingClaimForVenue(profile.id, venueId) ? "submitted" : "none",
  );
  const [activeShareReview, setActiveShareReview] = useState<ReviewShareTarget | null>(null);
  const [reviewEntries, setReviewEntries] = useState<RecentReviewFeedEntry[]>([]);
  const [reviewsStatus, setReviewsStatus] = useState<"loading" | "error" | "ready">("loading");
  const [reviewsReloadKey, setReviewsReloadKey] = useState(0);
  const [hasMoreReviews, setHasMoreReviews] = useState(false);
  const [reviewsCursor, setReviewsCursor] = useState<{ before: string; beforeId: string }>();
  const [isLoadingMoreReviews, setIsLoadingMoreReviews] = useState(false);
  const [activePromotions, setActivePromotions] = useState<MerchantPromotion[]>([]);
  const [merchantProfile, setMerchantProfile] = useState<PublicMerchantProfile>();
  const [merchantClosure, setMerchantClosure] = useState<string>();
  const [closureCheckedVenueId, setClosureCheckedVenueId] = useState<string>();
  const [openingSchedule, setOpeningSchedule] = useState<OpeningSchedule>();
  const [refinements, setRefinements] = useState<{ venueId: string; data: StallRefinements }>();
  const [otherOutlets, setOtherOutlets] = useState<ChainOutletCard[]>([]);
  const [allOutletsOpen, setAllOutletsOpen] = useState(false);
  const [outletsQuery, setOutletsQuery] = useState("");
  const reduceMotion = useReduceMotion();
  const closeOutletsModal = useCallback(() => {
    setOutletsQuery("");
    setAllOutletsOpen(false);
  }, []);
  const outletsBackSwipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX(24)
        .failOffsetY([-18, 18])
        .onEnd((event) => {
          if (event.translationX > 64 || event.velocityX > 450) {
            runOnJS(selectHaptic)();
            runOnJS(closeOutletsModal)();
          }
        }),
    [closeOutletsModal],
  );
  const [statusClock, setStatusClock] = useState(() => Date.now());
  const [activeMenuCategory, setActiveMenuCategory] = useState(ALL_MENU_CATEGORY);
  const [activeDietaryFlags, setActiveDietaryFlags] = useState<string[]>([]);
  const [hoursExpanded, setHoursExpanded] = useState(false);
  const hoursChevronProgress = useSharedValue(0);
  useEffect(() => {
    hoursChevronProgress.set(
      withTiming(hoursExpanded ? 1 : 0, {
        duration: reduceMotion ? 0 : 220,
        easing: EASE_OUT,
      }),
    );
  }, [hoursChevronProgress, hoursExpanded, reduceMotion]);
  const hoursChevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${hoursChevronProgress.get() * 180}deg` }],
  }));
  const filteredOutlets = useMemo(() => {
    const query = outletsQuery.trim().toLowerCase();
    if (!query) return otherOutlets;
    return otherOutlets.filter((outlet) =>
      [outlet.name, outlet.buildingName, outlet.unitNumber]
        .filter(Boolean)
        .some((field) => field!.toLowerCase().includes(query)),
    );
  }, [otherOutlets, outletsQuery]);
  const [activeJumpTab, setActiveJumpTab] = useState<"overview" | "menu" | "reviews">("overview");
  const [menuQuery, setMenuQuery] = useState("");
  const [visibleMenuItemCount, setVisibleMenuItemCount] = useState(INITIAL_MENU_ITEM_COUNT);
  const contentBodyLayoutRef = useRef<{ y: number; height: number } | null>(null);
  const menuSectionLayoutRef = useRef<{ y: number; height: number } | null>(null);
  const reviewsSectionLayoutRef = useRef<{ y: number; height: number } | null>(null);
  const scrollRef = useRef<ScrollView | null>(null);
  const trackedStallViewId = useRef<string | null>(null);
  const trackedPromotionEvents = useRef<Set<string>>(new Set());
  const detailSaveActions = useDetailSaveActions({
    navigation,
    target: {
      itemType: "stall",
      id: venue?.id ?? venueId,
      label: venue?.name ?? "Stall",
      venueId: venue?.id ?? venueId,
    },
  });
  const buildingLocation = {
    // Last resort when the building is not in the catalogue: the area, not a bare "#01-10".
    name: venue?.buildingName ?? building?.name ?? venue?.planningArea,
    address: venue?.address ?? (building as { address?: string } | undefined)?.address,
    postalCode: venue?.postalCode ?? (building as { postalCode?: string } | undefined)?.postalCode,
  };
  // ALL CAPS licence names read as shouting; display only, the stored name is what is copied.
  const displayName = toDisplayName(venue?.name ?? "Stall");

  const shareReviewTarget = useMemo<ReviewShareTarget>(() => {
    return {
      kind: "stall",
      reviewId: `stall-${venue?.id ?? ""}`,
      postId: "",
      title: displayName,
      subtitle: [buildingLocation.name, venue?.unitNumber?.trim()].filter(Boolean).join(" · "),
      imageUrl: leadDish?.imageUrl ?? "",
      authorName: profile.displayName,
      message: `Check out ${venue ? displayName : "this stall"} at ${buildingLocation.name ?? "Hungry"}!`,
      link: webShareUrl("stall", venue?.id ?? ""),
    };
  }, [
    buildingLocation.name,
    leadDish?.imageUrl,
    displayName,
    profile.displayName,
    venue,
    venue?.id,
    venue?.unitNumber,
  ]);

  // The menu starts with the header, from the stall id the page opened with, so the two load
  // together instead of the menu waiting for the header (speed audit 2026-12-16).
  const targetVenueId = venue?.id ?? (venueId || undefined);
  useEffect(() => {
    let active = true;
    menuGeneration.current += 1;
    setLoadedMenu((current) =>
      current?.venueId === targetVenueId && current?.stale ? current : undefined,
    );
    setMenuLoadFailed(false);
    setMenuRefreshing(false);
    setMenuNextCursor(undefined);
    setMenuPageStatus("idle");
    setMenuPageRequested(false);
    if (!targetVenueId) {
      return () => {
        active = false;
      };
    }

    if (cachedDishes.length > 0 && serviceProviderMode !== "supabase") {
      return () => {
        active = false;
      };
    }

    setMenuRefreshing(true);
    const firstPage =
      listStallMenuPage?.(targetVenueId) ??
      discovery.getStallLegacyMenuPage?.(targetVenueId) ??
      discovery.listDishesByVenuePage?.(targetVenueId) ??
      discovery
        .listDishesByVenue(targetVenueId)
        .then((dishes) => ({ dishes, nextCursor: undefined }));
    void firstPage
      .then((page) => {
        if (!active) return;
        const stale = "isFallback" in page && page.isFallback === true;
        setLoadedMenu({ venueId: targetVenueId, dishes: page.dishes, stale });
        setMenuNextCursor(stale ? undefined : page.nextCursor);
        setMenuRefreshing(false);
      })
      .catch((error) => {
        reportStallError(error, "load_menu");
        if (active) {
          reportPaint("menu", catalogReadOutcome(error));
          // Eligible transient failures return a scoped snapshot from the service.
          // A rejection means the current read has no safe snapshot to keep.
          setLoadedMenu(undefined);
          setMenuRefreshing(false);
          setMenuLoadFailed(true);
        }
      });

    return () => {
      active = false;
      menuGeneration.current += 1;
    };
  }, [
    cachedDishes.length,
    discovery,
    listStallMenuPage,
    menuReloadKey,
    reportPaint,
    serviceProviderMode,
    targetVenueId,
  ]);

  // Reviews, promotions and claim status load alongside the header and menu. They used to wait
  // for the menu, which added a whole round trip before the reviews showed.
  const optionalVenueId = targetVenueId;

  useEffect(() => {
    const pendingLocally = hasPendingClaimForVenue(profile.id, venueId);
    setIsClaimPending(pendingLocally);
    setClaimStatus(pendingLocally ? "submitted" : "none");
    if (!optionalVenueId || !isAuthenticated || !FEATURE_FLAGS.merchantClaimCtaEnabled) {
      return undefined;
    }
    // The claim may have been submitted on another device or already be in review.
    let active = true;
    void getHungryService()
      .supply.getMerchantClaimStatus(optionalVenueId)
      .then((status) => {
        if (!active || status === "none") return;
        setClaimStatus(status);
        setIsClaimPending(true);
      })
      .catch((error) => reportStallError(error, "load_claim_status"));
    return () => {
      active = false;
    };
  }, [isAuthenticated, optionalVenueId, profile.id, venueId]);

  useEffect(() => {
    if (!venue || trackedStallViewId.current === venue.id) return;
    trackedStallViewId.current = venue.id;
    trackAnalyticsEvent(
      "stall_viewed",
      { stall_id: venue.id, building_id: venue.buildingId },
      isAuthenticated ? { userId: profile.id } : undefined,
    );
    void getHungryService().discovery.recordMerchantActionEvent({
      eventType: "stall_profile_view",
      venueId: venue.id,
      userId: isAuthenticated ? profile.id : undefined,
    });
  }, [isAuthenticated, profile.id, venue]);

  // A view counts toward the diner's stall history once the page has stayed open a moment, so a
  // stall opened by mistake and closed at once teaches nothing.
  const recordStallSignal = useStallHistoryStore((state) => state.record);
  const viewedStallId = venue?.id;
  useEffect(() => {
    if (!viewedStallId) return;
    const timer = setTimeout(() => recordStallSignal(viewedStallId, "view"), STALL_VIEW_DWELL_MS);
    return () => clearTimeout(timer);
  }, [recordStallSignal, viewedStallId]);

  // Stalls whose food tastes like this one's lead dish, around this stall.
  const similarStallsPoint = useMemo(
    () => (venue ? (getStallPin(venue, building?.coordinate) ?? building?.coordinate) : undefined),
    [building?.coordinate, venue],
  );
  const similarStalls = useSimilarStalls(leadDish, similarStallsPoint, profile.dietaryPreferences);

  useEffect(() => {
    let active = true;
    const brandName = venue ? extractChainBrandName(venue.name, buildingLocation.name) : "";
    if (!venue || !brandName) {
      setOtherOutlets([]);
      return () => {
        active = false;
      };
    }

    const currentTarget = {
      id: venue.id,
      name: venue.name,
      buildingName: buildingLocation.name,
    };
    const searchCoord =
      (locationPermission === "granted" ? currentLocation : manualCoordinate) ?? similarStallsPoint;

    const loadLocalOutlets = (): ChainOutletCard[] => {
      const candidates: ChainOutletCard[] = [];
      for (const b of repository.listBuildings()) {
        for (const item of repository.listVenuesByBuilding(b.id)) {
          candidates.push({
            id: item.id,
            name: item.name,
            buildingName: b.name,
            unitNumber: item.unitNumber || undefined,
            floor: item.floor || undefined,
            isOpen: item.isOpen,
          });
        }
      }
      return filterOtherChainOutlets(currentTarget, candidates);
    };

    const loadRemoteOutlets = async (): Promise<ChainOutletCard[]> => {
      if (serviceProviderMode === "supabase" && isSupabaseConfigured()) {
        try {
          const page = await getCatalogRawService().listVenues({
            query: brandName,
            limit: 50,
            sort: "nearby",
            coordinate: searchCoord,
          });
          if (page.items.length > 0) {
            return filterOtherChainOutlets(
              currentTarget,
              page.items.map((item) => ({
                id: item.id,
                name: item.name,
                buildingName: item.buildingName,
                unitNumber: item.unitNumber,
                floor: item.floor,
                distanceMeters: item.distanceMeters,
                isOpen: item.isOpen,
              })),
            );
          }
        } catch {
          // Fall through to discovery search or local repository.
        }
      }

      const searchVenues = getHungryService().discovery.searchVenuesByLocation;
      if (searchVenues) {
        try {
          const rows = await searchVenues({
            query: brandName,
            lat: searchCoord?.latitude,
            lng: searchCoord?.longitude,
            limit: 50,
          });
          if (rows && rows.length > 0) {
            return filterOtherChainOutlets(
              currentTarget,
              rows.map((item) => ({
                id: item.id,
                name: item.name,
                buildingName:
                  repository.listBuildings().find((b) => b.id === item.buildingId)?.name ??
                  getBuildingById(item.buildingId)?.name,
                unitNumber: item.unitNumber || undefined,
                floor: item.floor || undefined,
                isOpen: item.isOpen,
              })),
            );
          }
        } catch {
          // Fall through to local repository.
        }
      }

      return loadLocalOutlets();
    };

    void loadRemoteOutlets().then((matches) => {
      if (active) setOtherOutlets(matches);
    });

    return () => {
      active = false;
    };
  }, [
    buildingLocation.name,
    currentLocation,
    locationPermission,
    manualCoordinate,
    serviceProviderMode,
    similarStallsPoint?.latitude,
    similarStallsPoint?.longitude,
    venue?.id,
    venue?.name,
  ]);

  useEffect(() => {
    if (!isFoodDirectory || !venueBuildingId || !venue?.id) {
      setDirectoryStalls([]);
      setDirectoryStatus("idle");
      return;
    }
    let active = true;
    setDirectoryStatus("loading");
    const loadDirectoryStalls = async () => {
      try {
        const rows =
          serviceProviderMode === "supabase"
            ? await getHungryService().discovery.listVenuesByBuilding(venueBuildingId)
            : repository.listVenuesByBuilding(venueBuildingId);
        if (!active) return;
        setDirectoryStalls(filterDirectoryStalls(rows, venue.id));
        setDirectoryStatus("ready");
      } catch {
        if (!active) return;
        setDirectoryStalls([]);
        setDirectoryStatus("error");
      }
    };
    void loadDirectoryStalls();
    return () => {
      active = false;
    };
  }, [isFoodDirectory, repository, serviceProviderMode, venue?.id, venueBuildingId]);

  const sideLoadVenueId = venue?.id;
  const activeRefinements =
    refinements?.venueId === sideLoadVenueId ? refinements?.data : undefined;
  useFocusEffect(
    useCallback(() => {
      if (!sideLoadVenueId || !discovery.getStallRefinements) return;
      let active = true;
      setStatusClock(Date.now());
      void discovery
        .getStallRefinements(sideLoadVenueId)
        .then((data) => {
          if (active && data) setRefinements({ venueId: sideLoadVenueId, data });
        })
        .catch((error: unknown) => {
          if (active) reportStallError(error, "load_related_stalls_and_cues");
        });
      return () => {
        active = false;
      };
    }, [discovery, sideLoadVenueId]),
  );

  const soldOutUntil = Date.parse(activeRefinements?.soldOutUntil ?? "");
  const cleaningUntil = Date.parse(activeRefinements?.cleaningUntil ?? "");
  const activeStallNotice =
    cleaningUntil > statusClock
      ? "Closed for cleaning"
      : soldOutUntil > statusClock
        ? "Diners report this stall sold out today"
        : undefined;
  useEffect(() => {
    const expiresAt = [soldOutUntil, cleaningUntil]
      .filter((expiry) => expiry > statusClock)
      .sort((first, second) => first - second)[0];
    if (expiresAt === undefined) return;
    const timer = setTimeout(() => setStatusClock(Date.now()), Math.max(1, expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [cleaningUntil, soldOutUntil, statusClock]);
  useEffect(() => {
    let active = true;
    setMerchantProfile(undefined);
    setMerchantClosure(undefined);
    setClosureCheckedVenueId(undefined);
    if (!sideLoadVenueId || (!showDeferredDetailControls && !usesStallMenuPages)) {
      return () => {
        active = false;
      };
    }

    void discovery
      .getPublicMerchantProfile(sideLoadVenueId)
      .then((profile) => {
        if (!active) return;
        if (showDeferredDetailControls) setMerchantProfile(profile);
        setMerchantClosure(profile?.temporaryClosure);
        setClosureCheckedVenueId(sideLoadVenueId);
      })
      .catch((error) => reportStallError(error, "load_merchant_profile"));

    return () => {
      active = false;
    };
  }, [discovery, showDeferredDetailControls, sideLoadVenueId, usesStallMenuPages]);

  useEffect(() => {
    let active = true;
    if (!showDeferredDetailControls || !optionalVenueId) {
      setActivePromotions([]);
      return () => {
        active = false;
      };
    }
    void discovery
      .listActivePromotionsForTarget({ venueId: optionalVenueId })
      .then((promotions) => {
        if (active) setActivePromotions(promotions);
      })
      .catch((error) => {
        reportStallError(error, "load_promotions");
        if (active) setActivePromotions([]);
      });

    return () => {
      active = false;
    };
  }, [discovery, optionalVenueId, showDeferredDetailControls]);

  // get_venue_detail already carries the weekly schedule; read it on its own only when the
  // settled venue has none (mock data, or an older cached row).
  const venueSettled =
    serviceProviderMode !== "supabase" || hydratedVenue !== undefined || venueLoadFailed;
  const venueHasSchedule = Boolean(venue?.openingSchedule);
  useEffect(() => {
    let active = true;
    setOpeningSchedule(undefined);
    if (!showDeferredDetailControls || !sideLoadVenueId || !venueSettled || venueHasSchedule) {
      return () => {
        active = false;
      };
    }
    void getHungryService()
      .discovery.getVenueOpeningSchedule(sideLoadVenueId)
      .then((schedule) => {
        if (active) setOpeningSchedule(schedule);
      })
      .catch((error) => {
        reportStallError(error, "load_opening_schedule");
        if (active) setOpeningSchedule(undefined);
      });
    return () => {
      active = false;
    };
  }, [showDeferredDetailControls, sideLoadVenueId, venueHasSchedule, venueSettled]);

  useEffect(() => {
    if (!venue || activePromotions.length === 0) return;
    activePromotions.forEach((promotion) => {
      const eventKey = `${venue.id}:${promotion.id}`;
      if (trackedPromotionEvents.current.has(eventKey)) return;
      trackedPromotionEvents.current.add(eventKey);
      void getHungryService().discovery.recordMerchantActionEvent({
        eventType: "promotion_impression",
        promotionId: promotion.id,
        venueId: venue.id,
        dishId: promotion.targetDishId,
        userId: isAuthenticated ? profile.id : undefined,
      });
      // promotion_profile_visit is not sent here: promotions only show on this page, so it
      // would always equal promotion_impression. It belongs to a surface that links a
      // promotion to this stall.
    });
  }, [activePromotions, isAuthenticated, profile.id, venue]);

  // One query for the stall's newest reviews, read by the stall's indexed venue column
  // (a menu of up to 500 dishes would put every dish id in the request URL).
  useEffect(() => {
    let active = true;
    if (!optionalVenueId) {
      setReviewEntries([]);
      setReviewsStatus("ready");
      return () => {
        active = false;
      };
    }

    setReviewsStatus("loading");
    getHungryService()
      .reviews.listRecentReviewsPage({
        venueId: optionalVenueId,
        limit: STALL_COMMUNITY_REVIEW_LIMIT,
      })
      .then((page) => {
        if (!active) return;
        setReviewEntries(page.entries);
        // From the server's raw rows: a review dropped from the entries is not the end.
        setHasMoreReviews(page.hasMore);
        setReviewsCursor(page.nextCursor);
        setReviewsStatus("ready");
      })
      .catch((error) => {
        reportStallError(error, "load_reviews");
        if (active) setReviewsStatus("error");
      });

    return () => {
      active = false;
    };
  }, [optionalVenueId, reviewsReloadKey]);

  const loadMoreReviews = () => {
    if (!optionalVenueId || !reviewsCursor || isLoadingMoreReviews) return;
    setIsLoadingMoreReviews(true);
    getHungryService()
      .reviews.listRecentReviewsPage({
        venueId: optionalVenueId,
        limit: STALL_REVIEW_PAGE_SIZE,
        before: reviewsCursor.before,
        beforeId: reviewsCursor.beforeId,
      })
      .then((page) => {
        setReviewEntries((current) => {
          const known = new Set(current.map((entry) => entry.review.id));
          return [...current, ...page.entries.filter((entry) => !known.has(entry.review.id))];
        });
        setHasMoreReviews(page.hasMore);
        setReviewsCursor(page.nextCursor);
      })
      .catch((error) => {
        reportStallError(error, "load_more_reviews");
        showToast({ message: "Couldn't load more reviews. Try again.", tone: "error" });
      })
      .finally(() => setIsLoadingMoreReviews(false));
  };

  const communityReviews = useMemo(
    () => deriveStallCommunityReviews(reviewEntries, reviewEntries.length),
    [reviewEntries],
  );
  // "Photos from reviews" rail: newest public/approved reviews first, at most 12 photos.
  const stallReviewPhotos = useMemo(
    () =>
      communityReviews
        .filter((review) => isPromotablePublicReview(review))
        .flatMap((review) => review.photos)
        .slice(0, 12),
    [communityReviews],
  );
  const stallDietarySummary = useMemo(() => summarizeStallDietaryFlags(dishes), [dishes]);
  // Halal shows on the stall itself: the stall's own tag (MUIS certified), or every listed dish halal.
  const isHalalStall =
    Boolean(venue?.dietaryTags?.includes("halal")) ||
    stallDietarySummary.some(
      (item) => item.flag === "halal" && item.allDishes && item.dishCount > 0,
    );
  const menuSections = useMemo(() => extractMenuSections(dishes), [dishes]);
  const menuCategoryByDishId = menuSections.sectionByDishId;
  const menuCategories = useMemo(
    () =>
      menuSections.sections.length >= 2
        ? [ALL_MENU_CATEGORY, ...menuSections.sections]
        : [ALL_MENU_CATEGORY],
    [menuSections.sections],
  );
  // The server returns the menu in search-rank order, which reads as random on a menu:
  // group by category (the chip order), then A-Z within it. Dishes the stall features go
  // first (R4-2) unless they are sold out, so "Stall's pick" is something the diner can order.
  // With a trusted palate, dishes close to it are tagged "Likely a match" and lead their category.
  const skippedTasteQuiz = useSessionStore((state) => state.hasSkippedTasteQuiz);
  const tasteInteractionEvents = useProfileStore((state) => state.tasteInteractionEvents);
  const palate = useMemo(
    () =>
      hasTrustedTasteProfile(profile.tasteVector, {
        skippedTasteQuiz,
        signalCount: profile.recommendationSignals?.signalCount,
        negativeSignalCount: countNegativeTasteSignals(tasteInteractionEvents),
      })
        ? profile.tasteVector
        : null,
    [
      profile.recommendationSignals?.signalCount,
      profile.tasteVector,
      skippedTasteQuiz,
      tasteInteractionEvents,
    ],
  );
  const likelyMatchIds = useMemo(() => likelyMatchDishIds(dishes, palate), [dishes, palate]);
  const orderedMenuDishes = useMemo(() => {
    return [...dishes].sort(
      (left, right) =>
        Number(isStallsPick(right.availabilityFlags)) -
          Number(isStallsPick(left.availabilityFlags)) ||
        compareMenuCategories(
          menuCategoryByDishId[left.id] ?? "",
          menuCategoryByDishId[right.id] ?? "",
          menuSections.sections,
        ) ||
        Number(likelyMatchIds.has(right.id)) - Number(likelyMatchIds.has(left.id)) ||
        left.name.localeCompare(right.name),
    );
  }, [dishes, likelyMatchIds, menuCategoryByDishId, menuSections.sections]);
  const trimmedMenuQuery = menuQuery.trim().toLowerCase();
  const filteredMenuDishes = useMemo(() => {
    const inCategory =
      activeMenuCategory === ALL_MENU_CATEGORY
        ? orderedMenuDishes
        : orderedMenuDishes.filter((dish) => menuCategoryByDishId[dish.id] === activeMenuCategory);
    // Every picked dietary need must be on the dish.
    const forDiet = activeDietaryFlags.length
      ? inCategory.filter((dish) =>
          activeDietaryFlags.every((flag) =>
            (dish.dietaryFlags ?? []).some((value) => value === flag),
          ),
        )
      : inCategory;
    return trimmedMenuQuery
      ? forDiet.filter((dish) => dish.name.toLowerCase().includes(trimmedMenuQuery))
      : forDiet;
  }, [
    activeDietaryFlags,
    activeMenuCategory,
    menuCategoryByDishId,
    orderedMenuDishes,
    trimmedMenuQuery,
  ]);
  const visibleMenuDishes = useMemo(
    () => filteredMenuDishes.slice(0, visibleMenuItemCount),
    [filteredMenuDishes, visibleMenuItemCount],
  );
  const groupedVisibleMenuSections = useMemo(() => {
    if (!menuSections.hasSections || activeMenuCategory !== ALL_MENU_CATEGORY || trimmedMenuQuery) {
      return null;
    }
    const groups: { title: string; items: DishDetail[] }[] = [];
    const byTitle = new Map<string, DishDetail[]>();
    for (const dish of visibleMenuDishes) {
      const title = menuCategoryByDishId[dish.id] ?? "Other";
      let bucket = byTitle.get(title);
      if (!bucket) {
        bucket = [];
        byTitle.set(title, bucket);
        groups.push({ title, items: bucket });
      }
      bucket.push(dish);
    }
    return groups.length > 0 ? groups : null;
  }, [
    activeMenuCategory,
    menuCategoryByDishId,
    menuSections.hasSections,
    trimmedMenuQuery,
    visibleMenuDishes,
  ]);
  const hasMoreMenuItems = visibleMenuDishes.length < filteredMenuDishes.length;
  // List rows when most of the menu has no photo, tiles when it does (R4-STALL-5).
  const menuAsList = useMemo(() => shouldUseMenuList(dishes), [dishes]);
  // The next menu page is read when the diner reaches the end of what is loaded, or filters
  // or searches (which need the whole menu).
  const menuFilterActive =
    trimmedMenuQuery.length > 0 ||
    activeDietaryFlags.length > 0 ||
    activeMenuCategory !== ALL_MENU_CATEGORY;
  const wantsMoreMenu =
    menuStatus === "ready" &&
    Boolean(menuNextCursor) &&
    menuPageStatus === "idle" &&
    (menuFilterActive || (!hasMoreMenuItems && (!usesStallMenuPages || menuPageRequested)));
  useEffect(() => {
    if (!wantsMoreMenu || !targetVenueId || !menuNextCursor) return;
    const cursor = menuNextCursor;
    const pageRequest =
      typeof cursor === "string"
        ? listStallMenuPage?.(targetVenueId, cursor)
        : (discovery.getStallLegacyMenuPage?.(targetVenueId, cursor) ??
          discovery.listDishesByVenuePage?.(targetVenueId, cursor));
    if (!pageRequest) return;
    const generation = menuGeneration.current;
    setMenuPageRequested(false);
    setMenuPageStatus("loading");
    void pageRequest
      .then((page) => {
        if (menuGeneration.current !== generation) return;
        setLoadedMenu((current) => {
          if (current?.venueId !== targetVenueId) return current;
          const known = new Set(current.dishes.map((dish) => dish.id));
          return {
            ...current,
            dishes: [...current.dishes, ...page.dishes.filter((dish) => !known.has(dish.id))],
          };
        });
        // A cursor that does not move would read the same page forever.
        const previousKey = typeof cursor === "string" ? cursor : cursor.id;
        const nextKey = typeof page.nextCursor === "string" ? page.nextCursor : page.nextCursor?.id;
        setMenuNextCursor(nextKey !== previousKey ? page.nextCursor : undefined);
        setMenuPageStatus("idle");
      })
      .catch((error) => {
        reportStallError(error, "load_menu_page");
        if (menuGeneration.current === generation) setMenuPageStatus("error");
      });
  }, [discovery, listStallMenuPage, menuNextCursor, targetVenueId, wantsMoreMenu]);

  useEffect(() => {
    setVisibleMenuItemCount(INITIAL_MENU_ITEM_COUNT);
  }, [activeDietaryFlags, activeMenuCategory, trimmedMenuQuery, venue?.id]);

  useEffect(() => {
    if (!menuCategories.includes(activeMenuCategory)) {
      setActiveMenuCategory(ALL_MENU_CATEGORY);
    }
  }, [activeMenuCategory, menuCategories]);

  // Derived once per input change, not on every scroll batch or review page.
  const ratingSummary = useMemo(() => summarizeStallRating(dishes), [dishes]);
  // Menu photos load into the image cache as soon as the menu arrives, so they are ready by the
  // time the user scrolls down to them.
  useEffect(() => {
    prefetchImages(
      dishes.map((dish) => sanitizeCatalogImageUrl(getStallDishPhotos(dish)[0])),
      MENU_PHOTO_PREFETCH_LIMIT,
    );
  }, [dishes]);
  const priceBand = useMemo(() => formatStallPriceBand(dishes), [dishes]);
  // Owner cover, then the stall photo, then each dish's photo, then review photos.
  const heroPhotos = useMemo(
    () =>
      Array.from(
        new Set(
          [
            merchantProfile?.coverPhotoUrl,
            venue?.imageUrl,
            ...dishes.map((dish) => getStallDishPhotos(dish)[0]),
            ...stallReviewPhotos,
          ]
            .map((url) => sanitizeCatalogImageUrl(url))
            .filter((url): url is string => Boolean(url?.trim())),
        ),
      ).slice(0, HERO_PHOTO_LIMIT),
    [dishes, merchantProfile?.coverPhotoUrl, stallReviewPhotos, venue?.imageUrl],
  );
  // One shared helper so the stall page and the dish page always agree: the owner's
  // temporary closure, then the weekly schedule with special hours, then the listed text.
  const openInfo = useMemo(
    () =>
      venue
        ? resolveStallOpenInfo({
            venue,
            schedule: openingSchedule,
            temporaryClosure: merchantClosure ?? activeStallNotice,
          })
        : undefined,
    [activeStallNotice, merchantClosure, openingSchedule, venue],
  );

  const requireAuthForProtectedAction = (message: string, onSignedIn?: () => void) =>
    requireAccount(
      message,
      { name: "StallDetail", params: { venueId: venue?.id ?? venueId } },
      onSignedIn,
    );

  // A cold-start shared link opens this screen with nothing underneath it.
  const goBackOrHome = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    // The Home tab is the Discover route; "Home" is a redirect placeholder now.
    navigation.navigate("MainTabs", { screen: "Discover" });
  };

  if (Boolean(venueId) && !venue && !hasLoadedVenueDetail) {
    return <StallDetailSkeleton onBack={goBackOrHome} />;
  }

  if (!venue && venueLoadFailed) {
    return (
      <SafeAreaView
        style={{ flex: 1, backgroundColor: palette.bg }}
        edges={["top", "left", "right"]}
      >
        <EmptyState
          title="Couldn't load this stall"
          body="Check your connection and try again."
          ctaLabel="Retry"
          onPress={() => setVenueReloadKey((key) => key + 1)}
        />
        <FloatingBackButton onPress={goBackOrHome} />
      </SafeAreaView>
    );
  }

  // openInfo exists whenever venue does; naming it here narrows it for the rest of the render.
  if (!venue || !openInfo) {
    return (
      <FeedErrorBoundary
        title="Stall details unavailable"
        body="Couldn't load this stall — try again."
      >
        <SafeAreaView
          style={{ flex: 1, backgroundColor: palette.bg }}
          edges={["top", "left", "right"]}
        >
          <EmptyState
            title="Stall not found"
            body="The stall you are looking for does not exist in our current directory."
            ctaLabel={navigation.canGoBack() ? "Go back" : "Go to Home"}
            onPress={goBackOrHome}
            errorMessage={`Missing stall data for ID: ${venueId || "unknown"}`}
            sendErrorContext="Stall detail"
          />
        </SafeAreaView>
      </FeedErrorBoundary>
    );
  }

  // Distance from the user to the stall (its own pin when it has one, else its building);
  // hidden when either is unknown.
  const userOrigin = locationPermission === "granted" ? currentLocation : manualCoordinate;
  const buildingCoordinate = building?.coordinate;
  const stallPin = getStallPin(venue, buildingCoordinate);
  const distanceLabel = formatDistanceFromUser(userOrigin, stallPin ?? buildingCoordinate);
  const stallSavedCount = venue.savedCount ?? 0;
  const savedCountLabel =
    stallSavedCount > 0
      ? `${stallSavedCount} ${stallSavedCount === 1 ? "person" : "people"} saved this`
      : null;
  const deliveryLinks = venue.deliveryLinks ?? [];
  const openUnconfirmed =
    usesStallMenuPages && openInfo.isOpen && closureCheckedVenueId !== venue.id;
  const operatingStatusLabel = staleVenue
    ? "Current opening status unavailable"
    : openUnconfirmed
      ? "Check listed hours"
      : openInfo.statusLabel;
  const websiteLink = (merchantProfile?.socialLinks ?? []).find(
    (link) => link.platform === "website" && link.url.trim(),
  );
  const instagramLink = (merchantProfile?.socialLinks ?? []).find(
    (link) => link.platform === "instagram" && link.url.trim(),
  );
  const facebookLink = (merchantProfile?.socialLinks ?? []).find(
    (link) => link.platform === "facebook" && link.url.trim(),
  );
  // Square on a phone (capped on a tablet) so the photos show tall. With none the page still opens on a hero: a
  // shorter brand band with the stall's logo or initials, so a stall nobody has added to yet
  // looks like every other stall page and not like a bare form.
  const hasPhotos = heroPhotos.length > 0;
  const heroHeight = hasPhotos ? Math.min(screenWidth, 480) : Math.min(screenWidth * 0.33, 124);
  const headerFadeHeight = heroHeight;
  const unit = venue.unitNumber?.trim();
  const unitLabel = unit && /^\d/.test(unit) ? `#${unit}` : unit;
  const subtitle = [buildingLocation.name, distanceLabel].filter(Boolean).join(" · ");
  // The street and postcode are the only address facts the subtitle lacks (R5-STALL-6).
  const streetAddress = [
    buildingLocation.address?.trim(),
    buildingLocation.postalCode ? `Singapore ${buildingLocation.postalCode}` : undefined,
  ]
    .filter(Boolean)
    .join(", ");
  const hoursRows = openInfo.weekRows;
  // A single listed "Hours" line that today's row already repeats has nothing more to expand.
  const hoursExpandable = hoursRows.some(
    (row) =>
      staleVenue ||
      !openInfo.todayRows.some((day) => day.label === row.label && day.text === row.text),
  );
  const hoursHeader = (
    <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1.5] }}>
      <HoursSymbol
        color={
          openInfo.isOpen && !openUnconfirmed && !staleVenue
            ? palette.successText
            : palette.orangeText
        }
        size={16}
      />
      <AppText
        variant="bodyBold"
        tone={openInfo.isOpen && !openUnconfirmed && !staleVenue ? "success" : "default"}
        // A long closure message wraps instead of being cut off at large text sizes.
        numberOfLines={3}
        style={{ flex: 1 }}
      >
        {operatingStatusLabel}
      </AppText>
      {hoursExpandable ? (
        <Animated.View style={hoursChevronStyle}>
          <ChevronDownSymbol color={palette.textSecondary} size={18} />
        </Animated.View>
      ) : null}
    </View>
  );
  const heroFallback = (
    <StallHeroFallback
      name={displayName}
      logoUrl={sanitizeCatalogImageUrl(venue.logoUrl)}
      width={screenWidth}
      height={heroHeight}
    />
  );
  // Nothing to show yet: one card that asks for it replaces the Menu and Reviews sections.
  const hoursMissing = hoursRows.length === 0 && openInfo.openState.status === "unknown";
  const stallIsEmpty =
    !isFoodDirectory &&
    showDeferredDetailControls &&
    menuStatus === "ready" &&
    !staleMenu &&
    dishes.length === 0;
  const reviewedDishIds = profile.reviewedDishIds;
  const hasReviewedDishAtVenue = dishes.some((dish) => reviewedDishIds.includes(dish.id));

  // "What did you have?" is a system form sheet. Only the id travels: on web the params
  // become the URL, and the sheet reads the menu and the diner's reviews itself.
  const openVisitedSheet = () => navigation.navigate("StallVisited", { venueId: venue.id });

  const checkInAgain = async () => {
    if (isCheckingIn || !isAuthenticated) return;
    setIsCheckingIn(true);
    try {
      const points = await recordVerifiedVisit(venue.id, profile.id);
      if (useProfileStore.getState().profile.id === profile.id) {
        showToast({
          message: points > 0 ? `Visit verified. +${points} points.` : "No new visit points.",
          tone: points > 0 ? "success" : "info",
        });
      }
    } finally {
      setIsCheckingIn(false);
    }
  };

  const openReportHours = () => {
    const params = { venueId: venue.id, subjectName: displayName };
    if (
      !requireAccount("Sign in to add opening hours for this stall.", {
        name: "SuggestOpeningHours",
        params,
      })
    ) {
      return;
    }
    navigation.navigate("SuggestOpeningHours", params);
  };

  const openWriteReview = () => {
    // The composer sends review_started once a dish is picked; this is the entry tap.
    trackAnalyticsEvent("review_cta_tapped", { stall_id: venue.id, source_screen: "StallDetail" });
    const composer = { screen: "ReviewMain" as const, params: { venueId: venue.id } };
    // A guest goes straight on to the composer after signing in, not back to this page.
    if (
      !requireAccount("Sign in to review this stall.", { name: "ReviewStack", params: composer })
    ) {
      return;
    }
    navigation.navigate("ReviewStack", composer);
  };

  const recordTap = (
    eventType: "direction_tap" | "contact_tap" | "social_link_tap",
    metadata?: Record<string, string>,
  ) => {
    void getHungryService().discovery.recordMerchantActionEvent({
      eventType,
      venueId: venue.id,
      userId: isAuthenticated ? profile.id : undefined,
      metadata,
    });
  };

  const openStallMaps = () => {
    if (!venue) return;
    trackAnalyticsEvent("directions_opened", { stall_id: venue.id, source: "stall_detail" });
    recordTap("direction_tap");
    recordStallSignal(venue.id, "directions");
    // Searches Google Maps by name + building + postcode so it lands on the stall's listing;
    // the map pin is used only when the stall has no building or address to search by.
    void openTrustedMapsUrl(
      buildStallMapsUrl(
        {
          name: venue.name,
          buildingName: buildingLocation.name,
          address: buildingLocation.address,
          postalCode: buildingLocation.postalCode,
        },
        stallPin,
      ),
    );
  };

  const copyStallName = async () => {
    if (!venue) return;
    try {
      await Clipboard.setStringAsync(venue.name);
      showToast({ message: "Copied", tone: "success", duration: 1500 });
    } catch (error) {
      reportStallError(error, "copy_stall_name");
      showToast({ message: "Couldn't copy. Try again.", tone: "error" });
    }
  };

  const openMerchantContact = (kind: "phone" | "email", value: string) => {
    recordTap("contact_tap", { channel: kind });
    void openMerchantProfileLink(kind, value);
  };

  const openMerchantWebLink = (platform: string, url: string) => {
    recordTap("social_link_tap", { platform });
    void openMerchantProfileLink("web", url);
  };

  // The scroll offset at which the next batch of menu items is wanted, for the UI-thread handler.
  const syncMenuLoadAt = () => {
    const body = contentBodyLayoutRef.current;
    const menu = menuSectionLayoutRef.current;
    if (!body || !menu) return;
    menuLoadAt.value = body.y + menu.y + menu.height - MENU_LOAD_THRESHOLD_PX;
    // Re-check on the next scroll event against the new end of the menu.
    nearMenuEnd.value = false;
  };

  const handleContentBodyLayout = (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    contentBodyLayoutRef.current = { y, height };
    syncMenuLoadAt();
    headerLayout(staleVenue);
  };

  const handleReviewsSectionLayout = (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    reviewsSectionLayoutRef.current = { y, height };
  };

  const scrollToOverview = () => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const scrollToMenu = () => {
    const offset = sectionScrollOffset(
      contentBodyLayoutRef.current,
      menuSectionLayoutRef.current,
      insets.top + 60,
    );
    if (offset !== undefined) scrollRef.current?.scrollTo({ y: offset, animated: true });
  };

  const scrollToReviews = () => {
    const offset = sectionScrollOffset(
      contentBodyLayoutRef.current,
      reviewsSectionLayoutRef.current,
      insets.top + 60,
    );
    if (offset !== undefined) scrollRef.current?.scrollTo({ y: offset, animated: true });
  };

  const handleMenuSectionLayout = (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    menuSectionLayoutRef.current = { y, height };
    syncMenuLoadAt();
    if (menuStatus === "ready") menuLayout(dishes.length === 0, staleMenu);
  };

  // Called from the scroll handler when the diner nears the end of the loaded menu.
  loadMoreMenuItemsRef.current = () => {
    if (!hasMoreMenuItems && menuNextCursor && menuPageStatus === "idle") {
      setMenuPageRequested(true);
    }
    if (!hasMoreMenuItems) return;
    setVisibleMenuItemCount((current) =>
      current !== visibleMenuItemCount
        ? current
        : Math.min(current + MENU_ITEM_BATCH_SIZE, filteredMenuDishes.length),
    );
  };

  // The merchant "share" counts a completed share, not an opened sheet.
  const recordMerchantShare = () => {
    recordStallSignal(venue.id, "share");
    void getHungryService().discovery.recordMerchantActionEvent({
      eventType: "share",
      venueId: venue.id,
      dishId: leadDish?.id,
      userId: isAuthenticated ? profile.id : undefined,
    });
  };

  const openShareSheet = () => {
    if (!venue) {
      return;
    }

    // The pager's first photo (owner cover or stall photo) beats the first dish's photo.
    setActiveShareReview({
      ...shareReviewTarget,
      imageUrl: heroPhotos[0] ?? shareReviewTarget.imageUrl,
    });
    requestAnimationFrame(() => {
      shareSheetRef.current?.present();
    });
  };

  const openMenuDish = (activeDish: DishDetail) => {
    trackAnalyticsEvent("stall_menu_dish_opened", {
      stall_id: venue.id,
      dish_id: activeDish.id,
      menu_category: activeMenuCategory,
    });
    void getHungryService().discovery.recordMerchantActionEvent({
      eventType: "menu_view",
      venueId: venue.id,
      dishId: activeDish.id,
      userId: isAuthenticated ? profile.id : undefined,
    });
    navigation.navigate("DishDetail", {
      dishId: activeDish.id,
      source: "stall_menu",
      prefill: dishPrefillFrom({ ...activeDish, venueName: venue.name }),
    });
  };

  const handleClaimThisStall = async () => {
    if (isSubmittingClaim) return;
    if (!requireAuthForProtectedAction("Sign in before claiming this stall.")) {
      return;
    }

    setIsSubmittingClaim(true);
    try {
      const result = await submitClaimFromStall({
        profileId: profile.id,
        venueId: venue.id,
        buildingId: venue.buildingId,
        displayName: profile.displayName,
        email: profile.email || undefined,
        isAuthenticated,
        service: getHungryService(),
        localSingleClaimGuardEnabled: getServiceProvider().mode !== "supabase",
        devFallbackEnabled: getServiceProvider().mode !== "supabase",
      });

      if (result.status === "needs_auth") {
        // The session ended while the page was open: open sign-in and come back to this stall.
        setReturnRoute({ name: "StallDetail", params: { venueId: venue.id } });
        openSignInPrompt({ title: "Sign in before claiming this stall" });
      } else if (result.status === "created") {
        setIsClaimPending(true);
        setClaimStatus("submitted");
        showToast({
          message: "Claim interest submitted. We will follow up with verification details.",
          tone: "success",
        });
      } else if (result.status === "already_exists") {
        setIsClaimPending(true);
        // Without a known status the disabled button would still read "Claim this stall".
        setClaimStatus((current) => (current === "none" ? "submitted" : current));
        showToast({
          message: `You have already submitted a claim for ${venue.name}.`,
          tone: "info",
        });
      } else {
        showToast({
          message: "Unable to submit claim right now. Please try again.",
          tone: "error",
        });
      }
    } finally {
      setIsSubmittingClaim(false);
    }
  };

  return (
    <FeedErrorBoundary
      title="Stall details unavailable"
      body="Couldn't load this stall — try again."
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }} edges={["left", "right"]}>
        <View style={{ flex: 1 }}>
          {/* Back and Share come first in the tree so screen readers reach them first. The
              wrapper's zIndex/elevation keeps them above the hero photo on iOS and web (a later
              sibling draws on top); box-none lets taps between the buttons reach the photo.
              Once the photo has faded, a bar with the stall name fades in behind them. */}
          <DetailCollapsingHeader
            scrollY={heroScrollY}
            heroHeight={headerFadeHeight}
            title={displayName}
            onBack={goBackOrHome}
            onShare={showDeferredDetailControls ? openShareSheet : undefined}
            shareLabel="Share stall"
            shareIcon={ShareSymbol}
            chromeTestID="stall-detail-top-chrome"
          />
          <Animated.ScrollView
            ref={scrollRef as never}
            showsVerticalScrollIndicator={false}
            onScroll={onScroll}
            scrollEventThrottle={16}
            contentContainerStyle={{
              paddingBottom:
                Math.max(insets.bottom, spacing[3]) + DETAIL_ACTION_BAR_CLEARANCE + spacing[4],
            }}
          >
            {/* Hero: swipeable photos (owner cover, stall, dishes, reviews). With none there is no
                hero: a gap for Back and Share, then the compact header below. */}
            <DetailHeroFade scrollY={heroScrollY} height={heroHeight}>
              {hasPhotos ? (
                <PhotoPager
                  photos={heroPhotos}
                  width={screenWidth}
                  height={heroHeight}
                  subject={displayName}
                  autoScroll
                  onLeadImageDisplay={imageDisplayed}
                  fallback={heroFallback}
                >
                  {/* White fade at the foot of the photo, into the page. */}
                  <LinearGradient
                    colors={[palette.detailHeroGradientStart, palette.bg]}
                    pointerEvents="none"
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
                heroFallback
              )}
            </DetailHeroFade>

            <View
              onLayout={handleContentBodyLayout}
              style={{
                gap: spacing[5],
                paddingHorizontal: spacing[4],
                paddingTop: spacing[4],
              }}
            >
              {/* Header Content */}
              <View style={{ gap: spacing[3] }}>
                <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[3] }}>
                  {/* The logo beside the name only when the photo above is a photo; the brand band
                      already shows the logo or initials when there is none. */}
                  {hasPhotos && sanitizeCatalogImageUrl(venue.logoUrl) ? (
                    <StallLogoMark
                      logoUrl={sanitizeCatalogImageUrl(venue.logoUrl)}
                      name={displayName}
                    />
                  ) : null}
                  <View style={{ flex: 1, gap: spacing[1] }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${venue.name}, copy stall name`}
                      accessibilityHint="Copies the stall name"
                      onPress={() => void copyStallName()}
                    >
                      <AppText variant="h1">{displayName}</AppText>
                    </Pressable>
                    {/* Centre and distance; a tap opens Directions. */}
                    {subtitle ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Directions to ${displayName}, ${[unitLabel, subtitle].filter(Boolean).join(", ")}`}
                        accessibilityHint="Opens the stall in Google Maps"
                        onPress={openStallMaps}
                        // The line is 26pt tall; the slop brings the target to 44pt+ (round six).
                        hitSlop={{ bottom: 10, top: 10 }}
                      >
                        <AppText variant="bodySmall" tone="secondary">
                          {subtitle}
                        </AppText>
                      </Pressable>
                    ) : null}
                  </View>
                </View>

                {/* Compact pill metadata row: unit, price band, saved count */}
                {unitLabel || priceBand || savedCountLabel || isHalalStall ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}>
                    {merchantProfile?.isVerified ? (
                      <View
                        testID="stall-verified-owner-badge"
                        style={{
                          alignItems: "center",
                          backgroundColor: palette.successSoft,
                          borderRadius: radii.pill,
                          flexDirection: "row",
                          gap: spacing[1],
                          paddingHorizontal: spacing[3],
                          paddingVertical: spacing[1],
                        }}
                      >
                        <AppSymbol name="done" size={12} color={palette.successText} />
                        <AppText
                          variant="micro"
                          style={{ color: palette.successText, fontWeight: "700" }}
                        >
                          Verified owner
                        </AppText>
                      </View>
                    ) : null}
                    {isHalalStall ? (
                      <View testID="stall-halal-tag">
                        <HalalStatusTag status="yes" />
                      </View>
                    ) : null}
                    {unitLabel ? (
                      <View
                        style={{
                          backgroundColor: palette.orangeLight,
                          borderRadius: radii.pill,
                          paddingHorizontal: spacing[3],
                          paddingVertical: spacing[1],
                        }}
                      >
                        <AppText
                          variant="micro"
                          tone="accent"
                          style={{ fontWeight: "700" }}
                          testID="stall-prominent-unit"
                        >
                          {unitLabel}
                        </AppText>
                      </View>
                    ) : null}
                    {priceBand ? (
                      <View
                        style={{
                          backgroundColor: palette.bgSoft,
                          borderRadius: radii.pill,
                          paddingHorizontal: spacing[3],
                          paddingVertical: spacing[1],
                        }}
                      >
                        <AppText variant="price" tone="secondary">
                          {priceBand}
                        </AppText>
                      </View>
                    ) : null}
                    {savedCountLabel ? (
                      <View
                        accessible
                        accessibilityLabel={savedCountLabel}
                        style={{
                          alignItems: "center",
                          backgroundColor: palette.bgSoft,
                          borderRadius: radii.pill,
                          flexDirection: "row",
                          gap: spacing[1],
                          paddingHorizontal: spacing[3],
                          paddingVertical: spacing[1],
                        }}
                      >
                        <SavedCountSymbol color={palette.textSecondary} size={13} />
                        <AppText variant="micro" tone="secondary" style={{ fontWeight: "600" }}>
                          {savedCountLabel}
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {staleVenue ? (
                  <View style={{ alignItems: "flex-start", gap: spacing[1] }}>
                    <AppText variant="bodySmall" tone="secondary">
                      Showing recently loaded stall details.
                    </AppText>
                    <Button
                      label="Retry stall details"
                      variant="secondary"
                      size="sm"
                      fullWidth={false}
                      loading={!hasLoadedVenueDetail}
                      onPress={() => setVenueReloadKey((key) => key + 1)}
                    />
                  </View>
                ) : null}

                {/* 2-up Bento summary tiles (Rating + Open/Hours), Apple Maps / Dolores Park style */}
                <Animated.View
                  layout={
                    reduceMotion ? undefined : LinearTransition.duration(240).easing(EASE_OUT)
                  }
                  style={{ flexDirection: hoursExpanded ? "column" : "row", gap: spacing[3] }}
                >
                  {ratingSummary ? (
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel={`Rated ${ratingSummary.rating.toFixed(1)} out of 5 from ${ratingSummary.reviewCount} dish ${ratingSummary.reviewCount === 1 ? "rating" : "ratings"}`}
                      accessibilityHint={
                        showDeferredDetailControls ? "Scrolls to the reviews" : undefined
                      }
                      disabled={!showDeferredDetailControls}
                      onPress={scrollToReviews}
                      style={[
                        {
                          backgroundColor: palette.bgSoft,
                          borderColor: palette.border,
                          borderRadius: radii.xl,
                          borderWidth: StyleSheet.hairlineWidth,
                          flex: hoursExpanded ? undefined : 1,
                          gap: spacing[1],
                          justifyContent: "center",
                          minHeight: 84,
                          padding: spacing[3],
                        },
                        componentCornerCurve,
                      ]}
                    >
                      <RatingSummary
                        rating={ratingSummary.rating}
                        count={ratingSummary.reviewCount}
                        noun="dish rating"
                      />
                    </PressableScale>
                  ) : null}

                  <Animated.View
                    layout={
                      reduceMotion ? undefined : LinearTransition.duration(240).easing(EASE_OUT)
                    }
                    style={[
                      {
                        backgroundColor: palette.bgSoft,
                        borderColor: palette.border,
                        borderRadius: radii.xl,
                        borderWidth: StyleSheet.hairlineWidth,
                        flex: hoursExpanded ? undefined : ratingSummary ? 1.25 : 1,
                        gap: spacing[1],
                        justifyContent: "space-between",
                        minHeight: 84,
                        padding: spacing[3],
                      },
                      componentCornerCurve,
                    ]}
                  >
                    {stallIsEmpty ? (
                      <AppText variant="micro" tone="muted">
                        Opening hours
                      </AppText>
                    ) : null}
                    {hoursExpandable ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Opening hours, ${operatingStatusLabel}`}
                        accessibilityHint={
                          hoursExpanded ? "Hides the week" : "Shows every day's hours"
                        }
                        accessibilityState={{ expanded: hoursExpanded }}
                        onPress={() => setHoursExpanded((open) => !open)}
                        hitSlop={{ bottom: 10, top: 10 }}
                        style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
                      >
                        {hoursHeader}
                      </Pressable>
                    ) : (
                      <View
                        accessible
                        accessibilityLabel={`Opening hours, ${operatingStatusLabel}`}
                      >
                        {hoursHeader}
                      </View>
                    )}
                    {!staleVenue && openInfo.todayRows.length > 0 ? (
                      <AppText variant="micro" tone="secondary" numberOfLines={2}>
                        {openInfo.todayRows[0].label}: {openInfo.todayRows[0].text}
                      </AppText>
                    ) : null}
                    {hoursExpanded ? (
                      <Animated.View
                        entering={reduceMotion ? undefined : FadeIn.duration(200)}
                        exiting={reduceMotion ? undefined : FadeOut.duration(140)}
                        style={{
                          borderTopColor: palette.border,
                          borderTopWidth: StyleSheet.hairlineWidth,
                          gap: spacing[2],
                          marginTop: spacing[2],
                          paddingTop: spacing[3],
                        }}
                      >
                        {hoursRows.map((row) => {
                          const isToday =
                            !staleVenue &&
                            openInfo.todayRows.some((today) => today.label === row.label);
                          return (
                            <View
                              key={`${row.label}-${row.text}`}
                              accessible
                              accessibilityLabel={`${row.label}, ${row.text}`}
                              style={{
                                flexDirection: "row",
                                justifyContent: "space-between",
                              }}
                            >
                              <AppText
                                variant={isToday ? "bodySmallBold" : "bodySmall"}
                                tone={isToday ? "default" : "secondary"}
                              >
                                {row.label}
                              </AppText>
                              <AppText
                                variant={isToday ? "bodySmallBold" : "bodySmall"}
                                tone={isToday ? "default" : "secondary"}
                              >
                                {row.text}
                              </AppText>
                            </View>
                          );
                        })}
                      </Animated.View>
                    ) : null}
                  </Animated.View>
                </Animated.View>

                {/* Only when the hours card does not already say it. */}
                {!staleVenue && openInfo.extraNotice ? (
                  <AppText variant="bodySmall" tone="secondary">
                    {openInfo.extraNotice}
                  </AppText>
                ) : null}

                {/* Circular Quick-Action Row (Dolores Park / Apple Maps style) */}
                {!stallIsEmpty ? (
                  <View
                    style={{
                      flexDirection: "row",
                      gap: spacing[2],
                      justifyContent: "space-around",
                      paddingTop: spacing[1],
                    }}
                  >
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel={`Get directions to ${displayName}`}
                      onPress={openStallMaps}
                      style={{ alignItems: "center", gap: spacing[1.5], minWidth: 64 }}
                    >
                      <View
                        style={{
                          alignItems: "center",
                          backgroundColor: palette.orangeLight,
                          borderRadius: radii.pill,
                          height: 46,
                          justifyContent: "center",
                          width: 46,
                        }}
                      >
                        <DirectionsSymbol color={palette.orange} size={20} />
                      </View>
                      <AppText variant="micro" tone="secondary" style={{ fontWeight: "600" }}>
                        Directions
                      </AppText>
                    </PressableScale>

                    {merchantProfile?.contactPhone ? (
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel={`Call ${displayName} on ${formatSgPhone(merchantProfile.contactPhone)}`}
                        onPress={() =>
                          openMerchantContact("phone", merchantProfile.contactPhone ?? "")
                        }
                        style={{ alignItems: "center", gap: spacing[1.5], minWidth: 64 }}
                      >
                        <View
                          style={{
                            alignItems: "center",
                            backgroundColor: palette.bgSoft,
                            borderColor: palette.border,
                            borderRadius: radii.pill,
                            borderWidth: StyleSheet.hairlineWidth,
                            height: 46,
                            justifyContent: "center",
                            width: 46,
                          }}
                        >
                          <PhoneSymbol color={palette.text} size={19} />
                        </View>
                        <AppText variant="micro" tone="secondary" style={{ fontWeight: "600" }}>
                          Call
                        </AppText>
                      </PressableScale>
                    ) : null}

                    {websiteLink ? (
                      <PressableScale
                        accessibilityRole="link"
                        accessibilityLabel={`Open ${displayName} website`}
                        onPress={() => openMerchantWebLink(websiteLink.platform, websiteLink.url)}
                        style={{ alignItems: "center", gap: spacing[1.5], minWidth: 64 }}
                      >
                        <View
                          style={{
                            alignItems: "center",
                            backgroundColor: palette.bgSoft,
                            borderColor: palette.border,
                            borderRadius: radii.pill,
                            borderWidth: StyleSheet.hairlineWidth,
                            height: 46,
                            justifyContent: "center",
                            width: 46,
                          }}
                        >
                          <WebsiteSymbol color={palette.text} size={19} />
                        </View>
                        <AppText variant="micro" tone="secondary" style={{ fontWeight: "600" }}>
                          Website
                        </AppText>
                      </PressableScale>
                    ) : null}

                    {instagramLink ? (
                      <PressableScale
                        accessibilityRole="link"
                        accessibilityLabel={`Open ${displayName} on Instagram`}
                        onPress={() =>
                          openMerchantWebLink(instagramLink.platform, instagramLink.url)
                        }
                        style={{ alignItems: "center", gap: spacing[1.5], minWidth: 64 }}
                      >
                        <View
                          style={{
                            alignItems: "center",
                            backgroundColor: palette.bgSoft,
                            borderColor: palette.border,
                            borderRadius: radii.pill,
                            borderWidth: StyleSheet.hairlineWidth,
                            height: 46,
                            justifyContent: "center",
                            width: 46,
                          }}
                        >
                          <AppSymbol name="camera" color={palette.text} size={19} />
                        </View>
                        <AppText variant="micro" tone="secondary" style={{ fontWeight: "600" }}>
                          Instagram
                        </AppText>
                      </PressableScale>
                    ) : null}

                    {facebookLink ? (
                      <PressableScale
                        accessibilityRole="link"
                        accessibilityLabel={`Open ${displayName} on Facebook`}
                        onPress={() => openMerchantWebLink(facebookLink.platform, facebookLink.url)}
                        style={{ alignItems: "center", gap: spacing[1.5], minWidth: 64 }}
                      >
                        <View
                          style={{
                            alignItems: "center",
                            backgroundColor: palette.bgSoft,
                            borderColor: palette.border,
                            borderRadius: radii.pill,
                            borderWidth: StyleSheet.hairlineWidth,
                            height: 46,
                            justifyContent: "center",
                            width: 46,
                          }}
                        >
                          <AppSymbol name="share" color={palette.text} size={19} />
                        </View>
                        <AppText variant="micro" tone="secondary" style={{ fontWeight: "600" }}>
                          Facebook
                        </AppText>
                      </PressableScale>
                    ) : null}

                    {merchantProfile?.contactEmail ? (
                      <PressableScale
                        accessibilityRole="link"
                        accessibilityLabel={`Email ${displayName}`}
                        onPress={() =>
                          openMerchantContact("email", merchantProfile.contactEmail ?? "")
                        }
                        style={{ alignItems: "center", gap: spacing[1.5], minWidth: 64 }}
                      >
                        <View
                          style={{
                            alignItems: "center",
                            backgroundColor: palette.bgSoft,
                            borderColor: palette.border,
                            borderRadius: radii.pill,
                            borderWidth: StyleSheet.hairlineWidth,
                            height: 46,
                            justifyContent: "center",
                            width: 46,
                          }}
                        >
                          <EmailSymbol color={palette.text} size={19} />
                        </View>
                        <AppText variant="micro" tone="secondary" style={{ fontWeight: "600" }}>
                          Email
                        </AppText>
                      </PressableScale>
                    ) : null}

                    {showDeferredDetailControls ? (
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel={`Share ${displayName}`}
                        onPress={openShareSheet}
                        style={{ alignItems: "center", gap: spacing[1.5], minWidth: 64 }}
                      >
                        <View
                          style={{
                            alignItems: "center",
                            backgroundColor: palette.bgSoft,
                            borderColor: palette.border,
                            borderRadius: radii.pill,
                            borderWidth: StyleSheet.hairlineWidth,
                            height: 46,
                            justifyContent: "center",
                            width: 46,
                          }}
                        >
                          <ShareSymbol color={palette.text} size={19} />
                        </View>
                        <AppText variant="micro" tone="secondary" style={{ fontWeight: "600" }}>
                          Share
                        </AppText>
                      </PressableScale>
                    ) : null}
                  </View>
                ) : null}

                {/* Segmented Liquid Glass Jump Pills (Overview / Menu / Reviews) */}
                {!stallIsEmpty ? (
                  <SegmentedPillControl
                    glass
                    options={[
                      { value: "overview", label: "Overview" },
                      { value: "menu", label: isFoodDirectory ? "Stalls" : "Menu" },
                      ...(showDeferredDetailControls
                        ? [{ value: "reviews" as const, label: "Reviews" }]
                        : []),
                    ]}
                    value={activeJumpTab}
                    onChange={(tab) => {
                      setActiveJumpTab(tab);
                      if (tab === "overview") scrollToOverview();
                      else if (tab === "menu") scrollToMenu();
                      else if (tab === "reviews") scrollToReviews();
                    }}
                  />
                ) : null}
              </View>

              {/* Compact About & Location card (only when there is info or empty-stall actions) */}
              {stallIsEmpty ||
              merchantProfile?.description ||
              streetAddress ||
              (showDeferredDetailControls && isAuthenticated && visited) ? (
                <View
                  style={[
                    {
                      backgroundColor: palette.bgSoft,
                      borderColor: palette.border,
                      borderRadius: radii.xl,
                      borderWidth: StyleSheet.hairlineWidth,
                      gap: spacing[3],
                      padding: spacing[4],
                    },
                    componentCornerCurve,
                  ]}
                >
                  {stallIsEmpty ? (
                    <Button label="Directions" variant="secondary" onPress={openStallMaps} />
                  ) : null}
                  {!stallIsEmpty && merchantProfile?.description ? (
                    <AppText variant="body" tone="secondary">
                      {merchantProfile.description}
                    </AppText>
                  ) : null}
                  {showDeferredDetailControls && isAuthenticated && visited ? (
                    <Button
                      label="Check in again"
                      variant="secondary"
                      loading={isCheckingIn}
                      onPress={() => void checkInAgain()}
                    />
                  ) : null}
                  {stallIsEmpty && FEATURE_FLAGS.reviewCreationEnabled ? (
                    <Button
                      label="Add a dish you ate here"
                      onPress={openWriteReview}
                      testID="stall-empty-add-dish"
                    />
                  ) : null}
                  {FEATURE_FLAGS.foodPortfolioEnabled && !stallIsEmpty ? (
                    <Button
                      label="Add a dish here"
                      variant="secondary"
                      onPress={() => openWriteReview()}
                      testID="stall-add-dish-here"
                    />
                  ) : null}
                  {/* The header names the centre and unit; this adds the street and postcode. */}
                  {streetAddress ? (
                    <View
                      style={{
                        ...(merchantProfile?.description || stallIsEmpty
                          ? {
                              borderTopColor: palette.border,
                              borderTopWidth: StyleSheet.hairlineWidth,
                              paddingTop: spacing[3],
                            }
                          : {}),
                        gap: spacing[1],
                      }}
                    >
                      <AppText variant="micro" tone="muted" style={{ fontWeight: "700" }}>
                        Address
                      </AppText>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Open maps for ${streetAddress}`}
                        accessibilityHint="Opens the stall in Google Maps"
                        onPress={openStallMaps}
                        style={({ pressed }) => [
                          { minHeight: 44, justifyContent: "center", opacity: pressed ? 0.75 : 1 },
                        ]}
                      >
                        <AppText variant="bodySmall" tone="secondary">
                          {streetAddress}
                        </AppText>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ) : null}
              {otherOutlets.length > 0 ? (
                <View style={{ gap: spacing[2.5] }} testID="stall-other-outlets">
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <AppText variant="h3" accessibilityRole="header">
                      Other outlets
                    </AppText>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`See all ${otherOutlets.length} other outlets`}
                      hitSlop={8}
                      onPress={() => setAllOutletsOpen(true)}
                      style={({ pressed }) => ({
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 2,
                        minHeight: 36,
                        opacity: pressed ? 0.72 : 1,
                      })}
                    >
                      <AppText
                        variant="micro"
                        style={{ color: palette.orangeText, fontWeight: "700" }}
                      >
                        {`${otherOutlets.length} more`}
                      </AppText>
                      <ChevronRightSymbol color={palette.orangeText} size={14} />
                    </Pressable>
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ marginHorizontal: -spacing[4] }}
                    contentContainerStyle={{ gap: spacing[2.5], paddingHorizontal: spacing[4] }}
                  >
                    {otherOutlets.slice(0, 12).map((outlet) => {
                      const outletLabel = outlet.buildingName || toDisplayName(outlet.name);
                      const distanceLabel =
                        typeof outlet.distanceMeters === "number" &&
                        Number.isFinite(outlet.distanceMeters)
                          ? outlet.distanceMeters < 1000
                            ? `${Math.round(outlet.distanceMeters)} m`
                            : `${(outlet.distanceMeters / 1000).toFixed(1)} km`
                          : undefined;
                      const metaParts = [outlet.unitNumber, distanceLabel].filter(Boolean);
                      return (
                        <PressableScale
                          key={outlet.id}
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${toDisplayName(outlet.name)}${outlet.buildingName ? ` at ${outlet.buildingName}` : ""}`}
                          haptic
                          onPress={() => navigation.push("StallDetail", { venueId: outlet.id })}
                          style={{ width: 196 }}
                        >
                          <GlassSurface
                            variant="regular"
                            borderRadius={radii.lg}
                            contentStyle={{ padding: spacing[3], gap: spacing[1] }}
                          >
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: spacing[2],
                              }}
                            >
                              <AppText
                                variant="bodySmallBold"
                                numberOfLines={1}
                                style={{ flex: 1 }}
                              >
                                {outletLabel}
                              </AppText>
                              <ChevronRightSymbol color={palette.textMuted} size={14} />
                            </View>
                            {metaParts.length > 0 ? (
                              <AppText variant="micro" tone="secondary" numberOfLines={1}>
                                {metaParts.join(" · ")}
                              </AppText>
                            ) : null}
                            {typeof outlet.isOpen === "boolean" ? (
                              <AppText
                                variant="micro"
                                style={{
                                  color: outlet.isOpen ? palette.success : palette.textMuted,
                                  fontWeight: "600",
                                }}
                              >
                                {outlet.isOpen ? "Open" : "Closed"}
                              </AppText>
                            ) : null}
                          </GlassSurface>
                        </PressableScale>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}
              {deliveryLinks.length > 0 ? (
                <View style={{ gap: spacing[2] }}>
                  <AppText variant="bodySmallBold" tone="secondary">
                    Order on
                  </AppText>
                  <DeliveryButtonRow links={deliveryLinks} venueId={venue.id} />
                </View>
              ) : null}
              {/* Menu or Food Directory Stalls */}
              {stallIsEmpty ? (
                <View onLayout={() => menuLayout(true)}>
                  <StallHelpFillCard
                    missing={[
                      "menu",
                      ...(hoursMissing ? (["hours"] as const) : []),
                      ...(reviewsStatus === "ready" && communityReviews.length === 0
                        ? (["reviews"] as const)
                        : []),
                    ]}
                    onAddMenuPhoto={canSubmitMenuPhoto ? promptMenuPhoto : undefined}
                    isAddingMenuPhoto={isSubmittingMenuPhoto}
                    onAddHours={hoursMissing ? openReportHours : undefined}
                  />
                </View>
              ) : isFoodDirectory ? (
                <View onLayout={handleMenuSectionLayout}>
                  <FoodDirectorySection
                    directoryName={venue.name}
                    stalls={directoryStalls}
                    status={directoryStatus}
                    onSelectStall={(targetVenueId) =>
                      navigation.push("StallDetail", { venueId: targetVenueId })
                    }
                    onSuggestStall={() =>
                      navigation.navigate("ReportProblem", {
                        venueId: venue.id,
                        subjectName: venue.name,
                      })
                    }
                  />
                </View>
              ) : (
                <View onLayout={handleMenuSectionLayout} style={{ gap: spacing[4] }}>
                  <View style={{ gap: spacing[1] }}>
                    <View
                      style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        gap: spacing[2],
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <AppText variant="h2">Menu</AppText>
                      {menuStatus === "ready" &&
                      dishes.length > 0 &&
                      (menuCategories.length > 2 || stallDietarySummary.length > 0) ? (
                        <MenuFilterDropdown
                          categories={
                            menuCategories.length > 2 ? menuCategories : [ALL_MENU_CATEGORY]
                          }
                          activeCategory={activeMenuCategory}
                          onCategoryChange={setActiveMenuCategory}
                          allCategory={ALL_MENU_CATEGORY}
                          dietaryOptions={stallDietarySummary}
                          activeDietaryFlags={activeDietaryFlags}
                          onDietaryFlagsChange={setActiveDietaryFlags}
                          resultCount={filteredMenuDishes.length}
                        />
                      ) : null}
                    </View>
                    {menuStatus === "ready" && menuCategories.length > 2 ? (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={{ marginHorizontal: -spacing[4] }}
                        contentContainerStyle={{
                          gap: spacing[2],
                          paddingHorizontal: spacing[4],
                          paddingTop: spacing[1],
                        }}
                        testID="stall-menu-section-pills"
                      >
                        {menuCategories.map((section) => {
                          const selected = section === activeMenuCategory;
                          const label = section === ALL_MENU_CATEGORY ? "All" : section;
                          return (
                            <PressableScale
                              key={section}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              accessibilityLabel={`Menu section ${label}`}
                              haptic
                              onPress={() => setActiveMenuCategory(section)}
                            >
                              <View
                                style={{
                                  minHeight: 34,
                                  paddingHorizontal: spacing[3],
                                  borderRadius: radii.pill,
                                  borderWidth: 1,
                                  borderColor: selected ? palette.orangeControl : palette.border,
                                  backgroundColor: selected ? palette.orangeLight : palette.bgSoft,
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <AppText
                                  variant="micro"
                                  style={{
                                    color: selected ? palette.orangeText : palette.textSecondary,
                                    fontWeight: selected ? "700" : "600",
                                  }}
                                >
                                  {label}
                                </AppText>
                              </View>
                            </PressableScale>
                          );
                        })}
                      </ScrollView>
                    ) : null}
                    {/* A count only says something when the list is filtered or cut off. */}
                    {filteredMenuDishes.length > 0 &&
                    (menuFilterActive || hasMoreMenuItems || Boolean(menuNextCursor)) ? (
                      <AppText variant="bodySmall" tone="secondary">
                        Showing {visibleMenuDishes.length} of {filteredMenuDishes.length}
                        {menuNextCursor ? "+" : ""} items
                      </AppText>
                    ) : null}
                  </View>
                  {staleMenu ? (
                    <View style={{ alignItems: "flex-start", gap: spacing[1] }}>
                      <AppText variant="bodySmall" tone="secondary">
                        {dishes.length > 0
                          ? "Showing recently loaded menu. Current availability is unknown."
                          : "No recently loaded items. Retry for the current menu."}
                      </AppText>
                      <Button
                        label="Retry menu"
                        variant="secondary"
                        size="sm"
                        fullWidth={false}
                        loading={menuRefreshing}
                        onPress={() => setMenuReloadKey((key) => key + 1)}
                      />
                    </View>
                  ) : null}
                  {menuStatus === "loading" ? (
                    <View
                      accessibilityLabel="Loading menu"
                      style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[3] }}
                    >
                      <Skeleton width="45%" height={160} borderRadius={radii.lg} />
                      <Skeleton width="45%" height={160} borderRadius={radii.lg} />
                    </View>
                  ) : menuStatus === "error" ? (
                    <Card style={{ padding: spacing[4], alignItems: "center", gap: spacing[2] }}>
                      <AppText variant="body" tone="secondary" style={{ textAlign: "center" }}>
                        Couldn&apos;t load this stall&apos;s menu.
                      </AppText>
                      <Button
                        label="Retry"
                        variant="secondary"
                        onPress={() => setMenuReloadKey((key) => key + 1)}
                      />
                    </Card>
                  ) : dishes.length > 0 ? (
                    <View style={{ gap: spacing[4] }}>
                      {menuQuery.length > 0 ||
                      dishes.length > MENU_SEARCH_MIN_ITEMS ||
                      (usesStallMenuPages && menuNextCursor) ? (
                        <Input
                          placeholder="Search this menu"
                          value={menuQuery}
                          onChangeText={setMenuQuery}
                          accessibilityLabel="Search this menu"
                          returnKeyType="search"
                          autoCorrect={false}
                        />
                      ) : null}
                      {visibleMenuDishes.length > 0 ? (
                        <Animated.View
                          key={activeMenuCategory}
                          entering={reduceMotion ? undefined : FadeIn.duration(180)}
                        >
                          {groupedVisibleMenuSections ? (
                            <View style={{ gap: spacing[4] }}>
                              {groupedVisibleMenuSections.map((group) => (
                                <View key={group.title} style={{ gap: spacing[2.5] }}>
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "center",
                                      justifyContent: "space-between",
                                    }}
                                  >
                                    <AppText variant="bodyBold" accessibilityRole="header">
                                      {group.title}
                                    </AppText>
                                    <AppText variant="micro" tone="muted">
                                      {group.items.length}
                                    </AppText>
                                  </View>
                                  <View
                                    testID={menuAsList ? "stall-menu-list" : "stall-menu-grid"}
                                    style={
                                      menuAsList
                                        ? [
                                            {
                                              backgroundColor: palette.surface,
                                              borderColor: palette.border,
                                              borderRadius: radii.xl,
                                              borderWidth: StyleSheet.hairlineWidth,
                                              overflow: "hidden",
                                            },
                                            componentCornerCurve,
                                          ]
                                        : {
                                            flexDirection: "row",
                                            flexWrap: "wrap",
                                            gap: spacing[3],
                                          }
                                    }
                                  >
                                    {group.items.map((dish, index) =>
                                      menuAsList ? (
                                        <StallMenuDishRow
                                          key={dish.id}
                                          dish={dish}
                                          onPress={openMenuDish}
                                          likelyMatch={likelyMatchIds.has(dish.id)}
                                        />
                                      ) : (
                                        <StallMenuDishCard
                                          key={dish.id}
                                          dish={dish}
                                          width={
                                            (screenWidth - spacing[4] * 2 - spacing[3]) /
                                            MENU_GRID_COLUMNS
                                          }
                                          isLeftColumn={index % MENU_GRID_COLUMNS === 0}
                                          onPress={openMenuDish}
                                          likelyMatch={likelyMatchIds.has(dish.id)}
                                        />
                                      ),
                                    )}
                                  </View>
                                </View>
                              ))}
                            </View>
                          ) : (
                            <View
                              testID={menuAsList ? "stall-menu-list" : "stall-menu-grid"}
                              style={
                                menuAsList
                                  ? [
                                      {
                                        backgroundColor: palette.surface,
                                        borderColor: palette.border,
                                        borderRadius: radii.xl,
                                        borderWidth: StyleSheet.hairlineWidth,
                                        overflow: "hidden",
                                      },
                                      componentCornerCurve,
                                    ]
                                  : {
                                      flexDirection: "row",
                                      flexWrap: "wrap",
                                      gap: spacing[3],
                                    }
                              }
                            >
                              {visibleMenuDishes.map((dish, index) =>
                                menuAsList ? (
                                  <StallMenuDishRow
                                    key={dish.id}
                                    dish={dish}
                                    onPress={openMenuDish}
                                    likelyMatch={likelyMatchIds.has(dish.id)}
                                  />
                                ) : (
                                  <StallMenuDishCard
                                    key={dish.id}
                                    dish={dish}
                                    width={
                                      (screenWidth - spacing[4] * 2 - spacing[3]) /
                                      MENU_GRID_COLUMNS
                                    }
                                    isLeftColumn={index % MENU_GRID_COLUMNS === 0}
                                    onPress={openMenuDish}
                                    likelyMatch={likelyMatchIds.has(dish.id)}
                                  />
                                ),
                              )}
                            </View>
                          )}
                        </Animated.View>
                      ) : menuNextCursor && menuPageStatus !== "error" ? (
                        <Skeleton width="100%" height={72} borderRadius={radii.lg} />
                      ) : (
                        <Card style={{ padding: spacing[4], alignItems: "center" }}>
                          <AppText variant="body" tone="secondary" style={{ textAlign: "center" }}>
                            {trimmedMenuQuery
                              ? `No dishes match "${menuQuery.trim()}".`
                              : activeDietaryFlags.length > 0
                                ? "No dishes here match those filters."
                                : "No items in this category yet."}
                          </AppText>
                        </Card>
                      )}
                      {menuPageStatus === "error" ? (
                        <Card
                          style={{ padding: spacing[4], alignItems: "center", gap: spacing[2] }}
                        >
                          <AppText variant="body" tone="secondary" style={{ textAlign: "center" }}>
                            Couldn&apos;t load the rest of the menu.
                          </AppText>
                          <Button
                            label="Retry"
                            variant="secondary"
                            onPress={() => {
                              setMenuPageRequested(true);
                              setMenuPageStatus("idle");
                            }}
                          />
                        </Card>
                      ) : null}
                    </View>
                  ) : !staleMenu ? (
                    <Card style={{ padding: spacing[4], alignItems: "center" }}>
                      <AppText
                        variant="body"
                        tone="secondary"
                        style={{ textAlign: "center", marginBottom: spacing[2] }}
                      >
                        No menu available for this stall yet.
                      </AppText>
                      {/* Uploads a menu photo for the team to add the menu from. */}
                      {showDeferredDetailControls && canSubmitMenuPhoto ? (
                        <Button
                          label={isSubmittingMenuPhoto ? "Uploading..." : "Add a menu/stall photo"}
                          variant="secondary"
                          disabled={isSubmittingMenuPhoto}
                          onPress={promptMenuPhoto}
                        />
                      ) : null}
                    </Card>
                  ) : null}
                </View>
              )}
              {showDeferredDetailControls && activePromotions.length > 0 ? (
                <View style={{ gap: spacing[3] }}>
                  <AppText variant="h2">Active promotions</AppText>
                  {activePromotions.map((promotion) => (
                    <CustomerPromotionCard
                      key={promotion.id}
                      promotion={promotion}
                      onPress={
                        promotion.targetDishId
                          ? () => {
                              void getHungryService().discovery.recordMerchantActionEvent({
                                eventType: "promotion_click",
                                promotionId: promotion.id,
                                venueId: venue.id,
                                dishId: promotion.targetDishId,
                                userId: isAuthenticated ? profile.id : undefined,
                              });
                              navigation.navigate("DishDetail", {
                                dishId: promotion.targetDishId,
                                source: "stall_promotion",
                              });
                            }
                          : undefined
                      }
                    />
                  ))}
                </View>
              ) : null}
              {showDeferredDetailControls ? (
                <PopularVisitorsSection venueId={venue.id} horizontalPadding={0} />
              ) : null}
              {/* People you follow who posted here: opens their dishes from this stall. */}
              {showDeferredDetailControls && FEATURE_FLAGS.foodPortfolioEnabled ? (
                <FollowsPostedHere
                  venueId={venue.id}
                  enabled={isAuthenticated && followedCount > 0}
                  onOpen={() =>
                    navigation.navigate("FollowingFeed", {
                      venueId: venue.id,
                      venueName: displayName,
                    })
                  }
                />
              ) : null}
              {/* Reviews */}
              {/* Reading reviews does not depend on whether writing them is switched on. */}
              {showDeferredDetailControls && (!stallIsEmpty || communityReviews.length > 0) ? (
                <View onLayout={handleReviewsSectionLayout} style={{ gap: spacing[4] }}>
                  <AppText variant="h2">Reviews</AppText>
                  {FEATURE_FLAGS.reviewCreationEnabled && !stallIsEmpty ? (
                    <Button
                      label="Write a review"
                      onPress={openWriteReview}
                      variant="secondary"
                      testID="stall-inline-review"
                    />
                  ) : null}
                  {reviewsStatus === "loading" ? (
                    <Skeleton width="100%" height={72} borderRadius={radii.lg} />
                  ) : reviewsStatus === "error" ? (
                    <Card style={{ padding: spacing[4], alignItems: "center", gap: spacing[2] }}>
                      <AppText variant="body" tone="secondary" style={{ textAlign: "center" }}>
                        Couldn&apos;t load reviews for this stall.
                      </AppText>
                      <Button
                        label="Retry"
                        variant="secondary"
                        onPress={() => setReviewsReloadKey((key) => key + 1)}
                      />
                    </Card>
                  ) : communityReviews.length > 0 ? (
                    <>
                      {stallReviewPhotos.length > 0 ? (
                        <View style={{ gap: spacing[2] }}>
                          <AppText variant="bodySmall" style={{ fontWeight: "800" }}>
                            Photos from reviews
                          </AppText>
                          <ReviewPhotoStrip
                            photos={stallReviewPhotos}
                            subject={`${displayName}, from reviews`}
                            size={96}
                            bleedHorizontal={spacing[4]}
                          />
                        </View>
                      ) : null}
                      {communityReviews.map((review) => {
                        const isOwn = isOwnReview(review, isAuthenticated ? profile.id : undefined);
                        const removeReview = () =>
                          setReviewEntries((current) =>
                            current.filter((entry) => entry.review.id !== review.reviewId),
                          );
                        return (
                          <StallReviewCard
                            key={review.id}
                            review={review}
                            venueId={venue.id}
                            isOwn={isOwn}
                            followable={peopleLinksEnabled()}
                            onOpenAuthor={() =>
                              navigation.navigate("UserProfile", {
                                authorId: review.authorId,
                                authorName: review.authorName,
                                authorAvatarUrl: review.avatarUrl,
                              })
                            }
                            onOpenDish={() =>
                              navigation.navigate("DishDetail", {
                                dishId: review.dishId,
                                source: "stall_review",
                              })
                            }
                            onUpdated={(patch) =>
                              setReviewEntries((current) =>
                                current.map((entry) =>
                                  entry.review.id === review.reviewId
                                    ? { ...entry, review: { ...entry.review, ...patch } }
                                    : entry,
                                ),
                              )
                            }
                            onRemoved={removeReview}
                          />
                        );
                      })}
                      {hasMoreReviews ? (
                        <Button
                          label="See more reviews"
                          variant="secondary"
                          loading={isLoadingMoreReviews}
                          onPress={loadMoreReviews}
                        />
                      ) : null}
                    </>
                  ) : (
                    <EmptyState
                      title="No community reviews yet"
                      body={
                        FEATURE_FLAGS.reviewCreationEnabled
                          ? "Be the first to review this stall."
                          : "Reviews for this stall will show here."
                      }
                      icon={<ReviewBubblesIllustration testID="stall-reviews-empty-art" />}
                    />
                  )}
                </View>
              ) : null}
              {/* Keep the ownership action a quiet text row. */}
              {showDeferredDetailControls &&
              FEATURE_FLAGS.merchantClaimCtaEnabled &&
              !merchantProfile?.isVerified ? (
                <View
                  style={{
                    alignItems: "center",
                    borderColor: palette.border,
                    borderTopWidth: StyleSheet.hairlineWidth,
                    flexDirection: "row",
                    gap: spacing[2],
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      isSubmittingClaim
                        ? "Submitting your claim"
                        : isClaimPending
                          ? CLAIM_STATUS_LABELS[claimStatus]
                          : "Own this stall? Claim it"
                    }
                    accessibilityState={{ disabled: isSubmittingClaim || isClaimPending }}
                    disabled={isSubmittingClaim || isClaimPending}
                    onPress={() => {
                      void handleClaimThisStall();
                    }}
                    style={({ pressed }) => ({
                      alignItems: "center",
                      flex: 1,
                      flexDirection: "row",
                      gap: spacing[2],
                      minHeight: 52,
                      opacity: pressed ? 0.7 : 1,
                    })}
                  >
                    <AppText
                      variant="body"
                      tone={isClaimPending ? "secondary" : "default"}
                      style={{ flex: 1 }}
                    >
                      {isSubmittingClaim
                        ? "Submitting..."
                        : isClaimPending
                          ? CLAIM_STATUS_LABELS[claimStatus]
                          : "Own this stall? Claim it"}
                    </AppText>
                    {isClaimPending ? null : (
                      <ChevronRightSymbol color={palette.textMuted} size={16} />
                    )}
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="View verification process"
                    onPress={() => navigation.navigate("MerchantClaimExplainer")}
                    hitSlop={13}
                  >
                    <HelpSymbol color={palette.orange} size={18} />
                  </Pressable>
                </View>
              ) : null}
              <MoreLikeThisRail
                title="Similar stalls nearby"
                subtitle={`Food that tastes like ${displayName}'s`}
                items={similarStalls}
                mode="stall"
                venueNameOf={(dish) => dish.venueName}
                testID="stall-similar-stalls"
                onOpen={(dish, position) => {
                  trackAnalyticsEvent("more_like_this_opened", {
                    surface: "stall_detail",
                    stall_id: venue.id,
                    target_stall_id: dish.venueId,
                    position,
                  });
                  navigation.push("StallDetail", { venueId: dish.venueId });
                }}
              />
              {activeRefinements ? (
                <>
                  <RelatedStallRail
                    title={`Also at ${buildingLocation.name ?? "this place"}`}
                    stalls={activeRefinements.neighbors}
                    onOpen={(nextVenueId) =>
                      navigation.push("StallDetail", { venueId: nextVenueId })
                    }
                  />
                  <RelatedStallRail
                    title="Start here"
                    stalls={activeRefinements.startHere}
                    onOpen={(nextVenueId) =>
                      navigation.push("StallDetail", { venueId: nextVenueId })
                    }
                  />
                </>
              ) : null}
              <ReportProblemLink venueId={venue.id} subjectName={displayName} />
            </View>
          </Animated.ScrollView>
          {venue ? (
            <StallInteractionBar
              layout="sticky"
              stallId={venue.id}
              userId={profile.id}
              isAuthenticated={isAuthenticated}
              onRequireAuth={(message, action) =>
                requireAccount(
                  message,
                  { name: "StallDetail", params: { venueId: venue.id } },
                  { kind: action === "save" ? "save-stall" : "try-stall", targetId: venue.id },
                )
              }
              onSaved={() =>
                void getHungryService().discovery.recordMerchantActionEvent({
                  eventType: "save",
                  venueId: venue.id,
                  userId: profile.id,
                })
              }
              onDirections={venue ? openStallMaps : undefined}
              hasReviewedDishAtVenue={hasReviewedDishAtVenue}
              onVisited={openVisitedSheet}
              showVisited={showDeferredDetailControls}
              onAddToList={
                showDeferredDetailControls && FEATURE_FLAGS.portfoliosEnabled
                  ? () => void detailSaveActions.addToPortfolio()
                  : undefined
              }
              isAddingToList={detailSaveActions.isAddingToPortfolio}
            />
          ) : null}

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
          {detailSaveActions.saveToListSheet}
          <Modal visible={allOutletsOpen} animationType="none" onRequestClose={closeOutletsModal}>
            <GestureHandlerRootView style={{ flex: 1 }}>
              <GestureDetector gesture={outletsBackSwipeGesture}>
                <View
                  style={{
                    flex: 1,
                    backgroundColor: palette.bg,
                    paddingTop: Math.max(insets.top, spacing[4]),
                    paddingBottom: insets.bottom,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingHorizontal: spacing[4],
                      paddingVertical: spacing[3],
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: palette.border,
                    }}
                  >
                    <AppText variant="h2" accessibilityRole="header">
                      {`Other outlets (${otherOutlets.length})`}
                    </AppText>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Close outlets"
                      onPress={closeOutletsModal}
                      style={{
                        minHeight: 44,
                        minWidth: 44,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <AppSymbol name="close" size={22} color={palette.text} />
                    </Pressable>
                  </View>
                  <View
                    style={{
                      paddingHorizontal: spacing[4],
                      paddingTop: spacing[3],
                      paddingBottom: spacing[1],
                    }}
                  >
                    <InlineSearchField
                      value={outletsQuery}
                      onChangeText={setOutletsQuery}
                      placeholder="Search outlets or malls"
                      accessibilityLabel="Search other outlets"
                    />
                  </View>
                  <FlatList
                    data={filteredOutlets}
                    keyExtractor={(item) => item.id}
                    keyboardShouldPersistTaps="handled"
                    keyboardDismissMode="on-drag"
                    contentContainerStyle={{ padding: spacing[4], gap: spacing[2.5] }}
                    ListEmptyComponent={
                      outletsQuery.trim().length > 0 ? (
                        <EmptyState
                          title="No matching outlets"
                          body="Try another mall, building name, or unit number."
                        />
                      ) : null
                    }
                    renderItem={({ item: outlet }) => {
                      const outletLabel = outlet.buildingName || toDisplayName(outlet.name);
                      const distanceLabel =
                        typeof outlet.distanceMeters === "number" &&
                        Number.isFinite(outlet.distanceMeters)
                          ? outlet.distanceMeters < 1000
                            ? `${Math.round(outlet.distanceMeters)} m`
                            : `${(outlet.distanceMeters / 1000).toFixed(1)} km`
                          : undefined;
                      const metaParts = [outlet.unitNumber, distanceLabel].filter(Boolean);
                      return (
                        <PressableScale
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${toDisplayName(outlet.name)}${outlet.buildingName ? ` at ${outlet.buildingName}` : ""}`}
                          haptic
                          onPress={() => {
                            closeOutletsModal();
                            navigation.push("StallDetail", { venueId: outlet.id });
                          }}
                        >
                          <GlassSurface
                            variant="regular"
                            borderRadius={radii.lg}
                            contentStyle={{
                              padding: spacing[3],
                              flexDirection: "row",
                              alignItems: "center",
                              gap: spacing[3],
                            }}
                          >
                            <View style={{ flex: 1, gap: 2 }}>
                              <AppText variant="bodyBold" numberOfLines={1}>
                                {outletLabel}
                              </AppText>
                              {metaParts.length > 0 ? (
                                <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
                                  {metaParts.join(" · ")}
                                </AppText>
                              ) : null}
                            </View>
                            {typeof outlet.isOpen === "boolean" ? (
                              <AppText
                                variant="micro"
                                style={{
                                  color: outlet.isOpen ? palette.success : palette.textMuted,
                                  fontWeight: "600",
                                }}
                              >
                                {outlet.isOpen ? "Open" : "Closed"}
                              </AppText>
                            ) : null}
                            <ChevronRightSymbol color={palette.textMuted} size={16} />
                          </GlassSurface>
                        </PressableScale>
                      );
                    }}
                  />
                </View>
              </GestureDetector>
            </GestureHandlerRootView>
          </Modal>
        </View>
      </SafeAreaView>
    </FeedErrorBoundary>
  );
}
