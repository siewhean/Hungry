import { Modal, Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppSymbol, type AppSymbolName, AppText, Button, GlassSurface } from "@/components/ui";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { selectHaptic } from "@/lib/haptics";
import { EASE_OUT } from "@/lib/motion/presets";
import { HUNGRY_PLUS_TOUR_TOTAL_STEPS, useHungryPlusStore } from "@/store/useHungryPlusStore";
import { useHungryTheme } from "@/theme";

interface TourStep {
  title: string;
  description: string;
  tabIndex: number;
  tabLabel: string;
  symbol: AppSymbolName;
}

const TOUR_STEPS: readonly TourStep[] = [
  {
    title: "Find it here: Adaptive Picks",
    description: "Discover learns from every dish you love or skip, surfacing top matches first.",
    tabIndex: 0,
    tabLabel: "Discover",
    symbol: "discover",
  },
  {
    title: "Find it here: Group Meal Squad",
    description: "Start a Decide for Me or Taste Compare session right from Discover.",
    tabIndex: 0,
    tabLabel: "Discover",
    symbol: "tasteCompare",
  },
  {
    title: "Find it here: Smart Food Notes",
    description: "Save custom spice tweaks, dietary notes, and stall timings when you log reviews.",
    tabIndex: 1,
    tabLabel: "Reviews",
    symbol: "review",
  },
  {
    title: "Find it here: Unlimited Lists",
    description: "Pin your favourite hawker shortlists to Home Screen widgets from Saved.",
    tabIndex: 2,
    tabLabel: "Saved",
    symbol: "saved",
  },
  {
    title: "Find it here: 7 AM Plus Tingkat & Passport",
    description: "Open your daily Plus Tingkat crate and collect bonus Passport stamps in Profile.",
    tabIndex: 3,
    tabLabel: "Profile",
    symbol: "passport",
  },
  {
    title: "Find it here: Monthly Drops & Wardrobe",
    description: "Claim seasonal Hungry+ drops in Profile alongside your 20-dish Noodle Costumes.",
    tabIndex: 3,
    tabLabel: "Profile",
    symbol: "streak",
  },
];

const MINI_TABS: readonly { label: string; symbol: AppSymbolName }[] = [
  { label: "Discover", symbol: "discover" },
  { label: "Reviews", symbol: "review" },
  { label: "Saved", symbol: "saved" },
  { label: "Profile", symbol: "profile" },
];

/**
 * Nudge Plus-inspired 6-step post-join guided tour overlay with segmented progress
 * and a "Find it here" floating tooltip pointing at the highlighted tab.
 */
export function HungryPlusTourOverlay() {
  const { componentCornerCurve, componentRadii, palette, radii, shadows, spacing } =
    useHungryTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const tourActive = useHungryPlusStore((state) => state.tourActive);
  const tourStep = useHungryPlusStore((state) => state.tourStep);
  const advanceTour = useHungryPlusStore((state) => state.advanceTour);
  const dismissTour = useHungryPlusStore((state) => state.dismissTour);

  if (!tourActive) return null;
  const step = TOUR_STEPS[Math.min(tourStep, TOUR_STEPS.length - 1)]!;
  const isLast = tourStep >= HUNGRY_PLUS_TOUR_TOTAL_STEPS - 1;

  return (
    <Modal
      transparent
      visible
      animationType="fade"
      onRequestClose={dismissTour}
      accessibilityViewIsModal
    >
      <View
        testID="hungry-plus-tour-overlay"
        style={[
          styles.backdrop,
          {
            backgroundColor: palette.overlay,
            paddingBottom: Math.max(insets.bottom, spacing[4]) + spacing[4],
            paddingHorizontal: spacing[4],
          },
        ]}
      >
        <Animated.View
          key={tourStep}
          entering={
            reduceMotion
              ? FadeIn.duration(150)
              : ZoomIn.duration(200)
                  .withInitialValues({ transform: [{ scale: 0.95 }] })
                  .easing(EASE_OUT)
          }
          style={{ width: "100%", maxWidth: 400 }}
        >
          <GlassSurface
            variant="elevated"
            borderRadius={componentRadii.card}
            style={[shadows.floating, { padding: spacing[5] }]}
          >
            <View style={{ gap: spacing[4] }}>
              {/* 6-segment progress bar */}
              <View style={styles.segmentRow}>
                {TOUR_STEPS.map((_, index) => (
                  <View
                    key={index}
                    style={{
                      flex: 1,
                      height: 4,
                      borderRadius: radii.pill,
                      backgroundColor: index <= tourStep ? palette.orangeControl : palette.border,
                    }}
                  />
                ))}
              </View>

              <View style={styles.stepHeader}>
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: radii.md,
                    backgroundColor: palette.orangeLight,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <AppSymbol name={step.symbol} size={22} color={palette.orangeText} />
                </View>
                <View style={{ flex: 1, gap: spacing[0.5] }}>
                  <AppText variant="micro" style={{ color: palette.orangeText }}>
                    STEP {tourStep + 1} OF {HUNGRY_PLUS_TOUR_TOTAL_STEPS}
                  </AppText>
                  <AppText variant="h3">{step.title}</AppText>
                </View>
              </View>

              <AppText variant="bodySmall" tone="secondary">
                {step.description}
              </AppText>

              {/* Mini Tab Bar Preview with Highlighted Destination */}
              <View
                style={{
                  flexDirection: "row",
                  backgroundColor: palette.bgSoft,
                  borderColor: palette.border,
                  borderWidth: 1,
                  borderRadius: radii.lg,
                  borderCurve: componentCornerCurve.borderCurve,
                  padding: spacing[1.5],
                  gap: spacing[1],
                }}
              >
                {MINI_TABS.map((tab, index) => {
                  const active = index === step.tabIndex;
                  return (
                    <View
                      key={tab.label}
                      style={{
                        flex: 1,
                        alignItems: "center",
                        paddingVertical: spacing[2],
                        borderRadius: radii.md,
                        backgroundColor: active ? palette.orangeControl : "transparent",
                        gap: spacing[0.5],
                      }}
                    >
                      <AppSymbol
                        name={tab.symbol}
                        size={16}
                        color={active ? palette.textOnPrimary : palette.textMuted}
                      />
                      <AppText
                        variant="micro"
                        style={{
                          color: active ? palette.textOnPrimary : palette.textMuted,
                        }}
                      >
                        {tab.label}
                      </AppText>
                    </View>
                  );
                })}
              </View>

              <View style={styles.actionsRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Skip tour"
                  onPress={dismissTour}
                  style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: spacing[3] }}
                >
                  <AppText variant="bodySmallBold" tone="secondary">
                    Skip
                  </AppText>
                </Pressable>
                <Button
                  label={isLast ? "Open Hungry+" : "Next"}
                  fullWidth={false}
                  onPress={() => {
                    selectHaptic();
                    advanceTour();
                  }}
                />
              </View>
            </View>
          </GlassSurface>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    alignItems: "center",
  },
  segmentRow: {
    flexDirection: "row",
    gap: 6,
  },
  stepHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
});
