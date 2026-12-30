import { useEffect, useState } from "react";
import {
  Pressable,
  StyleSheet,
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
import { GlassSurface } from "./GlassSurface";

export interface SegmentedPillOption<T extends string = string> {
  label: string;
  value: T;
  accessibilityLabel?: string;
}

export interface SegmentedPillControlProps<T extends string = string> {
  options: readonly SegmentedPillOption<T>[];
  value: T;
  onChange: (value: T) => void;
  glass?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Animated sliding-pill segmented control (minHeight 44pt).
 * Slides the active capsule on the GPU with a critically damped spring,
 * falling back to crisp opacity transitions under Reduce Motion.
 */
export function SegmentedPillControl<T extends string = string>({
  options,
  value,
  onChange,
  glass = false,
  style,
  testID,
}: SegmentedPillControlProps<T>) {
  const { componentSizes, palette, radii, shadows, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const [trackWidth, setTrackWidth] = useState(0);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const count = Math.max(1, options.length);
  const padding = spacing[0.5];
  const innerWidth = Math.max(0, trackWidth - padding * 2);
  const segmentWidth = innerWidth / count;

  const translateX = useSharedValue(selectedIndex * segmentWidth);

  useEffect(() => {
    const targetX = selectedIndex * segmentWidth;
    if (segmentWidth <= 0) return;
    if (reduceMotion) {
      translateX.value = withTiming(targetX, { duration: REDUCED_FADE_MS, easing: EASE_OUT });
      return;
    }
    translateX.value = withSpring(targetX, SPRING_SNAPPY);
  }, [reduceMotion, segmentWidth, selectedIndex, translateX]);

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (nextWidth > 0 && nextWidth !== trackWidth) {
      setTrackWidth(nextWidth);
    }
  };

  const innerContent = (
    <View
      onLayout={handleLayout}
      accessibilityRole="tablist"
      style={[
        styles.row,
        {
          minHeight: componentSizes.touchTarget,
          padding,
        },
      ]}
    >
      {segmentWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumb,
            thumbStyle,
            {
              width: segmentWidth,
              top: padding,
              bottom: padding,
              left: padding,
              borderRadius: radii.pill,
              backgroundColor: palette.surface,
              ...shadows.card,
            },
          ]}
        />
      ) : null}
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected }}
            // react-native-web drops accessibilityState.selected on a pressable, so the web build
            // and the render tests read the selected tab from aria-selected.
            aria-selected={selected}
            onPress={() => {
              if (!selected) {
                selectHaptic();
                onChange(option.value);
              }
            }}
            style={({ pressed }) => [
              styles.segment,
              {
                minHeight: componentSizes.touchTarget - padding * 2,
                paddingHorizontal: spacing[3],
                borderRadius: radii.pill,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <AppText
              variant="bodySmallBold"
              numberOfLines={1}
              style={{
                color: selected ? palette.text : palette.textSecondary,
                textAlign: "center",
              }}
            >
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );

  if (glass) {
    return (
      <GlassSurface
        testID={testID}
        variant="regular"
        borderRadius={radii.pill}
        style={[styles.track, style]}
      >
        {innerContent}
      </GlassSurface>
    );
  }

  return (
    <View
      testID={testID}
      style={[
        styles.track,
        {
          backgroundColor: palette.bgSoft,
          borderColor: palette.border,
          borderWidth: 1,
          borderRadius: radii.pill,
        },
        style,
      ]}
    >
      {innerContent}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    position: "relative",
  },
  thumb: {
    position: "absolute",
  },
  segment: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
