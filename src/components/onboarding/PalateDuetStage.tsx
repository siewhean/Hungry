import { useEffect, useState } from "react";
import { View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { Mascot } from "@/components/onboarding/Mascot";
import { AccessibleImage, AppSymbol, AppText, type AppSymbolName } from "@/components/ui";
import {
  LAKSA_STANDARD,
  SENSITIVE_DINER,
  TOLERANT_DINER,
  laksaFeltBy,
} from "@/features/onboarding/palateInsight";
import { tasteSliderFoodImage } from "@/features/onboarding/tasteSliderFoods";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { SPRING_DEFAULT, SPRING_SNAPPY } from "@/lib/motion/presets";
import { useHungryTheme } from "@/theme";

const RAIL_ICONS: AppSymbolName[] = ["tasteSpicy", "tasteSweet", "tasteRichBroth", "tasteSavoury"];

const PHASE_COPY = [
  "Same dish · 6/10 standard spice",
  "Mei feels 9/10 · Dialing down heat",
  "Raj feels 4.5/10 · Boosting spice",
] as const;

const POINTER_COORDS = [
  { x: 205, y: 74 },
  { x: 184, y: 158 },
  { x: 184, y: 262 },
] as const;

/**
 * Claude Duet-inspired full-canvas animated palate stage for Step 5.
 * Cycles through the shared laksa baseline, Mei's high spice sensitivity (9/10),
 * and Raj's high spice tolerance (4.5/10) with an animated Bao pointer and live status pill.
 */
export function PalateDuetStage() {
  const { colorScheme, palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const laksaImage = tasteSliderFoodImage("laksa");
  const meiFelt = laksaFeltBy(SENSITIVE_DINER.level);
  const rajFelt = laksaFeltBy(TOLERANT_DINER.level);

  const [phase, setPhase] = useState(1);
  const meiProgress = useSharedValue(reduceMotion ? meiFelt / 10 : 0.15);
  const rajProgress = useSharedValue(reduceMotion ? rajFelt / 10 : 0.15);
  const pointerX = useSharedValue<number>(POINTER_COORDS[1].x);
  const pointerY = useSharedValue<number>(POINTER_COORDS[1].y);

  useEffect(() => {
    if (reduceMotion) {
      setPhase(1);
      meiProgress.value = meiFelt / 10;
      rajProgress.value = rajFelt / 10;
      pointerX.value = POINTER_COORDS[1].x;
      pointerY.value = POINTER_COORDS[1].y;
      return;
    }

    meiProgress.value = withSpring(meiFelt / 10, SPRING_DEFAULT);
    rajProgress.value = withSpring(rajFelt / 10, SPRING_DEFAULT);
    setPhase(0);
    pointerX.value = POINTER_COORDS[0].x;
    pointerY.value = POINTER_COORDS[0].y;

    let current = 0;
    const interval = setInterval(() => {
      current = (current + 1) % 3;
      setPhase(current);
      const target = POINTER_COORDS[current]!;
      pointerX.value = withSpring(target.x, SPRING_SNAPPY);
      pointerY.value = withSpring(target.y, SPRING_SNAPPY);
    }, 2200);

    return () => clearInterval(interval);
  }, [meiFelt, meiProgress, pointerX, pointerY, rajFelt, rajProgress, reduceMotion]);

  const meiBarStyle = useAnimatedStyle(() => ({
    width: `${Math.round(meiProgress.value * 100)}%`,
  }));
  const rajBarStyle = useAnimatedStyle(() => ({
    width: `${Math.round(rajProgress.value * 100)}%`,
  }));
  const pointerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pointerX.value }, { translateY: pointerY.value }],
  }));
  const dotPulseStyle = useAnimatedStyle(() => ({
    opacity: withTiming(phase === 0 ? 0.65 : 1, { duration: 240 }),
  }));

  const isDark = colorScheme === "dark";
  const stageBg = isDark ? palette.surface : palette.orangeLight;
  const windowBg = isDark ? palette.surfaceRaised : palette.surface;
  const cloudBg = isDark ? palette.inverseSurfaceFaint : palette.white;

  return (
    <View
      style={{
        flex: 1,
        justifyContent: "space-between",
        minHeight: 380,
        paddingBottom: spacing[4],
      }}
    >
      <View
        style={{
          backgroundColor: stageBg,
          borderColor: isDark ? palette.border : "transparent",
          borderRadius: radii.xl,
          borderWidth: isDark ? 1 : 0,
          flex: 1,
          gap: spacing[2.5],
          overflow: "visible",
          padding: spacing[4],
          paddingBottom: spacing[8],
          position: "relative",
        }}
      >
        {/* Subtle Duet-style decorative corner pills */}
        <View
          pointerEvents="none"
          style={{
            backgroundColor: cloudBg,
            borderRadius: radii.pill,
            height: 20,
            left: -8,
            opacity: 0.9,
            position: "absolute",
            top: 26,
            width: 44,
          }}
        />
        <View
          pointerEvents="none"
          style={{
            backgroundColor: cloudBg,
            borderRadius: radii.pill,
            bottom: 36,
            height: 22,
            opacity: 0.9,
            position: "absolute",
            right: -10,
            width: 52,
          }}
        />

        {/* Top window dots bar */}
        <View style={{ alignItems: "center", flexDirection: "row", gap: 5 }}>
          <View
            style={{
              backgroundColor: palette.orange,
              borderRadius: radii.pill,
              height: 7,
              opacity: 0.75,
              width: 7,
            }}
          />
          <View
            style={{
              backgroundColor: palette.teal,
              borderRadius: radii.pill,
              height: 7,
              opacity: 0.65,
              width: 7,
            }}
          />
          <View
            style={{
              backgroundColor: palette.border,
              borderRadius: radii.pill,
              height: 7,
              width: 7,
            }}
          />
          <AppText
            variant="micro"
            tone="muted"
            style={{ letterSpacing: 0.6, marginLeft: spacing[1] }}
          >
            PALATE CALIBRATION
          </AppText>
        </View>

        {/* Main workspace row: Left flavour rail + Layered cards */}
        <View style={{ flex: 1, flexDirection: "row", gap: spacing[2.5] }}>
          {/* Left vertical flavour rail */}
          <View
            style={{
              alignItems: "center",
              alignSelf: "flex-start",
              backgroundColor: windowBg,
              borderColor: palette.border,
              borderRadius: radii.lg,
              borderWidth: 1,
              gap: spacing[2],
              paddingHorizontal: spacing[1.5],
              paddingVertical: spacing[2],
            }}
          >
            {RAIL_ICONS.map((icon, idx) => {
              const highlighted = idx === phase;
              return (
                <View
                  key={icon}
                  style={{
                    alignItems: "center",
                    backgroundColor: highlighted ? palette.orangeLight : "transparent",
                    borderRadius: radii.md,
                    height: 30,
                    justifyContent: "center",
                    width: 30,
                  }}
                >
                  <AppSymbol
                    name={icon}
                    size={16}
                    color={highlighted ? palette.orangeText : palette.textMuted}
                  />
                </View>
              );
            })}
          </View>

          {/* Layered cards stack */}
          <View style={{ flex: 1, gap: spacing[2.5], justifyContent: "center" }}>
            {/* Window 1: Dish Anchor */}
            <View
              style={{
                alignItems: "center",
                backgroundColor: windowBg,
                borderColor: phase === 0 ? palette.orange : palette.border,
                borderRadius: radii.lg,
                borderWidth: phase === 0 ? 1.5 : 1,
                flexDirection: "row",
                gap: spacing[2.5],
                padding: spacing[2.5],
                boxShadow: "0px 6px 18px rgba(15, 23, 42, 0.06)",
              }}
            >
              <AccessibleImage
                source={laksaImage}
                decorative
                style={{ borderRadius: radii.md, height: 48, width: 48 }}
                contentFit="cover"
              />
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="bodyBold" numberOfLines={1}>
                  Katong Laksa
                </AppText>
                <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1.5] }}>
                  <View
                    style={{
                      backgroundColor: palette.bgSoft,
                      borderRadius: radii.pill,
                      paddingHorizontal: spacing[2],
                      paddingVertical: 2,
                    }}
                  >
                    <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
                      {`Base spice · ${LAKSA_STANDARD}/10`}
                    </AppText>
                  </View>
                </View>
              </View>
            </View>

            {/* Window 2: Mei (Sensitive) */}
            <View
              accessible
              accessibilityLabel={`Mei feels it as ${meiFelt} out of 10`}
              style={{
                backgroundColor: windowBg,
                borderColor: phase === 1 ? palette.orange : palette.border,
                borderRadius: radii.lg,
                borderWidth: phase === 1 ? 1.5 : 1,
                gap: spacing[1.5],
                padding: spacing[3],
                boxShadow: "0px 8px 20px rgba(15, 23, 42, 0.07)",
              }}
            >
              <View
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1.5] }}>
                  <AppText variant="bodyBold">Mei</AppText>
                  <View
                    style={{
                      backgroundColor: palette.orangeLight,
                      borderRadius: radii.pill,
                      paddingHorizontal: spacing[2],
                      paddingVertical: 2,
                    }}
                  >
                    <AppText
                      variant="micro"
                      style={{ color: palette.orangeText, fontWeight: "700" }}
                    >
                      Feels fiery
                    </AppText>
                  </View>
                </View>
                <AppText
                  variant="h3"
                  style={{ color: palette.orangeText, fontVariant: ["tabular-nums"] }}
                >
                  {`${meiFelt}/10`}
                </AppText>
              </View>
              <View
                style={{
                  backgroundColor: palette.bgSoft,
                  borderRadius: radii.pill,
                  height: 10,
                  overflow: "hidden",
                }}
              >
                <Animated.View
                  style={[
                    {
                      backgroundColor: palette.orange,
                      borderRadius: radii.pill,
                      height: "100%",
                    },
                    meiBarStyle,
                  ]}
                />
              </View>
            </View>

            {/* Window 3: Raj (Tolerant) */}
            <View
              accessible
              accessibilityLabel={`Raj feels it as ${rajFelt} out of 10`}
              style={{
                backgroundColor: windowBg,
                borderColor: phase === 2 ? palette.teal : palette.border,
                borderRadius: radii.lg,
                borderWidth: phase === 2 ? 1.5 : 1,
                gap: spacing[1.5],
                padding: spacing[3],
                boxShadow: "0px 8px 20px rgba(15, 23, 42, 0.07)",
              }}
            >
              <View
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1.5] }}>
                  <AppText variant="bodyBold">Raj</AppText>
                  <View
                    style={{
                      backgroundColor: palette.successSoft,
                      borderRadius: radii.pill,
                      paddingHorizontal: spacing[2],
                      paddingVertical: 2,
                    }}
                  >
                    <AppText
                      variant="micro"
                      style={{ color: palette.successText, fontWeight: "700" }}
                    >
                      Feels mild
                    </AppText>
                  </View>
                </View>
                <AppText
                  variant="h3"
                  style={{ color: palette.teal, fontVariant: ["tabular-nums"] }}
                >
                  {`${rajFelt}/10`}
                </AppText>
              </View>
              <View
                style={{
                  backgroundColor: palette.bgSoft,
                  borderRadius: radii.pill,
                  height: 10,
                  overflow: "hidden",
                }}
              >
                <Animated.View
                  style={[
                    {
                      backgroundColor: palette.teal,
                      borderRadius: radii.pill,
                      height: "100%",
                    },
                    rajBarStyle,
                  ]}
                />
              </View>
            </View>
          </View>
        </View>

        {/* Animated gliding Bao cursor badge (Duet homage) */}
        <Animated.View
          pointerEvents="none"
          style={[
            {
              alignItems: "center",
              backgroundColor: palette.orange,
              borderColor: palette.white,
              borderRadius: radii.pill,
              borderWidth: 1.5,
              flexDirection: "row",
              gap: 4,
              left: 0,
              paddingHorizontal: spacing[2],
              paddingVertical: 3,
              position: "absolute",
              top: 0,
              boxShadow: "0px 6px 14px rgba(180, 59, 18, 0.35)",
              zIndex: 10,
            },
            pointerStyle,
          ]}
        >
          <Mascot pose="thinking" size={18} />
          <AppText variant="micro" style={{ color: palette.white, fontWeight: "800" }}>
            Bao
          </AppText>
        </Animated.View>

        {/* Overlapping bottom floating status pill */}
        <View
          style={{
            alignItems: "center",
            backgroundColor: windowBg,
            borderColor: palette.border,
            borderRadius: radii.xl,
            borderWidth: 1,
            bottom: -18,
            flexDirection: "row",
            gap: spacing[2.5],
            left: spacing[4],
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[2.5],
            position: "absolute",
            right: spacing[4],
            boxShadow: "0px 10px 26px rgba(15, 23, 42, 0.12)",
          }}
        >
          <Animated.View
            style={[
              {
                borderColor: palette.orange,
                borderRadius: radii.pill,
                borderWidth: 2.5,
                height: 16,
                width: 16,
              },
              dotPulseStyle,
            ]}
          />
          <View style={{ flex: 1 }}>
            <AppText variant="bodySmall" style={{ fontWeight: "800" }} numberOfLines={1}>
              Calibrating to your tongue
            </AppText>
            <AppText variant="micro" tone="secondary" numberOfLines={1}>
              {PHASE_COPY[phase] ?? PHASE_COPY[0]}
            </AppText>
          </View>
        </View>
      </View>
    </View>
  );
}
