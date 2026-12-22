import { useEffect } from "react";
import {
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { useReduceMotion } from "@/hooks/useReduceMotion";
import { tapHaptic } from "@/lib/haptics";
import {
  EASE_OUT,
  PRESS_IN_MS,
  PRESS_OUT_MS,
  PRESS_SCALE as PRESET_PRESS_SCALE,
} from "@/lib/motion/presets";

import { useRailPress } from "./railPress";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export const PRESS_SCALE = 0.97;
export const PRESS_DURATION_MS = 120;

type Props = Omit<PressableProps, "style"> & {
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  haptic?: boolean;
};

/**
 * Tactile card/tile wrapper: asymmetric 100ms press-in / 160ms release to 0.97.
 * Under Reduce Motion, uses a soft 0.85 opacity dim instead of scale transform.
 */
export function PressableScale({
  style,
  scaleTo = PRESET_PRESS_SCALE,
  haptic = false,
  onPressIn,
  onPressOut,
  disabled,
  onPress,
  onLongPress,
  onTouchStart,
  onTouchMove,
  onTouchCancel,
  ...props
}: Props) {
  const reduceMotion = useReduceMotion();
  const handlePress = onPress
    ? (event: GestureResponderEvent) => {
        if (!disabled && haptic) tapHaptic();
        onPress(event);
      }
    : undefined;
  const railPress = useRailPress({
    onPress: handlePress,
    onLongPress,
    onTouchStart,
    onTouchMove,
    onTouchCancel,
  });
  const scale = useSharedValue(1);
  const pressOpacity = useSharedValue(1);

  useEffect(() => {
    if (disabled) {
      scale.value = 1;
      pressOpacity.value = 1;
    }
  }, [disabled, pressOpacity, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: pressOpacity.value,
    transform: [{ scale: scale.value }],
  }));

  const animateIn = () => {
    if (reduceMotion) {
      pressOpacity.value = withTiming(0.85, { duration: PRESS_IN_MS, easing: EASE_OUT });
      return;
    }
    scale.value = withTiming(scaleTo, { duration: PRESS_IN_MS, easing: EASE_OUT });
  };

  const animateOut = () => {
    if (reduceMotion) {
      pressOpacity.value = withTiming(1, { duration: PRESS_OUT_MS, easing: EASE_OUT });
      return;
    }
    scale.value = withTiming(1, { duration: PRESS_OUT_MS, easing: EASE_OUT });
  };

  return (
    <AnimatedPressable
      {...props}
      {...railPress}
      disabled={disabled}
      onPressIn={(event: GestureResponderEvent) => {
        if (!disabled) {
          animateIn();
        }
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        animateOut();
        onPressOut?.(event);
      }}
      style={[style, animatedStyle]}
    />
  );
}
