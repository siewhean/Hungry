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
import { hungryPlusTokens as t } from "./hungryPlusTokens";

// ---------------------------------------------------------------------------
// 1. Hero Floating Glass Badges (Mirrors Nudge's 4 gently bobbing hero icons)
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
  { id: "squads", icon: "people-outline", top: 18, left: 16, rotate: "-9deg", delayMs: 0 },
  { id: "tingkat", icon: "gift-outline", top: 6, right: 18, rotate: "8deg", delayMs: 450 },
  { id: "taste", icon: "sparkles-outline", top: 136, left: 10, rotate: "-6deg", delayMs: 900 },
  { id: "widgets", icon: "time-outline", top: 128, right: 14, rotate: "10deg", delayMs: 1350 },
];

const FloatingBadge: React.FC<{ badge: FloatingBadgeConfig }> = ({ badge }) => {
  const translateY = useSharedValue(0);

  useEffect(() => {
    translateY.value = withDelay(
      badge.delayMs,
      withRepeat(
        withSequence(
          withTiming(-5, { duration: 1600, easing: Easing.inOut(Easing.sin) }),
          withTiming(5, { duration: 1600, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
  }, [badge.delayMs, translateY]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }, { rotate: badge.rotate }],
  }));

  return (
    <Animated.View
      style={[
        styles.floatingBadge,
        { top: badge.top, left: badge.left, right: badge.right },
        animStyle,
      ]}
    >
      <Ionicons name={badge.icon} size={22} color={t.text.primary} />
    </Animated.View>
  );
};

export const HeroFloatingBadges: React.FC = () => (
  <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    {HERO_BADGES.map((badge) => (
      <FloatingBadge key={badge.id} badge={badge} />
    ))}
  </View>
);

// ---------------------------------------------------------------------------
// 2. Home Screen Widgets Preview (Tilted Squares + 7-Day Hawker Streak)
// ---------------------------------------------------------------------------
const DAYS = ["M", "T", "W", "T", "F", "S", "S"] as const;

export const WidgetsShowcase: React.FC = () => (
  <View style={styles.showcaseStack}>
    <View style={styles.widgetSquareRow}>
      <LinearGradient
        colors={["#3A1B12", "#20100B"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.squareWidget, styles.tiltLeft]}
      >
        <View style={styles.widgetHeaderRow}>
          <Ionicons name="time-outline" size={14} color={t.accent.gold} />
          <Text style={styles.widgetMetric}>18 min</Text>
        </View>
        <Text style={styles.widgetSub} numberOfLines={2}>
          Sin Kee Chicken Rice · 320m
        </Text>
        <View style={styles.widgetBadgeRow}>
          <View style={[styles.miniOrb, { backgroundColor: t.accent.primary }]} />
          <Text style={styles.widgetMicro}>98% match</Text>
        </View>
      </LinearGradient>

      <LinearGradient
        colors={["#3B2214", "#1E130D"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.squareWidget, styles.tiltRight]}
      >
        <View style={styles.widgetHeaderRow}>
          <Ionicons name="rainy-outline" size={14} color={t.accent.coral} />
          <Text style={styles.widgetMetric}>Craving</Text>
        </View>
        <Text style={styles.widgetSub} numberOfLines={2}>
          Rainy-day Laksa nearby
        </Text>
        <View style={styles.widgetBadgeRow}>
          <View style={[styles.miniOrb, { backgroundColor: t.accent.gold }]} />
          <Text style={styles.widgetMicro}>Hot broth</Text>
        </View>
      </LinearGradient>
    </View>

    <LinearGradient
      colors={["#2C1B12", "#19110C"]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.wideWidget}
    >
      <View style={styles.wideWidgetLeft}>
        <Text style={styles.streakTitle}>🔥 7 days</Text>
        <Text style={styles.streakSubtitle}>Keep your foodie streak toasty.</Text>
        <View style={styles.dayLabelsRow}>
          {DAYS.map((day, idx) => (
            <Text key={`${day}-${idx}`} style={styles.dayLabel}>
              {day}
            </Text>
          ))}
        </View>
        <View style={styles.streakBar}>
          {DAYS.map((_, idx) => {
            const filled = idx < 5;
            return (
              <View key={idx} style={[styles.streakDot, filled && styles.streakDotFilled]}>
                {filled ? <Ionicons name="checkmark" size={11} color="#1A1008" /> : null}
              </View>
            );
          })}
        </View>
      </View>
      <View style={styles.wideWidgetGlowOrb}>
        <View style={styles.campOrbCore} />
      </View>
    </LinearGradient>
  </View>
);

// ---------------------------------------------------------------------------
// 3. Hungry Squads Preview (6 Avatars + Staggered Notification Cards)
// ---------------------------------------------------------------------------
export const SquadsShowcase: React.FC = () => (
  <View style={styles.showcaseStack}>
    <View style={styles.avatarRow}>
      {Array.from({ length: 6 }).map((_, idx) => (
        <View key={idx} style={styles.avatarCircle}>
          <Ionicons name="person-outline" size={17} color={t.text.secondary} />
        </View>
      ))}
    </View>
    <Text style={styles.avatarCaption}>Up to 6 friends in your dining squad</Text>

    <View style={[styles.squadCard, styles.squadCardRight]}>
      <Text style={styles.squadOverline}>Squad Match · 96% overlap</Text>
      <Text style={styles.squadHeadline}>Techno Edge · Sin Kee &amp; Mala</Text>
      <Text style={styles.squadMeta}>No beef · Halal stalls nearby · Under $7</Text>
    </View>

    <View style={[styles.squadCard, styles.squadCardLeft]}>
      <View style={styles.notifRow}>
        <View style={styles.notifAvatar}>
          <Ionicons name="happy-outline" size={20} color="#1A1008" />
        </View>
        <View style={styles.notifBody}>
          <Text style={styles.notifTag}>HUNGRY SQUADS · now</Text>
          <Text style={styles.notifTitle}>Lunch poll is live</Text>
          <Text style={styles.notifSub}>3 stalls shortlisted for 12:30 PM</Text>
        </View>
      </View>
    </View>
  </View>
);

// ---------------------------------------------------------------------------
// 4. Adaptive Taste Engine & Floor Maps Preview (Code-Built + Bottom Fade Mask)
// ---------------------------------------------------------------------------
const FILTER_PILLS = ["All", "🔥 Spicy", "🍜 Noodles", "💰 Under $6"] as const;

export const TasteEngineShowcase: React.FC = () => (
  <View style={styles.tasteFrame}>
    <View style={styles.tasteHeader}>
      <Text style={styles.tasteBrand}>hungry radar</Text>
      <View style={styles.searchCircle}>
        <Ionicons name="search" size={15} color={t.text.secondary} />
      </View>
    </View>

    <View style={styles.pillRow}>
      {FILTER_PILLS.map((pill, idx) => (
        <View key={pill} style={[styles.filterPill, idx === 0 && styles.filterPillActive]}>
          <Text style={[styles.filterPillText, idx === 0 && styles.filterPillTextActive]}>
            {pill}
          </Text>
        </View>
      ))}
    </View>

    <View style={styles.dishGrid}>
      <View style={[styles.dishCard, { backgroundColor: "#2B1D17" }]}>
        <View style={[styles.matchTag, { backgroundColor: "rgba(255, 138, 43, 0.22)" }]}>
          <Text style={[styles.matchTagText, { color: t.accent.gold }]}>98% Match</Text>
        </View>
        <Text style={styles.dishTitle}>Bak Chor Mee</Text>
        <Text style={styles.dishDetail}>Stall #01-14 · Dry, extra vinegar, spicy</Text>
      </View>

      <View style={[styles.dishCard, { backgroundColor: "#241B19" }]}>
        <View style={[styles.matchTag, { backgroundColor: "rgba(52, 211, 153, 0.18)" }]}>
          <Text style={[styles.matchTagText, { color: t.accent.jade }]}>94% Match</Text>
        </View>
        <Text style={styles.dishTitle}>Wanton Mee</Text>
        <Text style={styles.dishDetail}>Level 2 · Char siew, springy noodles</Text>
      </View>

      <View style={[styles.dishCard, { backgroundColor: "#221814" }]}>
        <View style={[styles.matchTag, { backgroundColor: "rgba(255, 107, 74, 0.2)" }]}>
          <Text style={[styles.matchTagText, { color: t.accent.coral }]}>92% Match</Text>
        </View>
        <Text style={styles.dishTitle}>Katong Laksa</Text>
        <Text style={styles.dishDetail}>Rich coconut gravy · 4 min walk</Text>
      </View>

      <View style={[styles.dishCard, { backgroundColor: "#261C15" }]}>
        <View style={[styles.matchTag, { backgroundColor: "rgba(255, 209, 102, 0.2)" }]}>
          <Text style={[styles.matchTagText, { color: t.accent.gold }]}>90% Match</Text>
        </View>
        <Text style={styles.dishTitle}>Chicken Rice</Text>
        <Text style={styles.dishDetail}>Steamed thigh · Ginger chilli</Text>
      </View>
    </View>

    {/* Smooth bottom fade behind glowing spin button (mirrors Nudge Notes fade) */}
    <LinearGradient
      colors={["rgba(28, 20, 16, 0)", "rgba(28, 20, 16, 0.92)", "#1C1410"]}
      style={styles.bottomFadeMask}
      pointerEvents="none"
    />

    <View style={styles.spinActionWrap}>
      <LinearGradient colors={["#FFB830", "#FF7A1A"]} style={styles.spinOrbButton}>
        <Ionicons name="sparkles" size={22} color="#1A1008" />
      </LinearGradient>
      <Text style={styles.spinCaption}>Tap to tune next deck</Text>
    </View>
  </View>
);

// ---------------------------------------------------------------------------
// 5. Daily Tingkat Crates & Singapore Collections Showcase
// ---------------------------------------------------------------------------
export const TingkatCratesShowcase: React.FC = () => (
  <View style={styles.showcaseStack}>
    <View style={styles.tingkatTrioRow}>
      <View style={[styles.tingkatTier, styles.tingkatLeft]}>
        <Ionicons name="fast-food-outline" size={24} color="#60A5FA" />
        <Text style={styles.tingkatMiniLabel}>Kopitiam</Text>
      </View>
      <LinearGradient
        colors={["#FFB830", "#FF7A1A"]}
        style={[styles.tingkatTier, styles.tingkatCenter]}
      >
        <Ionicons name="gift" size={32} color="#1A1008" />
        <Text style={styles.tingkatCenterLabel}>Noodle 01</Text>
      </LinearGradient>
      <View style={[styles.tingkatTier, styles.tingkatRight]}>
        <Ionicons name="ice-cream-outline" size={24} color="#C084FC" />
        <Text style={styles.tingkatMiniLabel}>Desserts</Text>
      </View>
    </View>

    <View style={styles.crateInfoCard}>
      <View style={[styles.crateIconBadge, { backgroundColor: "#FFD166" }]}>
        <Ionicons name="checkbox-outline" size={20} color="#1A1008" />
      </View>
      <View style={styles.crateTextCol}>
        <Text style={styles.crateTitle}>Check-In Tingkat</Text>
        <Text style={styles.crateDesc}>Everyone, when you log a meal or rate 3 dishes</Text>
      </View>
    </View>

    <View style={[styles.crateInfoCard, styles.crateInfoCardPlus]}>
      <LinearGradient colors={t.accent.badgeGradient} style={styles.crateIconBadge}>
        <Ionicons name="gift-outline" size={20} color="#1A1008" />
      </LinearGradient>
      <View style={styles.crateTextCol}>
        <Text style={styles.crateTitle}>Plus Tingkat</Text>
        <Text style={styles.crateDesc}>
          Daily at 7 AM local time, plus a monthly Singapore costume pack
        </Text>
      </View>
    </View>
  </View>
);

const styles = StyleSheet.create({
  floatingBadge: {
    position: "absolute",
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: t.bg.badgeGlass,
    borderWidth: 1,
    borderColor: t.border.subtle,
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
    gap: 14,
  },
  squareWidget: {
    flex: 1,
    aspectRatio: 1.05,
    borderRadius: 22,
    padding: 15,
    borderWidth: 1,
    borderColor: t.border.subtle,
    justifyContent: "space-between",
  },
  tiltLeft: {
    transform: [{ rotate: "-2.5deg" }],
  },
  tiltRight: {
    transform: [{ rotate: "2.5deg" }],
  },
  widgetHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  widgetMetric: {
    color: t.text.primary,
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  widgetSub: {
    color: t.text.secondary,
    fontSize: 13,
    lineHeight: 17,
  },
  widgetBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  miniOrb: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  widgetMicro: {
    color: t.text.primary,
    fontSize: 12,
    fontWeight: "600",
  },
  wideWidget: {
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: t.border.subtle,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  wideWidgetLeft: {
    flex: 1,
    paddingRight: 12,
  },
  streakTitle: {
    color: t.text.primary,
    fontSize: 20,
    fontWeight: "800",
  },
  streakSubtitle: {
    color: t.text.secondary,
    fontSize: 13,
    marginTop: 2,
    marginBottom: 12,
  },
  dayLabelsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  dayLabel: {
    color: t.text.muted,
    fontSize: 11,
    fontWeight: "700",
  },
  streakBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    backgroundColor: "rgba(255, 255, 255, 0.06)",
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
  streakDotFilled: {
    backgroundColor: t.accent.pillBg,
  },
  wideWidgetGlowOrb: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "rgba(255, 138, 43, 0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  campOrbCore: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: t.accent.primary,
  },
  avatarRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 10,
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: t.bg.elevated,
    borderWidth: 1,
    borderColor: t.border.subtle,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarCaption: {
    textAlign: "center",
    color: t.text.muted,
    fontSize: 13,
    marginBottom: 4,
  },
  squadCard: {
    backgroundColor: t.bg.elevated,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: t.border.subtle,
  },
  squadCardRight: {
    marginLeft: 18,
  },
  squadCardLeft: {
    marginRight: 18,
    backgroundColor: t.bg.card,
  },
  squadOverline: {
    color: t.accent.gold,
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 4,
  },
  squadHeadline: {
    color: t.text.primary,
    fontSize: 17,
    fontWeight: "800",
    marginBottom: 4,
  },
  squadMeta: {
    color: t.text.secondary,
    fontSize: 13,
  },
  notifRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  notifAvatar: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: t.accent.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  notifBody: {
    flex: 1,
  },
  notifTag: {
    color: t.text.muted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  notifTitle: {
    color: t.text.primary,
    fontSize: 15,
    fontWeight: "700",
    marginTop: 1,
  },
  notifSub: {
    color: t.text.secondary,
    fontSize: 13,
  },
  tasteFrame: {
    width: "100%",
    backgroundColor: t.bg.card,
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: t.border.subtle,
    overflow: "hidden",
  },
  tasteHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  tasteBrand: {
    color: t.text.primary,
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: -0.4,
  },
  searchCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: t.bg.elevated,
    alignItems: "center",
    justifyContent: "center",
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 14,
  },
  filterPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.border.subtle,
    backgroundColor: "rgba(255, 255, 255, 0.03)",
  },
  filterPillActive: {
    backgroundColor: t.text.primary,
    borderColor: t.text.primary,
  },
  filterPillText: {
    color: t.text.secondary,
    fontSize: 12,
    fontWeight: "600",
  },
  filterPillTextActive: {
    color: "#1A1008",
    fontWeight: "700",
  },
  dishGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    paddingBottom: 56,
  },
  dishCard: {
    width: "48%",
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: t.border.hairline,
    gap: 6,
  },
  matchTag: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  matchTagText: {
    fontSize: 11,
    fontWeight: "700",
  },
  dishTitle: {
    color: t.text.primary,
    fontSize: 15,
    fontWeight: "800",
  },
  dishDetail: {
    color: t.text.secondary,
    fontSize: 12,
    lineHeight: 16,
  },
  bottomFadeMask: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 112,
  },
  spinActionWrap: {
    position: "absolute",
    bottom: 14,
    left: 0,
    right: 0,
    alignItems: "center",
    gap: 6,
  },
  spinOrbButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  spinCaption: {
    color: t.text.secondary,
    fontSize: 12,
    fontWeight: "600",
  },
  tingkatTrioRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 8,
  },
  tingkatTier: {
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: t.border.subtle,
  },
  tingkatLeft: {
    width: 84,
    height: 82,
    backgroundColor: "#1B2230",
    transform: [{ rotate: "-6deg" }],
  },
  tingkatCenter: {
    width: 108,
    height: 108,
    borderRadius: 24,
    zIndex: 2,
  },
  tingkatRight: {
    width: 84,
    height: 82,
    backgroundColor: "#251933",
    transform: [{ rotate: "6deg" }],
  },
  tingkatMiniLabel: {
    color: t.text.secondary,
    fontSize: 11,
    fontWeight: "700",
  },
  tingkatCenterLabel: {
    color: "#1A1008",
    fontSize: 12,
    fontWeight: "800",
  },
  crateInfoCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: t.bg.card,
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: t.border.hairline,
  },
  crateInfoCardPlus: {
    backgroundColor: t.bg.elevated,
    borderColor: t.border.subtle,
  },
  crateIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  crateTextCol: {
    flex: 1,
    gap: 2,
  },
  crateTitle: {
    color: t.text.primary,
    fontSize: 15,
    fontWeight: "800",
  },
  crateDesc: {
    color: t.text.secondary,
    fontSize: 13,
    lineHeight: 18,
  },
});
