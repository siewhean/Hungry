/**
 * WheelEntryAddSheet
 *
 * Bottom-sheet with 4 tabs for adding wheel entries:
 *   1. Search — text search → venue results
 *   2. Random — "Surprise me" picks a stall not already on the wheel: among the closest
 *      ones when location permission is granted, otherwise any stall
 *   3. Browse — browse by SearchCategory chips
 *   4. Favourites — from profile favourite dish IDs
 */

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
  AccessibilityInfo,
  Alert,
} from "react-native";
import {
  X,
  Search,
  Compass,
  Heart,
  Plus,
  ShieldAlert,
  Sparkles,
  Check,
} from "@/components/ui/appSymbolIcons";
import * as Haptics from "@/lib/haptics";

import {
  AppSymbol,
  AccessibleImage,
  AppText,
  Badge,
  Card,
  EmptyState,
  Input,
} from "@/components/ui";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { searchPickerStalls } from "@/features/checklistPortfolio/pickerSearch";
import {
  BEST_MATCH_PERCENT,
  bestDishMatchPercent,
  joinVenueSubtitle,
} from "@/features/wheel/venueRow";
import { formatDietaryFlag } from "@/features/detail/dietaryLabels";
import { hasDishTasteSignal } from "@/lib/ai/tasteEngine";
import { dishMatchesSearchCategory } from "@/lib/services/searchCategoryMatch";
import { loadFavouriteStalls, type FavouriteStall } from "@/features/wheel/favouriteStalls";
import { pickSurpriseCandidate } from "@/features/wheel/surprisePick";
import { getDataRepository } from "@/lib/services/serviceProvider";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { getTasteSimilarityWithDish, useProfileStore } from "@/store/useProfileStore";
import { MAX_WHEEL_ENTRIES, useWheelStore, type WheelAddResult } from "@/store/useWheelStore";
import { useHungryTheme } from "@/theme";
import type {
  SearchCategory,
  VenueSummary,
  DishDetail,
  DietaryFlag,
  UserProfile,
} from "@/types/domain";
import { reportError } from "@/lib/monitoring/reportError";

const CATEGORIES: SearchCategory[] = [
  "local favourites",
  "noodles",
  "rice",
  "desserts",
  "late night",
];

type Tab = "search" | "random" | "category" | "favourites";

// Without parties (production) the wheel is solo: no "party" or "group" wording.
const PARTY_ENABLED = FEATURE_FLAGS.wheelPartyEnabled;

/** Sheet height as a share of the screen. */
const SHEET_HEIGHT = "64%";

/** Stalls the server search returns for the Search tab. */
const SEARCH_RESULT_LIMIT = 30;

interface Props {
  visible: boolean;
  onClose: () => void;
}

/** Taste match (0-100) of a stall's best dish, using the same match as the dish page. */
function calculateMatchScore(dishes: DishDetail[], profile: UserProfile): number {
  return bestDishMatchPercent(
    dishes,
    (dish) => getTasteSimilarityWithDish(profile, dish),
    hasDishTasteSignal,
  );
}

