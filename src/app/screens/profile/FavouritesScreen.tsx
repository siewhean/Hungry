import { useNavigation } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, View, useWindowDimensions } from "react-native";

import { CollectionAlbumCard, NewCollectionTile } from "@/components/portfolio";
import {
  SavedMapView,
  SavedSearchBox,
  SavedSearchResults,
  SavedStallRow,
  SwipeToRemove,
  type SavedMapViewPin,
  SavedViewSwitch,
} from "@/components/saved";
import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Button,
  Chip,
  EmptyState,
  IconButton,
  SegmentedControl,
  Skeleton,
  UnderlineTabs,
} from "@/components/ui";
import { isLiveMapAvailable } from "@/components/map/mapAvailability";
import { getRootNavigation } from "@/app/navigation/getRootNavigation";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { resolveListItemCount } from "@/features/checklistPortfolio/listLabels";
import { formatDistanceFromUser } from "@/features/detail/stallLocation";
import { prefetchStallDetail, preloadRoute } from "@/features/navigation/prefetch";
import { describeMissingStalls } from "@/features/profile/loadVenuesByIds";
import { useRetryableLoad } from "@/features/profile/useRetryableLoad";
import { useVisitedStallIds } from "@/features/profile/visitedStalls";
import {
  SAVED_SECTION_LABELS,
  fitSavedPins,
  getSavedOrigin,
  matchesSavedDishQuery,
  visibleSavedSections,
  type SavedSection,
} from "@/features/saved/savedDishes";
import { useListCovers } from "@/features/saved/useListCovers";
import { useSavedDishes } from "@/features/saved/useSavedDishes";
import { useSavedSearch } from "@/features/saved/useSavedSearch";
import {
  useSavedStalls,
  useVisitedStalls,
  type SavedStallsState,
} from "@/features/saved/useSavedStalls";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { reportError } from "@/lib/monitoring/reportError";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { ZoneStarterLists } from "@/features/saved/ZoneStarterLists";
import { getHungryService } from "@/lib/services/serviceProvider";
import { useLocationStore } from "@/store/useLocationStore";
import { usePortfolioStore } from "@/store/usePortfolioStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSavedViewStore } from "@/store/useSavedViewStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { Bite } from "@/lib/services/types";
import type { Portfolio, VenueSummary } from "@/types/domain";
import { ProfileGridSkeleton, ProfileReviewsSkeleton } from "./ProfileGridSkeleton";
import { ProfileScreenShell } from "./ProfileScreenShell";
import type { ProfileStackParamList } from "./ProfileStack";
import { SavedDishesSection } from "./SavedDishesSection";
import {
  CameraPlateIllustration,
  MapPinBowlIllustration,
} from "@/components/icons/food/PlaceIllustrations";

type Props = NativeStackScreenProps<ProfileStackParamList, "Favourites">;
type PrimarySavedTab = "saved" | "tried" | "lists";

export function SavedTabScreen() {
  const navigation = useNavigation<Props["navigation"]>();
  return <FavouritesScreen navigation={navigation} inTab />;
}

export { matchesSavedDishQuery, visibleSavedSections };

/**
 * Saved: the one place for everything the diner keeps. Dishes, Stalls and Lists (plus Posts
 * while the social feed is on) sit under one search box that looks across all of them and the
 * diner's own reviews. The section, the Want to try / Tried choice and the List / Map choice are
 * remembered while the app is open, and `section` in the route opens a given section.
 */
