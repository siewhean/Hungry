import { useEffect, useRef } from "react";
import { View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { Plate } from "@/components/onboarding/Plate";
import { AppText, PressableScale } from "@/components/ui";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { Check } from "@/components/ui/appSymbolIcons";
import {
  MEAL_KEYS,
  MEAL_LABELS,
  formatMealTime,
  type MealKey,
  type MealTimes,
} from "@/features/onboarding/mealTimes";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { selectHaptic } from "@/lib/haptics";
import { EASE_OUT } from "@/lib/motion/presets";
import { useHungryTheme } from "@/theme";

/** The seats follow the sun: morning at the left, noon on top, evening at the right, night below. */
const SEATS: Record<MealKey, { angle: number; slug: string }> = {
  breakfast: { angle: -90, slug: "kaya-toast" },
  lunch: { angle: 0, slug: "spice-chicken-rice" },
  dinner: { angle: 90, slug: "satay" },
  supper: { angle: 180, slug: "roti-prata-curry" },
};

/** How far a meal name hangs over the edge of its plate. */
const LABEL_OVERHANG = 13;

/** The shortest way round to a seat, so the hand never swings the long way. */
export function nearestTurn(from: number, to: number): number {
  const delta = ((((to - from) % 360) + 540) % 360) - 180;
  return from + delta;
}

function Seat({
  meal,
  time,
  size,
  onPress,
}: {
  meal: MealKey;
  time?: string;
  size: number;
  onPress: () => void;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const on = useSharedValue(time ? 1 : 0);
  useEffect(() => {
    const target = time ? 1 : 0;
    on.set(reduceMotion ? target : withTiming(target, { duration: 200, easing: EASE_OUT }));
  }, [on, reduceMotion, time]);
  const plateStyle = useAnimatedStyle(() => ({
    opacity: 0.75 + on.get() * 0.25,
    transform: [{ scale: 0.86 + on.get() * 0.14 }],
  }));
  return (
    <PressableScale
      accessibilityRole="checkbox"
      accessibilityLabel={`Meal ${MEAL_LABELS[meal]}`}
      accessibilityState={{ checked: Boolean(time) }}
      aria-checked={Boolean(time)}
      onPress={onPress}
      style={{ alignItems: "center", width: size + 8 }}
    >
      <Animated.View style={plateStyle}>
        <View
          style={{
            borderColor: time ? palette.orange : "transparent",
            borderRadius: size / 2 + 4,
            borderWidth: 2,
            padding: 2,
          }}
        >
          <Plate slug={SEATS[meal].slug} size={size} />
        </View>
        {time ? (
          <View
            style={{
              alignItems: "center",
              backgroundColor: palette.orangeControl,
              borderColor: palette.bg,
              borderRadius: radii.pill,
              borderWidth: 2,
              height: 26,
              justifyContent: "center",
              position: "absolute",
              right: -2,
              width: 26,
              // Away from the name, which sits on the plate's outer edge.
              ...(meal === "lunch" ? { bottom: -2 } : { top: -2 }),
            }}
          >
            <AppSymbol name="checkmark" fallback={Check} color={palette.textOnPrimary} size={13} />
          </View>
        ) : null}
      </Animated.View>
      {/* On the plate's outer edge, so it never sits under the hand. */}
      <View
        style={{
          backgroundColor: palette.surface,
          borderColor: time ? palette.orange : palette.border,
          borderRadius: radii.pill,
          borderWidth: 1,
          paddingHorizontal: spacing[2],
          position: "absolute",
          ...(meal === "lunch" ? { top: -LABEL_OVERHANG } : { bottom: -LABEL_OVERHANG }),
        }}
      >
        <AppText variant="bodyBold" numberOfLines={1}>
          {MEAL_LABELS[meal]}
        </AppText>
      </View>
    </PressableScale>
  );
}

type Props = {
  times: MealTimes;
  /** The meal the hand points at: the one picked last. */
  pointAt: MealKey | null;
  onToggle: (meal: MealKey) => void;
  size: number;
};

/** A round kopitiam table that is also a clock: tap a plate and the hand swings to that meal. */
export function MealTable({ times, pointAt, onToggle, size }: Props) {
  const { palette } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const angle = useRef(pointAt ? SEATS[pointAt].angle : 0);
  const hand = useSharedValue(angle.current);
  const shown = useSharedValue(pointAt ? 1 : 0);

  useEffect(() => {
    const visible = pointAt ? 1 : 0;
    shown.set(reduceMotion ? visible : withTiming(visible, { duration: 160 }));
    if (!pointAt) return;
    angle.current = nearestTurn(angle.current, SEATS[pointAt].angle);
    hand.set(
      reduceMotion
        ? angle.current
        : withSpring(angle.current, { dampingRatio: 0.72, duration: 480 }),
    );
  }, [hand, pointAt, reduceMotion, shown]);

  const handStyle = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ rotate: `${hand.get()}deg` }],
  }));

  const plate = size * 0.27;
  const seat = plate + 8;
  const middle = size / 2;
  const reach = middle - seat / 2 - LABEL_OVERHANG;
  const dial = size * 0.26;
  const time = pointAt ? times[pointAt] : undefined;

  return (
    <View style={{ alignSelf: "center", height: size, width: size }}>
      <View
        pointerEvents="none"
        style={{
          backgroundColor: palette.orangeLight,
          borderRadius: middle,
          bottom: size * 0.09,
          left: size * 0.09,
          position: "absolute",
          right: size * 0.09,
          top: size * 0.09,
        }}
      />
      <View
        pointerEvents="none"
        style={{
          alignItems: "center",
          height: size,
          justifyContent: "center",
          position: "absolute",
          width: size,
        }}
      >
        <Animated.View
          style={[
            {
              alignItems: "center",
              height: dial + 24,
              position: "absolute",
              width: dial + 24,
            },
            handStyle,
          ]}
        >
          <View
            style={{
              backgroundColor: palette.orange,
              borderRadius: 3,
              height: 28,
              transform: [{ rotate: "45deg" }],
              top: 3,
              width: 28,
            }}
          />
        </Animated.View>
        <View
          style={{
            alignItems: "center",
            backgroundColor: palette.surface,
            borderColor: time ? palette.orange : palette.border,
            borderRadius: dial / 2,
            borderWidth: 2,
            height: dial,
            justifyContent: "center",
            padding: 4,
            width: dial,
          }}
        >
          <AppText
            variant={time ? "bodyBold" : "bodySmall"}
            tone={time ? undefined : "secondary"}
            adjustsFontSizeToFit
            numberOfLines={2}
            style={{ textAlign: "center" }}
          >
            {time ? formatMealTime(time) : "Tap a plate"}
          </AppText>
        </View>
      </View>
      {MEAL_KEYS.map((meal) => {
        const radians = ((SEATS[meal].angle - 90) * Math.PI) / 180;
        return (
          <View
            key={meal}
            style={{
              left: middle + reach * Math.cos(radians) - seat / 2,
              position: "absolute",
              top: middle + reach * Math.sin(radians) - seat / 2,
            }}
          >
            <Seat
              meal={meal}
              time={times[meal]}
              size={plate}
              onPress={() => {
                selectHaptic();
                onToggle(meal);
              }}
            />
          </View>
        );
      })}
    </View>
  );
}
