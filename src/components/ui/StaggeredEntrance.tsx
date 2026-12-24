import type { PropsWithChildren } from "react";
import { type StyleProp, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";

import { useReduceMotion } from "@/hooks/useReduceMotion";
import { staggerDelay, useRiseIn } from "@/lib/motion/uiMotion";

export interface StaggeredEntranceProps extends PropsWithChildren {
  index: number;
  stepMs?: number;
  maxItems?: number;
  distance?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Staggered rise-and-fade container (30–40ms step capped at 6 items).
 * Under Reduce Motion, transitions smoothly with opacity only.
 */
export function StaggeredEntrance({
  children,
  index,
  stepMs = 40,
  maxItems = 6,
  distance = 8,
  style,
}: StaggeredEntranceProps) {
  const reduceMotion = useReduceMotion();
  const delay = staggerDelay(index, stepMs, maxItems);
  const animatedStyle = useRiseIn(reduceMotion, { delay, distance });

  return <Animated.View style={[animatedStyle, style]}>{children}</Animated.View>;
}