export function FavouritesScreen({
  navigation,
  route,
  inTab = false,
}: Pick<Props, "navigation"> & { route?: Props["route"]; inTab?: boolean }) {
  const authenticatedUserId = useSessionStore((state) => state.authenticatedUserId);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const profileId = useProfileStore((state) => state.profile.id);
  const { palette, spacing } = useHungryTheme();
  const section = useSavedViewStore((state) => state.section);
  const setSection = useSavedViewStore((state) => state.setSection);
  const tab = useSavedViewStore((state) => state.tab);
  const setTab = useSavedViewStore((state) => state.setTab);
  const mode = useSavedViewStore((state) => state.mode);
  const setMode = useSavedViewStore((state) => state.setMode);
  const rootNavigation = getRootNavigation(navigation as any);
  const showToast = useUIStore((state) => state.showToast);
  const requireAccount = useRequireAccount();
  const [primaryTab, setPrimaryTab] = useState<PrimarySavedTab>("saved");
  const [query, setQuery] = useState("");
  // In the tab, search is an icon in the header; its box replaces the controls while it is open.
  const [searchOpen, setSearchOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // A deep link to a section (hungry://... Lists) wins over where the diner left it.
  const requestedSection = route?.params?.section;
  useEffect(() => {
    if (requestedSection) setSection(requestedSection);
  }, [requestedSection, setSection]);
  const sections = visibleSavedSections(FEATURE_FLAGS.socialFeedEnabled);
  const rememberedSection = sections.includes(section) ? section : "dishes";
  const personalSections = sections.filter((key) => key !== "lists");
  const activeSection: SavedSection = inTab
    ? primaryTab === "lists"
      ? "lists"
      : primaryTab === "tried" && rememberedSection === "posts"
        ? "dishes"
        : rememberedSection === "lists"
          ? "dishes"
          : rememberedSection
    : rememberedSection;
  const dishTab = inTab ? (primaryTab === "tried" ? "tried" : "want") : tab;

  // Loaded here, not inside the Dishes tab, so the header count matches the cards below.
  const userKey = `${authenticatedUserId ?? "guest"}:${profileId}`;
  const savedDishes = useSavedDishes(userKey);

  // Stalls and lists are read as soon as a search, the Stalls section or the Lists section needs
  // them, then kept.
  const searching = query.trim() !== "";
  const [stallsWanted, setStallsWanted] = useState(false);
  useEffect(() => {
    if (searching || activeSection === "stalls") setStallsWanted(true);
  }, [activeSection, searching]);
  const savedStalls = useSavedStalls(stallsWanted);
  const rememberedStallTab = useSavedViewStore((state) => state.stallTab);
  const stallTab = inTab ? (primaryTab === "tried" ? "visited" : "saved") : rememberedStallTab;
  // Visited stalls are read only once that tab is open; its count in the control comes from ids.
  const visitedStalls = useVisitedStalls(
    stallsWanted && activeSection === "stalls" && stallTab === "visited",
  );

  const ownerId = (isAuthenticated ? authenticatedUserId : undefined) ?? profileId;
  const portfolios = usePortfolioStore((state) => state.portfolios);
  const mineIds = usePortfolioStore((state) => state.scopeIds.mine);
  const loadPortfolioScope = usePortfolioStore((state) => state.loadPortfolioScope);
  const canLoadLists = FEATURE_FLAGS.portfoliosEnabled && isAuthenticated;
  const loadOwnLists = useCallback(
    async () => {
      if (canLoadLists) await loadPortfolioScope("mine");
    },
    // ownerId: a different account reloads its own lists.

    [canLoadLists, loadPortfolioScope, ownerId],
  );
  const { failed: listsFailed, retry: retryLists } = useRetryableLoad(loadOwnLists, "saved lists");
  const ownLists = useMemo(() => {
    const byId = new Map(portfolios.map((portfolio) => [portfolio.id, portfolio]));
    return (mineIds ?? [])
      .map((id) => byId.get(id))
      .filter((portfolio): portfolio is Portfolio => Boolean(portfolio));
  }, [mineIds, portfolios]);

  const searchableDishes = useMemo(
    () => savedDishes.savedIds.flatMap((id) => savedDishes.cards.get(id) ?? []),
    [savedDishes.cards, savedDishes.savedIds],
  );
  const savedSearch = useSavedSearch({
    rawQuery: query,
    userId: ownerId,
    dishes: searchableDishes,
    stalls: savedStalls.stalls,
    lists: ownLists,
  });
  // "No matches" is only honest once your dishes, stalls and lists have been read too.
  const listsLoading = canLoadLists && mineIds === undefined && !listsFailed;
  const sourceStatuses = [savedDishes.status, savedStalls.status];
  const nothingFound = savedSearch.status === "ready" && savedSearch.results.total === 0;
  const search = {
    ...savedSearch,
    status:
      nothingFound && (listsFailed || sourceStatuses.includes("error"))
        ? ("error" as const)
        : nothingFound && (listsLoading || sourceStatuses.includes("loading"))
          ? ("loading" as const)
          : savedSearch.status,
  };
  const retrySearch = () => {
    if (savedDishes.status === "error") void savedDishes.reload().catch(() => undefined);
    if (savedStalls.status === "error") savedStalls.retry();
    if (listsFailed) retryLists();
    savedSearch.retry?.();
  };

  // One event per finished search, not per keystroke.
  const searchedFor = useRef<string | null>(null);
  useEffect(() => {
    if (search.status !== "ready" || searchedFor.current === search.query) return;
    searchedFor.current = search.query;
    trackAnalyticsEvent("saved_search_used", {
      scope: "all",
      query_length: search.query.length,
      result_count: search.results.total,
      dishes: search.results.dishes.length,
      stalls: search.results.stalls.length,
      lists: search.results.lists.length,
      reviews: search.results.reviews.length,
    });
  }, [search.query, search.results, search.status]);

  // List / Map at the top right (where Home has it), for Dishes and Stalls once there is
  // something to put on a map, and not while a search is showing.
  const showMapSwitch =
    isLiveMapAvailable() &&
    !searching &&
    ((activeSection === "dishes" &&
      (dishTab === "tried" ? savedDishes.triedIds : savedDishes.savedIds).some((id) =>
        savedDishes.cards.has(id),
      )) ||
      (activeSection === "stalls" && savedStalls.stalls.length > 0));

  const chooseSection = (next: SavedSection) => {
    if (next === activeSection) return;
    setSection(next);
    trackAnalyticsEvent("saved_section_changed", { section: next, previous: activeSection });
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      const results = await Promise.allSettled([
        savedDishes.reload(),
        canLoadLists ? loadPortfolioScope("mine") : Promise.resolve(),
      ]);
      const failed = results.find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );
      if (stallsWanted) {
        savedStalls.retry();
        if (activeSection === "stalls" && stallTab === "visited") visitedStalls.retry();
      }
      if (failed) throw failed.reason;
    } catch (error) {
      reportError(error, { screen: "Favourites", action: "refresh" });
      showToast({ message: "Couldn't refresh. Try again.", tone: "error" });
    } finally {
      setRefreshing(false);
    }
  };

  function openListsScreen(target: "PortfoliosHome" | "PortfolioCreate" | "ChecklistsHome") {
    if (!inTab) {
      navigation.navigate(target);
      return;
    }
    if (target === "PortfolioCreate") {
      if (!requireAccount("Sign in to make a list.", { name: "PortfolioCreate" })) return;
      rootNavigation.navigate("PortfolioCreate");
      return;
    }
    const params = { screen: "Profile" as const, params: { screen: target } };
    rootNavigation.navigate("MainTabs", params);
  }

  function openList(portfolioId: string) {
    if (!inTab) {
      navigation.navigate("PortfolioDetail", { portfolioId });
      return;
    }
    rootNavigation.navigate("PortfolioDetail", { portfolioId });
  }

  const mapSwitch =
    showMapSwitch && !searchOpen ? (
      <SavedViewSwitch
        accessibilityLabel={`Show saved ${activeSection === "stalls" ? "stalls" : "dishes"} as a list or on a map`}
        value={mode}
        onChange={setMode}
      />
    ) : undefined;
  const kindControl =
    inTab && !searchOpen ? (
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Dishes and stalls"
        style={{ flexDirection: "row", gap: spacing[2] }}
      >
        {personalSections
          .filter((key) => primaryTab !== "tried" || key !== "posts")
          .map((key) => (
            <Chip
              key={key}
              accessibilityRole="tab"
              label={SAVED_SECTION_LABELS[key]}
              selected={key === activeSection}
              onPress={() => chooseSection(key)}
            />
          ))}
      </View>
    ) : undefined;

  return (
    <ProfileScreenShell
      title="Saved"
      showBack={!inTab}
      headerRight={
        inTab && !searchOpen ? (
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
            <IconButton
              accessibilityLabel="Search saved"
              variant="ghost"
              icon={<AppSymbol name="search" color={palette.text} size={20} />}
              onPress={() => setSearchOpen(true)}
            />
            {mapSwitch}
          </View>
        ) : (
          mapSwitch
        )
      }
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}
    >
      {inTab && !searchOpen ? (
        <SegmentedControl<PrimarySavedTab>
          accessibilityLabel="Saved, Tried or Lists"
          value={primaryTab}
          onChange={setPrimaryTab}
          options={[
            { value: "saved", label: "Saved" },
            { value: "tried", label: "Tried" },
            { value: "lists", label: "Lists" },
          ]}
        />
      ) : null}
      {inTab ? null : <SavedSearchBox value={query} onChangeText={setQuery} />}
      {inTab && searchOpen ? (
        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
          <View style={{ flex: 1 }}>
            <SavedSearchBox autoFocus value={query} onChangeText={setQuery} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel search"
            onPress={() => {
              setQuery("");
              setSearchOpen(false);
            }}
            style={{ justifyContent: "center", minHeight: 44, paddingHorizontal: spacing[1] }}
          >
            <AppText variant="bodyBold" style={{ color: palette.orangeText }}>
              Cancel
            </AppText>
          </Pressable>
        </View>
      ) : null}
      {searching ? (
        <SavedSearchResults
          search={search}
          onClear={() => setQuery("")}
          onRetry={retrySearch}
          onOpenDish={(dish) => {
            trackAnalyticsEvent("saved_item_opened", {
              item_type: "dish",
              dish_id: dish.id,
              source: "search",
            });
            rootNavigation.navigate("DishDetail", { dishId: dish.id, source: "saved" });
          }}
          onOpenStall={(venue) => rootNavigation.navigate("StallDetail", { venueId: venue.id })}
          onOpenList={(portfolio) => openList(portfolio.id)}
          onOpenReview={(review) => {
            if (review.id) rootNavigation.navigate("ReviewDetail", { reviewId: review.id });
          }}
        />
      ) : (
        <>
          {inTab ? null : (
            <UnderlineTabs
              accessibilityLabel="Saved sections"
              fill
              tabs={sections.map((key) => ({
                value: key,
                label: SAVED_SECTION_LABELS[key],
                accessibilityLabel: `Saved ${SAVED_SECTION_LABELS[key].toLowerCase()}`,
              }))}
              value={activeSection}
              onChange={chooseSection}
            />
          )}
          {activeSection === "stalls" || activeSection === "posts" ? kindControl : null}
          {activeSection === "stalls" ? (
            <SavedStallsSection
              state={savedStalls}
              visited={visitedStalls}
              fixedTab={inTab ? stallTab : undefined}
              onOpenStall={(venueId) => rootNavigation.navigate("StallDetail", { venueId })}
              preload={(venueId) => {
                prefetchStallDetail(venueId);
                preloadRoute(rootNavigation, "StallDetail", { venueId });
              }}
            />
          ) : activeSection === "posts" && FEATURE_FLAGS.socialFeedEnabled ? (
            <SavedPostsSection
              onOpenPost={(postId) => rootNavigation.navigate("ActivityPostDetail", { postId })}
            />
          ) : activeSection === "lists" ? (
            <>
              {inTab ? (
                <ZoneStarterLists
                  onOpenDish={(dishId) =>
                    rootNavigation.navigate("DishDetail", { dishId, source: "saved" })
                  }
                />
              ) : null}
              <SavedListsSection
                lists={ownLists}
                failed={listsFailed}
                isLoading={listsLoading}
                onRetry={retryLists}
                onOpenList={openList}
                onCreateList={() => openListsScreen("PortfolioCreate")}
                onOpenSharedLists={() => openListsScreen("PortfoliosHome")}
                onOpenChecklists={() => openListsScreen("ChecklistsHome")}
              />
            </>
          ) : (
            <SavedDishesSection
              navigation={navigation}
              saved={savedDishes}
              tab={dishTab}
              onTabChange={inTab ? undefined : setTab}
              mode={mode}
              onModeChange={setMode}
              kindControl={kindControl}
              showSort={!searchOpen}
            />
          )}
        </>
      )}
    </ProfileScreenShell>
  );
}

