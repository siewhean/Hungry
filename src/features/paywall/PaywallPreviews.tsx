import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { StandardText as Text } from "@/components/ui/AppText";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import type { HungryPlusTheme } from "./hungryPlusTokens";

// ---------------------------------------------------------------------------
// 1. Hero Floating Glass Badges (Translucent feature icons around Munchy)
// ---------------------------------------------------------------------------
interface FloatingBadgeConfig {
  id: string;
  icon: keyof typeof Ionicons.glyphMap;
  top: number;
  left?: number;
  right?: number;
  rotate: string;
  delayMs: number;
}

const HERO_BADGES: readonly FloatingBadgeConfig[] = [
  { id: "widgets", icon: "grid-outline", top: 20, left: 20, rotate: "-8deg", delayMs: 0 },
  { id: "tingkat", icon: "gift-outline", top: 12, right: 20, rotate: "8deg", delayMs: 450 },
  { id: "outfits", icon: "ribbon-outline", top: 148, left: 20, rotate: "-6deg", delayMs: 900 },
  { id: "passport", icon: "time-outline", top: 140, right: 20, rotate: "9deg", delayMs: 1350 },
];

const FloatingBadge: React.FC<{
  badge: FloatingBadgeConfig;
  theme: HungryPlusTheme;
  reducedMotion: boolean;
}> = ({ badge, theme, reducedMotion }) => {
  const translateY = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      translateY.value = 0;
      return;
    }
    translateY.value = withDelay(
      badge.delayMs,
      withRepeat(
        withSequence(
          withTiming(-4, { duration: 1700, easing: Easing.inOut(Easing.sin) }),
          withTiming(4, { duration: 1700, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
  }, [badge.delayMs, reducedMotion, translateY]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }, { rotate: badge.rotate }],
  }));

  return (
    <Animated.View
      style={[
        styles.floatingBadge,
        {
          top: badge.top,
          left: badge.left,
          right: badge.right,
          backgroundColor: theme.bg.badgeGlass,
          borderColor: theme.border.subtle,
        },
        animStyle,
      ]}
    >
      <Ionicons name={badge.icon} size={22} color={theme.accent.primary} />
    </Animated.View>
  );
};

export const HeroFloatingBadges: React.FC<{
  theme: HungryPlusTheme;
  reducedMotion?: boolean;
}> = ({ theme, reducedMotion = false }) => (
  <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    {HERO_BADGES.map((badge) => (
      <FloatingBadge key={badge.id} badge={badge} theme={theme} reducedMotion={reducedMotion} />
    ))}
  </View>
);

// ---------------------------------------------------------------------------
// 2. Home Screen Widgets Showcase (Clean Hungry UI — zero Munchy cutouts)
// ---------------------------------------------------------------------------
const DAYS = ["M", "T", "W", "T", "F", "S", "S"] as const;

