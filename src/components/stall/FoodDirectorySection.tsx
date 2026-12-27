import { useMemo, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { ChevronRight, Search, Star, Store } from "@/components/ui/appSymbolIcons";
import * as Haptics from "@/lib/haptics";

import { StallLogoMark } from "@/components/stall/StallLogoMark";
import { AppSymbol, AppText, Button, Skeleton } from "@/components/ui";
import {
  extractDirectoryCuisines,
  sortDirectoryStalls,
  type DirectorySortMode,
} from "@/features/detail/foodDirectory";
import { isOpenFromHours } from "@/features/discover/homeStalls";
import { useHungryTheme } from "@/theme";
import type { VenueSummary } from "@/types/domain";

interface FoodDirectorySectionProps {
  directoryName: string;
  stalls: VenueSummary[];
  status: "idle" | "loading" | "ready" | "error";
  onSelectStall: (venueId: string) => void;
  onSuggestStall?: () => void;
}

const SORT_OPTIONS: readonly { id: DirectorySortMode; label: string }[] = [
  { id: "popular", label: "Popular" },
  { id: "highest_rated", label: "Highest rated" },
  { id: "most_reviewed", label: "Most reviewed" },
  { id: "az", label: "A–Z" },
];

export function FoodDirectorySection({
  directoryName,
  stalls,
  status,
  onSelectStall,
  onSuggestStall,
}: FoodDirectorySectionProps) {
  const { componentCornerCurve, componentRadii, palette, radii, spacing } = useHungryTheme();
  const [sortMode, setSortMode] = useState<DirectorySortMode>("popular");
  const [activeCuisine, setActiveCuisine] = useState<string>("All");
  const [query, setQuery] = useState("");

  // From each stall's hours, as on its page: the stored flag goes stale. A stall whose hours
  // cannot be read has no entry, and shows neither word.
  const openByStallId = useMemo(() => {
    const states = new Map<string, boolean>();
    for (const stall of stalls) {
      const isOpen = isOpenFromHours(stall);
      if (isOpen !== undefined) states.set(stall.id, isOpen);
    }
    return states;
  }, [stalls]);
  const openCount = [...openByStallId.values()].filter(Boolean).length;
  const cuisines = useMemo(() => extractDirectoryCuisines(stalls), [stalls]);
  const popularPicks = useMemo(() => sortDirectoryStalls(stalls, "popular").slice(0, 6), [stalls]);

  const visibleStalls = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = stalls.filter((stall) => {
      if (
        activeCuisine !== "All" &&
        !(stall.cuisineTags ?? []).some((t) => t.toLowerCase() === activeCuisine.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = [stall.name, stall.unitNumber, ...(stall.cuisineTags ?? [])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
    return sortDirectoryStalls(filtered, sortMode);
  }, [activeCuisine, query, sortMode, stalls]);

  return (
    <View style={{ gap: spacing[4] }} testID="food-directory-section">
      {/* Header + cluster counts */}
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          flexWrap: "wrap",
          gap: spacing[2],
          justifyContent: "space-between",
        }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="h2">Stalls inside</AppText>
          <AppText tone="secondary" variant="micro">
            Food Directory · Tap any stall for its own menu & reviews
          </AppText>
        </View>
        {stalls.length > 0 ? (
          <View
            style={{
              backgroundColor: palette.orangeLight,
              borderColor: palette.orange,
              borderRadius: radii.pill,
              borderWidth: 1,
              paddingHorizontal: spacing[2.5],
              paddingVertical: spacing[1],
            }}
          >
            <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "700" }}>
              {stalls.length} {stalls.length === 1 ? "stall" : "stalls"}
              {openCount > 0 ? ` · ${openCount} open` : ""}
            </AppText>
          </View>
        ) : null}
      </View>

      {status === "loading" ? (
        <View style={{ gap: spacing[2.5] }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={74} borderRadius={componentRadii.card} />
          ))}
        </View>
      ) : stalls.length === 0 ? (
        <View
          style={[
            {
              backgroundColor: palette.bgSoft,
              borderColor: palette.border,
              borderRadius: componentRadii.card,
              borderWidth: 1,
              gap: spacing[3],
              padding: spacing[4],
            },
            componentCornerCurve,
          ]}
        >
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2.5] }}>
            <AppSymbol name="storefront" fallback={Store} size={20} color={palette.textSecondary} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="bodyBold">No stalls listed inside {directoryName} yet</AppText>
              <AppText tone="secondary" variant="bodySmall">
                This is a food directory cluster — menus live on the individual stalls inside.
              </AppText>
            </View>
          </View>
          {onSuggestStall ? (
            <Button
              label="Report missing stalls"
              size="sm"
              variant="secondary"
              onPress={onSuggestStall}
            />
          ) : null}
        </View>
      ) : (
        <>
          {/* Popular highlights rail */}
          {popularPicks.length >= 2 ? (
            <View style={{ gap: spacing[2] }}>
              <AppText variant="bodySmallBold" tone="secondary">
                Popular in {directoryName}
              </AppText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -spacing[4] }}
                contentContainerStyle={{ gap: spacing[2.5], paddingHorizontal: spacing[4] }}
              >
                {popularPicks.map((stall) => (
                  <Pressable
                    key={`pick-${stall.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${stall.name}${stall.unitNumber ? `, ${stall.unitNumber}` : ""}`}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      onSelectStall(stall.id);
                    }}
                    style={({ pressed }) => ({
                      alignItems: "center",
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                      borderRadius: componentRadii.card,
                      borderWidth: 1,
                      gap: spacing[1.5],
                      opacity: pressed ? 0.85 : 1,
                      padding: spacing[3],
                      width: 132,
                    })}
                  >
                    <StallLogoMark
                      logoUrl={stall.logoUrl ?? stall.imageUrl}
                      name={stall.name}
                      size={48}
                      borderWidth={2}
                    />
                    <AppText
                      variant="bodySmallBold"
                      numberOfLines={2}
                      style={{ textAlign: "center" }}
                    >
                      {stall.name}
                    </AppText>
                    {stall.googleRating ? (
                      <View style={{ alignItems: "center", flexDirection: "row", gap: 3 }}>
                        <AppSymbol
                          name="star.fill"
                          fallback={Star}
                          size={11}
                          color={palette.amber}
                        />
                        <AppText variant="micro" style={{ fontWeight: "700" }}>
                          {stall.googleRating.toFixed(1)}
                          {stall.googleReviewCount ? ` (${stall.googleReviewCount})` : ""}
                        </AppText>
                      </View>
                    ) : stall.unitNumber ? (
                      <AppText tone="muted" variant="micro" numberOfLines={1}>
                        {stall.unitNumber}
                      </AppText>
                    ) : openByStallId.has(stall.id) ? (
                      <AppText
                        variant="micro"
                        style={{
                          color: openByStallId.get(stall.id) ? palette.success : palette.textMuted,
                        }}
                      >
                        {openByStallId.get(stall.id) ? "Open now" : "Closed"}
                      </AppText>
                    ) : null}
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}

          {/* Sort pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -spacing[4] }}
            contentContainerStyle={{ gap: spacing[2], paddingHorizontal: spacing[4] }}
          >
            {SORT_OPTIONS.map((option) => {
              const active = sortMode === option.id;
              return (
                <Pressable
                  key={option.id}
                  testID={`directory-sort-${option.id}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setSortMode(option.id);
                  }}
                  style={({ pressed }) => ({
                    backgroundColor: active ? palette.orangeLight : palette.surface,
                    borderColor: active ? palette.orange : palette.border,
                    borderRadius: radii.pill,
                    borderWidth: 1,
                    opacity: pressed ? 0.85 : 1,
                    paddingHorizontal: spacing[3],
                    paddingVertical: spacing[1.5],
                  })}
                >
                  <AppText
                    variant="micro"
                    style={{
                      color: active ? palette.orangeText : palette.textSecondary,
                      fontWeight: active ? "800" : "600",
                    }}
                  >
                    {option.label}
                  </AppText>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Cuisine filter chips */}
          {cuisines.length >= 2 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -spacing[4] }}
              contentContainerStyle={{ gap: spacing[1.5], paddingHorizontal: spacing[4] }}
            >
              {["All", ...cuisines].map((tag) => {
                const active = activeCuisine === tag;
                return (
                  <Pressable
                    key={tag}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setActiveCuisine(tag);
                    }}
                    style={({ pressed }) => ({
                      backgroundColor: active ? palette.bgSoft : "transparent",
                      borderColor: active ? palette.textSecondary : palette.border,
                      borderRadius: radii.pill,
                      borderWidth: 1,
                      opacity: pressed ? 0.8 : 1,
                      paddingHorizontal: spacing[2.5],
                      paddingVertical: spacing[1],
                    })}
                  >
                    <AppText
                      variant="micro"
                      style={{
                        color: active ? palette.text : palette.textMuted,
                        fontWeight: active ? "700" : "500",
                      }}
                    >
                      {tag}
                    </AppText>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          {/* Search box for larger clusters */}
          {stalls.length > 8 ? (
            <View
              style={{
                alignItems: "center",
                backgroundColor: palette.bgSoft,
                borderColor: palette.border,
                borderRadius: radii.lg,
                borderWidth: 1,
                flexDirection: "row",
                gap: spacing[2],
                paddingHorizontal: spacing[3],
                paddingVertical: spacing[2],
              }}
            >
              <AppSymbol
                name="magnifyingglass"
                fallback={Search}
                size={16}
                color={palette.textMuted}
              />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={`Search stalls in ${directoryName}`}
                placeholderTextColor={palette.textMuted}
                returnKeyType="search"
                clearButtonMode="while-editing"
                style={{ color: palette.text, flex: 1, fontSize: 14, paddingVertical: 2 }}
              />
            </View>
          ) : null}

          {/* Directory rows */}
          <View style={{ gap: spacing[2.5] }}>
            {visibleStalls.length === 0 ? (
              <View
                style={{
                  backgroundColor: palette.bgSoft,
                  borderRadius: radii.lg,
                  padding: spacing[4],
                }}
              >
                <AppText tone="muted" variant="bodySmall">
                  No stalls match that filter.
                </AppText>
              </View>
            ) : (
              visibleStalls.map((stall) => {
                const subParts = [
                  stall.unitNumber || (stall.floor ? `Level ${stall.floor}` : ""),
                  ...(stall.cuisineTags ?? []).slice(0, 2),
                ].filter(Boolean);

                return (
                  <Pressable
                    key={stall.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${stall.name}${subParts.length ? `, ${subParts.join(", ")}` : ""}`}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      onSelectStall(stall.id);
                    }}
                    style={({ pressed }) => ({
                      alignItems: "center",
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                      borderRadius: componentRadii.card,
                      borderWidth: 1,
                      flexDirection: "row",
                      gap: spacing[3],
                      opacity: pressed ? 0.85 : 1,
                      padding: spacing[3],
                    })}
                  >
                    <StallLogoMark
                      logoUrl={stall.logoUrl ?? stall.imageUrl}
                      name={stall.name}
                      size={48}
                      borderWidth={2}
                    />
                    <View style={{ flex: 1, gap: 3 }}>
                      <AppText variant="bodyBold" numberOfLines={1}>
                        {stall.name}
                      </AppText>
                      {subParts.length > 0 ? (
                        <AppText tone="secondary" variant="micro" numberOfLines={1}>
                          {subParts.join(" · ")}
                        </AppText>
                      ) : null}
                      <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
                        {stall.googleRating ? (
                          <View style={{ alignItems: "center", flexDirection: "row", gap: 3 }}>
                            <AppSymbol
                              name="star.fill"
                              fallback={Star}
                              size={12}
                              color={palette.amber}
                            />
                            <AppText variant="micro" style={{ fontWeight: "700" }}>
                              {stall.googleRating.toFixed(1)}
                              {stall.googleReviewCount ? ` (${stall.googleReviewCount})` : ""}
                            </AppText>
                          </View>
                        ) : null}
                        {openByStallId.has(stall.id) ? (
                          <AppText
                            variant="micro"
                            style={{
                              color: openByStallId.get(stall.id)
                                ? palette.success
                                : palette.textMuted,
                              fontWeight: "600",
                            }}
                          >
                            {openByStallId.get(stall.id) ? "Open now" : "Closed"}
                          </AppText>
                        ) : null}
                      </View>
                    </View>
                    <AppSymbol
                      name="chevron.right"
                      fallback={ChevronRight}
                      size={18}
                      color={palette.textMuted}
                    />
                  </Pressable>
                );
              })
            )}
          </View>
        </>
      )}
    </View>
  );
}