/**
 * Posts you saved from Home or a post page, newest save first. Read by id on the server, so an
 * older saved post still shows (the feed window does not cut it off).
 */
function SavedPostsSection({ onOpenPost }: { onOpenPost: (postId: string) => void }) {
  const { palette, spacing } = useHungryTheme();
  const [bites, setBites] = useState<Bite[] | null>(null);
  const loadSavedPosts = useCallback(
    () => getHungryService().social.getSavedBites().then(setBites),
    [],
  );
  const { failed: loadFailed, retry } = useRetryableLoad(loadSavedPosts, "saved posts");

  if (bites === null) {
    if (loadFailed) {
      return (
        <EmptyState
          kind="error"
          title="Couldn't load saved posts"
          body="Check your connection and try again."
          ctaLabel="Retry"
          onPress={retry}
        />
      );
    }
    return <ProfileGridSkeleton />;
  }
  if (bites.length === 0) {
    return (
      <EmptyState
        title="No saved posts yet"
        body="Tap the bookmark on a post to keep it here."
        icon={<CameraPlateIllustration testID="saved-posts-empty-art" />}
      />
    );
  }
  return (
    <View
      testID="saved-posts-grid"
      style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -spacing[4] }}
    >
      {bites.map((bite) => (
        <Pressable
          key={bite.id}
          accessibilityRole="button"
          accessibilityLabel={`Open saved post ${bite.caption || bite.dishName || bite.id}`}
          onPress={() => onOpenPost(bite.id)}
          style={{ width: "33.333%", aspectRatio: 1, padding: 1, backgroundColor: palette.bgSoft }}
        >
          <AccessibleImage
            source={{ uri: bite.photoUrl }}
            decorative
            style={{ width: "100%", height: "100%" }}
            contentFit="cover"
          />
        </Pressable>
      ))}
    </View>
  );
}

