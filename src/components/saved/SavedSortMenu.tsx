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
  /** Which edge of the trigger the menu aligns with. Defaults to "right" so right-hand buttons stay on screen. */
  align?: "left" | "right";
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
  align = "right",
}: Props) {
  const { componentRadii, palette, shadows, spacing } = useHungryTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ zIndex: 20 }}>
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
              top: -4000,
              right: -4000,
              bottom: -4000,
              left: -4000,
              zIndex: 19,
            }}
          />
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={`Sort saved ${noun}`}
            style={[
              shadows.floating,
              {
                backgroundColor: palette.surface,
                borderRadius: componentRadii.card,
                minWidth: 200,
                position: "absolute",
                ...(align === "left" ? { left: 0 } : { right: 0 }),
                top: 48,
                zIndex: 20,
              },
            ]}
          >
            <View
              style={{
                borderColor: palette.border,
                borderRadius: componentRadii.card,
                borderWidth: 1,
                overflow: "hidden",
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
          </View>
        </>
      ) : null}
    </View>
  );
}
