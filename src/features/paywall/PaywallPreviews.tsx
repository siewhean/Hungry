import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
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

import {
  AppSymbol,
  type AppSymbolName,
  AppText,
  Badge,
  HeroBentoStatCard,
  PressableScale,
} from "@/components/ui";
import {
  HUNGRY_PLUS_COMPARISON_ROWS,
  HUNGRY_PLUS_MONTHLY_DROPS,
  HUNGRY_PLUS_SMART_NOTES,
} from "./hungryPlusCatalog";
import type { HungryPlusTheme } from "./hungryPlusTokens";

// ---------------------------------------------------------------------------
// 1. Orbiting Feature Badges around Glowing Munchy
// ---------------------------------------------------------------------------
interface OrbitBadgeConfig {
  id: string;
  symbol: AppSymbolName;
  label: string;
  top: number;
  left?: number;
  right?: number;
  rotate: string;
  delayMs: number;
}

const ORBIT_BADGES: readonly OrbitBadgeConfig[] = [
  {
    id: "widgets",
    symbol: "dish",
    label: "Widgets",
    top: 14,
    left: 6,
    rotate: "-6deg",
    delayMs: 0,
  },
  {
    id: "tingkat",
    symbol: "streak",
    label: "Tingkat",
    top: 10,
    right: 6,
    rotate: "6deg",
    delayMs: 350,
  },
  {
    id: "squad",
    symbol: "tasteCompare",
    label: "Squad",
    top: 136,
    left: 4,
    rotate: "-5deg",
    delayMs: 700,
  },
  {
    id: "passport",
    symbol: "passport",
    label: "Stamps",
    top: 132,
    right: 4,
    rotate: "7deg",
    delayMs: 1050,
  },
];

const OrbitBadgePill: React.FC<{
  badge: OrbitBadgeConfig;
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
          withTiming(-4, { duration: 1500, easing: Easing.inOut(Easing.sin) }),
          withTiming(4, { duration: 1500, easing: Easing.inOut(Easing.sin) }),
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
      pointerEvents="none"
      style={[
        styles.orbitPill,
        {
          top: badge.top,
          left: badge.left,
          right: badge.right,
          backgroundColor: theme.bg.badgeGlass,
          borderColor: theme.border.hairline,
          borderRadius: theme.radii.cta,
        },
        animStyle,
      ]}
    >
      <AppSymbol name={badge.symbol} size={15} color={theme.accent.primaryText} />
      <AppText variant="micro" style={{ color: theme.text.primary }}>
        {badge.label}
      </AppText>
    </Animated.View>
  );
};

export const HeroFloatingBadges: React.FC<{
  theme: HungryPlusTheme;
  reducedMotion: boolean;
}> = ({ theme, reducedMotion }) => (
  <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    {ORBIT_BADGES.map((badge) => (
      <OrbitBadgePill key={badge.id} badge={badge} theme={theme} reducedMotion={reducedMotion} />
    ))}
  </View>
);

// ---------------------------------------------------------------------------
// 2. Showcase Section 1: Home Screen Widgets & 7-Day Streak Bento
// ---------------------------------------------------------------------------
export const WidgetsShowcase: React.FC<{ theme: HungryPlusTheme }> = ({ theme }) => (
  <View style={styles.showcaseStack}>
    <View style={styles.rowGap12}>
      <HeroBentoStatCard
        title="CLOSEST PICK"
        value="Sin Kee Rice"
        subtitle="18 min · Jurong West"
        icon="nearYou"
        iconColor={theme.accent.primaryText}
      />
      <HeroBentoStatCard
        title="CRAVING MATCH"
        value="98% Match"
        subtitle="328 Katong Laksa"
        icon="rating"
        iconColor={theme.accent.warningText}
        valueColor={theme.accent.primaryText}
      />
    </View>
    <View
      style={[
        styles.cardSurface,
        {
          backgroundColor: theme.bg.card,
          borderColor: theme.border.hairline,
          borderRadius: theme.radii.card,
        },
      ]}
    >
      <View style={styles.rowBetween}>
        <View style={styles.rowGap8}>
          <View
            style={[
              styles.iconBox,
              { backgroundColor: theme.accent.amberLight, borderRadius: theme.radii.icon },
            ]}
          >
            <AppSymbol name="streak" size={18} color={theme.accent.warningText} />
          </View>
          <View>
            <AppText variant="bodyBold" style={{ color: theme.text.primary }}>
              7-Day Hawker Streak
            </AppText>
            <AppText variant="micro" style={{ color: theme.text.secondary }}>
              5 of 7 weekly dishes logged
            </AppText>
          </View>
        </View>
        <Badge label="71%" tone="amber" />
      </View>
      <View style={[styles.streakTrack, { backgroundColor: theme.bg.cardAlt }]}>
        <View
          style={[
            styles.streakFill,
            { backgroundColor: theme.accent.primaryControl, width: "71%" },
          ]}
        />
      </View>
    </View>
  </View>
);