/** Where "how far" is measured from (the device, or a place picked by hand), if either is known. */
function useSavedStallOrigin() {
  const permission = useLocationStore((store) => store.permission);
  const currentLocation = useLocationStore((store) => store.currentLocation);
  const manualCoordinate = useLocationStore((store) => store.manualCoordinate);
  return useMemo(
    () => getSavedOrigin({ permission, currentLocation, manualCoordinate }),
    [currentLocation, manualCoordinate, permission],
  );
}

/**
 * Saved > Stalls: Saved / Visited as a segmented control, like Want to try / Tried on dishes.
 * Saved is the list below (with the map); Visited is every stall the diner marked visited or
 * reviewed a dish at, so there is one clear place to see the stalls they have tried.
 */
function SavedStallsSection({
  state,
  visited,
  fixedTab,
  onOpenStall,
  preload,
}: {
  state: SavedStallsState;
  visited: SavedStallsState;
  fixedTab?: "saved" | "visited";
  onOpenStall: (venueId: string) => void;
  preload: (venueId: string) => void;
}) {
  const { spacing } = useHungryTheme();
  const rememberedTab = useSavedViewStore((store) => store.stallTab);
  const stallTab = fixedTab ?? rememberedTab;
  const setStallTab = useSavedViewStore((store) => store.setStallTab);
  const visitedCount = useVisitedStallIds({ cachedOnly: false }).length;
  return (
    <View style={{ gap: spacing[3] }}>
      {fixedTab === undefined ? (
        <SegmentedControl
          compact
          accessibilityLabel="Show stalls you saved or have visited"
          value={stallTab}
          onChange={setStallTab}
          options={[
            {
              value: "saved",
              label: state.status === "ready" ? `Saved (${state.stalls.length})` : "Saved",
            },
            { value: "visited", label: `Visited (${visitedCount})` },
          ]}
        />
      ) : null}
      {stallTab === "visited" ? (
        <VisitedStallsList state={visited} onOpenStall={onOpenStall} preload={preload} />
      ) : (
        <SavedStallsList state={state} onOpenStall={onOpenStall} preload={preload} />
      )}
    </View>
  );
}

