import { useCallback, useEffect, useMemo, useRef, useState, type ElementRef } from "react";
import {
  Keyboard,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import BottomSheet, {
  BottomSheetScrollView,
  type BottomSheetScrollViewMethods,
} from "@gorhom/bottom-sheet";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  LocateFixed,
  Star,
  Store,
  X,
} from "@/components/ui/appSymbolIcons";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import {
  ClusterStallsSheet,
  EstablishmentDropdown,
  MapSurface,
  hasLiveMapSurface,
  establishmentChipLabel,
  getBuildingPinColor,
  getClusterPinColor,
  type ClusterStallRow,
  type MapSurfaceMarker,
  type MapViewportBounds,
} from "@/components/map";
import { StallLogoMark } from "@/components/stall/StallLogoMark";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Button,
  CircularGlassButton,
  FilterChipRail,
  FeedErrorBoundary,
  GlassSurface,
  PressableScale,
  SegmentedControl,
  Skeleton,
} from "@/components/ui";
import { TOP_RATED_MIN_RATING, TOP_RATED_MIN_REVIEWS } from "@/features/discover/bites";
import { getNearestBuildings, singaporeBuildings } from "@/lib/geo/singaporeBuildings";
import { calculateDistanceMeters } from "@/lib/geo/distance";
import { getCatalogRawService, getHungryService } from "@/lib/services/serviceProvider";
import type { CatalogMapItem, CatalogRawVenueCard } from "@/lib/services/catalog";
import { LocationGate } from "@/components/discover/LocationGate";
import { useDiscoveryStore } from "@/store/useDiscoveryStore";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { useSearchStore } from "@/store/useSearchStore";
import { useUIStore } from "@/store/useUIStore";
import { getVenueOpenStateNow } from "@/features/discovery/decideForMeCandidates";
import { distanceFromDiner, formatDistanceLabel } from "@/features/discovery/distanceLabel";
import {
  formatMapCardDish,
  formatMapCardHours,
  formatMapCardLocation,
  formatMapCardRating,
  mapCardAccessibilityLabel,
  shortOpenLabel,
  type MapCardMatchedDish,
} from "@/features/discovery/mapCardText";
import {
  colocatedVenueIds,
  groupColocatedVenues,
  isColocatedCluster,
  menuStallsFirst,
} from "@/features/discovery/mapPins";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { getExperimentVariant } from "@/lib/experiments/experiments";
import { sanitizeSearchQuery } from "@/lib/security/inputSanitization";
import { useHungryTheme } from "@/theme";
import { reportError } from "@/lib/monitoring/reportError";
import type { Coordinate, VenueSummary } from "@/types/domain";

const JURONG_WEST_HAWKER_CENTRE = "Jurong West Hawker Centre";
const JURONG_WEST_FALLBACK = { latitude: 1.3404, longitude: 103.7066 };
// "Open now" reads each stall's hours (the same rule as the stall page), never the catalog's stored
// open flag, which disagrees with the hours Discover shows (M11). It narrows the cards and pins to
// the stalls whose hours were read and are open.
type HomeMapFilterId = "openNow" | "nearMe" | "places" | "topRated";

/** Camera moves settle before the catalog is read again. */
const MAP_REFETCH_DEBOUNCE_MS = 350;
/** "Near me" reads this radius around the diner's GPS position. */
const NEAR_ME_RADIUS_METERS = 3_000;
/** Moving the map centre further than this from the diner turns "Near me" off. */
const NEAR_ME_PAN_TOLERANCE_METERS = 1_000;
/** A pan can return up to 500 pins; drawing each as a JS view is slow on mid-range phones. */
const MAX_RENDERED_MARKERS = 150;
/** "Loading places…" only shows when a read is slow; a quick pan or pinch stays quiet. */
const LOADING_PILL_DELAY_MS = 400;
/** Stalls whose hours are read for the "Open" label: one batched read (cards are capped at 24). */
const CARD_HOURS_BATCH = 24;
/** Within this distance of the diner the map counts as centred on them. */
const CENTERED_METERS = 50;
const MINIMIZED_HEIGHT = 60;
/** The three resting heights of the sheet (the list adds a middle and a full one). */
const CARDS_SNAP_INDEX = 1;
const LIST_SNAP_INDEX = 1;
const CARD_WIDTH = 320;
/** "Zoom out" stops where the island fills the screen. */
const MIN_ZOOM_OUT = 10;
/** A cluster this small, or any cluster once the map is zoomed in, opens a list of its stalls. */
const CLUSTER_LIST_MAX_COUNT = 60;
const CLUSTER_LIST_MIN_ZOOM = 15;
/** Stalls in one cluster sit within this distance of its pin. */
const CLUSTER_LIST_RADIUS_METERS = 150;
const CLUSTER_LIST_LIMIT = 40;
/** Pages read at most to find every stall of one pin (a big food centre on one spot). */
const CLUSTER_LIST_MAX_PAGES = 4;
/** The most stalls one batched hours read takes. */
const CLUSTER_HOURS_MAX = 50;
/** Stalls on one spot are within this distance of each other. */
const COLOCATED_LIST_RADIUS_METERS = 30;
/** The card in the carousel, top to bottom: photo, then padding, a name line and two detail lines. */
const CARD_IMAGE_HEIGHT = 156;
/** When no card in view has a photo, a shorter band for the logo leaves more of the map showing. */
const CARD_LOGO_HEIGHT = 88;
/** Name and rating, then hours and distance, then where it is: three tight lines under the photo. */
const CARD_TEXT_PADDING = 8;
const CARD_TEXT_HEIGHT = CARD_TEXT_PADDING * 2 + 20 + 16 * 2 + 2 * 2;
/** Thumbnail beside each row of the list. */
const LIST_THUMB_SIZE = 72;
/** The grabber, the count and the Cards / List switch sit in this strip at the top of the sheet. */
const SHEET_HEADER_HEIGHT = 48;
/** Clear space between the Cards / List switch and the first card. */
const SHEET_CARD_TOP_PADDING = 14;
/** Room for the 2 pt selected-card border on top and bottom. */
const CARD_BORDER_ALLOWANCE = 4;
/** Tall enough for the whole card, so no detail line is cut off. */
const CAROUSEL_CONTENT_HEIGHT =
  SHEET_CARD_TOP_PADDING + CARD_IMAGE_HEIGHT + CARD_TEXT_HEIGHT + CARD_BORDER_ALLOWANCE;
const CAROUSEL_BASE_HEIGHT = SHEET_HEADER_HEIGHT + CAROUSEL_CONTENT_HEIGHT;
/** With nothing to show, the sheet is only as tall as the message and its button. */
const EMPTY_CONTENT_HEIGHT = 128;
/** The most cards one read returns; a full read means there are more places than the count says. */
const CARD_READ_LIMIT = 24;

const HOME_MAP_FILTER_OPTIONS: readonly { id: HomeMapFilterId; label: string }[] = [
  { id: "openNow", label: "Open now" },
  { id: "nearMe", label: "Near me" },
  { id: "places", label: "Place type" },
  { id: "topRated", label: "Top rated" },
];

const SHEET_MODES = [
  { value: "carousel", label: "Cards", accessibilityLabel: "Show cards in the sheet" },
  { value: "list", label: "List", accessibilityLabel: "Show list in the sheet" },
] as const;

/** What the sheet says when it has no cards: what happened, what helps, and one button for it. */
function SheetMessage({
  title,
  body,
  actionLabel,
  onAction,
}: {
  title: string;
  body: string;
  actionLabel: string;
  onAction: () => void;
}) {
  const { spacing } = useHungryTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ alignItems: "flex-start", gap: spacing[1], paddingHorizontal: spacing[4] }}
    >
      <AppText variant="h3" numberOfLines={2}>
        {title}
      </AppText>
      <AppText variant="bodySmall" tone="secondary">
        {body}
      </AppText>
      <Button
        label={actionLabel}
        size="sm"
        variant="secondary"
        fullWidth={false}
        onPress={onAction}
        style={{ marginTop: spacing[1] }}
      />
    </View>
  );
}

