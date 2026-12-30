import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
  type TextStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Building2, Check, LocateFixed, MapPin, Search, X } from "@/components/ui/appSymbolIcons";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { LocationHomePreview } from "@/components/onboarding/LocationHomePreview";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { AppText, Button } from "@/components/ui";
import {
  AREA_SEARCH_MIN_CHARS,
  buildAreaSearchResults,
  postalCodeAnchor,
  nearestAreaName,
  type AreaSearchPlace,
  type AreaSearchResult,
} from "@/features/location/areaSearch";
import { useMovingSearchPlaceholder } from "@/features/search/useMovingSearchPlaceholder";
import { selectHaptic } from "@/lib/haptics";
import {
  SINGAPORE_POSTAL_CODE_PATTERN,
  searchOneMapAddresses,
  type OneMapAddress,
} from "@/lib/geo/oneMap";
import { SINGAPORE_MRT_STATIONS } from "@/lib/geo/singaporeMrtStations.generated";
import { reportError } from "@/lib/monitoring/reportError";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { useLocationStore } from "@/store/useLocationStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import { OnboardingProgress, trackOnboardingAreaPickerViewed } from "./OnboardingProgress";
import type { OnboardingStackParamList } from "./OnboardingStack";
import { SINGAPORE_LANDMARKS, SORTED_SINGAPORE_AREAS } from "./singaporeAreas";
import { AppSymbol } from "@/components/ui/AppSymbol";

type Props = NativeStackScreenProps<OnboardingStackParamList, "ManualLocationPicker">;

const SEARCH_DEBOUNCE_MS = 300;
/** Malls and food courts within this distance of a typed postal code are offered. */
const POSTAL_CODE_RADIUS_METERS = 1200;
const SEARCH_PLACEHOLDER_PHRASES = [
  "Area, mall, hawker centre or address",
  "Try Tampines",
  "Try Maxwell Food Centre",
  "Try JEM",
];
// The field's rounded border already frames it; drop the browser's square focus outline.
const WEB_NO_OUTLINE = { outlineStyle: "none", outlineWidth: 0 } as unknown as TextStyle;

/**
 * Where the diner is, by search only: an area, a mall / hawker centre / food court, or an
 * address (shown as its area). Only the onboarding Location step opens it, for someone who
 * turned location off; everywhere else the area follows the phone's location.
 */