/** Stalls you have been to, most recent first. Nothing to remove here: the row just opens it. */
function VisitedStallsList({
  state,
  onOpenStall,
  preload,
}: {
  state: SavedStallsState;
  onOpenStall: (venueId: string) => void;
  preload: (venueId: string) => void;
}) {
  const { spacing } = useHungryTheme();
  const origin = useSavedStallOrigin();
  if (state.status === "error") {
    return (
      <EmptyState
        kind="error"
        title="Couldn't load visited stalls"
        body="Check your connection and try again."
        ctaLabel="Retry"
        onPress={state.retry}
      />
    );
  }
  if (state.status === "loading") return <ProfileReviewsSkeleton />;
  const missingNote =
    state.missingCount > 0 ? (
      <AppText tone="secondary" variant="bodySmall">
        {describeMissingStalls(state.missingCount)}
      </AppText>
    ) : null;
  if (state.stalls.length === 0) {
    return state.missingCount > 0 ? (
      <EmptyState
        kind="error"
        title="Couldn't show your visited stalls"
        body={describeMissingStalls(state.missingCount)}
        ctaLabel="Retry"
        onPress={state.retry}
      />
    ) : (
      <EmptyState
        title="No visited stalls yet"
        body="Tap Mark visited on a stall page, or review a dish, to see the stall here."
        icon={<MapPinBowlIllustration testID="saved-visited-empty-art" />}
      />
    );
  }
  return (
    <View>
      {state.stalls.map((venue) => (
        <SavedStallRow
          key={venue.id}
          venue={venue}
          distanceLabel={
            venue.latitude !== undefined && venue.longitude !== undefined
              ? formatDistanceFromUser(origin, {
                  latitude: venue.latitude,
                  longitude: venue.longitude,
                })
              : undefined
          }
          onPressIn={() => preload(venue.id)}
          onOpen={() => {
            trackAnalyticsEvent("saved_item_opened", {
              item_type: "stall",
              venue_id: venue.id,
              source: "visited",
            });
            onOpenStall(venue.id);
          }}
        />
      ))}
      {missingNote}
    </View>
  );
}

