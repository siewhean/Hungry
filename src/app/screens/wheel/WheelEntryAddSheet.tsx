/**
 * WheelEntryAddSheet
 *
 * One page for filling the wheel by hand: search on top, then the diner's saved stalls and the open
 * stalls near them, ready to tap. A stall already on the wheel shows a tick, and a tap takes it off.
 */

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SectionList,
  View,
} from "react-native";

import {
  AccessibleImage,
  AppSymbol,
  AppText,
  Button,
  EmptyState,
  Input,
  PressableScale,
} from "@/components/ui";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { searchPickerStalls } from "@/features/checklistPortfolio/pickerSearch";
import { formatDietaryFlag } from "@/features/detail/dietaryLabels";
import { formatDistanceFromUser } from "@/features/detail/stallLocation";
import { getShortOpenLabel } from "@/features/discover/homeStalls";
import { loadSavedWheelStalls, loadWheelFill } from "@/features/wheel/fill";
import { readSavedStallIds } from "@/features/wheel/savedStallIds";
import * as Haptics from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import {
  MAX_WHEEL_ENTRIES,
  selectActiveWheelEntries,
  useWheelStore,
  type WheelAddResult,
} from "@/store/useWheelStore";
import { useHungryTheme } from "@/theme";
import type { DietaryFlag, VenueSummary } from "@/types/domain";

// Without parties (production) the wheel is solo: no "party" or "group" wording.
const PARTY_ENABLED = FEATURE_FLAGS.wheelPartyEnabled;

/** Leaves the page title in view above the sheet. */
const SHEET_HEIGHT = "88%";
/** Stalls the server search returns. */
const SEARCH_RESULT_LIMIT = 30;
/** Open stalls near the diner offered before they type. */
const NEAR_COUNT = 10;
const SEARCH_DELAY_MS = 250;
const PHOTO_SIZE = 56;

interface Props {
  visible: boolean;
  onClose: () => void;
}

type Stall = { venue: VenueSummary; imageUrl: string };
type Load = { status: "loading" | "error" | "ready"; stalls: Stall[] };
const LOADING: Load = { status: "loading", stalls: [] };

function StallRow({
  stall: { venue, imageUrl },
  distance,
  onWheel,
  onPress,
}: {
  stall: Stall;
  distance?: string;
  onWheel: boolean;
  onPress: () => void;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const photoUrl = imageUrl || venue.imageUrl || venue.logoUrl;
  const { text, open } = getShortOpenLabel(venue) ?? { text: "Hours not confirmed", open: false };
  const place = distance ?? venue.buildingName;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={
        onWheel ? `Take ${venue.name} off the wheel` : `Add ${venue.name} to wheel`
      }
      accessibilityState={{ selected: onWheel }}
      onPress={onPress}
      style={{
        alignItems: "center",
        borderBottomColor: palette.border,
        borderBottomWidth: 1,
        flexDirection: "row",
        gap: spacing[3],
        paddingVertical: spacing[2],
      }}
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: palette.bgSoft,
          borderRadius: radii.md,
          height: PHOTO_SIZE,
          justifyContent: "center",
          overflow: "hidden",
          width: PHOTO_SIZE,
        }}
      >
        {photoUrl ? (
          <AccessibleImage
            source={{ uri: photoUrl }}
            decorative
            contentFit="cover"
            style={{ height: PHOTO_SIZE, width: PHOTO_SIZE }}
          />
        ) : (
          <AppSymbol name="stall" size={22} color={palette.textMuted} />
        )}
      </View>
      <View style={{ flex: 1, gap: spacing[0.5] }}>
        <AppText variant="bodyBold" numberOfLines={1}>
          {venue.name}
        </AppText>
        <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
          <AppText
            variant="bodySmallBold"
            style={{ color: open ? palette.success : palette.textMuted }}
          >
            {text}
          </AppText>
          {place ? ` · ${place}` : ""}
        </AppText>
      </View>
      <View
        style={{
          alignItems: "center",
          backgroundColor: onWheel ? palette.success : palette.orangeLight,
          borderRadius: radii.pill,
          height: 36,
          justifyContent: "center",
          width: 36,
        }}
      >
        <AppSymbol
          name={onWheel ? "selected" : "add"}
          size={18}
          color={onWheel ? palette.bg : palette.orangeText}
        />
      </View>
    </PressableScale>
  );
}