// ---------------------------------------------------------------------------
// 3. Showcase Section 2: Group Meal Squad (6-avatar row + live vote mockups)
// ---------------------------------------------------------------------------
const SQUAD_INITIALS = ["AL", "JT", "MK", "SY", "RN", "DL"] as const;

export const MealSquadShowcase: React.FC<{ theme: HungryPlusTheme }> = ({ theme }) => (
  <View
    style={[
      styles.cardSurface,
      {
        backgroundColor: theme.bg.card,
        borderColor: theme.border.hairline,
        borderRadius: theme.radii.card,
      },
    ]}
  >
    <View style={styles.avatarRow}>
      {SQUAD_INITIALS.map((initials, index) => (
        <View
          key={initials}
          style={[
            styles.squadAvatar,
            {
              backgroundColor: index % 2 === 0 ? theme.accent.primarySoft : theme.accent.amberLight,
              borderColor: theme.bg.surface,
              marginLeft: index === 0 ? 0 : -10,
            },
          ]}
        >
          <AppText
            variant="micro"
            style={{
              color: index % 2 === 0 ? theme.accent.primaryText : theme.accent.warningText,
            }}
          >
            {initials}
          </AppText>
        </View>
      ))}
      <View style={{ marginLeft: 10, flex: 1 }}>
        <AppText variant="bodySmallBold" style={{ color: theme.text.primary }}>
          6-person Friday lunch squad
        </AppText>
        <AppText variant="micro" style={{ color: theme.text.secondary }}>
          Matches everyone&apos;s spice & dietary profile
        </AppText>
      </View>
    </View>

    <View style={styles.notifStack}>
      <View
        style={[
          styles.notifCard,
          { backgroundColor: theme.bg.surface, borderColor: theme.border.hairline },
        ]}
      >
        <AppSymbol name="tasteCompare" size={16} color={theme.accent.primaryText} />
        <AppText variant="bodySmall" style={{ color: theme.text.primary, flex: 1 }}>
          Jia Tian voted for <AppText variant="bodySmallBold">Tian Tian Chicken Rice</AppText>
        </AppText>
        <Badge label="96% match" tone="orange" />
      </View>
      <View
        style={[
          styles.notifCard,
          { backgroundColor: theme.bg.surface, borderColor: theme.border.hairline },
        ]}
      >
        <AppSymbol name="halal" size={16} color={theme.accent.statusFast} />
        <AppText variant="bodySmall" style={{ color: theme.text.primary, flex: 1 }}>
          Halal filter active for all 6 members
        </AppText>
        <Badge label="Ready" tone="success" />
      </View>
    </View>
  </View>
);

