import { useEffect, useState } from "react";
import { LayoutAnimation, Platform, Pressable, StyleSheet, UIManager, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { AppText } from "@/components/ui";
import {
  ChevronDownSymbol,
  ChevronRightSymbol,
  HoursSymbol,
} from "@/components/stall/stallSymbols";
import { dishRatingSummary } from "@/features/review/dishRatingSummary";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useHungryTheme } from "@/theme";
import { RatingStar } from "@/components/ui/RatingStar";

type HoursRow = { label: string; text: string };

export type StallFactCardProps = {
  /** The review-weighted average of the dishes' ratings; left out when nobody has rated one. */
  rating?: { rating: number; reviewCount: number };
  /** Scrolls to the reviews. Without it the rating is plain text. */
  onPressRating?: () => void;
  /** e.g. "Open now · Closes 8pm". */
  hoursLabel: string;
  /** Green only for hours the app is sure of. */
  isOpen: boolean;
  /** Today's hours, or none when they are not known. */
  today: readonly HoursRow[];
  week: readonly HoursRow[];
  /** The week says more than today's line does. */
  expandable: boolean;
};

/** What a diner checks first: how the stall rates and whether it is open. One card, two rows. */
export function StallFactCard({
  rating,
  onPressRating,
  hoursLabel,
  isOpen,
  today,
  week,
  expandable,
}: StallFactCardProps) {
  const { componentCornerCurve, palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const [expanded, setExpanded] = useState(false);
  const turn = useSharedValue(0);
  useEffect(() => {
    if (
      Platform.OS === "android" &&
      typeof UIManager?.setLayoutAnimationEnabledExperimental === "function"
    ) {
      UIManager.setLayoutAnimationEnabledExperimental(true);
    }
  }, []);
  useEffect(() => {
    turn.set(
      reduceMotion
        ? withTiming(expanded ? 1 : 0, { duration: 0 })
        : withSpring(expanded ? 1 : 0, { duration: 260, dampingRatio: 0.9 }),
    );
  }, [expanded, reduceMotion, turn]);
  const toggleExpanded = () => {
    if (!reduceMotion && typeof LayoutAnimation?.configureNext === "function") {
      LayoutAnimation.configureNext({
        duration: 240,
        create: {
          type: LayoutAnimation.Types.easeInEaseOut,
          property: LayoutAnimation.Properties.opacity,
        },
        update: {
          type: LayoutAnimation.Types.spring,
          springDamping: 0.85,
        },
        delete: {
          type: LayoutAnimation.Types.easeInEaseOut,
          property: LayoutAnimation.Properties.opacity,
        },
      });
    }
    setExpanded((open) => !open);
  };
  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.get() * 180}deg` }],
  }));

  // One or two ratings are not an average: the same rule as the dish page.
  const { average, count } = dishRatingSummary(rating?.rating, rating?.reviewCount ?? 0);
  const noun = count === 1 ? "dish rating" : "dish ratings";
  const rowStyle = {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[2],
    minHeight: 48,
    paddingVertical: spacing[2],
  } as const;

  const hours = (
    <View style={rowStyle}>
      <HoursSymbol color={isOpen ? palette.successText : palette.orangeText} size={18} />
      <AppText variant="bodyBold" tone={isOpen ? "success" : "default"} style={{ flex: 1 }}>
        {hoursLabel}
      </AppText>
      {expandable ? (
        <Animated.View style={chevronStyle}>
          <ChevronDownSymbol color={palette.textSecondary} size={18} />
        </Animated.View>
      ) : null}
    </View>
  );

  return (
    <Animated.View
      layout={reduceMotion ? undefined : LinearTransition.duration(240)}
      testID="stall-fact-card"
      style={[
        {
          backgroundColor: palette.bgSoft,
          borderColor: palette.border,
          borderRadius: radii.xl,
          borderWidth: StyleSheet.hairlineWidth,
          overflow: "hidden",
          paddingHorizontal: spacing[4],
          paddingVertical: spacing[1],
        },
        componentCornerCurve,
      ]}
    >
      {count > 0 ? (
        <Pressable
          accessibilityRole={onPressRating ? "button" : "text"}
          accessibilityLabel={
            average === undefined
              ? `${count} ${noun} so far`
              : `Rated ${average.toFixed(1)} out of 5 from ${count} ${noun}`
          }
          accessibilityHint={onPressRating ? "Scrolls to the reviews" : undefined}
          disabled={!onPressRating}
          onPress={onPressRating}
          style={({ pressed }) => [
            rowStyle,
            {
              borderBottomColor: palette.border,
              borderBottomWidth: StyleSheet.hairlineWidth,
              opacity: pressed ? 0.75 : 1,
            },
          ]}
        >
          <RatingStar size={18} />
          <View
            style={{
              alignItems: "baseline",
              columnGap: spacing[2],
              flex: 1,
              flexDirection: "row",
              flexWrap: "wrap",
            }}
          >
            {average === undefined ? null : (
              <AppText variant="bodyBold" style={{ fontVariant: ["tabular-nums"] }}>
                {average.toFixed(1)}
              </AppText>
            )}
            <AppText variant="bodySmall" tone="secondary">
              {average === undefined ? `${count} ${noun} so far` : `${count} ${noun}`}
            </AppText>
          </View>
          {onPressRating ? <ChevronRightSymbol color={palette.textMuted} size={16} /> : null}
        </Pressable>
      ) : null}
      {expandable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Opening hours, ${hoursLabel}`}
          accessibilityHint={expanded ? "Hides the week" : "Shows every day's hours"}
          accessibilityState={{ expanded }}
          onPress={toggleExpanded}
          style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
        >
          {hours}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={`Opening hours, ${hoursLabel}`}>
          {hours}
        </View>
      )}
      {/* Outside the toggle, so its spoken label does not swallow today's hours. */}
      {today[0] && !expanded ? (
        <Animated.View
          entering={reduceMotion ? undefined : FadeIn.duration(180)}
          exiting={reduceMotion ? undefined : FadeOut.duration(120)}
        >
          <AppText
            variant="bodySmall"
            tone="secondary"
            style={{
              marginTop: -spacing[2],
              paddingBottom: spacing[3],
              paddingLeft: 18 + spacing[2],
            }}
          >
            {today[0].label}: {today[0].text}
          </AppText>
        </Animated.View>
      ) : null}
      {expanded ? (
        <Animated.View
          entering={reduceMotion ? undefined : FadeIn.duration(200)}
          exiting={reduceMotion ? undefined : FadeOut.duration(160)}
          style={{ gap: spacing[2], paddingBottom: spacing[3] }}
        >
          {week.map((row) => {
            const isToday = today.some((day) => day.label === row.label);
            const variant = isToday ? "bodySmallBold" : "bodySmall";
            const tone = isToday ? "default" : "secondary";
            return (
              <View
                key={`${row.label}-${row.text}`}
                accessible
                accessibilityLabel={`${row.label}, ${row.text}`}
                style={{
                  flexDirection: "row",
                  gap: spacing[3],
                  justifyContent: "space-between",
                }}
              >
                <AppText variant={variant} tone={tone}>
                  {row.label}
                </AppText>
                <AppText variant={variant} tone={tone} style={{ flexShrink: 1 }}>
                  {row.text}
                </AppText>
              </View>
            );
          })}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