/**
 * Stalls you saved with Save on a stall page, newest first, as rows with the stall's logo, where
 * it is, how far and whether it is open. A List / Map switch shows them as pins; swipe a row (or
 * tap the bookmark) to remove it, with Undo. The stall rows come from `useSavedStalls` in 50-id
 * batches, so a saved stall outside the cached directory still shows.
 */
function SavedStallsList({
  state,
  onOpenStall,
  preload,
}: {
  state: SavedStallsState;
  onOpenStall: (venueId: string) => void;
  preload: (venueId: string) => void;
}) {
  const { spacing } = useHungryTheme();
  const userId = useProfileStore((store) => store.profile.id);
  const toggleSaved = useStallInteractionStore((store) => store.toggleSaved);
  const showToast = useUIStore((store) => store.showToast);
  const requestedMode = useSavedViewStore((store) => store.mode);
  const setMode = useSavedViewStore((store) => store.setMode);
  // A remembered Map choice falls back to the list in a build that cannot draw a map.
  const mapAvailable = isLiveMapAvailable();
  const mode = mapAvailable ? requestedMode : "list";
  const origin = useSavedStallOrigin();
  const [pendingId, setPendingId] = useState<string | null>(null);

  const distanceFor = (venue: VenueSummary) =>
    venue.latitude !== undefined && venue.longitude !== undefined
      ? formatDistanceFromUser(origin, { latitude: venue.latitude, longitude: venue.longitude })
      : undefined;

  const removeStall = async (venue: VenueSummary) => {
    setPendingId(venue.id);
    try {
      await toggleSaved(userId, venue.id);
      showToast({
        message: "Removed from Saved.",
        tone: "success",
        duration: 5000,
        action: {
          label: "Undo",
          onPress: () => {
            toggleSaved(userId, venue.id).catch((error: unknown) => {
              reportError(error, { screen: "Favourites", action: "undo_remove_stall" });
              showToast({ message: "Couldn't undo that. Try again.", tone: "error" });
            });
          },
        },
      });
    } catch (error) {
      reportError(error, { screen: "Favourites", action: "remove_saved_stall" });
      showToast({ message: "Couldn't remove that stall. Try again.", tone: "error" });
    } finally {
      setPendingId(null);
    }
  };

  const mapped = useMemo(
    () =>
      state.stalls.filter((venue) => venue.latitude !== undefined && venue.longitude !== undefined),
    [state.stalls],
  );
  const pins = useMemo<SavedMapViewPin[]>(
    () =>
      mapped.map((venue) => ({
        id: venue.id,
        coordinate: { latitude: venue.latitude as number, longitude: venue.longitude as number },
        title: venue.name,
        count: 1,
      })),
    [mapped],
  );

  // The List / Map switch lives in the page header; the map opening is counted here, where the
  // pins are known. Only a change while this section is open counts, not arriving on a Map choice.
  const previousMode = useRef(mode);
  useEffect(() => {
    if (previousMode.current !== "map" && mode === "map") {
      trackAnalyticsEvent("saved_map_opened", {
        section: "stalls",
        pin_count: pins.length,
        not_on_map: state.stalls.length - pins.length,
        has_location: origin !== undefined,
      });
    }
    previousMode.current = mode;
    // Counts are read at the moment the map opens, not re-sent when they change.
  }, [mode]);

  const renderRow = (venue: VenueSummary, source: "list" | "map") => (
    <SavedStallRow
      key={venue.id}
      venue={venue}
      distanceLabel={distanceFor(venue)}
      removing={pendingId === venue.id}
      onPressIn={() => preload(venue.id)}
      onOpen={() => {
        trackAnalyticsEvent("saved_item_opened", {
          item_type: "stall",
          venue_id: venue.id,
          source,
        });
        onOpenStall(venue.id);
      }}
      onRemove={() => void removeStall(venue)}
    />
  );

  if (state.status === "error") {
    return (
      <EmptyState
        kind="error"
        title="Couldn't load saved stalls"
        body="Check your connection and try again."
        ctaLabel="Retry"
        onPress={state.retry}
      />
    );
  }
  if (state.status === "loading") return <ProfileReviewsSkeleton />;

  const missingNote =
    state.missingCount > 0 ? (
      <AppText tone="secondary" variant="bodySmall">
        {describeMissingStalls(state.missingCount)}
      </AppText>
    ) : null;

  if (state.stalls.length === 0) {
    // Every saved id came back with no stall: say so, rather than "No saved stalls yet".
    return state.missingCount > 0 ? (
      <EmptyState
        kind="error"
        title="Couldn't show your saved stalls"
        body={describeMissingStalls(state.missingCount)}
        ctaLabel="Retry"
        onPress={state.retry}
      />
    ) : (
      <EmptyState
        title="No saved stalls yet"
        body="Tap Save on a stall page to keep it here."
        icon={<MapPinBowlIllustration testID="saved-stalls-empty-art" />}
      />
    );
  }

  return (
    <View style={{ gap: spacing[3] }}>
      {mode === "map" ? (
        <SavedMapView
          pins={pins}
          noun="stall"
          origin={origin}
          notOnMapCount={state.stalls.length - pins.length}
          onShowNotOnMap={() => setMode("list")}
          renderPinCard={(pinId) => {
            const venue = mapped.find((candidate) => candidate.id === pinId);
            return venue ? renderRow(venue, "map") : null;
          }}
        />
      ) : (
        <View>
          {state.stalls.map((venue) => (
            <SwipeToRemove
              key={venue.id}
              label={venue.name}
              removing={pendingId === venue.id}
              onRemove={() => void removeStall(venue)}
            >
              {renderRow(venue, "list")}
            </SwipeToRemove>
          ))}
        </View>
      )}
      {missingNote}
    </View>
  );
}