export function WheelEntryAddSheet({ visible, onClose }: Props) {
  const { palette, radii, semanticSpacing, shadows, spacing } = useHungryTheme();
  const addEntry = useWheelStore((s) => s.addEntry);
  const removeEntry = useWheelStore((s) => s.removeEntry);
  const entries = useWheelStore((s) => s.entries);
  const members = useWheelStore((s) => s.members);
  const myMemberId = useWheelStore((s) => s.myMemberId);
  const profile = useProfileStore((s) => s.profile);
  const permission = useLocationStore((s) => s.permission);
  const currentLocation = useLocationStore((s) => s.currentLocation);
  const manualCoordinate = useLocationStore((s) => s.manualCoordinate);
  const { coordinate, isApproximate } = getEffectiveLocation({
    permission,
    currentLocation,
    manualCoordinate,
  });
  // A guessed position is not the diner's: no distances and no "Near you" from it.
  const origin = isApproximate ? undefined : coordinate;

  const groupDietaryRestrictions = useMemo(() => {
    const all = new Set<DietaryFlag>();
    members.forEach((m) => m.dietaryPreferences?.forEach((p) => all.add(p)));
    return Array.from(all);
  }, [members]);

  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (visible) return;
    setQuery("");
    setNotice(null);
  }, [visible]);

  const activeEntries = useMemo(() => selectActiveWheelEntries(entries), [entries]);
  const entryByVenue = new Map(entries.map((entry) => [entry.venueId, entry]));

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
  function addToWheel({ venue, imageUrl }: Stall) {
    const result = addEntry(venue.id, venue.buildingId, venue.name, imageUrl);
    if (result !== "added") {
      showNotAdded(venue.name, result);
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setNotice(null);
  }

  function toggleStall(stall: Stall) {
    const { venue } = stall;
    const entry = entryByVenue.get(venue.id);
    if (entry) {
      const isHost = members.find((m) => m.id === myMemberId)?.isHost ?? false;
      if (isHost || entry.addedByMemberId === myMemberId) {
        removeEntry(entry.id);
        setNotice(null);
      } else {
        showNotAdded(venue.name, "duplicate");
      }
      return;
    }
    if (activeEntries.length >= MAX_WHEEL_ENTRIES) {
      showNotAdded(venue.name, "full");
      return;
    }
    // Conflict detection: a need is a conflict only if no dish at the stall meets it.
    const dishes = getDataRepository().listDishesByVenue(venue.id);
    const conflicts = dishes.length
      ? groupDietaryRestrictions.filter(
          (pref) => !dishes.some((dish) => dish.dietaryFlags.includes(pref)),
        )
      : [];
    if (conflicts.length > 0) {
      Alert.alert(
        "May not suit your diet",
        `This stall may not accommodate: ${conflicts.map(formatDietaryFlag).join(", ")}. ${
          PARTY_ENABLED ? "Someone in your party has" : "You have"
        } these restrictions. Add anyway?`,
        [
          { text: "Pick something else", style: "cancel" },
          { text: "Add anyway", onPress: () => addToWheel(stall) },
        ],
      );
      return;
    }
    addToWheel(stall);
  }

  // Before the diner types: their saved stalls and the open ones near them.
  const [saved, setSaved] = useState<Load>(LOADING);
  const [near, setNear] = useState<Load>(LOADING);
  const [attempt, setAttempt] = useState(0);
  const favouriteKey = profile.favouriteDishIds.join(",");
  useEffect(() => {
    if (!visible) return;
    let mounted = true;
    setSaved((current) => ({ ...current, status: "loading" }));
    readSavedStallIds()
      .then((stallIds) =>
        loadSavedWheelStalls({
          stallIds,
          dishIds: favouriteKey ? favouriteKey.split(",").reverse() : [],
        }),
      )
      .then((stalls) => {
        if (mounted) setSaved({ status: "ready", stalls });
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "WheelEntryAddSheet", action: "load_saved" });
        if (mounted) setSaved({ status: "error", stalls: [] });
      });
    return () => {
      mounted = false;
    };
  }, [attempt, favouriteKey, visible]);

  useEffect(() => {
    if (!visible) return;
    if (!origin) {
      setNear({ status: "ready", stalls: [] });
      return;
    }
    let mounted = true;
    setNear((current) => ({ ...current, status: "loading" }));
    loadWheelFill("near", {
      origin,
      dietaryFlags: profile.dietaryPreferences,
      tasteVector: profile.tasteVector,
      savedStallIds: [],
      savedDishIds: [],
      count: NEAR_COUNT,
    })
      .then(async (picks) => {
        const photos = new Map(picks.map((pick) => [pick.venueId, pick.imageUrl]));
        const venues = picks.length
          ? await getHungryService().discovery.getVenuesByIds([...photos.keys()])
          : [];
        const byId = new Map(venues.map((venue) => [venue.id, venue]));
        return picks.flatMap(({ venueId, imageUrl }) => {
          const venue = byId.get(venueId);
          return venue ? [{ venue, imageUrl }] : [];
        });
      })
      .then((stalls) => {
        if (mounted) setNear({ status: "ready", stalls });
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "WheelEntryAddSheet", action: "load_near" });
        if (mounted) setNear({ status: "error", stalls: [] });
      });
    return () => {
      mounted = false;
    };
  }, [
    attempt,
    origin?.latitude,
    origin?.longitude,
    profile.dietaryPreferences,
    profile.tasteVector,
    visible,
  ]);

  // The search asks the server, which sees the whole catalog. The answer is kept with the text it
  // is for, so one search's stalls never show under another.
  const deferredQuery = useDeferredValue(query).trim();
  const [found, setFound] = useState<{ query: string; venues: VenueSummary[] | null } | null>(null);
  useEffect(() => {
    if (!visible || !deferredQuery) {
      setFound(null);
      return;
    }
    let mounted = true;
    const timer = setTimeout(() => {
      searchPickerStalls(deferredQuery, SEARCH_RESULT_LIMIT)
        .then((venues) => {
          if (mounted) setFound({ query: deferredQuery, venues });
        })
        .catch((error) => {
          reportError(error, { screen: "WheelEntryAddSheet", action: "search_venues" });
          if (mounted) setFound({ query: deferredQuery, venues: null });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [attempt, deferredQuery, visible]);

  const typed = query.trim();
  const isSearching = typed !== "" && found?.query !== typed;
  const savedIds = new Set(saved.stalls.map(({ venue }) => venue.id));
  const sections = typed
    ? [
        {
          key: "search",
          title: "",
          data: (isSearching ? [] : (found?.venues ?? [])).map((venue) => ({
            venue,
            imageUrl: "",
          })),
        },
      ]
    : [
        { key: "saved", title: "Saved by you", data: saved.stalls },
        {
          key: "near",
          title: "Near you",
          // A saved stall that is also near is listed once.
          data: near.stalls.filter(({ venue }) => !savedIds.has(venue.id)),
        },
      ].filter((section) => section.data.length > 0);

  const isLoading = typed ? isSearching : saved.status === "loading" || near.status === "loading";
  const failed = typed
    ? !isSearching && found?.venues === null
    : saved.status === "error" || near.status === "error";
  const hasRows = sections.some((section) => section.data.length > 0);

  const loadingLabel = typed ? "Searching stalls…" : "Finding stalls…";
  const footer = isLoading ? (
    <View
      accessible
      accessibilityLabel={loadingLabel}
      accessibilityLiveRegion="polite"
      style={{ alignItems: "center", gap: spacing[3], padding: spacing[6] }}
    >
      <ActivityIndicator color={palette.orange} />
      <AppText tone="secondary">{loadingLabel}</AppText>
    </View>
  ) : failed ? (
    <View style={{ alignItems: "center", gap: spacing[3], padding: spacing[6] }}>
      <AppText tone="secondary" style={{ textAlign: "center" }}>
        {typed
          ? "Couldn't search stalls. Check your connection and try again."
          : "Couldn't load some of your stalls."}
      </AppText>
      <Button
        label="Try again"
        variant="secondary"
        size="sm"
        fullWidth={false}
        onPress={() => setAttempt((count) => count + 1)}
      />
    </View>
  ) : hasRows ? null : typed ? (
    <EmptyState title="No stalls found" body={`No stalls found for "${typed}".`} />
  ) : (
    <EmptyState
      title="Search for a stall"
      body="Stalls you save, and open stalls near you, show up here."
    />
  );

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
          accessibilityLabel="Close add stalls"
          style={{ flex: 1, backgroundColor: palette.overlay }}
          onPress={onClose}
        />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: palette.bg,
            borderTopLeftRadius: radii.xxl,
            borderTopRightRadius: radii.xxl,
            gap: spacing[3],
            height: SHEET_HEIGHT,
            paddingHorizontal: semanticSpacing.screenEdge,
            paddingTop: spacing[4],
            ...shadows.floating,
          }}
        >
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[3] }}>
            <View style={{ flex: 1 }}>
              <AppText variant="h2">Add stalls</AppText>
              <AppText
                variant="bodySmall"
                tone="secondary"
                accessibilityLiveRegion="polite"
                testID="wheel-add-sheet-count"
              >
                {notice ?? `${activeEntries.length} of ${MAX_WHEEL_ENTRIES} on the wheel`}
              </AppText>
              {groupDietaryRestrictions.length > 0 ? (
                <AppText variant="bodySmall" tone="secondary">
                  {PARTY_ENABLED ? "Group needs" : "Your needs"}:{" "}
                  {groupDietaryRestrictions.map(formatDietaryFlag).join(", ")}
                </AppText>
              ) : null}
            </View>
            <Button
              label="Done"
              accessibilityLabel="Done adding stalls"
              size="sm"
              fullWidth={false}
              onPress={onClose}
            />
          </View>

          <Input
            placeholder="Search stalls or dishes"
            value={query}
            onChangeText={setQuery}
            leftIcon={<AppSymbol name="search" size={18} color={palette.textMuted} />}
          />

          <SectionList
            sections={sections}
            keyExtractor={({ venue }) => venue.id}
            stickySectionHeadersEnabled={false}
            keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: spacing[8] }}
            renderSectionHeader={({ section }) =>
              section.title ? (
                <AppText variant="h3" style={{ paddingTop: spacing[3] }}>
                  {section.title}
                </AppText>
              ) : null
            }
            renderItem={({ item }) => (
              <StallRow
                stall={item}
                distance={
                  item.venue.latitude !== undefined && item.venue.longitude !== undefined
                    ? formatDistanceFromUser(origin, {
                        latitude: item.venue.latitude,
                        longitude: item.venue.longitude,
                      })
                    : undefined
                }
                onWheel={entryByVenue.has(item.venue.id)}
                onPress={() => toggleStall(item)}
              />
            )}
            ListFooterComponent={footer}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