// ---------------------------------------------------------------------------
// 4. Showcase Section 3: Smart Food Notes (2x2 Pastel Grid)
// ---------------------------------------------------------------------------
export const SmartNotesShowcase: React.FC<{ theme: HungryPlusTheme }> = ({ theme }) => {
  const toneColors = (tone: "orange" | "amber" | "success" | "info") => {
    switch (tone) {
      case "amber":
        return { bg: theme.accent.amberLight, fg: theme.accent.warningText };
      case "success":
        return { bg: theme.accent.successSoft, fg: theme.accent.statusFast };
      case "info":
        return { bg: theme.accent.infoSoft, fg: theme.text.primary };
      default:
        return { bg: theme.accent.primarySoft, fg: theme.accent.primaryText };
    }
  };

  return (
    <View style={styles.notesGrid}>
      {HUNGRY_PLUS_SMART_NOTES.map((note) => {
        const colors = toneColors(note.tone);
        return (
          <View
            key={note.id}
            style={[
              styles.noteCard,
              {
                backgroundColor: colors.bg,
                borderColor: theme.border.hairline,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <AppSymbol name={note.symbolName} size={20} color={colors.fg} />
            <AppText variant="bodyBold" style={{ color: theme.text.primary }}>
              {note.title}
            </AppText>
            <AppText variant="micro" style={{ color: theme.text.secondary }}>
              {note.detail}
            </AppText>
          </View>
        );
      })}
    </View>
  );
};

// ---------------------------------------------------------------------------
// 5. Showcase Section 4: Free vs Hungry+ Side-by-Side Comparison
// ---------------------------------------------------------------------------
export const PlanComparisonShowcase: React.FC<{ theme: HungryPlusTheme }> = ({ theme }) => (
  <View style={styles.rowGap12}>
    <View
      style={[
        styles.compareCol,
        {
          backgroundColor: theme.bg.card,
          borderColor: theme.border.hairline,
          borderRadius: theme.radii.card,
        },
      ]}
    >
      <AppText variant="h3" style={{ color: theme.text.primary }}>
        Free
      </AppText>
      {HUNGRY_PLUS_COMPARISON_ROWS.map((row) => (
        <View key={row.label} style={styles.compareRow}>
          <AppText variant="micro" style={{ color: theme.text.muted }}>
            {row.label}
          </AppText>
          <AppText variant="bodySmall" style={{ color: theme.text.secondary }}>
            {row.freeValue}
          </AppText>
        </View>
      ))}
    </View>

    <LinearGradient
      colors={theme.border.activeGradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.compareColGradient, { borderRadius: theme.radii.card }]}
    >
      <View
        style={[
          styles.compareColInner,
          { backgroundColor: theme.bg.surface, borderRadius: theme.radii.card - 1.5 },
        ]}
      >
        <View style={styles.rowGap8}>
          <AppText variant="h3" style={{ color: theme.accent.primaryText }}>
            Hungry+
          </AppText>
          <Badge label="PLUS" tone="orange" />
        </View>
        {HUNGRY_PLUS_COMPARISON_ROWS.map((row) => (
          <View key={row.label} style={styles.compareRow}>
            <AppText variant="micro" style={{ color: theme.accent.primaryText }}>
              {row.label}
            </AppText>
            <AppText variant="bodySmallBold" style={{ color: theme.text.primary }}>
              {row.plusValue}
            </AppText>
          </View>
        ))}
      </View>
    </LinearGradient>
  </View>
);

// ---------------------------------------------------------------------------
// 6. Showcase Section 5: 3-Up Hungry+ Seasonal Drops Showcase
// ---------------------------------------------------------------------------
export const MascotDropsShowcase: React.FC<{
  theme: HungryPlusTheme;
  onOpenWardrobe?: () => void;
}> = ({ theme, onOpenWardrobe }) => (
  <View style={styles.showcaseStack}>
    <View style={styles.threeUpRow}>
      {HUNGRY_PLUS_MONTHLY_DROPS.map((drop) => (
        <View
          key={drop.id}
          style={[
            styles.threeUpCard,
            {
              backgroundColor: theme.bg.card,
              borderColor: theme.border.hairline,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <View
            style={[
              styles.dropBadgeOrb,
              { backgroundColor: theme.accent.primarySoft, borderRadius: theme.radii.cta },
            ]}
          >
            <AppSymbol name={drop.symbolName} size={22} color={theme.accent.primaryText} />
          </View>
          <AppText variant="micro" style={{ color: theme.accent.primaryText, textAlign: "center" }}>
            {drop.badgeLabel}
          </AppText>
          <AppText
            variant="bodySmallBold"
            style={{ color: theme.text.primary, textAlign: "center" }}
          >
            {drop.title}
          </AppText>
        </View>
      ))}
    </View>

    {onOpenWardrobe ? (
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="Open Munchy Wardrobe"
        haptic
        onPress={onOpenWardrobe}
        style={[
          styles.wardrobeBanner,
          {
            backgroundColor: theme.bg.card,
            borderColor: theme.border.hairline,
            borderRadius: theme.radii.card,
          },
        ]}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyBold" style={{ color: theme.text.primary }}>
            Singapore Noodle Collection 01 (12 costumes)
          </AppText>
          <AppText variant="micro" style={{ color: theme.text.secondary }}>
            Earned strictly by trying 20 distinct dishes per type — never sold
          </AppText>
        </View>
        <AppSymbol name="chevronRight" size={18} color={theme.text.secondary} />
      </PressableScale>
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  orbitPill: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
  },
  showcaseStack: {
    gap: 12,
  },
  rowGap12: {
    flexDirection: "row",
    gap: 12,
  },
  rowGap8: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cardSurface: {
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  iconBox: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  streakTrack: {
    height: 6,
    borderRadius: 999,
    overflow: "hidden",
  },
  streakFill: {
    height: 6,
    borderRadius: 999,
  },
  avatarRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  squadAvatar: {
    width: 34,
    height: 34,
    borderRadius: 999,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  notifStack: {
    gap: 8,
  },
  notifCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  notesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  noteCard: {
    width: "48%",
    flexGrow: 1,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  compareCol: {
    flex: 1,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  compareColGradient: {
    flex: 1,
    padding: 1.5,
  },
  compareColInner: {
    flex: 1,
    padding: 13,
    gap: 10,
  },
  compareRow: {
    gap: 2,
  },
  threeUpRow: {
    flexDirection: "row",
    gap: 10,
  },
  threeUpCard: {
    flex: 1,
    borderWidth: 1,
    padding: 12,
    alignItems: "center",
    gap: 6,
  },
  dropBadgeOrb: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  wardrobeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    padding: 14,
    minHeight: 56,
  },
});
