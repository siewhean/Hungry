import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";

import { getRootNavigation } from "@/app/navigation/getRootNavigation";
import {
  SavedDishRow,
  SavedMapView,
  SavedSortMenu,
  SwipeToRemove,
  type SavedMapViewPin,
} from "@/components/saved";
import { isLiveMapAvailable } from "@/components/map/mapAvailability";
import { AppText, EmptyState, SegmentedControl, Skeleton } from "@/components/ui";
import { MapPinBowlIllustration } from "@/components/icons/food/PlaceIllustrations";
import { prefetchDishDetail, preloadRoute } from "@/features/navigation/prefetch";
import {
  buildSavedDirectionsUrl,
  formatSavedDishDistance,
  getSavedOrigin,
  groupSavedMapPins,
  sortSavedDishes,
  type SavedSort,
} from "@/features/saved/savedDishes";
import { getShortOpenLabel } from "@/features/discover/homeStalls";
import { useDishStalls } from "@/features/saved/useDishStalls";
import { useMyDishMarks } from "@/features/saved/useMyDishMarks";
import type { SavedDishesState } from "@/features/saved/useSavedDishes";
import { confirmHaptic } from "@/lib/haptics";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { getExperimentVariant, useExperimentVariant } from "@/lib/experiments/experiments";
import type { SavedDishCard as SavedDish } from "@/lib/services/types";
import { openTrustedMapsUrl } from "@/lib/security/safeLinking";
import { useLocationStore } from "@/store/useLocationStore";
import { confirmUntickTried } from "@/features/detail/confirmUntickTried";
import { useSessionStore } from "@/store/useSessionStore";
import { useProfileStore } from "@/store/useProfileStore";
import type { SavedDishTab, SavedViewMode } from "@/store/useSavedViewStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { ProfileStackParamList } from "./ProfileStack";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { dishPrefillFrom } from "@/features/detail/dishPrefill";

type Tab = SavedDishTab;

/** How long the Undo toast stays up. */
const UNDO_TOAST_MS = 5000;
type Props = {
  navigation: NativeStackNavigationProp<ProfileStackParamList, "Favourites">;
  saved: SavedDishesState;
  tab: Tab;
  onTabChange?: (tab: Tab) => void;
  mode: SavedViewMode;
  onModeChange: (mode: SavedViewMode) => void;
  /** The Dishes / Stalls chips, drawn on the same row as Sort and kept while loading. */
  kindControl?: ReactNode;
  /** Only dishes whose stall is open now. */
  openOnly?: boolean;
  onShowAll?: () => void;
  /** False while the search box has taken the place of the controls. */
  showSort?: boolean;
};

/**
 * Saved > Dishes: Want to try / Tried as a segmented control, a List / Map switch, a sort menu
 * (Recent, Nearest, Top rated), a distance on each row, Directions to the stall's Google Maps
 * listing, swipe to remove and Undo. The same rows serve the live and the mock build. Search
 * lives at the top of the whole Saved page, not here.
 */
