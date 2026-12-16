import { memo, useEffect, useRef } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { AppText } from "@/components/ui/AppText";
import { selectHaptic } from "@/lib/haptics";
import { useHungryTheme } from "@/theme";

export type MenuSectionBarItem = { key: string; title: string };

type Props = {
  sections: readonly MenuSectionBarItem[];
  /** The section under the header, or the one last tapped. */
  activeKey?: string;
  onSelect: (key: string) => void;
  /** Reduce Motion is on: the bar jumps to the active chip without scrolling. */
  reduceMotion?: boolean;
  testID?: string;
};

/**
 * A row of the menu's sections. A tap jumps to that section; the chip of the section being
 * read is marked selected, and the row scrolls so that chip stays in view.
 */
export const MenuSectionBar = memo(function MenuSectionBar({
  sections,
  activeKey,
  onSelect,
  reduceMotion = false,
  testID = "stall-menu-section-bar",
}: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const scrollRef = useRef<ScrollView | null>(null);
  const chipX = useRef(new Map<string, number>());

  useEffect(() => {
    if (!activeKey) return;
    const x = chipX.current.get(activeKey);
    if (x === undefined) return;
    scrollRef.current?.scrollTo({ x: Math.max(0, x - spacing[4]), animated: !reduceMotion });
  }, [activeKey, reduceMotion, spacing]);

  return (
    <View testID={testID} accessibilityRole="tablist" accessibilityLabel="Menu sections">
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: spacing[2], paddingVertical: spacing[1] }}
      >
        {sections.map((section) => {
          const selected = section.key === activeKey;
          return (
            <Pressable
              key={section.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              aria-selected={selected}
              accessibilityLabel={section.title}
              accessibilityHint="Jumps to this part of the menu"
              onLayout={(event) => chipX.current.set(section.key, event.nativeEvent.layout.x)}
              onPress={() => {
                selectHaptic();
                onSelect(section.key);
              }}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: selected ? palette.orangeLight : palette.surface,
                borderColor: selected ? palette.orange : palette.border,
                borderRadius: radii.pill,
                borderWidth: 1,
                justifyContent: "center",
                minHeight: 44,
                opacity: pressed ? 0.8 : 1,
                paddingHorizontal: spacing[4],
              })}
            >
              <AppText
                variant="bodySmallBold"
                tone={selected ? "accent" : "default"}
                numberOfLines={1}
              >
                {section.title}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
});
