import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  AppSymbol,
  type AppSymbolName,
  AppText,
  Badge,
  Button,
  CircularGlassButton,
  DismissibleSheet,
  PressableScale,
} from "@/components/ui";
import { HUNGRY_PLUS_MONTHLY_DROPS } from "@/features/paywall/hungryPlusCatalog";
import { confirmHaptic } from "@/lib/haptics";
import { useHungryPlusStore } from "@/store/useHungryPlusStore";
import { useHungryTheme } from "@/theme";

interface HungryPlusQuickSheetProps {
  visible: boolean;
  onClose: () => void;
  onSeeHungryPlus: () => void;
}

const QUICK_BENEFITS: readonly {
  id: string;
  title: string;
  subtitle: string;
  symbol: AppSymbolName;
  tone: "orange" | "amber" | "success" | "info";
}[] = [
  {
    id: "widgets",
    title: "Home Screen Widgets & Streaks",
    subtitle: "Live top craving & 7-day hawker streak tracker",
    symbol: "dish",
    tone: "orange",
  },
  {
    id: "squad",
    title: "Group Meal Squad",
    subtitle: "Compare palates and vote on tonight's stall",
    symbol: "tasteCompare",
    tone: "info",
  },
  {
    id: "notes",
    title: "Smart Food Notes",
    subtitle: "Dietary guard, queue timing & personal dish tweaks",
    symbol: "halal",
    tone: "success",
  },
  {
    id: "tingkat",
    title: "7 AM Plus Tingkat & Passport Bonus",
    subtitle: "Extra daily picks and bonus Passport stamps",
    symbol: "passport",
    tone: "amber",
  },
  {
    id: "drops",
    title: "Monthly Hungry+ Drops",
    subtitle: "Seasonal Munchy frames & crests (separate from 20-dish Noodle Mastery)",
    symbol: "streak",
    tone: "orange",
  },
];

/**
 * Nudge-inspired Member Quick-Benefits sheet opened from Profile's `+ PLUS` pill
 * or Settings. Features the current Monthly Drop and a pinned "See Hungry+" CTA.
 */
export function HungryPlusQuickSheet({
  visible,
  onClose,
  onSeeHungryPlus,
}: HungryPlusQuickSheetProps) {
  const { componentCornerCurve, componentRadii, palette, radii, spacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  const isMember = useHungryPlusStore((state) => state.isMember);
  const claimedDropIds = useHungryPlusStore((state) => state.claimedDropIds);
  const claimMonthlyDrop = useHungryPlusStore((state) => state.claimMonthlyDrop);

  const currentDrop = HUNGRY_PLUS_MONTHLY_DROPS[0];
  const isDropClaimed = claimedDropIds.includes(currentDrop.id);

  const tileStyleFor = (tone: "orange" | "amber" | "success" | "info") => {
    switch (tone) {
      case "amber":
        return { bg: palette.amberLight, fg: palette.warningText };
      case "success":
        return { bg: palette.successSoft, fg: palette.successText };
      case "info":
        return { bg: palette.infoSoft, fg: palette.infoText };
      default:
        return { bg: palette.orangeLight, fg: palette.orangeText };
    }
  };

  return (
    <DismissibleSheet
      visible={visible}
      onClose={onClose}
      header={null}
      closeLabel="Close Hungry+ Benefits"
    >
      <View
        style={{
          paddingHorizontal: spacing[4],
          paddingTop: spacing[2],
          paddingBottom: Math.max(insets.bottom, spacing[4]),
          gap: spacing[4],
        }}
      >
        <View style={styles.headerRow}>
          <View
            style={[
              styles.emblemBox,
              {
                backgroundColor: palette.orangeControl,
                borderRadius: radii.lg,
                borderCurve: componentCornerCurve.borderCurve,
              },
            ]}
          >
            <AppSymbol name="streak" size={22} color={palette.textOnPrimary} />
          </View>
          <View style={styles.flex1}>
            <AppText variant="h2">Hungry+ Benefits</AppText>
            <AppText variant="bodySmall" tone="secondary">
              {isMember ? "Thanks for being a member" : "Unlock the full Hungry experience"}
            </AppText>
          </View>
          <CircularGlassButton icon="close" onPress={onClose} accessibilityLabel="Close benefits" />
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          style={{ maxHeight: 420 }}
          contentContainerStyle={{ gap: spacing[3], paddingBottom: spacing[2] }}
        >
          {/* Monthly Drop Hero Card */}
          <View
            style={{
              backgroundColor: palette.orangeLight,
              borderColor: palette.orange,
              borderWidth: 1,
              borderRadius: componentRadii.card,
              borderCurve: componentCornerCurve.borderCurve,
              padding: spacing[4],
              gap: spacing[2],
            }}
          >
            <View style={styles.dropHeaderRow}>
              <Badge label={currentDrop.monthLabel} tone="orange" />
              {isDropClaimed ? <Badge label="Claimed" tone="success" /> : null}
            </View>
            <AppText variant="h3">{currentDrop.title}</AppText>
            <AppText variant="bodySmall" tone="secondary">
              {currentDrop.subtitle}
            </AppText>
            {isMember && !isDropClaimed ? (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Claim ${currentDrop.title}`}
                haptic
                onPress={() => {
                  confirmHaptic();
                  claimMonthlyDrop(currentDrop.id);
                }}
                style={{
                  alignSelf: "flex-start",
                  backgroundColor: palette.orangeControl,
                  borderRadius: radii.pill,
                  minHeight: 44,
                  justifyContent: "center",
                  paddingHorizontal: spacing[4],
                  marginTop: spacing[1],
                }}
              >
                <AppText variant="bodySmallBold" style={{ color: palette.textOnPrimary }}>
                  Claim monthly drop
                </AppText>
              </PressableScale>
            ) : null}
          </View>

          {/* 5 Benefit Rows */}
          <View style={{ gap: spacing[2] }}>
            {QUICK_BENEFITS.map((item) => {
              const colors = tileStyleFor(item.tone);
              return (
                <View
                  key={item.id}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing[3],
                    backgroundColor: palette.surfaceRaised,
                    borderColor: palette.border,
                    borderWidth: 1,
                    borderRadius: componentRadii.card,
                    borderCurve: componentCornerCurve.borderCurve,
                    padding: spacing[3],
                  }}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: radii.md,
                      backgroundColor: colors.bg,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <AppSymbol name={item.symbol} size={20} color={colors.fg} />
                  </View>
                  <View style={styles.flex1}>
                    <AppText variant="bodyBold">{item.title}</AppText>
                    <AppText variant="micro" tone="secondary">
                      {item.subtitle}
                    </AppText>
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>

        <Button
          label={isMember ? "Manage Hungry+" : "See Hungry+"}
          onPress={() => {
            onClose();
            onSeeHungryPlus();
          }}
        />
      </View>
    </DismissibleSheet>
  );
}

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
    gap: 2,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  emblemBox: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  dropHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
});