function VenueRow({
  venue,
  hero,
  onAdd,
  matchScore = 0,
  added = false,
}: {
  venue: VenueSummary;
  /** First dish of the venue, looked up once when the venue list is built. */
  hero?: Pick<DishDetail, "name" | "imageUrl"> & Partial<Pick<DishDetail, "tasteTags">>;
  onAdd: () => void;
  /** Taste match percentage (0-100) of the stall's best dish. */
  matchScore?: number;
  /** Already on the wheel: a second slice would double its odds. */
  added?: boolean;
}) {
  const { palette, spacing, radii } = useHungryTheme();
  const isHighMatch = matchScore >= BEST_MATCH_PERCENT;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        added ? `${venue.name} is already on the wheel` : `Add ${venue.name} to wheel`
      }
      accessibilityState={{ disabled: added }}
      disabled={added}
      onPress={onAdd}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          gap: spacing[3],
          padding: spacing[4],
          borderBottomWidth: 1,
          borderBottomColor: palette.border,
          backgroundColor: pressed ? palette.bgSoft : palette.surface,
          opacity: added ? 0.6 : 1,
        },
      ]}
    >
      <View style={{ position: "relative" }}>
        {hero?.imageUrl ? (
          <AccessibleImage
            source={{ uri: hero.imageUrl }}
            style={{
              width: 56,
              height: 56,
              borderRadius: radii.md,
              borderWidth: isHighMatch ? 2 : 0,
              borderColor: palette.orange,
            }}
            contentFit="cover"
            accessibilityLabel={`${hero.name} photo`}
          />
        ) : (
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: radii.md,
              backgroundColor: palette.bgSoft,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <AppSymbol name="plus" fallback={Plus} size={20} color={palette.textMuted} />
          </View>
        )}
        {isHighMatch && (
          <View
            style={{
              position: "absolute",
              top: -6,
              left: -6,
              backgroundColor: palette.orangeControl,
              borderRadius: radii.pill,
              width: 20,
              height: 20,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 2,
              borderColor: palette.surface,
            }}
          >
            <AppSymbol
              name="sparkles"
              fallback={Sparkles}
              size={10}
              color={palette.textOnPrimary}
            />
          </View>
        )}
      </View>

      <View style={{ flex: 1, gap: spacing[1] }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: spacing[2],
          }}
        >
          <AppText style={{ fontWeight: "700", fontSize: 16 }}>{venue.name}</AppText>
          {isHighMatch && <Badge label="Best match" tone="orange" />}
        </View>
        <AppText variant="micro" tone="secondary">
          {joinVenueSubtitle([
            venue.floor,
            venue.unitNumber,
            hero?.tasteTags?.slice(0, 2).join(", "),
          ])}
        </AppText>
      </View>
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: radii.pill,
          backgroundColor: palette.orangeLight,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {added ? (
          <AppSymbol name="checkmark" fallback={Check} size={16} color={palette.orangeText} />
        ) : (
          <AppSymbol name="plus" fallback={Plus} size={16} color={palette.orangeText} />
        )}
      </View>
    </Pressable>
  );
}

function SheetLoading({ label }: { label: string }) {
  const { palette, spacing } = useHungryTheme();
  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      style={{ alignItems: "center", gap: spacing[3], padding: spacing[8] }}
    >
      <ActivityIndicator color={palette.orange} />
      <AppText tone="secondary">{label}</AppText>
    </View>
  );
}