export function ManualLocationPickerScreen({ navigation, route }: Props) {
  const isSettingsMode = route.params?.mode === "settings";
  const { palette, radii, spacing } = useHungryTheme();
  const setManualSelection = useLocationStore((state) => state.setManualSelection);
  const clearManualLocation = useLocationStore((state) => state.clearManualLocation);
  const grantLocation = useLocationStore((state) => state.grantLocation);
  const permission = useLocationStore((state) => state.permission);
  const hasCompletedOnboarding = useSessionStore((state) => state.hasCompletedOnboarding);
  const showToast = useUIStore((state) => state.showToast);
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<{ query: string; items: AreaSearchPlace[] }>({
    query: "",
    items: [],
  });
  const [addresses, setAddresses] = useState<{ query: string; items: OneMapAddress[] }>({
    query: "",
    items: [],
  });
  const [isSearching, setIsSearching] = useState(false);
  const [selected, setSelected] = useState<AreaSearchResult | null>(null);
  const movingPlaceholder = useMovingSearchPlaceholder({
    phrases: SEARCH_PLACEHOLDER_PHRASES,
    tickMs: 55,
    revealStepMs: 55,
    deleteStepMs: 55,
    pauseMs: 950,
    totalCycleMs: 6200,
  });
  // The Location step passes mode "onboarding"; the global flag is only a fallback for
  // links that pass nothing, so a retake after onboarding still continues to the quiz.
  const isOnboarding =
    route.params?.mode === "onboarding" || (!isSettingsMode && !hasCompletedOnboarding);
  const searchInputRef = useRef<TextInput>(null);

  // Focus the search for typing, but not under a screen reader: it would skip the
  // heading and the back button and start reading the keyboard.
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isScreenReaderEnabled()
      .then((screenReaderOn) => {
        if (active && !screenReaderOn) searchInputRef.current?.focus();
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  const trimmedQuery = query.trim();

  // The search is a detour inside the Location step; the funnel should see it.
  useEffect(() => {
    if (isOnboarding) trackOnboardingAreaPickerViewed();
  }, [isOnboarding]);

  useEffect(() => {
    if (trimmedQuery.length < AREA_SEARCH_MIN_CHARS) {
      setIsSearching(false);
      return;
    }
    let active = true;
    setIsSearching(true);
    const timer = setTimeout(() => {
      const addressLookup = searchOneMapAddresses(trimmedQuery)
        .then((items) => {
          if (active) setAddresses({ query: trimmedQuery, items });
          return items;
        })
        .catch(() => [] as OneMapAddress[]); // Offline: areas and places still show.
      // A postal code is never listed itself: it finds the malls and food courts around it
      // (and its area), so the diner picks a place, not a code.
      // Anything else searches the places by name at once, without waiting for the address service.
      const isPostalCode = SINGAPORE_POSTAL_CODE_PATTERN.test(trimmedQuery);
      const placeLookup = (isPostalCode ? addressLookup : Promise.resolve([] as OneMapAddress[]))
        .then((found) => {
          const anchor = postalCodeAnchor(trimmedQuery, found);
          return getCatalogRawService().listPlaces(
            anchor
              ? { coordinate: anchor.coordinate, radiusMeters: POSTAL_CODE_RADIUS_METERS, limit: 5 }
              : { query: trimmedQuery, limit: 5 },
          );
        })
        .then((items) => {
          if (active) setPlaces({ query: trimmedQuery, items });
        })
        .catch((error: unknown) => {
          reportError(error, { screen: "ManualLocationPicker", action: "listPlaces" });
        });
      void Promise.allSettled([placeLookup, addressLookup]).then(() => {
        if (active) setIsSearching(false);
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [trimmedQuery]);

  const results = useMemo(
    () =>
      trimmedQuery.length < AREA_SEARCH_MIN_CHARS
        ? []
        : buildAreaSearchResults({
            query: trimmedQuery,
            areas: SORTED_SINGAPORE_AREAS,
            places: places.query === trimmedQuery ? places.items : [],
            addresses: addresses.query === trimmedQuery ? addresses.items : [],
            areaForCoordinate: (coordinate) => nearestAreaName(coordinate, SORTED_SINGAPORE_AREAS),
            landmarks: SINGAPORE_LANDMARKS,
            mrtStations: SINGAPORE_MRT_STATIONS,
          }),
    [addresses, places, trimmedQuery],
  );

  const finish = (message: string) => {
    // Already-onboarded users arrive from Discover, the map or Settings and go straight back.
    if (!isOnboarding) {
      // No toast: Home's top-left label already shows the new place. Screen readers hear it.
      AccessibilityInfo.announceForAccessibility(message);
      navigation.goBack();
      return;
    }
    // First run: the location step is done; the optional taste quiz is next.
    navigation.navigate(nextOnboardingRoute("ManualLocationPicker"));
  };

  // A tap marks the choice; "Set as my location" saves it.
  const choose = (result: AreaSearchResult) => {
    Keyboard.dismiss();
    selectHaptic();
    setSelected(result);
  };
  const confirm = () => {
    if (!selected) return;
    selectHaptic();
    setManualSelection(selected.areaName, selected.coordinate, selected.placeName);
    finish(`You are at ${selected.placeName ?? selected.areaName}.`);
  };
  const chooseCurrentLocation = async () => {
    Keyboard.dismiss();
    selectHaptic();
    if (permission === "granted") {
      await clearManualLocation();
      // Allowed is not the same as found: without a fix the store has no location time.
      if (useLocationStore.getState().lastLocationFixAt !== undefined) {
        finish("Using your current location.");
        return;
      }
    } else if (await grantLocation()) {
      finish("Using your current location.");
      return;
    }
    showToast({
      message:
        useLocationStore.getState().permission === "granted"
          ? "We couldn't find where you are. Search for an area instead."
          : "Location access is off. Search for an area instead.",
      tone: "info",
    });
  };

  const showNoResults =
    trimmedQuery.length >= AREA_SEARCH_MIN_CHARS && !isSearching && results.length === 0;

  // Results appear silently under the search; tell a screen reader how many there are.
  const searchSettled = trimmedQuery.length >= AREA_SEARCH_MIN_CHARS && !isSearching;
  useEffect(() => {
    if (!searchSettled) return;
    AccessibilityInfo.announceForAccessibility(
      results.length === 0
        ? `No areas or places match ${trimmedQuery}`
        : `${results.length} ${results.length === 1 ? "result" : "results"}`,
    );
    // Once per settled search, not on every re-render of the same results.
  }, [searchSettled, results.length]);

  return (
    <SafeAreaView
      style={{ backgroundColor: palette.bg, flex: 1 }}
      edges={["top", "left", "right", "bottom"]}
    >
      <View style={{ backgroundColor: palette.bg, flex: 1, paddingHorizontal: spacing[4] }}>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: spacing[2],
            paddingVertical: spacing[2],
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            accessibilityHint="Returns to the previous screen without changing your location"
            onPress={() => navigation.goBack()}
            hitSlop={8}
            style={{
              alignItems: "center",
              borderRadius: radii.pill,
              height: 44,
              justifyContent: "center",
              width: 44,
            }}
          >
            <AppSymbol name="back" size={22} weight="medium" color={palette.text} />
          </Pressable>
          <View
            style={{
              alignItems: "center",
              backgroundColor: palette.surface,
              borderColor: palette.border,
              borderRadius: radii.pill,
              borderWidth: 1,
              flex: 1,
              flexDirection: "row",
              gap: spacing[2],
              height: 48,
              paddingHorizontal: spacing[3],
            }}
          >
            <AppSymbol
              name="magnifyingglass"
              fallback={Search}
              size={18}
              color={palette.textMuted}
            />
            <TextInput
              accessibilityLabel="Search for an area, mall, hawker centre or address"
              autoCapitalize="words"
              autoCorrect={false}
              ref={searchInputRef}
              onChangeText={setQuery}
              placeholder={movingPlaceholder}
              placeholderTextColor={palette.textMuted}
              returnKeyType="search"
              style={[
                { color: palette.text, flex: 1, fontSize: 16, height: 46 },
                Platform.OS === "web" ? WEB_NO_OUTLINE : null,
              ]}
              value={query}
            />
            {isSearching ? <ActivityIndicator color={palette.orange} size="small" /> : null}
            {query.length > 0 && !isSearching ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => setQuery("")}
                style={{
                  alignItems: "center",
                  height: 44,
                  justifyContent: "center",
                  marginRight: -spacing[3],
                  width: 44,
                }}
              >
                <AppSymbol name="xmark" fallback={X} size={18} color={palette.textMuted} />
              </Pressable>
            ) : null}
          </View>
        </View>

        {isOnboarding ? <OnboardingProgress step="location" /> : null}
        {/* Why the picker opened (location was denied): an inline note, not a toast over the buttons. */}
        {isOnboarding && route.params?.notice ? (
          <AppText
            variant="bodySmall"
            tone="secondary"
            accessibilityRole="alert"
            style={{ marginTop: spacing[2] }}
          >
            {route.params.notice}
          </AppText>
        ) : null}

        {/* The results fill the space between the search bar and the button. */}
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, gap: spacing[2], paddingVertical: spacing[2] }}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={{ flex: 1, marginTop: spacing[2] }}
        >
          <ResultRow
            icon={
              <AppSymbol name="location" fallback={LocateFixed} size={18} color={palette.orange} />
            }
            title="Use my current location"
            subtitle={
              permission === "granted" ? "Follows you as you move" : "Asks for location access"
            }
            accessibilityLabel="Use my current location"
            onPress={() => void chooseCurrentLocation()}
          />

          {results.map((result) => (
            <ResultRow
              key={result.key}
              icon={
                result.kind === "place" ? (
                  <AppSymbol
                    name="building.2"
                    fallback={Building2}
                    size={18}
                    color={palette.orange}
                  />
                ) : (
                  <AppSymbol name="mappin" fallback={MapPin} size={18} color={palette.orange} />
                )
              }
              title={result.title}
              subtitle={result.subtitle}
              accessibilityLabel={`Choose ${result.title}`}
              selected={selected?.key === result.key}
              onPress={() => choose(result)}
            />
          ))}

          {showNoResults ? (
            <AppText tone="secondary" style={{ padding: spacing[3], textAlign: "center" }}>
              {`No areas or places match "${trimmedQuery}". Try a nearby MRT station or street.`}
            </AppText>
          ) : null}

          {isOnboarding ? (
            <View style={{ marginTop: "auto", paddingTop: spacing[2] }}>
              <LocationHomePreview
                areaLabel={selected ? (selected.placeName ?? selected.areaName) : "Jurong West"}
                isLiveGps={!selected}
                highlightCallout={
                  selected
                    ? `Top-left on Home updates to ${selected.placeName ?? selected.areaName}`
                    : "Enable location so Home updates top-left automatically"
                }
              />
            </View>
          ) : null}
        </ScrollView>

        <View style={{ gap: spacing[1], paddingBottom: spacing[3], paddingTop: spacing[3] }}>
          <AppText variant="bodySmall" tone="secondary" style={{ textAlign: "center" }}>
            {selected
              ? selected.placeName
                ? `${selected.placeName}, ${selected.areaName}`
                : selected.areaName
              : "Search for an area, mall or address"}
          </AppText>
          <Button label="Set as my location" disabled={!selected} onPress={confirm} />
        </View>
      </View>
    </SafeAreaView>
  );
}

function ResultRow({
  icon,
  title,
  subtitle,
  accessibilityLabel,
  selected = false,
  onPress,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  accessibilityLabel: string;
  selected?: boolean;
  onPress: () => void;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: selected ? palette.orangeLight : pressed ? palette.bgSoft : "transparent",
        borderRadius: radii.md,
        flexDirection: "row",
        gap: spacing[3],
        minHeight: 56,
        paddingHorizontal: spacing[2],
        paddingVertical: spacing[2],
      })}
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: palette.orangeLight,
          borderRadius: radii.pill,
          height: 36,
          justifyContent: "center",
          width: 36,
        }}
      >
        {icon}
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="bodyBold" numberOfLines={1}>
          {title}
        </AppText>
        <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
          {subtitle}
        </AppText>
      </View>
      {selected ? (
        <AppSymbol name="checkmark" fallback={Check} size={18} color={palette.orange} />
      ) : null}
    </Pressable>
  );
}
