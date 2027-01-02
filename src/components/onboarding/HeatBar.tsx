import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { Landing } from "@/components/onboarding/Landing";
import { AppText } from "@/components/ui";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { confirmHaptic } from "@/lib/haptics";
import { EASE_OUT } from "@/lib/motion/presets";
import { useHungryTheme } from "@/theme";

const FILL_MS = 700;

type Props = {
  name: string;
  /** How hot it feels, out of 10. */
  felt: number;
  delay?: number;
};

/** One person's heat: the bar fills to how spicy the bowl feels to them, then the number lands. */
export function HeatBar({ name, felt, delay = 0 }: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const share = felt / 10;
  const fill = useSharedValue(reduceMotion ? share : 0);

  useEffect(() => {
    fill.set(
      reduceMotion
        ? share
        : withDelay(delay, withTiming(share, { duration: FILL_MS, easing: EASE_OUT })),
    );
  }, [delay, fill, reduceMotion, share]);

  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: fill.get() }] }));

  return (
    <View
      accessible
      accessibilityLabel={`${name} feels ${felt} out of 10`}
      style={{ gap: spacing[1] }}
    >
      <View style={{ alignItems: "baseline", flexDirection: "row" }}>
        <AppText variant="bodyBold" style={{ flex: 1 }}>
          {name} feels
        </AppText>
        <Landing delay={delay + FILL_MS * 0.4} onLand={confirmHaptic}>
          <AppText variant="displaySm">{felt}/10</AppText>
        </Landing>
      </View>
      <View
        style={{
          backgroundColor: palette.bgSoft,
          borderRadius: radii.pill,
          height: 18,
          overflow: "hidden",
        }}
      >
        <Animated.View
          style={[
            {
              backgroundColor: palette.orange,
              borderRadius: radii.pill,
              height: 18,
              transformOrigin: "left",
              width: "100%",
            },
            fillStyle,
          ]}
        />
      </View>
    </View>
  );
}