export const WidgetsShowcase: React.FC<{ theme: HungryPlusTheme }> = ({ theme }) => {
  const leftGradient: readonly [string, string] = theme.isDark
    ? ["#242F40", "#1D2430"]
    : ["#FFFFFF", "#F9FAFB"];

  const rightGradient: readonly [string, string] = theme.isDark
    ? ["#2F2422", "#1F2937"]
    : ["#FFF5F2", "#FFFFFF"];

  const wideGradient: readonly [string, string] = theme.isDark
    ? ["#242F40", "#1D2430"]
    : ["#FFFFFF", "#F9FAFB"];

  return (
    <View style={styles.showcaseStack}>
      <View style={styles.widgetSquareRow}>
        {/* Left Widget: Nearby Hawker Pick */}
        <LinearGradient
          colors={leftGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.squareWidget, styles.tiltLeft, { borderColor: theme.border.subtle }]}
        >
          <View style={styles.widgetHeaderCol}>
            <View style={styles.widgetMetricRow}>
              <Ionicons name="time-outline" size={14} color={theme.accent.statusFast} />
              <Text
                style={[
                  styles.widgetMetric,
                  { color: theme.accent.statusFast, fontFamily: theme.typography.displayFont },
                ]}
              >
                18 min
              </Text>
            </View>
            <Text
              style={[
                styles.widgetTitle,
                { color: theme.text.primary, fontFamily: theme.typography.displayFont },
              ]}
              numberOfLines={2}
            >
              Sin Kee Chicken Rice
            </Text>
            <Text
              style={[
                styles.widgetMeta,
                { color: theme.text.secondary, fontFamily: theme.typography.monoFont },
              ]}
              numberOfLines={1}
            >
              4.8 ★ · 320m · S$5.50
            </Text>
          </View>

          <View
            style={[
              styles.widgetPill,
              {
                backgroundColor: theme.isDark ? "rgba(74, 222, 128, 0.14)" : "#F0FDF4",
              },
            ]}
          >
            <View style={[styles.widgetPillDot, { backgroundColor: theme.accent.statusFast }]} />
            <Text
              style={[
                styles.widgetPillText,
                { color: theme.accent.statusFast, fontFamily: theme.typography.bodyBoldFont },
              ]}
            >
              Open now
            </Text>
          </View>
        </LinearGradient>

        {/* Right Widget: Craving Match */}
        <LinearGradient
          colors={rightGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.squareWidget, styles.tiltRight, { borderColor: theme.border.subtle }]}
        >
          <View style={styles.widgetHeaderCol}>
            <View style={styles.widgetMetricRow}>
              <Ionicons name="flame" size={14} color={theme.accent.primary} />
              <Text
                style={[
                  styles.widgetMetric,
                  { color: theme.accent.primary, fontFamily: theme.typography.displayFont },
                ]}
              >
                98% Match
              </Text>
            </View>
            <Text
              style={[
                styles.widgetTitle,
                { color: theme.text.primary, fontFamily: theme.typography.displayFont },
              ]}
              numberOfLines={2}
            >
              328 Katong Laksa
            </Text>
          </View>

          <View style={styles.tagPairRow}>
            <View
              style={[
                styles.tasteChip,
                {
                  backgroundColor: theme.accent.primarySoft,
                },
              ]}
            >
              <Text
                style={[
                  styles.tasteChipText,
                  { color: theme.accent.primaryControl, fontFamily: theme.typography.bodyBoldFont },
                ]}
              >
                Spicy
              </Text>
            </View>
            <View
              style={[
                styles.tasteChip,
                {
                  backgroundColor: theme.accent.amberLight,
                },
              ]}
            >
              <Text
                style={[
                  styles.tasteChipText,
                  { color: theme.accent.amber, fontFamily: theme.typography.bodyBoldFont },
                ]}
              >
                Rich
              </Text>
            </View>
          </View>
        </LinearGradient>
      </View>

      {/* Bottom Wide Streak Widget */}
      <LinearGradient
        colors={wideGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.wideWidget, { borderColor: theme.border.subtle }]}
      >
        <View style={styles.wideWidgetLeft}>
          <View style={styles.streakTitleRow}>
            <Ionicons name="flame" size={20} color={theme.accent.primary} />
            <Text
              style={[
                styles.streakTitle,
                { color: theme.text.primary, fontFamily: theme.typography.displayFont },
              ]}
            >
              7 days
            </Text>
          </View>
          <Text
            style={[
              styles.streakSubtitle,
              { color: theme.text.secondary, fontFamily: theme.typography.bodyFont },
            ]}
          >
            Keep it rolling.
          </Text>
          <View style={styles.dayLabelsRow}>
            {DAYS.map((day, idx) => (
              <Text
                key={`${day}-${idx}`}
                style={[
                  styles.dayLabel,
                  { color: theme.text.muted, fontFamily: theme.typography.bodyBoldFont },
                ]}
              >
                {day}
              </Text>
            ))}
          </View>
          <View
            style={[
              styles.streakBar,
              {
                backgroundColor: theme.isDark ? "rgba(255, 255, 255, 0.08)" : theme.bg.cardAlt,
              },
            ]}
          >
            {DAYS.map((_, idx) => {
              const filled = idx < 5;
              return (
                <View
                  key={idx}
                  style={[styles.streakDot, filled && { backgroundColor: theme.accent.primary }]}
                >
                  {filled ? (
                    <Ionicons name="checkmark" size={11} color={theme.accent.ctaText} />
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>

        <View style={styles.goalRingOuter}>
          <View
            style={[
              styles.goalRingCircle,
              {
                borderColor: theme.accent.primary,
                backgroundColor: theme.accent.primarySoft,
              },
            ]}
          >
            <Text
              style={[
                styles.goalRingNumber,
                { color: theme.accent.primary, fontFamily: theme.typography.displayFont },
              ]}
            >
              5/7
            </Text>
            <Text
              style={[
                styles.goalRingLabel,
                { color: theme.text.secondary, fontFamily: theme.typography.bodySemiFont },
              ]}
            >
              weekly
            </Text>
          </View>
        </View>
      </LinearGradient>
    </View>
  );
};

// ---------------------------------------------------------------------------
// 3. Daily Tingkat & Passport Collectibles Showcase (Zero Munchy cutouts)
// ---------------------------------------------------------------------------
export const TingkatCratesShowcase: React.FC<{ theme: HungryPlusTheme }> = ({ theme }) => {
  const kopitiamGradient: readonly [string, string] = theme.isDark
    ? ["#3A3228", "#27211A"]
    : [theme.accent.passportPage, "#F5E7C6"];

  const kopitiamInk = theme.isDark ? theme.accent.passportGold : theme.accent.passportInk;

  const passportGradient: readonly [string, string] = [theme.accent.passportCover, "#11254A"];

  return (
    <View style={styles.showcaseStack}>
      {/* Three fanned Singapore Collectible Cards */}
      <View style={styles.tingkatTrioStage}>
        <LinearGradient
          colors={kopitiamGradient}
          style={[
            styles.tingkatTier,
            styles.tingkatLeft,
            { borderColor: theme.isDark ? "rgba(217, 180, 90, 0.35)" : "rgba(91, 74, 46, 0.18)" },
          ]}
        >
          <View
            style={[
              styles.tingkatLidBand,
              {
                backgroundColor: theme.isDark
                  ? "rgba(217, 180, 90, 0.14)"
                  : "rgba(91, 74, 46, 0.08)",
              },
            ]}
          />
          <Ionicons name="cafe-outline" size={22} color={kopitiamInk} />
          <Text
            style={[
              styles.tingkatMiniLabel,
              { color: kopitiamInk, fontFamily: theme.typography.bodyBoldFont },
            ]}
          >
            Kopitiam
          </Text>
          <Text
            style={[
              styles.tingkatMiniSub,
              { color: kopitiamInk, fontFamily: theme.typography.bodySemiFont },
            ]}
          >
            Pack 02
          </Text>
        </LinearGradient>

        <LinearGradient
          colors={passportGradient}
          style={[
            styles.tingkatTier,
            styles.tingkatRight,
            { borderColor: "rgba(217, 180, 90, 0.48)" },
          ]}
        >
          <View style={[styles.tingkatLidBand, { backgroundColor: "rgba(217, 180, 90, 0.16)" }]} />
          <Ionicons name="bookmark" size={21} color={theme.accent.passportGold} />
          <Text
            style={[
              styles.tingkatMiniLabel,
              { color: theme.accent.passportGold, fontFamily: theme.typography.bodyBoldFont },
            ]}
          >
            Passport
          </Text>
          <Text
            style={[
              styles.tingkatMiniSub,
              { color: "rgba(255, 248, 236, 0.8)", fontFamily: theme.typography.bodySemiFont },
            ]}
          >
            Bonus Stamps
          </Text>
        </LinearGradient>

        <LinearGradient
          colors={theme.accent.badgeGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.tingkatTier,
            styles.tingkatCenter,
            { borderColor: "rgba(255, 255, 255, 0.35)" },
          ]}
        >
          <View style={styles.tingkatCenterLid} />
          <View style={styles.tingkatClaspOrb}>
            <Ionicons name="gift" size={20} color="#E8531E" />
          </View>
          <Text style={[styles.tingkatCenterLabel, { fontFamily: theme.typography.displayFont }]}>
            Laksa Edition
          </Text>
          <Text style={[styles.tingkatCenterSub, { fontFamily: theme.typography.bodyBoldFont }]}>
            Noodle Pack 01
          </Text>
        </LinearGradient>
      </View>

      {/* Check-In Tingkat Info Card */}
      <View
        style={[
          styles.crateInfoCard,
          { backgroundColor: theme.bg.card, borderColor: theme.border.subtle },
        ]}
      >
        <View style={[styles.crateIconBadge, { backgroundColor: theme.accent.amberLight }]}>
          <Ionicons name="checkbox-outline" size={20} color={theme.accent.amber} />
        </View>
        <View style={styles.crateTextCol}>
          <Text
            style={[
              styles.crateTitle,
              { color: theme.text.primary, fontFamily: theme.typography.displayFont },
            ]}
          >
            Check-In Tingkat
          </Text>
          <Text
            style={[
              styles.crateDesc,
              { color: theme.text.secondary, fontFamily: theme.typography.bodyFont },
            ]}
          >
            Everyone, when you log a meal or rate 3 dishes
          </Text>
        </View>
      </View>

      {/* Plus Tingkat & Passport Perks Info Card */}
      <LinearGradient
        colors={theme.border.activeGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.cratePlusBorder}
      >
        <View
          style={[
            styles.crateInfoCard,
            styles.crateInfoCardPlus,
            { backgroundColor: theme.bg.surface },
          ]}
        >
          <LinearGradient colors={theme.accent.badgeGradient} style={styles.crateIconBadge}>
            <Ionicons name="gift-outline" size={20} color={theme.accent.ctaText} />
          </LinearGradient>
          <View style={styles.crateTextCol}>
            <Text
              style={[
                styles.crateTitle,
                { color: theme.text.primary, fontFamily: theme.typography.displayFont },
              ]}
            >
              Plus Tingkat &amp; Passport Perks
            </Text>
            <Text
              style={[
                styles.crateDesc,
                { color: theme.text.secondary, fontFamily: theme.typography.bodyFont },
              ]}
            >
              Daily at 7 AM, plus monthly Singapore dish outfits &amp; bonus Passport stamps
            </Text>
          </View>
        </View>
      </LinearGradient>

      <Text
        style={[
          styles.crateFootnote,
          { color: theme.text.muted, fontFamily: theme.typography.bodyFont },
        ]}
      >
        Crate odds are listed under Daily challenges.
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  floatingBadge: {
    position: "absolute",
    width: 48,
    height: 48,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  showcaseStack: {
    width: "100%",
    gap: 14,
  },
  widgetSquareRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 12,
  },
  squareWidget: {
    flex: 1,
    aspectRatio: 1.02,
    borderRadius: 22,
    padding: 14,
    borderWidth: 1,
    justifyContent: "space-between",
  },
  tiltLeft: {
    transform: [{ rotate: "-2deg" }],
  },
  tiltRight: {
    transform: [{ rotate: "2deg" }],
  },
  widgetHeaderCol: {
    gap: 5,
  },
  widgetMetricRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  widgetMetric: {
    fontSize: 15,
    letterSpacing: -0.3,
    fontVariant: ["tabular-nums"],
  },
  widgetTitle: {
    fontSize: 15,
    lineHeight: 19,
    letterSpacing: -0.2,
  },
  widgetMeta: {
    fontSize: 11,
    lineHeight: 15,
  },
  widgetPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  widgetPillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  widgetPillText: {
    fontSize: 11,
  },
  tagPairRow: {
    flexDirection: "row",
    gap: 6,
    flexWrap: "wrap",
  },
  tasteChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  tasteChipText: {
    fontSize: 11,
  },
  wideWidget: {
    borderRadius: 22,
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
  },
  wideWidgetLeft: {
    flex: 1,
  },
  streakTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  streakTitle: {
    fontSize: 22,
    letterSpacing: -0.4,
    fontVariant: ["tabular-nums"],
  },
  streakSubtitle: {
    fontSize: 13,
    marginTop: 2,
    marginBottom: 12,
  },
  dayLabelsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
    paddingHorizontal: 5,
  },
  dayLabel: {
    fontSize: 11,
  },
  streakBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderRadius: 999,
    padding: 4,
  },
  streakDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  goalRingOuter: {
    alignItems: "center",
    justifyContent: "center",
  },
  goalRingCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 3.5,
    alignItems: "center",
    justifyContent: "center",
  },
  goalRingNumber: {
    fontSize: 17,
    letterSpacing: -0.3,
    fontVariant: ["tabular-nums"],
  },
  goalRingLabel: {
    fontSize: 10,
  },
  tingkatTrioStage: {
    height: 142,
    width: "100%",
    alignItems: "center",
    justifyContent: "flex-end",
    marginVertical: 4,
  },
  tingkatTier: {
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderWidth: 1,
    overflow: "hidden",
  },
  tingkatLeft: {
    position: "absolute",
    left: 20,
    bottom: 8,
    width: 104,
    height: 92,
    transform: [{ rotate: "-6deg" }],
    paddingTop: 10,
  },
  tingkatRight: {
    position: "absolute",
    right: 20,
    bottom: 8,
    width: 104,
    height: 92,
    transform: [{ rotate: "6deg" }],
    paddingTop: 10,
  },
  tingkatCenter: {
    width: 132,
    height: 120,
    borderRadius: 24,
    zIndex: 3,
    paddingTop: 16,
  },
  tingkatLidBand: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 18,
  },
  tingkatCenterLid: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 28,
    backgroundColor: "rgba(255, 255, 255, 0.22)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255, 255, 255, 0.16)",
  },
  tingkatClaspOrb: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "rgba(245, 166, 35, 0.65)",
  },
  tingkatMiniLabel: {
    fontSize: 12,
    marginTop: 2,
  },
  tingkatMiniSub: {
    fontSize: 10,
    opacity: 0.8,
  },
  tingkatCenterLabel: {
    color: "#FFFFFF",
    fontSize: 13,
    marginTop: 3,
  },
  tingkatCenterSub: {
    color: "rgba(255, 255, 255, 0.86)",
    fontSize: 10,
  },
  crateInfoCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
  },
  cratePlusBorder: {
    borderRadius: 19,
    padding: 1.5,
  },
  crateInfoCardPlus: {
    borderColor: "transparent",
    borderRadius: 17.5,
  },
  crateIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  crateTextCol: {
    flex: 1,
    gap: 2,
  },
  crateTitle: {
    fontSize: 15,
  },
  crateDesc: {
    fontSize: 13,
    lineHeight: 18,
  },
  crateFootnote: {
    textAlign: "center",
    fontSize: 12,
    marginTop: 2,
  },
});
