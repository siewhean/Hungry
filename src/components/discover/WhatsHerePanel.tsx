import { useMemo, useState, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { ChevronRight } from "@/components/ui/appSymbolIcons";

import { AppText, Chip } from "@/components/ui";
import {
  cuisineOptions,
  filterHereStalls,
  type HereFilters,
  type HereStall,
} from "@/features/discover/mallMode";
import { useHungryTheme } from "@/theme";
import { AppSymbol } from "@/components/ui/AppSymbol";

interface WhatsHerePanelProps {
  placeName: string;
  stalls: HereStall[];
  /** The stall cards for the stalls that pass the filter: the same cards as the other stall rows. */
  renderStalls: (stalls: HereStall[]) => ReactNode;
  /** Opens the full list of the place's stalls; the title gets a chevron when given. */
  onSeeAll?: () => void;
}

function titleCase(value: string): string {
  return value.replace(/\b\w/g, (char) => char.toUpperCase());
}

/** Every stall in the mall, with a food type filter. */
export function WhatsHerePanel({ placeName, stalls, renderStalls, onSeeAll }: WhatsHerePanelProps) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  const [filters, setFilters] = useState<HereFilters>({});
  const cuisines = useMemo(() => cuisineOptions(stalls), [stalls]);
  const visible = useMemo(() => filterHereStalls(stalls, filters), [filters, stalls]);

  const toggleCuisine = (cuisine: string) => {
    setFilters((current) => ({
      ...current,
      cuisine: current.cuisine === cuisine ? undefined : cuisine,
    }));
  };

  return (
    <View style={{ gap: spacing[3] }} testID="whats-here-panel">
      {onSeeAll ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`See all stalls in ${placeName}`}
          hitSlop={8}
          onPress={onSeeAll}
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: spacing[2],
            justifyContent: "space-between",
            minHeight: 44,
          }}
        >
          <AppText variant="h2" style={{ flexShrink: 1 }}>{`Stalls in ${placeName}`}</AppText>
          <AppSymbol
            name="chevron.right"
            fallback={ChevronRight}
            size={20}
            color={palette.textMuted}
          />
        </Pressable>
      ) : (
        <AppText variant="h2">{`Stalls in ${placeName}`}</AppText>
      )}
      {cuisines.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: "row", gap: spacing[2] }}>
            {cuisines.map((cuisine) => {
              const label = titleCase(cuisine);
              return (
                <Chip
                  key={cuisine}
                  label={label}
                  accessibilityLabel={`${label} filter`}
                  selected={filters.cuisine === cuisine}
                  onPress={() => toggleCuisine(cuisine)}
                />
              );
            })}
          </View>
        </ScrollView>
      ) : null}
      <AppText tone="muted" variant="bodySmall">
        {visible.length === 1 ? "1 stall" : `${visible.length} stalls`}
      </AppText>
      {visible.length === 0 ? (
        <View
          style={{
            alignItems: "center",
            borderColor: palette.border,
            borderRadius: componentRadii.card,
            borderWidth: 1,
            gap: spacing[2],
            padding: spacing[5],
          }}
        >
          <AppText variant="bodyBold">No stalls match</AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear filters"
            onPress={() => setFilters({})}
          >
            <AppText style={{ color: palette.accentText }} variant="bodyBold">
              Clear filters
            </AppText>
          </Pressable>
        </View>
      ) : (
        renderStalls(visible)
      )}
    </View>
  );
}