/** Your lists as albums with real cover photos, and a tile to start a new one. */
function SavedListsSection({
  lists,
  failed,
  isLoading,
  onRetry,
  onOpenList,
  onCreateList,
  onOpenSharedLists,
  onOpenChecklists,
}: {
  lists: readonly Portfolio[];
  failed: boolean;
  /** The first read has not come back: an empty array does not mean "no lists" yet. */
  isLoading: boolean;
  onRetry: () => void;
  onOpenList: (portfolioId: string) => void;
  onCreateList: () => void;
  onOpenSharedLists: () => void;
  onOpenChecklists: () => void;
}) {
  const { componentRadii, spacing } = useHungryTheme();
  const { width } = useWindowDimensions();
  const items = usePortfolioStore((state) => state.items);
  // Two columns inside the screen's spacing[4] gutters.
  const tileWidth = (width - spacing[4] * 2 - spacing[3]) / 2;
  const covers = useListCovers(useMemo(() => lists.map((list) => list.id), [lists]));

  if (failed && lists.length === 0) {
    return (
      <EmptyState
        kind="error"
        title="Couldn't load your lists"
        body="Check your connection and try again."
        ctaLabel="Retry"
        onPress={onRetry}
      />
    );
  }

  const showSkeleton = isLoading && lists.length === 0;

  return (
    <View style={{ gap: spacing[4] }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[3] }}>
        <NewCollectionTile width={tileWidth} onPress={onCreateList} />
        {lists.map((portfolio) => (
          <CollectionAlbumCard
            key={portfolio.id}
            name={portfolio.name}
            itemCount={resolveListItemCount(portfolio, items[portfolio.id])}
            coverPhotos={covers.get(portfolio.id) ?? []}
            width={tileWidth}
            onPress={() => onOpenList(portfolio.id)}
          />
        ))}
        {showSkeleton ? (
          <View accessible accessibilityLabel="Loading your lists">
            <Skeleton width={tileWidth} height={tileWidth} borderRadius={componentRadii.card} />
          </View>
        ) : null}
      </View>
      {lists.length === 0 && !showSkeleton ? (
        <AppText variant="bodySmall" tone="secondary" style={{ textAlign: "center" }}>
          Make lists like &quot;Date night&quot; or &quot;Supper spots&quot;, then save dishes into
          them from any dish page.
        </AppText>
      ) : null}
      {FEATURE_FLAGS.portfoliosEnabled ? (
        <Button label="Shared and followed lists" variant="secondary" onPress={onOpenSharedLists} />
      ) : null}
      {FEATURE_FLAGS.collectionsEnabled ? (
        <Button label="Lists with progress" variant="secondary" onPress={onOpenChecklists} />
      ) : null}
    </View>
  );
}