export function SavedDishesSection({
  navigation,
  saved,
  tab,
  onTabChange,
  mode: requestedMode,
  onModeChange,
  kindControl,
  openOnly = false,
  onShowAll,
  showSort = true,
}: Props) {
  const { palette, spacing } = useHungryTheme();
  const rootNavigation = getRootNavigation(navigation as never);
  const authenticatedUserId = useSessionStore((state) => state.authenticatedUserId);
  const reviewedDishIds = useProfileStore((state) => state.profile.reviewedDishIds);
  const toggleFavourite = useProfileStore((state) => state.toggleFavourite);
  const setDishTried = useProfileStore((state) => state.setDishTried);
  const showToast = useUIStore((state) => state.showToast);
  const permission = useLocationStore((state) => state.permission);
  const currentLocation = useLocationStore((state) => state.currentLocation);
  const manualCoordinate = useLocationStore((state) => state.manualCoordinate);
  const origin = useMemo(
    () => getSavedOrigin({ permission, currentLocation, manualCoordinate }),
    [currentLocation, manualCoordinate, permission],
  );
  // A remembered Map choice falls back to the list in a build that cannot draw a map.
  const mapAvailable = isLiveMapAvailable();
  const mode: SavedViewMode = mapAvailable ? requestedMode : "list";
  const [sort, setSort] = useState<SavedSort>("recent");
  const [pendingDishId, setPendingDishId] = useState<string | null>(null);
  const undoing = useRef(new Set<string>());
  const pickedSort = useRef(false);

  const isReady = saved.status === "ready";
  const idsForTab = tab === "want" ? saved.savedIds : saved.triedIds;
  const tabDishes = useMemo(
    () => idsForTab.flatMap((id) => saved.cards.get(id) ?? []),
    [idsForTab, saved.cards],
  );
  const wantCount = useMemo(
    () => saved.savedIds.filter((id) => saved.cards.has(id)).length,
    [saved.cards, saved.savedIds],
  );
  const triedCount = useMemo(
    () => saved.triedIds.filter((id) => saved.cards.has(id)).length,
    [saved.cards, saved.triedIds],
  );
  const unavailableCount =
    tab === "want" ? idsForTab.filter((id) => saved.goneIds.has(id)).length : 0;
  const stalls = useDishStalls(tabDishes);
  const openLabelOf = (dish: SavedDish) => {
    const stall = dish.venueId ? stalls.get(dish.venueId) : undefined;
    return stall ? getShortOpenLabel(stall) : undefined;
  };
  const visible = useMemo(
    () =>
      sortSavedDishes(
        openOnly ? tabDishes.filter((dish) => openLabelOf(dish)?.open) : tabDishes,
        sort,
        origin,
      ),
    [openOnly, origin, sort, stalls, tabDishes],
  );
  const marksFor = useMyDishMarks(authenticatedUserId ?? undefined, tab === "tried" && isReady);

  // Exposed only once the variant is on screen.
  const defaultSort = useExperimentVariant("saved_default_sort_v1", {
    enabled: isReady && tabDishes.length > 0 && origin !== undefined,
  });
  useEffect(() => {
    if (defaultSort === "nearest" && origin && !pickedSort.current) setSort("nearest");
  }, [defaultSort, origin]);

  const viewedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!isReady || viewedFor.current === tab) return;
    viewedFor.current = tab;
    trackAnalyticsEvent("saved_viewed", {
      tab,
      count: tab === "want" ? wantCount : triedCount,
      has_location: origin !== undefined,
    });
  }, [isReady, origin, tab, triedCount, wantCount]);

  const chooseSort = (next: SavedSort) => {
    if (next === "nearest" && !origin) {
      showToast({ message: "Turn on location to sort by nearest.", tone: "info" });
      return;
    }
    pickedSort.current = true;
    if (next === sort) return;
    trackAnalyticsEvent("saved_sort_changed", { sort: next, previous: sort, tab });
    setSort(next);
  };

  const openDish = (dish: SavedDish, position: number, source: "list" | "map" = "list") => {
    trackAnalyticsEvent("saved_item_opened", {
      item_type: "dish",
      dish_id: dish.id,
      position,
      tab,
      layout: "row",
      source,
    });
    rootNavigation.navigate("DishDetail", {
      dishId: dish.id,
      source: "saved",
      prefill: dishPrefillFrom(dish),
    });
  };

  const openDirections = (dish: SavedDish) => {
    const url = buildSavedDirectionsUrl(dish);
    if (!url) return;
    trackAnalyticsEvent("saved_directions_opened", {
      dish_id: dish.id,
      venue_id: dish.venueId,
      tab,
    });
    void openTrustedMapsUrl(url);
  };

  /** Undo of a remove or a Tried change: puts the dish back exactly as it was. */
  const undo = async (dish: SavedDish, action: () => Promise<boolean>) => {
    if (undoing.current.has(dish.id)) return;
    undoing.current.add(dish.id);
    try {
      const restored = await action();
      if (restored) trackAnalyticsEvent("saved_undo_used", { dish_id: dish.id, tab });
      else showToast({ message: "Couldn't undo that. Try again.", tone: "error" });
    } finally {
      undoing.current.delete(dish.id);
    }
  };

  const removeDish = async (dish: SavedDish) => {
    setPendingDishId(dish.id);
    try {
      const input = { id: dish.id, venueId: dish.venueId ?? "" };
      const result = await toggleFavourite(input, { surface: "saved" });
      if (result.status === "failed") {
        showToast({ message: result.message, tone: "error" });
      } else if (result.status === "removed") {
        // Exposed here, when the diner actually sees the toast.
        const withUndo =
          getExperimentVariant("saved_remove_undo_v1", { expose: true }) === "undo_toast";
        showToast(
          withUndo
            ? {
                message: "Removed from Saved.",
                tone: "success",
                duration: UNDO_TOAST_MS,
                action: {
                  label: "Undo",
                  onPress: () =>
                    void undo(dish, async () => {
                      const restored = await toggleFavourite(input, { surface: "saved_undo" });
                      return restored.status === "saved";
                    }),
                },
              }
            : { message: "Removed from Saved.", tone: "success" },
        );
      } else {
        showToast({ message: "This dish is still saved.", tone: "info" });
      }
    } finally {
      setPendingDishId(null);
    }
  };

  const toggleTried = async (dish: SavedDish) => {
    const wasTried = reviewedDishIds.includes(dish.id);
    const hasReview = Boolean(useProfileStore.getState().reviewEntries[dish.id]);
    if (wasTried && !(await confirmUntickTried(dish.name, hasReview))) return;
    const done = await setDishTried(dish.id, !wasTried);
    if (!done) {
      showToast({ message: "Couldn't update your tried dishes. Try again.", tone: "error" });
      return;
    }
    if (!wasTried) {
      const { useMascotStore } =
        require("@/store/useMascotStore") as typeof import("@/store/useMascotStore");
      useMascotStore.getState().recordDishTry({ id: dish.id, name: dish.name });
    }
    confirmHaptic();
    const withUndo =
      getExperimentVariant("saved_remove_undo_v1", { expose: true }) === "undo_toast";
    showToast({
      message: wasTried ? "Removed from your tried dishes." : "Marked as tried.",
      tone: "success",
      ...(withUndo
        ? {
            duration: UNDO_TOAST_MS,
            action: {
              label: "Undo",
              onPress: () => void undo(dish, () => setDishTried(dish.id, wasTried)),
            },
          }
        : {}),
    });
  };

  const openReview = (dish: SavedDish) => {
    if (!dish.venueId) return;
    rootNavigation.navigate("ReviewStack", {
      screen: "ReviewMain",
      params: { venueId: dish.venueId, dishId: dish.id },
    });
  };

  const { pins: mapPins, notOnMap } = useMemo(() => groupSavedMapPins(visible), [visible]);
  const viewPins = useMemo<SavedMapViewPin[]>(
    () =>
      mapPins.map((pin) => ({
        id: pin.id,
        coordinate: pin.coordinate,
        title: pin.venueName,
        count: pin.dishes.length,
      })),
    [mapPins],
  );

  // The List / Map switch lives in the page header; the map opening is counted here, where the
  // pins are known. Only a change while this section is open counts, not arriving on a Map choice.
  const previousMode = useRef(mode);
  useEffect(() => {
    if (previousMode.current !== "map" && mode === "map") {
      trackAnalyticsEvent("saved_map_opened", {
        section: "dishes",
        tab,
        pin_count: viewPins.length,
        not_on_map: notOnMap.length,
        has_location: origin !== undefined,
      });
    }
    previousMode.current = mode;
    // Counts are read at the moment the map opens, not re-sent when they change.
  }, [mode]);

  const renderDish = (dish: SavedDish, index: number, source: "list" | "map") => (
    <SavedDishRow
      key={dish.id}
      dish={dish}
      distanceLabel={formatSavedDishDistance(dish, origin)}
      tried={reviewedDishIds.includes(dish.id)}
      openLabel={openLabelOf(dish)}
      marks={tab === "tried" ? marksFor(dish.id) : undefined}
      canRemove={tab === "want"}
      onDirections={buildSavedDirectionsUrl(dish) ? () => openDirections(dish) : undefined}
      onOpen={() => openDish(dish, index, source)}
      onPressIn={() => {
        prefetchDishDetail(dish.id);
        preloadRoute(rootNavigation, "DishDetail", { dishId: dish.id });
      }}
      onRemove={() => void removeDish(dish)}
      onToggleTried={() => void toggleTried(dish)}
      onReview={dish.venueId ? () => openReview(dish) : undefined}
    />
  );

  if (saved.status === "loading") {
    return (
      <View style={{ gap: spacing[3] }}>
        {kindControl}
        <View accessibilityLabel="Loading saved dishes" style={{ gap: spacing[3] }}>
          <Skeleton height={88} />
          <Skeleton height={88} />
          <Skeleton height={88} />
        </View>
      </View>
    );
  }
  if (saved.status === "error") {
    return (
      <View style={{ gap: spacing[3] }}>
        {kindControl}
        <EmptyState
          kind="error"
          title="Couldn't load your saved dishes"
          body={`${saved.errorMessage ?? ""} Check your connection and try again.`.trim()}
          ctaLabel="Retry"
          onPress={() => void saved.reload()}
        />
      </View>
    );
  }

  const discoverDishes = () => rootNavigation.navigate("MainTabs", { screen: "Discover" });
  const hasDishes = tabDishes.length > 0;
  return (
    <View style={{ gap: spacing[3] }}>
      {/* Controls: when kindControl is present, give chips the full width and place Sort neatly underneath so no chip clips. */}
      {kindControl ? (
        <View style={{ gap: spacing[1], zIndex: 20 }}>
          {kindControl}
          {showSort && hasDishes && mode === "list" && tabDishes.length > 1 ? (
            <View style={{ alignItems: "flex-end", zIndex: 20 }}>
              <SavedSortMenu
                value={sort}
                hasLocation={origin !== undefined}
                onChange={chooseSort}
                labelled
              />
            </View>
          ) : null}
        </View>
      ) : (
        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2], zIndex: 20 }}>
          {onTabChange ? (
            <SegmentedControl
              compact
              accessibilityLabel="Show dishes you want to try or have tried"
              style={{ flex: 1 }}
              value={tab}
              onChange={onTabChange}
              options={[
                { value: "want", label: `Want to try (${wantCount})` },
                { value: "tried", label: `Tried (${triedCount})` },
              ]}
            />
          ) : null}
          {showSort && hasDishes && mode === "list" && tabDishes.length > 1 ? (
            <SavedSortMenu
              value={sort}
              hasLocation={origin !== undefined}
              onChange={chooseSort}
            />
          ) : null}
        </View>
      )}
      {hasDishes && openOnly && visible.length === 0 ? (
        <EmptyState
          title="Nothing open right now"
          body="None of your saved dishes are at a stall that is open."
          ctaLabel="Show all"
          onPress={onShowAll}
        />
      ) : hasDishes && mode === "map" ? (
        <SavedMapView
          pins={viewPins}
          noun="dish"
          origin={origin}
          notOnMapCount={notOnMap.length}
          onShowNotOnMap={() => onModeChange("list")}
          renderPinCard={(pinId) =>
            (mapPins.find((pin) => pin.id === pinId)?.dishes ?? []).map((dish, index) =>
              renderDish(dish, index, "map"),
            )
          }
        />
      ) : hasDishes ? (
        <View>
          {visible.map((dish, index) => (
            <SwipeToRemove
              key={dish.id}
              label={dish.name}
              enabled={tab === "want"}
              removing={pendingDishId === dish.id}
              onRemove={() => void removeDish(dish)}
            >
              {renderDish(dish, index, "list")}
            </SwipeToRemove>
          ))}
          {unavailableCount > 0 ? (
            <AppText tone="muted" variant="micro">
              {unavailableCount === 1
                ? "1 saved dish is not in the current catalog."
                : `${unavailableCount} saved dishes are not in the current catalog.`}
            </AppText>
          ) : null}
        </View>
      ) : unavailableCount > 0 ? (
        <EmptyState
          kind="error"
          title="Saved dishes unavailable"
          body="Your saved dishes are not in the current catalog."
          ctaLabel="Discover dishes"
          onPress={discoverDishes}
        />
      ) : (
        <EmptyState
          title={tab === "want" ? "Nothing saved yet" : "No dishes tried yet"}
          body={
            tab === "want"
              ? "Save dishes you want to try and they'll show up here."
              : "Mark a dish as tried to keep a record here."
          }
          icon={<MapPinBowlIllustration testID="saved-dishes-empty-art" />}
          ctaLabel="Discover dishes"
          onPress={discoverDishes}
        />
      )}
    </View>
  );
}