const venuePhoto = (venue: CatalogRawVenueCard) =>
  venue.imageUrl ?? venue.representativeDish?.imageUrl;

/** A stall's photo or its dish's, filling its parent; without one, the stall's logo on a tint. */
function MapVenueImage({ venue, logoSize }: { venue: CatalogRawVenueCard; logoSize: number }) {
  const { palette } = useHungryTheme();
  const imageUrl = venuePhoto(venue);
  const fallback = (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${venue.name}, no photo yet`}
      style={[
        StyleSheet.absoluteFill,
        { alignItems: "center", backgroundColor: palette.orangeLight, justifyContent: "center" },
      ]}
    >
      <StallLogoMark logoUrl={venue.logoUrl} name={venue.name} size={logoSize} borderWidth={2} />
    </View>
  );
  return imageUrl ? (
    <AccessibleImage
      source={{ uri: imageUrl }}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      accessibilityLabel={`${venue.name} image`}
      fallback={fallback}
    />
  ) : (
    fallback
  );
}

/**
 * What a stall card says, in three lines: name with its rating, then hours and distance, then
 * where the stall is. A line with nothing to say keeps its height only when `fillWhenEmpty`.
 */
function MapCardLines({
  name,
  rating,
  hours,
  distance,
  location,
  fillWhenEmpty = false,
}: {
  name: string;
  rating?: string;
  hours?: string;
  distance?: string;
  location?: string;
  fillWhenEmpty?: boolean;
}) {
  const { palette, spacing } = useHungryTheme();
  const isOpen = hours?.startsWith("Open");
  return (
    <View style={{ gap: 2 }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
        <AppText style={{ flex: 1, fontWeight: "800" }} numberOfLines={1}>
          {name}
        </AppText>
        {rating ? (
          <View style={{ alignItems: "center", flexDirection: "row", gap: 4 }}>
            <AppSymbol
              name="star.fill"
              fallback={Star}
              filled
              size={12}
              color={palette.ratingStar}
            />
            <AppText variant="micro" tone="secondary" numberOfLines={1}>
              {rating}
            </AppText>
          </View>
        ) : null}
      </View>
      {hours || distance || fillWhenEmpty ? (
        <AppText variant="micro" tone="muted" numberOfLines={1}>
          {hours ? (
            <AppText
              variant="micro"
              style={{ color: isOpen ? palette.success : palette.textSecondary, fontWeight: "700" }}
            >
              {hours}
            </AppText>
          ) : null}
          {hours && distance ? " · " : ""}
          {distance ?? (hours ? "" : " ")}
        </AppText>
      ) : null}
      {location || fillWhenEmpty ? (
        <AppText variant="micro" tone="muted" numberOfLines={1}>
          {location || " "}
        </AppText>
      ) : null}
    </View>
  );
}

export function HomeMapScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const catalogRawService = getCatalogRawService();
  // The map and its catalog pins are open to every diner, guests included.
  const insets = useSafeAreaInsets();
  const { componentRadii, componentSizes, palette, radii, shadows, spacing, typography, zIndex } =
    useHungryTheme();
  const { height: screenHeight } = useWindowDimensions();
  // Raw text stays local so spaces survive typing; it is sanitised only on submit.
  const [searchText, setSearchText] = useState("");
  const rememberSearch = useSearchStore((state) => state.rememberSearch);

  const gpsLocation = useLocationStore((state) => state.currentLocation);
  const manualCoordinate = useLocationStore((state) => state.manualCoordinate);
  const locationPermission = useLocationStore((state) => state.permission);
  const showToast = useUIStore((state) => state.showToast);
  const grantLocation = useLocationStore((state) => state.grantLocation);
  // Same effective location as Discover: a manual pick wins over GPS.
  const { coordinate: currentLocation, isApproximate: isLocationApproximate } =
    getEffectiveLocation({
      permission: locationPermission,
      currentLocation: gpsLocation,
      manualCoordinate,
    });
  /** Where the diner really is, for distances; undefined without a GPS fix or a picked area. */
  const dinerLocation = isLocationApproximate ? undefined : currentLocation;
  const selectedBuilding = useDiscoveryStore((state) => state.selectedBuilding);
  const highlightedStallVenueId = useDiscoveryStore((state) => state.highlightedStallVenueId);
  const setHighlightedStallVenueId = useDiscoveryStore((state) => state.setHighlightedStallVenueId);
  const setSelectedBuilding = useDiscoveryStore((state) => state.setSelectedBuilding);
  // The highlight and the chosen building are one-shot hand-offs: clear both when the
  // map closes so the next open starts on the diner, not on an old building (L1).
  useEffect(
    () => () => {
      setHighlightedStallVenueId(undefined);
      setSelectedBuilding(undefined);
    },
    [setHighlightedStallVenueId, setSelectedBuilding],
  );
  useEffect(() => {
    trackAnalyticsEvent("map_opened", { has_location_fix: !isLocationApproximate });
    // Once per open; the fix state is read as it was then.
  }, []);
  const mapFilters = useDiscoveryStore((state) => state.mapFilters);
  const toggleMapFilter = useDiscoveryStore((state) => state.toggleMapFilter);
  const establishmentTypes = useDiscoveryStore((state) => state.establishmentTypes);
  const setEstablishmentTypes = useDiscoveryStore((state) => state.setEstablishmentTypes);
  const [placesOpen, setPlacesOpen] = useState(false);
  // "Near me" needs a real GPS fix; the built-in default point is not the diner.
  const canUseNearMe = locationPermission === "granted" && !isLocationApproximate;
  const filterOptions = useMemo(
    () =>
      (canUseNearMe
        ? HOME_MAP_FILTER_OPTIONS
        : HOME_MAP_FILTER_OPTIONS.filter((option) => option.id !== "nearMe")
      ).map((option) =>
        option.id === "places"
          ? { ...option, label: establishmentChipLabel(establishmentTypes) }
          : option,
      ),
    [canUseNearMe, establishmentTypes],
  );

  const [launchZoneCenter, setLaunchZoneCenter] = useState<Coordinate>();
  useEffect(() => {
    if (!isLocationApproximate || selectedBuilding || highlightedStallVenueId) return;
    let active = true;
    void catalogRawService
      .listLaunchZonePlaces()
      .then((places) => {
        const centre = places.find((place) => place.name === JURONG_WEST_HAWKER_CENTRE);
        if (active && centre?.latitude != null && centre.longitude != null) {
          setLaunchZoneCenter({ latitude: centre.latitude, longitude: centre.longitude });
        }
      })
      .catch((error) =>
        reportError(error, { screen: "HomeMapScreen", action: "launch_zone_center" }),
      );
    return () => {
      active = false;
    };
  }, [catalogRawService, highlightedStallVenueId, isLocationApproximate, selectedBuilding]);

  const activeBuildingCoordinate = useMemo(() => {
    const nameMatch = selectedBuilding?.name
      ? singaporeBuildings.find((building) => building.name === selectedBuilding.name)
      : undefined;
    if (nameMatch) return nameMatch.coordinate;
    if (isLocationApproximate) return launchZoneCenter ?? JURONG_WEST_FALLBACK;
    return (
      getNearestBuildings(currentLocation.latitude, currentLocation.longitude, 50, 1)[0]
        ?.coordinate ?? currentLocation
    );
  }, [currentLocation, isLocationApproximate, launchZoneCenter, selectedBuilding]);

  const [currentZoom, setCurrentZoom] = useState(highlightedStallVenueId ? 17.1 : 15.5);
  const [nativeBounds, setNativeBounds] = useState<MapViewportBounds>();
  const [mapCenter, setMapCenter] = useState(
    isLocationApproximate || selectedBuilding || highlightedStallVenueId
      ? activeBuildingCoordinate
      : currentLocation,
  );
  const opensOnBuilding = Boolean(selectedBuilding || highlightedStallVenueId);
  useEffect(() => {
    if (!launchZoneCenter || opensOnBuilding || !isLocationApproximate) return;
    setMapCenter((center) => (center === JURONG_WEST_FALLBACK ? launchZoneCenter : center));
  }, [isLocationApproximate, launchZoneCenter, opensOnBuilding]);
  // The first fix can land after the map is open (cold start): move to it once, never again, so
  // a later fix does not pull the map away from where the diner has panned.
  const hasAutoCentredRef = useRef(!isLocationApproximate);
  useEffect(() => {
    if (hasAutoCentredRef.current || isLocationApproximate) return;
    hasAutoCentredRef.current = true;
    if (!opensOnBuilding) setMapCenter(currentLocation);
  }, [currentLocation, isLocationApproximate, opensOnBuilding]);
  // Which sheet the map opens on is map_default_sheet_v1; read once so a late flag cannot swap it.
  const [displayMode, setDisplayMode] = useState<"carousel" | "list">(() =>
    getExperimentVariant("map_default_sheet_v1", { expose: true }) === "list" ? "list" : "carousel",
  );
  const [rawMapItems, setRawMapItems] = useState<CatalogMapItem[]>([]);
  const [rawVenueCards, setRawVenueCards] = useState<CatalogRawVenueCard[]>([]);
  const [mapLoadState, setMapLoadState] = useState<"idle" | "loading" | "error">("idle");
  const [mapReloadKey, setMapReloadKey] = useState(0);
  // Nothing is called empty until one read has come back.
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [cardReadIsFull, setCardReadIsFull] = useState(false);
  // The dish a search matched at each stall (M6) and each stall's open state from its hours (M9).
  const [matchedDishByVenue, setMatchedDishByVenue] = useState<
    ReadonlyMap<string, MapCardMatchedDish>
  >(new Map());
  const [openLabelByVenue, setOpenLabelByVenue] = useState<ReadonlyMap<string, string>>(new Map());
  // "Open · Closes 9pm" for the card's hours line.
  const [hoursTextByVenue, setHoursTextByVenue] = useState<ReadonlyMap<string, string>>(new Map());
  // The cards whose hours have been read (or failed to), so "Open now" never empties the map while
  // the hours are still loading, and shows every stall when the hours cannot be read.
  const [hoursReadFor, setHoursReadFor] = useState<CatalogRawVenueCard[] | undefined>();
  const [hoursFailed, setHoursFailed] = useState(false);
  const venueHoursRef = useRef(new Map<string, VenueSummary>());
  // The "Loading places…" pill waits a moment so a quick pan does not flash it (M10).
  const [showLoadingPill, setShowLoadingPill] = useState(false);
  // The stalls behind a tapped cluster, as a list to pick from.
  const [clusterPick, setClusterPick] = useState<{
    count: number;
    venues: CatalogRawVenueCard[];
    hoursById: ReadonlyMap<string, string>;
    loading: boolean;
  } | null>(null);
  const clusterPickRun = useRef(0);
  // The list hides while a stall from it is open and comes back when the diner returns, so Back
  // lands on the list they picked from, not on the bare map.
  const [clusterSheetOpen, setClusterSheetOpen] = useState(false);
  const returnToClusterRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!returnToClusterRef.current) return;
      returnToClusterRef.current = false;
      setClusterSheetOpen(true);
    }, []),
  );
  // A search typed here stays on the map: it filters the pins and the cards (M19).
  const [mapQuery, setMapQuery] = useState("");
  // The pin and the card of the same stall light up together (M10).
  const [selectedVenueId, setSelectedVenueId] = useState<string | undefined>();
  const carouselRef = useRef<BottomSheetScrollViewMethods>(null);
  const listRef = useRef<BottomSheetScrollViewMethods>(null);
  const listRowYRef = useRef<Record<string, number>>({});

  // The sheet's top edge and the container height, read by the floating buttons on the UI thread.
  const sheetPosition = useSharedValue(screenHeight);
  const containerHeight = useSharedValue(screenHeight);
  const handleContainerLayout = useCallback(
    (event: LayoutChangeEvent) => {
      containerHeight.value = event.nativeEvent.layout.height;
    },
    [containerHeight],
  );

  // Recentre only when the chosen building changes. A GPS refresh or manual
  // pick that moves the nearest building must not yank the map mid-pan; the
  // locate button handles recentring on the user.
  const centeredBuildingNameRef = useRef(selectedBuilding?.name);
  useEffect(() => {
    if (centeredBuildingNameRef.current === selectedBuilding?.name) return;
    centeredBuildingNameRef.current = selectedBuilding?.name;
    setMapCenter(activeBuildingCoordinate);
  }, [activeBuildingCoordinate, selectedBuilding?.name]);

  // "Near me" only holds while the map sits on the diner. Panning to another
  // district (or losing the GPS fix) switches it off so that area's pins show.
  // The recentre arrow fills once the map sits on the diner, as Apple Maps does.
  const isCenteredOnUser =
    !isLocationApproximate && calculateDistanceMeters(mapCenter, currentLocation) < CENTERED_METERS;
  const nearMeActive =
    mapFilters.nearMe &&
    canUseNearMe &&
    calculateDistanceMeters(mapCenter, currentLocation) <= NEAR_ME_PAN_TOLERANCE_METERS;
  useEffect(() => {
    if (mapFilters.nearMe && !nearMeActive) toggleMapFilter("nearMe");
  }, [mapFilters.nearMe, nearMeActive, toggleMapFilter]);

  const handleFilterSelect = useCallback(
    (filter: HomeMapFilterId) => {
      if (filter === "places") {
        trackAnalyticsEvent("map_filter_toggled", { filter, enabled: !placesOpen });
        setPlacesOpen((open) => !open);
        return;
      }
      // Turning "Near me" on brings the map back to the diner.
      if (filter === "nearMe" && !mapFilters.nearMe) setMapCenter(currentLocation);
      trackAnalyticsEvent("map_filter_toggled", { filter, enabled: !mapFilters[filter] });
      toggleMapFilter(filter);
    },
    [currentLocation, mapFilters, placesOpen, toggleMapFilter],
  );

  useEffect(() => {
    if (hasLiveMapSurface() && !nativeBounds) return;
    let active = true;
    const span = currentZoom >= 15 ? 0.018 : currentZoom >= 13 ? 0.08 : 0.3;
    const bounds = nativeBounds ?? {
      minLatitude: mapCenter.latitude - span,
      minLongitude: mapCenter.longitude - span,
      maxLatitude: mapCenter.latitude + span,
      maxLongitude: mapCenter.longitude + span,
    };
    const buildingTypes = establishmentTypes;
    const nearCoordinate = nearMeActive ? currentLocation : undefined;
    const query = mapQuery || undefined;
    // The cards read the same region as the pins, not the 24 nearest places anywhere.
    const cardRadiusMeters = nearCoordinate
      ? NEAR_ME_RADIUS_METERS
      : Math.max(
          50,
          Math.ceil(
            Math.max(
              calculateDistanceMeters(mapCenter, {
                latitude: bounds.minLatitude,
                longitude: bounds.minLongitude,
              }),
              calculateDistanceMeters(mapCenter, {
                latitude: bounds.maxLatitude,
                longitude: bounds.maxLongitude,
              }),
            ),
          ),
        );
    // Debounced so a pan or pinch reads once it settles; both reads run together.
    const timer = setTimeout(() => {
      setMapLoadState("loading");
      void Promise.all([
        catalogRawService.getMapViewport({
          ...bounds,
          zoom: currentZoom,
          coordinate: nearCoordinate,
          radiusMeters: nearCoordinate ? NEAR_ME_RADIUS_METERS : undefined,
          buildingTypes,
          minRating: mapFilters.topRated ? TOP_RATED_MIN_RATING : undefined,
          query,
        }),
        catalogRawService.listVenues({
          coordinate: nearCoordinate ?? mapCenter,
          limit: CARD_READ_LIMIT,
          radiusMeters: cardRadiusMeters,
          buildingTypes,
          query,
          sort: mapFilters.topRated ? "quality" : "nearby",
        }),
        // With a search, the card names the dish that matched, not the stall's usual one.
        query
          ? catalogRawService.listDishes({
              coordinate: nearCoordinate ?? mapCenter,
              limit: 50,
              radiusMeters: cardRadiusMeters,
              buildingTypes,
              query,
            })
          : Promise.resolve(undefined),
      ])
        .then(([mapPage, venuePage, dishPage]) => {
          if (!active) return;
          if (query && (mapPage.items.length || venuePage.items.length || dishPage?.items.length)) {
            rememberSearch(query);
          }
          setRawMapItems(mapPage.items);
          setRawVenueCards(
            nativeBounds
              ? venuePage.items.filter(
                  (venue) =>
                    venue.latitude != null &&
                    venue.longitude != null &&
                    venue.latitude >= bounds.minLatitude &&
                    venue.latitude <= bounds.maxLatitude &&
                    venue.longitude >= bounds.minLongitude &&
                    venue.longitude <= bounds.maxLongitude,
                )
              : venuePage.items,
          );
          const matched = new Map<string, MapCardMatchedDish>();
          for (const dish of dishPage?.items ?? []) {
            if (!matched.has(dish.venueId)) {
              matched.set(dish.venueId, { name: dish.name, price: dish.price });
            }
          }
          setMatchedDishByVenue(matched);
          setCardReadIsFull(venuePage.items.length >= CARD_READ_LIMIT);
          setHasLoadedOnce(true);
          setMapLoadState("idle");
        })
        .catch((error) => {
          // Keep the last good pins and cards on screen; say the refresh failed.
          reportError(error, { screen: "HomeMapScreen", action: "load_map" });
          if (active) setMapLoadState("error");
        });
    }, MAP_REFETCH_DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    catalogRawService,
    currentLocation,
    currentZoom,
    establishmentTypes,
    mapCenter,
    mapFilters,
    mapQuery,
    mapReloadKey,
    nativeBounds,
    nearMeActive,
    rememberSearch,
  ]);

  useEffect(() => {
    if (mapLoadState !== "loading") {
      setShowLoadingPill(false);
      return;
    }
    const timer = setTimeout(() => setShowLoadingPill(true), LOADING_PILL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [mapLoadState]);

  // Open or closed comes from each stall's hours (the same rule as the stall page), read once for
  // the cards that are on screen and kept for the visit. A failed read only leaves the word out.
  useEffect(() => {
    const unread = rawVenueCards
      .map((card) => card.id)
      .filter((id) => !venueHoursRef.current.has(id))
      .slice(0, CARD_HOURS_BATCH);
    const label = (id: string) => {
      const venue = venueHoursRef.current.get(id);
      return venue ? shortOpenLabel(getVenueOpenStateNow(venue)) : undefined;
    };
    const publish = () => {
      const labels = new Map<string, string>();
      const hoursText = new Map<string, string>();
      for (const card of rawVenueCards) {
        const text = label(card.id);
        if (text) labels.set(card.id, text);
        const venue = venueHoursRef.current.get(card.id);
        const hours = venue ? formatMapCardHours(getVenueOpenStateNow(venue)) : undefined;
        if (hours) hoursText.set(card.id, hours);
      }
      setOpenLabelByVenue(labels);
      setHoursTextByVenue(hoursText);
      setHoursFailed(false);
      setHoursReadFor(rawVenueCards);
    };
    if (unread.length === 0) {
      publish();
      return;
    }
    let active = true;
    getHungryService()
      .discovery.getVenuesByIds(unread)
      .then((venues) => {
        for (const venue of venues) venueHoursRef.current.set(venue.id, venue);
        if (active) publish();
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "HomeMapScreen", action: "load_card_hours" });
        if (active) {
          setHoursFailed(true);
          setHoursReadFor(rawVenueCards);
        }
      });
    return () => {
      active = false;
    };
  }, [rawVenueCards]);

  // Top Rated and a search narrow the pins on the server. Once pins are individual stalls,
  // the cards keep only those stalls so a card never names a place the map hides.
  // "Open now" keeps the stalls whose hours say open, once the hours are read.
  const openNowActive = mapFilters.openNow && hoursReadFor === rawVenueCards && !hoursFailed;
  // Without hours the filter cannot be honest, so every place stays on the map: say so.
  const openNowUnchecked = mapFilters.openNow && hoursFailed;
  useEffect(() => {
    if (!openNowUnchecked) return;
    showToast({
      message: "Couldn't check opening hours, so all places are shown.",
      tone: "warning",
    });
  }, [openNowUnchecked, showToast]);
  const venueCards = useMemo(() => {
    const pinIds = new Set(rawMapItems.flatMap((item) => (item.kind === "venue" ? [item.id] : [])));
    // The card read only sorts by rating, so Top rated keeps the same stalls the pins do.
    const ratedCards = mapFilters.topRated
      ? rawVenueCards.filter(
          (card) =>
            (card.qualityRating ?? 0) >= TOP_RATED_MIN_RATING &&
            (card.qualityReviewCount ?? 0) >= TOP_RATED_MIN_REVIEWS,
        )
      : rawVenueCards;
    const narrowedByPins =
      currentZoom < 14 || !(mapFilters.topRated || mapQuery)
        ? ratedCards
        : ratedCards.filter((card) => pinIds.has(card.id));
    // Stalls with dishes lead the cards; stalls without a menu follow (never hidden).
    return menuStallsFirst(
      openNowActive
        ? narrowedByPins.filter((card) => openLabelByVenue.get(card.id) === "Open")
        : narrowedByPins,
    );
  }, [
    currentZoom,
    mapFilters.topRated,
    mapQuery,
    openLabelByVenue,
    openNowActive,
    rawMapItems,
    rawVenueCards,
  ]);
  const showAllPlaces = useCallback(() => {
    for (const filter of ["openNow", "nearMe", "topRated"] as const) {
      if (mapFilters[filter]) toggleMapFilter(filter);
    }
    setEstablishmentTypes([]);
  }, [mapFilters, setEstablishmentTypes, toggleMapFilter]);
  const zoomOut = useCallback(() => {
    setCurrentZoom((zoom) => Math.max(MIN_ZOOM_OUT, zoom - 1.5));
  }, []);
  const clearMapSearch = useCallback(() => {
    setSearchText("");
    setMapQuery("");
  }, []);
  // It stays up while the next read runs, so the sheet does not jump as the map moves.
  const sheetMessage =
    venueCards.length > 0
      ? undefined
      : mapLoadState === "error"
        ? {
            title: "Couldn't load places",
            body: "Check your connection and try again.",
            actionLabel: "Try again",
            onAction: () => setMapReloadKey((key) => key + 1),
          }
        : !hasLoadedOnce
          ? undefined
          : mapQuery
            ? {
                title: `No matches for "${mapQuery}" here`,
                body: "Try a wider area.",
                actionLabel: "Clear search",
                onAction: clearMapSearch,
              }
            : openNowActive && cardReadIsFull
              ? {
                  // Only the first places were checked, so "nothing open" would be a guess.
                  title: `The first ${CARD_READ_LIMIT} places are not open now`,
                  body: "Zoom in to check a smaller area.",
                  actionLabel: "Show all places",
                  onAction: showAllPlaces,
                }
              : openNowActive
                ? {
                    title: "Nothing open here right now",
                    body: "Try a wider area.",
                    actionLabel: "Show all places",
                    onAction: showAllPlaces,
                  }
                : mapFilters.topRated
                  ? {
                      title: "No top rated places here yet",
                      body: "They need more reviews first.",
                      actionLabel: "Show all places",
                      onAction: showAllPlaces,
                    }
                  : establishmentTypes.length > 0
                    ? {
                        title: "None of these here",
                        body: "Try another type.",
                        actionLabel: "Show all places",
                        onAction: showAllPlaces,
                      }
                    : {
                        title: "No places here",
                        body: "Move the map or zoom out.",
                        actionLabel: "Zoom out",
                        onAction: zoomOut,
                      };
  const hasMessage = sheetMessage !== undefined;
  const isFirstLoad = !hasLoadedOnce && !hasMessage;
  const placeCount = `${venueCards.length}${cardReadIsFull ? "+" : ""}`;
  const sheetTitle =
    venueCards.length === 0
      ? undefined
      : openNowActive
        ? `${placeCount} open here`
        : `${placeCount} ${placeCount === "1" ? "place" : "places"} here`;
  const cardImageHeight =
    venueCards.length > 0 && !venueCards.some(venuePhoto) ? CARD_LOGO_HEIGHT : CARD_IMAGE_HEIGHT;
  // The home-indicator inset sits under the card, never over its text.
  const CAROUSEL_HEIGHT =
    CAROUSEL_BASE_HEIGHT - (CARD_IMAGE_HEIGHT - cardImageHeight) + insets.bottom;
  // Heights follow the screen: 620 pt covered a 667 pt phone, search row included (L11).
  const FULL_HEIGHT = Math.min(620, Math.round(screenHeight * 0.7));
  const LIST_HEIGHT = Math.min(FULL_HEIGHT, Math.round(screenHeight * 0.5));

  // The sheet is @gorhom/bottom-sheet: it drags and snaps on the UI thread. Its resting heights
  // (detents) are the cards, or collapsed / list / full for the list.
  const sheetRef = useRef<ElementRef<typeof BottomSheet>>(null);
  const snapPoints = useMemo(
    () =>
      hasMessage
        ? [MINIMIZED_HEIGHT, SHEET_HEADER_HEIGHT + EMPTY_CONTENT_HEIGHT + insets.bottom]
        : displayMode === "list"
          ? [MINIMIZED_HEIGHT, LIST_HEIGHT, FULL_HEIGHT]
          : [MINIMIZED_HEIGHT, CAROUSEL_HEIGHT],
    [CAROUSEL_HEIGHT, FULL_HEIGHT, LIST_HEIGHT, displayMode, hasMessage, insets.bottom],
  );
  const snapPointsRef = useRef(snapPoints);
  snapPointsRef.current = snapPoints;
  const sheetIndexRef = useRef(CARDS_SNAP_INDEX);
  const pinsAreCapped = rawMapItems.length > MAX_RENDERED_MARKERS;

  const snapToIndex = useCallback((index: number) => {
    sheetRef.current?.snapToIndex(index);
  }, []);

  const openStall = useCallback(
    (venueId: string) => navigation.navigate("StallDetail", { venueId }),
    [navigation],
  );
  // A card or list row opened: how far along the sheet it was is what tells map from stall.
  const openCard = useCallback(
    (venueId: string, position: number) => {
      trackAnalyticsEvent("map_card_opened", { position, mode: displayMode });
      openStall(venueId);
    },
    [displayMode, openStall],
  );

  const openClusterList = useCallback(
    async (
      item: { id: string; count: number; latitude: number; longitude: number },
      // The stalls on this exact spot; undefined for a server cluster, which lists its area.
      spotVenueIds?: ReadonlySet<string>,
    ) => {
      const run = ++clusterPickRun.current;
      returnToClusterRef.current = false;
      setClusterSheetOpen(true);
      setClusterPick({ count: item.count, venues: [], hoursById: new Map(), loading: true });
      try {
        const venues: CatalogRawVenueCard[] = [];
        let cursor: string | undefined;
        for (let pageIndex = 0; pageIndex < CLUSTER_LIST_MAX_PAGES; pageIndex += 1) {
          // n-plus-one-ok: each page starts after the one before, and only while stalls are missing
          const page = await catalogRawService.listVenues({
            coordinate: { latitude: item.latitude, longitude: item.longitude },
            limit: CLUSTER_LIST_LIMIT,
            radiusMeters: item.id.startsWith("here-")
              ? COLOCATED_LIST_RADIUS_METERS
              : CLUSTER_LIST_RADIUS_METERS,
            buildingTypes: establishmentTypes,
            query: mapQuery || undefined,
            sort: "nearby",
            cursor,
          });
          venues.push(...page.items.filter((venue) => !spotVenueIds || spotVenueIds.has(venue.id)));
          cursor = page.nextCursor;
          if (!spotVenueIds || venues.length >= spotVenueIds.size || !cursor) break;
        }
        // Hours come from one batched read; without them the rows just leave the word out.
        const hoursById = new Map<string, string>();
        try {
          const details = await getHungryService().discovery.getVenuesByIds(
            venues.slice(0, CLUSTER_HOURS_MAX).map((venue) => venue.id),
          );
          for (const venue of details) {
            const hours = formatMapCardHours(getVenueOpenStateNow(venue));
            if (hours) hoursById.set(venue.id, hours);
          }
        } catch (error) {
          reportError(error, { screen: "HomeMapScreen", action: "load_cluster_hours" });
        }
        if (run !== clusterPickRun.current) return;
        setClusterPick({
          count: item.count,
          venues: menuStallsFirst(venues),
          hoursById,
          loading: false,
        });
      } catch (error) {
        reportError(error, { screen: "HomeMapScreen", action: "load_cluster_stalls" });
        if (run !== clusterPickRun.current) return;
        setClusterPick(null);
        setClusterSheetOpen(false);
        showToast({ message: "Couldn't load the stalls here. Try again.", tone: "error" });
      }
    },
    [catalogRawService, establishmentTypes, mapQuery, showToast],
  );

  // Stalls on one spot are one count pin, so each can be reached from the list that pin opens.
  const visiblePins = useMemo(
    () =>
      openNowActive
        ? rawMapItems.filter(
            (item) => item.kind === "venue" && venueCards.some((card) => card.id === item.id),
          )
        : rawMapItems,
    [openNowActive, rawMapItems, venueCards],
  );
  const mapItems = useMemo(() => groupColocatedVenues(visiblePins), [visiblePins]);
  const handleRawMarkerPress = useCallback(
    (markerId: string) => {
      const item = mapItems.find(
        (candidate) =>
          `${candidate.kind === "venue" ? "stall" : candidate.kind}-${candidate.id}` === markerId,
      );
      if (!item) return;
      trackAnalyticsEvent("map_pin_tapped", { pin_kind: item.kind, pin_id: item.id });
      if (item.kind === "cluster") {
        // Stalls on one spot cannot be pulled apart by zooming, so their pin always lists them.
        if (
          isColocatedCluster(item) ||
          item.count <= CLUSTER_LIST_MAX_COUNT ||
          currentZoom >= CLUSTER_LIST_MIN_ZOOM
        ) {
          void openClusterList(
            item,
            isColocatedCluster(item) ? colocatedVenueIds(visiblePins, item.id) : undefined,
          );
          return;
        }
        setMapCenter({ latitude: item.latitude, longitude: item.longitude });
        setCurrentZoom((zoom) => Math.max(14, zoom + 1.5));
        return;
      }
      // First tap selects the pin's card and brings it into view; a second tap (or a pin
      // with no card) opens the stall. Catalog venue ids are venues.id.
      const cardIndex = venueCards.findIndex((card) => card.id === item.id);
      if (cardIndex >= 0 && selectedVenueId !== item.id) {
        setSelectedVenueId(item.id);
        if (displayMode === "carousel") {
          if (sheetIndexRef.current === 0) snapToIndex(CARDS_SNAP_INDEX);
          carouselRef.current?.scrollTo({
            x: cardIndex * (CARD_WIDTH + spacing[4]),
            animated: true,
          });
        } else {
          listRef.current?.scrollTo({ y: listRowYRef.current[item.id] ?? 0, animated: true });
        }
        return;
      }
      openStall(item.id);
    },
    [
      currentZoom,
      displayMode,
      openClusterList,
      mapItems,
      openStall,
      selectedVenueId,
      snapToIndex,
      spacing,
      venueCards,
    ],
  );

  const submitSearch = useCallback(() => {
    const query = sanitizeSearchQuery(searchText);
    trackAnalyticsEvent("map_search_submitted", {
      has_query: Boolean(query),
      query_length: query.length,
    });
    setMapQuery(query);
  }, [searchText]);
  // Always land on Discover: after sign-in or "open on map" the screen below may be Home.
  const backToList = useCallback(() => {
    navigation.popTo("MainTabs", { screen: "Discover" });
  }, [navigation]);

  useEffect(() => {
    // The list opens half-way so it shows several rows, not one.
    snapToIndex(displayMode === "list" ? LIST_SNAP_INDEX : CARDS_SNAP_INDEX);
  }, [displayMode, snapToIndex]);

  // With "Open now" on, the map shows the open stalls that have cards, and no clusters (a cluster's
  // count cannot be narrowed by hours).
  const markers = useMemo<MapSurfaceMarker[]>(
    () =>
      mapItems.slice(0, MAX_RENDERED_MARKERS).map((item) =>
        item.kind === "cluster"
          ? {
              id: `cluster-${item.id}`,
              label: `${item.count} ${isColocatedCluster(item) ? "stalls" : "venues"}`,
              accessibilityLabel: isColocatedCluster(item)
                ? `${item.count} stalls here. Double tap to choose one.`
                : `${item.count} venues. Double tap to zoom in.`,
              coordinate: { latitude: item.latitude, longitude: item.longitude },
              accent: getClusterPinColor(palette),
              clusterCount: item.count,
            }
          : {
              id: `stall-${item.id}`,
              label: item.label,
              coordinate: { latitude: item.latitude, longitude: item.longitude },
              // Colour is the building type, as the legend says.
              accent: getBuildingPinColor(item.buildingType, palette),
            },
      ),
    [mapItems, palette],
  );

  const cameraPadding = useMemo(
    () => ({
      paddingBottom: 300,
    }),
    [displayMode],
  );

  /** The text of one card or row, and what a screen reader says for it. */
  const cardText = (venue: CatalogRawVenueCard) => {
    const rating = formatMapCardRating(venue);
    const hours = hoursTextByVenue.get(venue.id);
    // From the diner, never from the map's centre; none when their location is unknown.
    const distance = formatDistanceLabel(distanceFromDiner(venue, dinerLocation));
    const location = formatMapCardLocation(venue);
    // What a search matched is the one dish worth naming; otherwise the card is about the stall.
    const matched = matchedDishByVenue.get(venue.id);
    const dishLine = matched ? formatMapCardDish(venue, matched) : undefined;
    const detail = [hours, distance, location].filter(Boolean).join(" · ");
    return {
      rating: rating?.text,
      hours,
      distance,
      // With a search on, the dish it matched says more than the address (which is still spoken).
      location: dishLine ?? location,
      label: mapCardAccessibilityLabel(venue, dishLine, detail, rating?.spoken),
    };
  };

  // The same two moves the drag handle makes, for screen readers and switch users (M11).
  const expandSheet = useCallback(() => {
    snapToIndex(Math.min(sheetIndexRef.current + 1, snapPointsRef.current.length - 1));
  }, [snapToIndex]);
  const collapseSheet = useCallback(() => {
    snapToIndex(Math.max(sheetIndexRef.current - 1, 0));
  }, [snapToIndex]);

  // The buttons ride on top of the sheet and fade once the list is stretched over the map. This
  // runs on the UI thread from the sheet's own position, so it never waits on React.
  const floatingButtonsStyle = useAnimatedStyle(() => {
    const sheetHeight = Math.max(containerHeight.value - sheetPosition.value, MINIMIZED_HEIGHT);
    return {
      opacity: interpolate(sheetHeight, [LIST_HEIGHT, FULL_HEIGHT], [1, 0], Extrapolation.CLAMP),
      transform: [{ translateY: -sheetHeight }],
    };
  });

  /** The sheet's grabber and the Cards / List switch: dragging the strip drags the sheet. */
  const renderSheetHandle = useCallback(
    () => (
      <View style={styles.sheetHeader}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Places sheet"
          accessibilityHint="Swipe up to show more places, down to show fewer"
          accessibilityActions={[
            { name: "increment", label: "Show more places" },
            { name: "decrement", label: "Show fewer places" },
          ]}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === "increment") expandSheet();
            else if (event.nativeEvent.actionName === "decrement") collapseSheet();
          }}
          style={styles.dragHandleTarget}
        >
          <View style={[styles.dragBar, { backgroundColor: palette.border }]} />
        </View>
        <View
          pointerEvents="box-none"
          style={[styles.sheetTitleRow, { gap: spacing[2], paddingHorizontal: spacing[4] }]}
        >
          <AppText
            variant="bodySmallBold"
            accessibilityRole="header"
            numberOfLines={1}
            style={{ flex: 1 }}
          >
            {sheetTitle}
          </AppText>
          {hasMessage ? null : (
            <SegmentedControl
              compact
              accessibilityLabel="Show places as cards or a list"
              options={SHEET_MODES}
              value={displayMode}
              onChange={setDisplayMode}
            />
          )}
        </View>
      </View>
    ),
    [collapseSheet, displayMode, expandSheet, hasMessage, palette.border, sheetTitle, spacing],
  );

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }} onLayout={handleContainerLayout}>
      <FeedErrorBoundary
        title="Map currently unavailable"
        body="We hit a rendering issue with the map. Please try again."
      >
        <MapSurface
          style={StyleSheet.absoluteFill}
          centerCoordinate={mapCenter}
          currentLocation={isLocationApproximate ? undefined : currentLocation}
          zoomLevel={currentZoom}
          markers={markers}
          cameraPadding={cameraPadding}
          onMapPress={() => {
            Keyboard.dismiss();
            // A tap only folds the sheet. The camera stays where the diner left it.
            if (displayMode === "carousel") {
              snapToIndex(sheetIndexRef.current === 0 ? CARDS_SNAP_INDEX : 0);
            }
          }}
          onViewportMoving={() => setNativeBounds(undefined)}
          onViewportChange={({ centerCoordinate, zoom, bounds }) => {
            setCurrentZoom(zoom);
            setNativeBounds((current) =>
              current &&
              Math.abs(current.minLatitude - bounds.minLatitude) < 0.00001 &&
              Math.abs(current.minLongitude - bounds.minLongitude) < 0.00001 &&
              Math.abs(current.maxLatitude - bounds.maxLatitude) < 0.00001 &&
              Math.abs(current.maxLongitude - bounds.maxLongitude) < 0.00001
                ? current
                : bounds,
            );
            setMapCenter((current) =>
              Math.abs(current.latitude - centerCoordinate.latitude) < 0.00001 &&
              Math.abs(current.longitude - centerCoordinate.longitude) < 0.00001
                ? current
                : centerCoordinate,
            );
          }}
          onMarkerPress={handleRawMarkerPress}
          selectedMarkerId={
            selectedVenueId || highlightedStallVenueId
              ? `stall-${selectedVenueId ?? highlightedStallVenueId}`
              : undefined
          }
        />
      </FeedErrorBoundary>

      {/* A tap outside the place-type dropdown closes it. */}
      {placesOpen ? (
        <Pressable
          accessibilityElementsHidden
          importantForAccessibility="no"
          onPress={() => setPlacesOpen(false)}
          style={[
            StyleSheet.absoluteFill,
            // Above the sheet and the floating buttons: the dropdown never sits under them.
            { backgroundColor: palette.overlay, zIndex: zIndex.toast - 2 },
          ]}
        />
      ) : null}

      {/* Top Floating UI */}
      <SafeAreaView
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          zIndex: placesOpen ? zIndex.toast - 1 : zIndex.overlay,
        }}
        edges={["top", "left", "right"]}
      >
        <View
          style={{
            paddingHorizontal: spacing[4],
            paddingTop: spacing[2],
            gap: spacing[3],
          }}
        >
          <View
            style={{
              flexDirection: "row",
              gap: spacing[2],
              alignItems: "center",
            }}
          >
            <CircularGlassButton icon="back" accessibilityLabel="Go back" onPress={backToList} />
            {/* Always showing: the search field is on the map from the start, no icon to tap. */}
            <GlassSurface
              variant="elevated"
              borderRadius={componentRadii.search}
              style={{
                alignItems: "center",
                flex: 1,
                flexDirection: "row",
                gap: spacing[2],
                height: componentSizes.searchBarHeight,
                minWidth: 0,
                paddingHorizontal: spacing[3],
              }}
            >
              <AppSymbol name="search" size={20} color={palette.textMuted} />
              <TextInput
                accessibilityLabel="Search dishes or stalls"
                autoCorrect={false}
                clearButtonMode="never"
                onChangeText={setSearchText}
                onSubmitEditing={submitSearch}
                placeholder="Search dishes or stalls"
                placeholderTextColor={palette.textSecondary}
                returnKeyType="search"
                style={{
                  color: palette.text,
                  flex: 1,
                  fontFamily: typography.body.fontFamily,
                  fontSize: typography.body.fontSize,
                  height: componentSizes.searchBarHeight,
                  minWidth: 0,
                  padding: 0,
                }}
                value={searchText}
              />
              {searchText.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  accessibilityHint="Clears the current search query"
                  hitSlop={8}
                  onPress={clearMapSearch}
                  style={{
                    alignItems: "center",
                    height: 44,
                    justifyContent: "center",
                    width: 44,
                  }}
                >
                  <AppSymbol name="xmark" fallback={X} color={palette.textMuted} size={18} />
                </Pressable>
              ) : null}
            </GlassSurface>
          </View>
          <FilterChipRail
            options={filterOptions}
            selectedIds={filterOptions
              .filter((option) =>
                option.id === "nearMe"
                  ? nearMeActive
                  : option.id === "places"
                    ? establishmentTypes.length > 0
                    : mapFilters[option.id],
              )
              .map((option) => option.id)}
            onSelect={handleFilterSelect}
            gap={spacing[2]}
            solidSelected
            solidTone="ink"
            renderLeftIcon={(option, selected) =>
              option.id === "nearMe" ? (
                <AppSymbol
                  name="location"
                  fallback={LocateFixed}
                  size={14}
                  color={selected ? palette.bg : palette.textMuted}
                />
              ) : option.id === "places" ? (
                <AppSymbol
                  name="storefront"
                  fallback={Store}
                  size={14}
                  color={selected ? palette.bg : palette.textMuted}
                />
              ) : null
            }
            renderRightIcon={(option, selected) =>
              option.id === "places" ? (
                <AppSymbol
                  name={placesOpen ? "chevron.up" : "chevron.down"}
                  fallback={placesOpen ? ChevronUp : ChevronDown}
                  size={12}
                  color={selected ? palette.bg : palette.textMuted}
                />
              ) : null
            }
          />
          {placesOpen ? (
            <EstablishmentDropdown
              selected={establishmentTypes}
              onChange={setEstablishmentTypes}
              maxHeight={Math.max(240, screenHeight - insets.top - 220 - insets.bottom)}
            />
          ) : null}
          {mapQuery ? (
            <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Clear search ${mapQuery}`}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                onPress={clearMapSearch}
                style={{
                  alignItems: "center",
                  backgroundColor: palette.surface,
                  borderColor: palette.orange,
                  borderRadius: radii.pill,
                  borderWidth: 1,
                  flexDirection: "row",
                  gap: spacing[1],
                  minHeight: 32,
                  paddingHorizontal: spacing[3],
                  ...shadows.floating,
                }}
              >
                <AppText variant="micro" numberOfLines={1} style={{ maxWidth: 200 }}>
                  {`"${mapQuery}"`}
                </AppText>
                <AppSymbol name="xmark" fallback={X} color={palette.textMuted} size={14} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`See all results for ${mapQuery}`}
                hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
                onPress={() => navigation.navigate("SearchResults", { initialQuery: mapQuery })}
              >
                <AppText variant="micro" tone="accent" style={{ fontWeight: "700" }}>
                  See all results
                </AppText>
              </Pressable>
            </View>
          ) : null}
          {isLocationApproximate && !placesOpen ? (
            <LocationGate row source="map" title="Location is off" body="Choose a place" />
          ) : null}
          {/* With no cards yet the sheet itself says it is loading, or that it failed. */}
          {mapLoadState === "idle" ||
          isFirstLoad ||
          (mapLoadState === "error" && hasMessage) ||
          (mapLoadState === "loading" && !showLoadingPill) ? null : (
            <Pressable
              accessibilityRole={mapLoadState === "error" ? "button" : "text"}
              accessibilityLabel={
                mapLoadState === "error" ? "Couldn't load places. Tap to retry." : "Loading places"
              }
              accessibilityLiveRegion="polite"
              disabled={mapLoadState !== "error"}
              hitSlop={6}
              onPress={() => setMapReloadKey((key) => key + 1)}
              style={{
                alignSelf: "flex-start",
                backgroundColor: palette.surface,
                borderColor: palette.border,
                borderRadius: radii.pill,
                borderWidth: 1,
                minHeight: 32,
                justifyContent: "center",
                paddingHorizontal: spacing[3],
                ...shadows.floating,
              }}
            >
              <AppText variant="micro" tone={mapLoadState === "error" ? "accent" : "secondary"}>
                {mapLoadState === "error"
                  ? "Couldn't load places. Tap to retry."
                  : "Loading places…"}
              </AppText>
            </Pressable>
          )}
          {pinsAreCapped ? (
            <AppText
              variant="micro"
              tone="secondary"
              accessibilityLiveRegion="polite"
              style={{ alignSelf: "flex-start" }}
            >
              Zoom in to see all places
            </AppText>
          ) : null}
        </View>
      </SafeAreaView>

      {/* Recentre, alone at the thumb */}
      <Animated.View
        style={[
          {
            position: "absolute",
            // Rides on top of the sheet (translateY follows its top edge) and fades once the
            // list is stretched over the map.
            bottom: spacing[4],
            right: spacing[4],
            zIndex: zIndex.overlay,
          },
          floatingButtonsStyle,
        ]}
        pointerEvents="box-none"
      >
        <CircularGlassButton
          icon={isCenteredOnUser ? "nearMe" : "location"}
          iconColor={palette.orangeText}
          accessibilityLabel={
            isLocationApproximate ? "Use my location" : "Recenter map on your location"
          }
          onPress={() => {
            if (isLocationApproximate) {
              // Ask for the device location; the map follows the phone, so a refusal just says so.
              void grantLocation().then((granted) => {
                if (!granted) {
                  // Access can be on and the fix still fail (indoors, no GPS).
                  const isAccessOn = useLocationStore.getState().permission === "granted";
                  showToast({
                    message: isAccessOn
                      ? "Couldn't find your location. Try again."
                      : "Location access is off. Turn it on in Settings to use your location.",
                    tone: "info",
                  });
                }
              });
              return;
            }
            setMapCenter(currentLocation);
          }}
        />
      </Animated.View>

      {/* Bottom sheet: detents are the resting heights, the handle carries the Cards / List switch */}
      <BottomSheet
        ref={sheetRef}
        index={displayMode === "list" ? LIST_SNAP_INDEX : CARDS_SNAP_INDEX}
        snapPoints={snapPoints}
        animatedPosition={sheetPosition}
        enableDynamicSizing={false}
        enablePanDownToClose={false}
        enableOverDrag
        // The cards swipe sideways: the sheet must not claim that drag, or it needs several
        // tries. The grabber strip still moves the sheet.
        enableContentPanningGesture={displayMode === "list"}
        handleComponent={renderSheetHandle}
        onAnimate={(_from, to) => {
          // Dragging the sheet puts the search box away, like any scrolling surface.
          Keyboard.dismiss();
          sheetIndexRef.current = to;
        }}
        backgroundStyle={{
          backgroundColor: palette.surface,
          borderTopLeftRadius: radii.xl,
          borderTopRightRadius: radii.xl,
          ...shadows.floating,
        }}
        style={{ zIndex: zIndex.sheet }}
      >
        {sheetMessage ? (
          <SheetMessage {...sheetMessage} />
        ) : isFirstLoad ? (
          // Quiet for a moment, then the shape of the cards on their way.
          <View
            accessible={showLoadingPill}
            accessibilityLabel={showLoadingPill ? "Loading places" : undefined}
            style={{
              flexDirection: "row",
              gap: spacing[4],
              overflow: "hidden",
              paddingHorizontal: spacing[4],
              paddingTop: SHEET_CARD_TOP_PADDING,
            }}
            testID="map-first-load"
          >
            {showLoadingPill
              ? [0, 1].map((slot) => (
                  <View key={slot} style={{ gap: CARD_TEXT_PADDING, width: CARD_WIDTH }}>
                    <Skeleton
                      width={CARD_WIDTH}
                      height={CARD_IMAGE_HEIGHT}
                      borderRadius={componentRadii.card}
                    />
                    <Skeleton width="70%" height={16} />
                    <Skeleton width="50%" height={12} />
                    <Skeleton width="40%" height={12} />
                  </View>
                ))
              : null}
          </View>
        ) : displayMode === "list" ? (
          <BottomSheetScrollView
            ref={listRef}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: insets.bottom + spacing[6] }}
          >
            {/* Edge-to-edge rows split by a hairline, like the other lists: no card, no gap. */}
            {venueCards.map((venue, index) => (
              <PressableScale
                key={venue.id}
                accessibilityRole="button"
                accessibilityLabel={cardText(venue).label}
                accessibilityState={{ selected: venue.id === selectedVenueId }}
                onLayout={(event) => {
                  listRowYRef.current[venue.id] = event.nativeEvent.layout.y;
                }}
                onPress={() => openCard(venue.id, index)}
                style={{
                  alignItems: "center",
                  backgroundColor: venue.id === selectedVenueId ? palette.bgSoft : palette.surface,
                  borderBottomColor: palette.border,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  flexDirection: "row",
                  gap: spacing[3],
                  paddingHorizontal: spacing[4],
                  paddingVertical: spacing[3],
                }}
              >
                <View
                  style={{
                    borderRadius: radii.md,
                    height: LIST_THUMB_SIZE,
                    overflow: "hidden",
                    width: LIST_THUMB_SIZE,
                  }}
                >
                  <MapVenueImage venue={venue} logoSize={48} />
                </View>
                <View style={{ flex: 1 }}>
                  <MapCardLines
                    name={venue.name}
                    rating={cardText(venue).rating}
                    hours={cardText(venue).hours}
                    distance={cardText(venue).distance}
                    location={cardText(venue).location}
                  />
                </View>
                <AppSymbol
                  name="chevron.forward"
                  fallback={ChevronRight}
                  color={palette.textMuted}
                  size={16}
                />
              </PressableScale>
            ))}
          </BottomSheetScrollView>
        ) : (
          <View
            style={{
              height: CAROUSEL_CONTENT_HEIGHT + insets.bottom,
              paddingTop: SHEET_CARD_TOP_PADDING,
            }}
          >
            <BottomSheetScrollView
              ref={carouselRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToInterval={CARD_WIDTH + spacing[4]}
              snapToAlignment="start"
              disableIntervalMomentum
              nestedScrollEnabled
              // Swiping to a card lights up its pin.
              onMomentumScrollEnd={(event) => {
                const index = Math.round(
                  event.nativeEvent.contentOffset.x / (CARD_WIDTH + spacing[4]),
                );
                const card = venueCards[index];
                if (card && card.id !== selectedVenueId) setSelectedVenueId(card.id);
              }}
              contentContainerStyle={{
                gap: spacing[4],
                paddingHorizontal: spacing[4],
              }}
            >
              {venueCards.map((venue, index) => (
                <PressableScale
                  key={venue.id}
                  accessibilityRole="button"
                  accessibilityLabel={cardText(venue).label}
                  accessibilityState={{ selected: venue.id === selectedVenueId }}
                  onPress={() => openCard(venue.id, index)}
                  style={[
                    {
                      backgroundColor: palette.surface,
                      borderColor: venue.id === selectedVenueId ? palette.orange : "transparent",
                      borderRadius: componentRadii.card,
                      borderWidth: 2,
                      overflow: "hidden",
                      width: CARD_WIDTH,
                    },
                    shadows.floating,
                  ]}
                >
                  <View style={{ height: cardImageHeight }}>
                    <MapVenueImage venue={venue} logoSize={56} />
                  </View>
                  <View style={{ padding: CARD_TEXT_PADDING }}>
                    <MapCardLines
                      name={venue.name}
                      rating={cardText(venue).rating}
                      hours={cardText(venue).hours}
                      distance={cardText(venue).distance}
                      location={cardText(venue).location}
                      fillWhenEmpty
                    />
                  </View>
                </PressableScale>
              ))}
            </BottomSheetScrollView>
          </View>
        )}
      </BottomSheet>
      <ClusterStallsSheet
        visible={clusterSheetOpen && clusterPick !== null}
        totalCount={clusterPick?.count ?? 0}
        loading={clusterPick?.loading ?? false}
        stalls={(clusterPick?.venues ?? []).map<ClusterStallRow>((venue) => {
          const hours = clusterPick?.hoursById.get(venue.id);
          const distance = formatDistanceLabel(distanceFromDiner(venue, dinerLocation));
          const location = formatMapCardLocation(venue);
          const detail = [hours, distance].filter(Boolean).join(" · ");
          return {
            id: venue.id,
            name: venue.name,
            detail: detail || undefined,
            location: location || undefined,
            accessibilityLabel: [`Open ${venue.name}`, detail, location].filter(Boolean).join(". "),
          };
        })}
        onClose={() => {
          const run = ++clusterPickRun.current;
          returnToClusterRef.current = false;
          setClusterSheetOpen(false);
          // Cleared once the sheet has slid away, so its rows do not vanish mid-animation.
          setTimeout(() => {
            if (run === clusterPickRun.current) setClusterPick(null);
          }, 260);
        }}
        onSelect={(stallId) => {
          trackAnalyticsEvent("map_cluster_stall_picked", { stall_id: stallId });
          returnToClusterRef.current = true;
          setClusterSheetOpen(false);
          openStall(stallId);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sheetHeader: {
    width: "100%",
    height: SHEET_HEADER_HEIGHT,
    alignItems: "center",
  },
  sheetTitleRow: {
    alignItems: "center",
    bottom: 0,
    flexDirection: "row",
    left: 0,
    position: "absolute",
    right: 0,
    top: 4,
  },
  dragHandleTarget: {
    alignItems: "center",
    height: SHEET_HEADER_HEIGHT,
    justifyContent: "flex-start",
    paddingTop: 6,
    width: 80,
  },
  dragBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
});