export function WheelEntryAddSheet({ visible, onClose }: Props) {
  const { palette, spacing, radii, shadows } = useHungryTheme();
  const addEntry = useWheelStore((s) => s.addEntry);
  const entries = useWheelStore((s) => s.entries);
  const members = useWheelStore((s) => s.members);
  const profile = useProfileStore((s) => s.profile);
  const repository = getDataRepository();

  // Group dietary summary
  const groupDietaryRestrictions = useMemo(() => {
    const all = new Set<DietaryFlag>();
    members.forEach((m) => m.dietaryPreferences?.forEach((p) => all.add(p)));
    return Array.from(all);
  }, [members]);

  const [tab, setTab] = useState<Tab>("search");
  // Distance is used only once location permission is granted; otherwise the pick is uniform.
  const locationPermission = useLocationStore((state) => state.permission);
  const currentLocation = useLocationStore((state) => state.currentLocation);
  const manualCoordinate = useLocationStore((state) => state.manualCoordinate);
  const usesLocation = locationPermission === "granted";
  const surpriseOrigin = usesLocation
    ? getEffectiveLocation({ permission: locationPermission, currentLocation, manualCoordinate })
        .coordinate
    : undefined;
  const [query, setQuery] = useState("");
  // MD-W6: Browse opens on a category instead of "pick a category above".
  const [selectedCategory, setSelectedCategory] = useState<SearchCategory | null>(CATEGORIES[0]);
  // The last stall added, read out by the header so a quiet add is still confirmed.
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const addedVenueIds = new Set(entries.map((e) => e.venueId));

  const activeCount = entries.filter((e) => !e.isEliminated).length;
  const atEntryCap = activeCount >= MAX_WHEEL_ENTRIES;
  const favouriteDishIds = profile.favouriteDishIds;

  // MD-W2: the sheet stays open after an add, so several stalls take one visit. The row flips to
  // "already on the wheel" and the header counts them; Done (or the X) closes the sheet.
  function confirmAdded(name: string) {
    setNotice(null);
    setLastAdded(name);
  }

  // Feedback stays in the sheet, not in an alert (HIG, Alerts: "Avoid using an alert merely to
  // provide information"). The header line is a live region; VoiceOver hears it announced.
  function showNotice(message: string) {
    setNotice(message);
    AccessibilityInfo.announceForAccessibility(message);
  }

  function showNotAdded(name: string, reason: Exclude<WheelAddResult, "added">) {
    if (reason === "duplicate") showNotice(`${name} is already on the wheel`);
    else if (reason === "full")
      showNotice(`The wheel is full. Remove an option first (up to ${MAX_WHEEL_ENTRIES}).`);
    else showNotice(`Couldn't add ${name} right now. Try again in a moment.`);
  }

  // The store checks again: the wheel can change while the diet alert is up or between two taps.
  function addToWheel(venue: VenueSummary, imageUrl: string) {
    const result = addEntry(venue.id, venue.buildingId, venue.name, imageUrl);
    if (result !== "added") {
      showNotAdded(venue.name, result);
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    confirmAdded(venue.name);
  }

  function addVenue(venue: VenueSummary) {
    if (addedVenueIds.has(venue.id)) {
      showNotAdded(venue.name, "duplicate");
      return;
    }
    if (atEntryCap) {
      showNotAdded(venue.name, "full");
      return;
    }
    const dishes = repository.listDishesByVenue(venue.id);
    const venueDish = dishes[0];

    // Conflict detection: a need is a conflict only if no dish at the stall meets it.
    if (groupDietaryRestrictions.length > 0 && dishes.length > 0) {
      const conflicts = groupDietaryRestrictions.filter(
        (pref) => !dishes.some((dish) => dish.dietaryFlags.includes(pref)),
      );

      if (conflicts.length > 0) {
        Alert.alert(
          "May not suit your diet",
          `This stall may not accommodate: ${conflicts.map(formatDietaryFlag).join(", ")}. ${
            PARTY_ENABLED ? "Someone in your party has" : "You have"
          } these restrictions. Add anyway?`,
          [
            { text: "Pick something else", style: "cancel" },
            {
              text: "Add anyway",
              onPress: () => addToWheel(venue, venueDish?.imageUrl ?? ""),
            },
          ],
        );
        return;
      }
    }

    addToWheel(venue, venueDish?.imageUrl ?? "");
  }

  // Stalls the Surprise tab can still add; empty means every stall is already on the wheel.
  const surpriseCandidates = useMemo(() => {
    if (!visible || tab !== "random") return [];
    const onWheel = new Set(entries.map((e) => e.venueId));
    return repository.listBuildings().flatMap((b) =>
      repository
        .listVenuesByBuilding(b.id)
        .filter((v) => !onWheel.has(v.id))
        .map((venue) => ({ item: venue, coordinate: b.coordinate })),
    );
  }, [entries, repository, tab, visible]);
  const nothingLeftToAdd = tab === "random" && surpriseCandidates.length === 0;

  function addRandom() {
    const pick = pickSurpriseCandidate(surpriseCandidates, surpriseOrigin);
    if (!pick) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    addVenue(pick);
  }

  // ── Venue list for search + category ─────────────────────────────────────

  // Built once while the sheet is open: each venue's dishes are looked up a single time
  // (repositories index dishes by venue) and reused by search, browse and the rows.
  const allVenues = useMemo(() => {
    if (!visible) return [];
    return repository
      .listBuildings()
      .flatMap((b) =>
        repository.listVenuesByBuilding(b.id).map((v) => {
          const dishes = repository.listDishesByVenue(v.id);
          return {
            ...v,
            buildingId: b.id,
            dishes,
            hero: dishes[0] as DishDetail | undefined,
            matchScore: calculateMatchScore(dishes, profile),
          };
        }),
      )
      .sort((a, b) => b.matchScore - a.matchScore);
  }, [profile, repository, visible]);

  // Typing stays responsive: filtering runs on the deferred query.
  const deferredQuery = useDeferredValue(query);
  // The Search tab asks the server, which sees the whole catalog; the local cache is
  // capped by the API's row limit. If the server call fails it falls back to the cache.
  // The answer is kept with the text it is for, so one search's stalls never show under another.
  const [remoteSearch, setRemoteSearch] = useState<{
    query: string;
    /** null: the read failed. */
    venues: VenueSummary[] | null;
  } | null>(null);
  const remoteVenues = remoteSearch?.query === deferredQuery.trim() ? remoteSearch.venues : null;
  const searchPending = query.trim() !== "" && remoteSearch?.query !== query.trim();
  useEffect(() => {
    const normalizedQuery = deferredQuery.trim();
    if (!visible || tab !== "search" || !normalizedQuery) {
      setRemoteSearch(null);
      return;
    }
    let mounted = true;
    const timer = setTimeout(() => {
      searchPickerStalls(normalizedQuery, SEARCH_RESULT_LIMIT)
        .then((venues) => {
          if (mounted) setRemoteSearch({ query: normalizedQuery, venues });
        })
        .catch((error) => {
          reportError(error, { screen: "WheelEntryAddSheet", action: "search_venues" });
          if (mounted) setRemoteSearch({ query: normalizedQuery, venues: null });
        });
    }, 250);
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [visible, tab, deferredQuery]);

  const searchResults = useMemo(() => {
    const normalizedQuery = deferredQuery.trim().toLowerCase();
    if (tab !== "search" || !normalizedQuery) return [];
    if (remoteVenues) {
      return remoteVenues.map((venue) => {
        const dishes = repository.listDishesByVenue(venue.id);
        return {
          ...venue,
          dishes,
          hero: dishes[0] as DishDetail | undefined,
          matchScore: calculateMatchScore(dishes, profile),
        };
      });
    }
    // Offline fallback: a stall matches by its name or by any dish it serves.
    return allVenues.filter(
      (v) =>
        v.name.toLowerCase().includes(normalizedQuery) ||
        v.dishes.some((dish) => dish.name.toLowerCase().includes(normalizedQuery)),
    );
  }, [allVenues, tab, deferredQuery, remoteVenues, repository, profile]);

  const categoryResults = useMemo(
    () =>
      tab === "category" && selectedCategory
        ? allVenues.filter((v) =>
            v.dishes.some((dish) => dishMatchesSearchCategory(dish, selectedCategory)),
          )
        : [],
    [allVenues, tab, selectedCategory],
  );

  // Favourites come from the server: the phone's own copy of the catalog may hold none of them,
  // and "No favourites yet" would be wrong then.
  const favouriteKey = favouriteDishIds.join(",");
  const [favourites, setFavourites] = useState<{
    status: "loading" | "error" | "ready";
    stalls: FavouriteStall[];
  }>({ status: "loading", stalls: [] });
  const [favouritesAttempt, setFavouritesAttempt] = useState(0);
  const showsFavourites = visible && tab === "favourites";
  useEffect(() => {
    if (!showsFavourites) return;
    let mounted = true;
    setFavourites((current) => ({ ...current, status: "loading" }));
    loadFavouriteStalls(favouriteKey ? favouriteKey.split(",") : [])
      .then((stalls) => {
        if (mounted) setFavourites({ status: "ready", stalls });
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "WheelEntryAddSheet", action: "load_favourites" });
        if (mounted) setFavourites({ status: "error", stalls: [] });
      });
    return () => {
      mounted = false;
    };
  }, [favouriteKey, favouritesAttempt, showsFavourites]);
  const favouriteVenues = useMemo(
    () =>
      favourites.stalls.map((stall) => ({
        ...stall,
        matchScore: calculateMatchScore(repository.listDishesByVenue(stall.venue.id), profile),
      })),
    [favourites.stalls, profile, repository],
  );

  const tabs: { id: Tab; label: string }[] = [
    { id: "search", label: "Search" },
    { id: "random", label: "Surprise" },
    { id: "category", label: "Browse" },
    { id: "favourites", label: "Faves" },
  ];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close add option sheet"
          accessibilityHint="Dismisses the option picker"
          style={{ flex: 1, backgroundColor: palette.overlay }}
          onPress={onClose}
        />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: palette.bg,
            borderTopLeftRadius: radii.xxl,
            borderTopRightRadius: radii.xxl,
            // Opens lower than before (it was 80%): the keyboard stays closed until the diner
            // taps the search box, and the sheet rises with it then.
            height: SHEET_HEIGHT,
            ...shadows.floating,
          }}
        >
          {/* Header */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              padding: spacing[5],
              borderBottomWidth: 1,
              borderBottomColor: palette.border,
            }}
          >
            <View style={{ flex: 1 }}>
              <AppText style={{ fontSize: 20, fontWeight: "900" }}>Add an option</AppText>
              <AppText
                variant="micro"
                tone="secondary"
                accessibilityLiveRegion="polite"
                testID="wheel-add-sheet-count"
              >
                {notice ??
                  (lastAdded
                    ? `Added ${lastAdded} · ${activeCount} on the wheel`
                    : `${activeCount} on the wheel`)}
              </AppText>
              {groupDietaryRestrictions.length > 0 && (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing[1],
                    marginTop: spacing[0.5],
                  }}
                >
                  <AppSymbol
                    name="exclamationmark.shield.fill"
                    fallback={ShieldAlert}
                    size={12}
                    color={palette.error}
                  />
                  <AppText variant="micro" style={{ color: palette.error, fontWeight: "700" }}>
                    {PARTY_ENABLED ? "Group needs" : "Your needs"}:{" "}
                    {groupDietaryRestrictions.map(formatDietaryFlag).join(", ")}
                  </AppText>
                </View>
              )}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Done adding options"
              onPress={onClose}
              hitSlop={12}
              style={{
                backgroundColor: palette.bgSoft,
                minHeight: 44,
                paddingHorizontal: spacing[3],
                borderRadius: radii.pill,
                alignItems: "center",
                flexDirection: "row",
                gap: spacing[1],
                justifyContent: "center",
              }}
            >
              <AppSymbol name="xmark" fallback={X} size={16} color={palette.text} />
              <AppText variant="bodySmallBold">Done</AppText>
            </Pressable>
          </View>

          {/* Tab bar */}
          <View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{
                paddingHorizontal: spacing[3],
                paddingVertical: spacing[4],
                gap: spacing[2],
              }}
            >
              {tabs.map((t) => (
                <Pressable
                  key={t.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tab === t.id }}
                  accessibilityLabel={`${t.label} tab`}
                  onPress={() => {
                    setTab(t.id);
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  }}
                  style={{
                    minHeight: 44,
                    paddingHorizontal: spacing[3],
                    paddingVertical: spacing[2],
                    borderRadius: radii.md,
                    backgroundColor: tab === t.id ? palette.orangeLight : palette.bgSoft,
                    borderWidth: 1,
                    borderColor: tab === t.id ? palette.orangeControl : palette.border,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing[1.5],
                  }}
                >
                  <View style={{ opacity: tab === t.id ? 1 : 0.6 }}>
                    {t.id === "search" && (
                      <AppSymbol
                        name="magnifyingglass"
                        fallback={Search}
                        size={14}
                        color={tab === t.id ? palette.orangeText : palette.text}
                      />
                    )}
                    {t.id === "random" && (
                      <AppSymbol
                        name="safari"
                        fallback={Compass}
                        size={14}
                        color={tab === t.id ? palette.orangeText : palette.text}
                      />
                    )}
                    {t.id === "category" && (
                      <AppSymbol
                        name="plus"
                        fallback={Plus}
                        size={14}
                        color={tab === t.id ? palette.orangeText : palette.text}
                      />
                    )}
                    {t.id === "favourites" && (
                      <AppSymbol
                        name="heart"
                        fallback={Heart}
                        size={14}
                        color={tab === t.id ? palette.orangeText : palette.text}
                      />
                    )}
                  </View>
                  <AppText
                    variant="bodySmall"
                    style={{
                      color: tab === t.id ? palette.orangeText : palette.text,
                      fontWeight: tab === t.id ? "700" : "500",
                    }}
                  >
                    {t.label}
                  </AppText>
                </Pressable>
              ))}
            </ScrollView>
          </View>

          {/* Tab content */}
          <View style={{ flex: 1 }}>
            {tab === "search" && (
              <>
                <View
                  style={{
                    paddingHorizontal: spacing[3],
                    paddingBottom: spacing[4],
                  }}
                >
                  <Input
                    placeholder="Search stalls or dishes"
                    value={query}
                    onChangeText={setQuery}
                    leftIcon={
                      <AppSymbol
                        name="magnifyingglass"
                        fallback={Search}
                        size={18}
                        color={palette.textMuted}
                      />
                    }
                  />
                </View>
                <FlatList
                  data={searchResults}
                  keyExtractor={(v) => v.id}
                  keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
                  keyboardShouldPersistTaps="handled"
                  renderItem={({ item }) => (
                    <VenueRow
                      venue={item}
                      hero={item.hero}
                      onAdd={() => addVenue(item)}
                      matchScore={item.matchScore}
                      added={addedVenueIds.has(item.id)}
                    />
                  )}
                  contentContainerStyle={{ paddingBottom: 40 }}
                  ListEmptyComponent={
                    searchPending ? (
                      <SheetLoading label="Searching stalls…" />
                    ) : query.trim() ? (
                      <EmptyState
                        title="No stalls found"
                        body={`No stalls found for "${query}".`}
                        icon={
                          <AppSymbol
                            name="magnifyingglass"
                            fallback={Search}
                            size={40}
                            color={palette.textMuted}
                          />
                        }
                      />
                    ) : (
                      <View
                        style={{
                          padding: spacing[8],
                          alignItems: "center",
                          gap: spacing[3],
                        }}
                      >
                        <AppSymbol
                          name="magnifyingglass"
                          fallback={Search}
                          size={40}
                          color={palette.border}
                        />
                        <AppText tone="secondary" style={{ textAlign: "center" }}>
                          Type to search for a stall.
                        </AppText>
                      </View>
                    )
                  }
                />
              </>
            )}

            {tab === "random" && (
              <View
                style={{
                  padding: spacing[8],
                  gap: spacing[6],
                  alignItems: "center",
                }}
              >
                <View
                  style={{
                    width: 80,
                    height: 80,
                    borderRadius: radii.pill,
                    backgroundColor: palette.bgSoft,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <AppSymbol name="safari" fallback={Compass} color={palette.orange} size={40} />
                </View>
                <View style={{ gap: spacing[1], alignItems: "center" }}>
                  <AppText style={{ fontSize: 20, fontWeight: "800" }}>Surprise me</AppText>
                  <AppText
                    style={{ textAlign: "center", paddingHorizontal: spacing[3] }}
                    tone="secondary"
                  >
                    {usesLocation
                      ? "Can't decide? We'll add a random stall close to you."
                      : "Can't decide? Let us add a random stall to the wheel."}
                  </AppText>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    usesLocation ? "Pick a random stall close to me" : "Pick a random stall for me"
                  }
                  accessibilityState={{ disabled: nothingLeftToAdd }}
                  disabled={nothingLeftToAdd}
                  onPress={addRandom}
                  style={({ pressed }) => [
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.orange,
                      borderWidth: 2,
                      paddingHorizontal: spacing[8],
                      paddingVertical: spacing[4],
                      borderRadius: radii.pill,
                      opacity: nothingLeftToAdd ? 0.5 : 1,
                      transform: [{ translateY: pressed ? 1 : 0 }],
                      ...shadows.card,
                    },
                  ]}
                >
                  <AppText
                    style={{
                      color: palette.orange,
                      fontWeight: "800",
                      fontSize: 18,
                    }}
                  >
                    Pick for me
                  </AppText>
                </Pressable>
                {nothingLeftToAdd ? (
                  <AppText variant="bodySmall" tone="secondary" accessibilityLiveRegion="polite">
                    Every stall is already on the wheel.
                  </AppText>
                ) : null}
              </View>
            )}

            {tab === "category" && (
              <>
                <View
                  style={{
                    borderBottomWidth: 1,
                    borderBottomColor: palette.border,
                    paddingBottom: spacing[4],
                  }}
                >
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{
                      paddingHorizontal: spacing[3],
                      gap: spacing[2],
                    }}
                  >
                    {CATEGORIES.map((cat) => (
                      <Pressable
                        key={cat}
                        accessibilityRole="button"
                        accessibilityState={{ selected: selectedCategory === cat }}
                        accessibilityLabel={`${cat} category`}
                        onPress={() => {
                          setSelectedCategory(selectedCategory === cat ? null : cat);
                          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        }}
                        style={{
                          paddingHorizontal: spacing[3],
                          paddingVertical: spacing[2],
                          borderRadius: radii.pill,
                          backgroundColor: selectedCategory === cat ? palette.navy : palette.bgSoft,
                          borderWidth: 1,
                          borderColor: selectedCategory === cat ? palette.navy : palette.border,
                        }}
                      >
                        <AppText
                          variant="bodySmall"
                          style={{
                            color: selectedCategory === cat ? palette.textOnDark : palette.text,
                            textTransform: "capitalize",
                            fontWeight: selectedCategory === cat ? "700" : "500",
                          }}
                        >
                          {cat}
                        </AppText>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
                <FlatList
                  data={categoryResults}
                  keyExtractor={(v) => v.id}
                  keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
                  keyboardShouldPersistTaps="handled"
                  renderItem={({ item }) => (
                    <VenueRow
                      venue={item}
                      hero={item.hero}
                      onAdd={() => addVenue(item)}
                      matchScore={item.matchScore}
                      added={addedVenueIds.has(item.id)}
                    />
                  )}
                  contentContainerStyle={{ paddingBottom: 40 }}
                  ListEmptyComponent={
                    <EmptyState
                      title="No stalls found"
                      body={
                        selectedCategory
                          ? "No stalls in this category."
                          : "Pick a category above to browse options."
                      }
                      icon={
                        <AppSymbol
                          name="plus"
                          fallback={Plus}
                          size={40}
                          color={palette.textMuted}
                        />
                      }
                    />
                  }
                />
              </>
            )}

            {tab === "favourites" && (
              <FlatList
                data={favouriteVenues}
                keyExtractor={(item) => item.venue.id}
                keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => (
                  <VenueRow
                    venue={item.venue}
                    hero={item.hero}
                    onAdd={() => addVenue(item.venue)}
                    matchScore={item.matchScore}
                    added={addedVenueIds.has(item.venue.id)}
                  />
                )}
                contentContainerStyle={{ paddingBottom: 40 }}
                ListEmptyComponent={
                  favourites.status === "loading" ? (
                    <SheetLoading label="Loading your favourites…" />
                  ) : favourites.status === "error" ? (
                    <EmptyState
                      kind="error"
                      title="Couldn't load your favourites"
                      body="Check your connection and try again."
                      ctaLabel="Try again"
                      onPress={() => setFavouritesAttempt((count) => count + 1)}
                    />
                  ) : (
                    <EmptyState
                      title="No favourites yet"
                      body="Start liking some dishes to save them for this wheel."
                      icon={
                        <AppSymbol
                          name="heart"
                          fallback={Heart}
                          size={40}
                          color={palette.textMuted}
                        />
                      }
                    />
                  )
                }
              />
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
