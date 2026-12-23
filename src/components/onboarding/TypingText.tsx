import { useEffect } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";

import { AppText } from "@/components/ui";
import { markTypedLine } from "@/features/onboarding/typedLines";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useFadeRiseIn } from "@/lib/motion/uiMotion";

type Props = {
  /** Names the line so first-visit state stays tracked cleanly. */
  lineId: string;
  text: string;
  variant?: "displaySm" | "h1" | "h2" | "body";
  tone?: "secondary";
};

/**
 * The mascot's line, revealed with a crisp 200ms fade-and-rise (no per-character
 * typing delay or tick haptics so the flow feels immediate).
 */
export function TypingText({ lineId, text, variant = "h2", tone }: Props) {
  const reduceMotion = useReduceMotion();
  const animatedStyle = useFadeRiseIn(reduceMotion, {
    duration: 200,
    distance: 6,
    resetKey: `${lineId}:${text}`,
  });

  useEffect(() => {
    markTypedLine(lineId);
  }, [lineId]);

  return (
    <View accessible accessibilityRole="header" accessibilityLabel={text}>
      <Animated.View style={animatedStyle}>
        <AppText variant={variant} tone={tone}>
          {text}
        </AppText>
      </Animated.View>
    </View>
  );
}
