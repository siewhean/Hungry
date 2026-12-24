import { useEffect, useState } from "react";
import {
  Pressable,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { useReduceMotion } from "@/hooks/useReduceMotion";
import { selectHaptic } from "@/lib/haptics";
import { EASE_OUT, REDUCED_FADE_MS, SPRING_SNAPPY } from "@/lib/motion/presets";
import { useHungryTheme } from "@/theme";
import { AppText } from "./AppText";

export type UnderlineTab<T extends string> = {
  value: T;
  label: string;
  /** Read by screen readers instead of the label, e.g. "Show dishes". */
  accessibilityLabel?: string;
};

type Props<T extends string> = {
  tabs: readonly UnderlineTab<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Names the group for screen readers. */
  accessibilityLabel: string;
  /** Tabs share the full width (a top bar). Off, they sit together in the middle. */
  fill?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

const UNDERLINE_WIDTH = 28;

/**
 * Text tabs with a short underline under the chosen one, the way TikTok and Instagram show
 * sections ("Following | For You"). Each tab is a 44pt target and a tick of haptic confirms a
 * change.
 */
export function UnderlineTabs<T extends string>({
  tabs,
  value,
  onChange,
  accessibilityLabel,
  fill = false,
  style,
  testID,
}: Props<T>) {
  const { palette, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const [tabLayouts, setTabLayouts] = useState<Record<string, { x: number; width: number }>>({});
  const indicatorX = useSharedValue(0);
  const activeLayout = tabLayouts[value];

  useEffect(() => {
    if (!activeLayout) return;
    const targetX = activeLayout.x + (activeLayout.width - UNDERLINE_WIDTH) / 2;
    if (reduceMotion) {
      indicatorX.value = withTiming(targetX, { duration: REDUCED_FADE_MS, easing: EASE_OUT });
      return;
    }
    indicatorX.value = withSpring(targetX, SPRING_SNAPPY);
  }, [activeLayout, indicatorX, reduceMotion]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
  }));

  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[
        {
          borderBottomColor: palette.border,
          borderBottomWidth: 1,
          flexDirection: "row",
          justifyContent: fill ? undefined : "center",
          gap: fill ? 0 : spacing[6],
          position: "relative",
        },
        style,
      ]}
    >
      {tabs.map((tab) => {
        const selected = tab.value === value;
        return (
          <Pressable
            key={tab.value}
            accessibilityRole="tab"
            accessibilityLabel={tab.accessibilityLabel ?? tab.label}
            accessibilityState={{ selected }}
            aria-selected={selected}
            onLayout={(event: LayoutChangeEvent) => {
              const { x, width } = event.nativeEvent.layout;
              setTabLayouts((prev) => {
                const existing = prev[tab.value];
                if (existing && existing.x === x && existing.width === width) return prev;
                return { ...prev, [tab.value]: { x, width } };
              });
            }}
            onPress={() => {
              if (selected) return;
              selectHaptic();
              onChange(tab.value);
            }}
            style={({ pressed }) => ({
              alignItems: "center",
              flex: fill ? 1 : undefined,
              justifyContent: "center",
              minHeight: 44,
              opacity: pressed ? 0.75 : 1,
              paddingHorizontal: fill ? spacing[2] : 0,
            })}
          >
            <AppText
              variant={selected ? "bodyBold" : "body"}
              numberOfLines={1}
              style={{ color: selected ? palette.text : palette.textSecondary }}
            >
              {tab.label}
            </AppText>
            {!activeLayout ? (
              <View
                style={{
                  backgroundColor: selected ? palette.orange : "transparent",
                  borderRadius: 1,
                  bottom: 0,
                  height: 2,
                  position: "absolute",
                  width: UNDERLINE_WIDTH,
                }}
              />
            ) : null}
          </Pressable>
        );
      })}
      {activeLayout ? (
        <Animated.View
          pointerEvents="none"
          style={[
            {
              backgroundColor: palette.orange,
              borderRadius: 1,
              bottom: 0,
              height: 2,
              left: 0,
              position: "absolute",
              width: UNDERLINE_WIDTH,
            },
            indicatorStyle,
          ]}
        />
      ) : null}
    </View>
  );
}
