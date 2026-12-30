import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { AccessibleImage, AppSymbol, AppText } from "@/components/ui";
import { tasteSliderFoodImage } from "@/features/onboarding/tasteSliderFoods";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useHungryTheme } from "@/theme";

type Props = {
  areaLabel: string;
  isLiveGps?: boolean;
  compact?: boolean;
  highlightCallout?: string;
};

const PREVIEW_PICKS = [
  {
    name: "Hainanese Chicken Rice",
    stall: "Tian Tian · Maxwell",
    price: "S$5.50",
    distance: "280 m",
    image: tasteSliderFoodImage("spice-chicken-rice"),
  },
  {
    name: "Katong Laksa",
    stall: "328 Katong Laksa",
    price: "S$6.00",
    distance: "410 m",
    image: tasteSliderFoodImage("laksa"),
  },
] as const;

/**
 * Framed iPhone Home preview showing Hungry's top-left location pill and nearby picks
 * unlocked when location is enabled or chosen manually.
 */
export function LocationHomePreview({
  areaLabel,
  isLiveGps = true,
  compact = false,
  highlightCallout,
}: Props) {
  const { colorScheme, palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      pulse.value = 0;
      return;
    }
    pulse.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
        withTiming(0, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      false,
    );
  }, [pulse, reduceMotion]);

  const haloStyle = useAnimatedStyle(() => ({
    opacity: 0.28 + pulse.value * 0.42,
    transform: [{ scale: 1 + pulse.value * 0.06 }],
  }));

  const isDark = colorScheme === "dark";
  const frameBg = isDark ? palette.surface : palette.surface;
  const stageBg = isDark ? palette.bgSoft : palette.orangeLight;
  const callout =
    highlightCallout ??
    (isLiveGps
      ? "Top-left location updates automatically as you move"
      : "Top-left location anchors your nearby picks");

  return (
    <View
      style={{
        backgroundColor: stageBg,
        borderRadius: radii.xl,
        gap: spacing[2.5],
        padding: compact ? spacing[3] : spacing[4],
      }}
    >
      {/* Framed mini phone mockup */}
      <View
        style={{
          backgroundColor: frameBg,
          borderColor: palette.border,
          borderRadius: radii.xl,
          borderWidth: 1.5,
          gap: compact ? spacing[2] : spacing[2.5],
          overflow: "hidden",
          padding: spacing[3],
          boxShadow: "0px 10px 26px rgba(15, 23, 42, 0.08)",
        }}
      >
        {/* Dynamic Island + mini status bar */}
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            justifyContent: "space-between",
          }}
        >
          <AppText variant="micro" tone="muted" style={{ fontWeight: "700" }}>
            12:15
          </AppText>
          <View
            style={{
              backgroundColor: palette.navy,
              borderRadius: radii.pill,
              height: 12,
              width: 56,
            }}
          />
          <View
            style={{
              backgroundColor: palette.success,
              borderRadius: radii.pill,
              height: 7,
              width: 16,
            }}
          />
        </View>

        {/* Top-left location bar with animated terracotta spotlight */}
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            justifyContent: "space-between",
            gap: spacing[2],
          }}
        >
          <View style={{ position: "relative" }}>
            <Animated.View
              pointerEvents="none"
              style={[
                {
                  borderColor: palette.orange,
                  borderRadius: radii.pill,
                  borderWidth: 2,
                  bottom: -4,
                  left: -4,
                  position: "absolute",
                  right: -4,
                  top: -4,
                },
                haloStyle,
              ]}
            />
            <View
              style={{
                alignItems: "center",
                backgroundColor: palette.orangeLight,
                borderColor: palette.orange,
                borderRadius: radii.pill,
                borderWidth: 1.5,
                flexDirection: "row",
                gap: spacing[1],
                paddingHorizontal: spacing[2.5],
                paddingVertical: spacing[1],
              }}
            >
              <AppSymbol name="nearMe" size={12} color={palette.orangeText} />
              <AppText
                variant="micro"
                numberOfLines={1}
                style={{ color: palette.orangeText, fontWeight: "800", maxWidth: 140 }}
              >
                {areaLabel}
              </AppText>
              <AppSymbol name="chevronDown" size={12} color={palette.orangeText} />
            </View>
          </View>

          <View
            style={{
              alignItems: "center",
              backgroundColor: palette.successSoft,
              borderRadius: radii.pill,
              flexDirection: "row",
              gap: 4,
              paddingHorizontal: spacing[2],
              paddingVertical: 3,
            }}
          >
            <View
              style={{
                backgroundColor: palette.success,
                borderRadius: radii.pill,
                height: 6,
                width: 6,
              }}
            />
            <AppText variant="micro" style={{ color: palette.successText, fontWeight: "700" }}>
              {isLiveGps ? "Live GPS" : "Area set"}
            </AppText>
          </View>
        </View>

        {/* Compact Home search bar */}
        <View
          style={{
            alignItems: "center",
            backgroundColor: palette.bgSoft,
            borderRadius: radii.pill,
            flexDirection: "row",
            gap: spacing[2],
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[1.5],
          }}
        >
          <AppSymbol name="search" size={13} color={palette.textMuted} />
          <AppText variant="micro" tone="muted" numberOfLines={1}>
            Search dishes or hawkers near {areaLabel}
          </AppText>
        </View>

        {/* Section header + 2 crisp nearby dish cards */}
        <View style={{ gap: spacing[1.5] }}>
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              justifyContent: "space-between",
            }}
          >
            <AppText variant="bodySmall" style={{ fontWeight: "800" }} numberOfLines={1}>
              {`Top picks near ${areaLabel}`}
            </AppText>
            <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "700" }}>
              &lt; 1 km
            </AppText>
          </View>

          <View style={{ flexDirection: "row", gap: spacing[2] }}>
            {PREVIEW_PICKS.map((item) => (
              <View
                key={item.name}
                style={{
                  backgroundColor: palette.surfaceRaised,
                  borderColor: palette.border,
                  borderRadius: radii.md,
                  borderWidth: 1,
                  flex: 1,
                  overflow: "hidden",
                }}
              >
                <AccessibleImage
                  source={item.image}
                  decorative
                  style={{ height: compact ? 54 : 66, width: "100%" }}
                  contentFit="cover"
                />
                <View style={{ gap: 2, padding: spacing[2] }}>
                  <AppText variant="micro" numberOfLines={1} style={{ fontWeight: "800" }}>
                    {item.name}
                  </AppText>
                  <View
                    style={{
                      alignItems: "center",
                      flexDirection: "row",
                      justifyContent: "space-between",
                    }}
                  >
                    <AppText
                      variant="micro"
                      style={{ color: palette.orangeText, fontWeight: "700" }}
                    >
                      {item.price}
                    </AppText>
                    <AppText variant="micro" tone="muted">
                      {item.distance}
                    </AppText>
                  </View>
                </View>
              </View>
            ))}
          </View>
        </View>
      </View>

      {/* Bottom spotlight callout */}
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: spacing[2],
          justifyContent: "center",
          paddingHorizontal: spacing[1],
        }}
      >
        <AppSymbol name="location" size={14} color={palette.orangeText} />
        <AppText
          variant="micro"
          style={{ color: palette.text, flex: 1, fontWeight: "700" }}
          numberOfLines={2}
        >
          {callout}
        </AppText>
      </View>
    </View>
  );
}
