import { useState } from "react";
import { Pressable, View } from "react-native";

import { AppSymbol, AppText } from "@/components/ui";
import { SAVED_SORTS, SAVED_SORT_LABELS, type SavedSort } from "@/features/saved/savedDishes";
import { useHungryTheme } from "@/theme";

type Props = {
  value: SavedSort;
  /** False when location is off: Nearest is shown but tells the diner to turn location on. */
  hasLocation: boolean;
  onChange: (sort: SavedSort) => void;
  /** Shows the current sort as text beside the icon. */
  labelled?: boolean;
  /** What is sorted, for the spoken label, and the choices it has. */
  noun?: "dishes" | "stalls";
  sorts?: readonly SavedSort[];
};

/**
 * Sort as an icon button (arrow.up.arrow.down), with its current choice beside it when
 * `labelled`, instead of a row of chips. The menu floats over
 * the page under the button (absolute, so opening it never reflows the row) as three radio
 * rows with a check on the current one. The current choice is in the button's label.
 */
export function SavedSortMenu({
  value,
  hasLocation,
  onChange,
  labelled = false,
  noun = "dishes",
  sorts = SAVED_SORTS,
}: Props) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  const [open, setOpen] = useState(false);
  const [anchorX, setAnchorX] = useState(200);
  const alignLeft = anchorX < 180;
  return (
    <View
      style={{ zIndex: 20 }}
      onLayout={(event) => {
        setAnchorX(event.nativeEvent.layout.x);
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Sort: ${SAVED_SORT_LABELS[value]}`}
        accessibilityHint="Opens the sort options"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: spacing[1],
          justifyContent: "center",
          minHeight: 44,
          minWidth: 44,
        }}
      >
        <AppSymbol name="sort" color={palette.orangeText} size={labelled ? 16 : 20} />
        {labelled ? (
          <AppText variant="bodySmallBold" style={{ color: palette.orangeText }}>
            {SAVED_SORT_LABELS[value]}
          </AppText>
        ) : null}
      </Pressable>
      {open ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close sort menu"
            onPress={() => setOpen(false)}
            style={{
              position: "absolute",
              top: -1000,
              right: -1000,
              bottom: -1000,
              left: -1000,
              zIndex: 19,
            }}
          />
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={`Sort saved ${noun}`}
            style={{
              backgroundColor: palette.surface,
              borderColor: palette.border,
              borderRadius: componentRadii.card,
              borderWidth: 1,
              elevation: 6,
              minWidth: 200,
              overflow: "hidden",
              position: "absolute",
              ...(alignLeft ? { left: 0 } : { right: 0 }),
              shadowColor: palette.navy,
              shadowOffset: { height: 4, width: 0 },
              shadowOpacity: 0.12,
              shadowRadius: 12,
              top: 48,
              zIndex: 20,
            }}
          >
            {sorts.map((key) => {
              const selected = key === value;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="radio"
                  accessibilityLabel={
                    key === "nearest" && !hasLocation
                      ? "Nearest. Turn on location to use this."
                      : SAVED_SORT_LABELS[key]
                  }
                  accessibilityState={{ checked: selected }}
                  aria-checked={selected}
                  onPress={() => {
                    setOpen(false);
                    onChange(key);
                  }}
                  style={{
                    alignItems: "center",
                    flexDirection: "row",
                    gap: spacing[2],
                    minHeight: 44,
                    paddingHorizontal: spacing[3],
                  }}
                >
                  <View style={{ width: 18 }}>
                    {selected ? (
                      <AppSymbol name="selected" color={palette.orangeText} size={16} />
                    ) : null}
                  </View>
                  <AppText variant="body">{SAVED_SORT_LABELS[key]}</AppText>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
    </View>
  );
}
