import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ImageSourcePropType,
  Linking,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { StandardText as Text } from "@/components/ui/AppText";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { confirmHaptic, tapHaptic } from "@/lib/haptics";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { AnalyticsClient, createPaywallAnalytics } from "./hungryPlusAnalytics";
import { HUNGRY_PLUS_PERKS, HungryPlusPlan, PlanId } from "./hungryPlusCatalog";
import { hungryPlusTokens as t } from "./hungryPlusTokens";
import { MunchyCostume, MunchyMascot, MunchyMood } from "./MunchyMascot";
import {
  HeroFloatingBadges,
  SquadsShowcase,
  TasteEngineShowcase,
  TingkatCratesShowcase,
  WidgetsShowcase,
} from "./PaywallPreviews";
import { useHungryPlusPurchases } from "./useHungryPlusPurchases";

export interface HungryPlusPaywallProps {
  /** Entry point for PostHog attribution (e.g. "home_banner", "taste_limit", "profile_tab") */
  source: string;
  /** Optional local require() to compiled munchy.riv file */
  munchyRivSource?: number;
  /** Optional static dark-mode clay render while munchy.riv is being rigged */
  munchyFallbackImage?: ImageSourcePropType;
  /** Optional flagship costume equipped on the paywall hero (e.g. Laksa) */
  heroCostume?: MunchyCostume | null;
  /** Toggle pilot/beta messaging ("Free during beta") vs production 7-day trial */
  isBetaMode?: boolean;
  /** Optional PostHog client instance */
  analyticsClient?: AnalyticsClient | null;
  termsUrl?: string;
  privacyUrl?: string;
  onClose: () => void;
  onSubscribed?: (planId: PlanId) => void;
}

const SECTION_MARKERS = [
  { id: "widgets", yThreshold: 480 },
  { id: "squads", yThreshold: 1050 },
  { id: "taste_engine", yThreshold: 1650 },
  { id: "daily_tingkat", yThreshold: 2250 },
  { id: "pricing", yThreshold: 2800 },
] as const;

const SpringPillButton: React.FC<{
  label: string;
  loading?: boolean;
  onPress: () => void;
}> = ({ label, loading = false, onPress }) => {
  const scale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Pressable
      onPressIn={() => {
        scale.value = withSpring(0.97, { damping: 14, stiffness: 360 });
      }}
      onPressOut={() => {
        scale.value = withSpring(1, { damping: 12, stiffness: 280 });
      }}
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Animated.View style={[styles.primaryCta, animStyle]}>
        {loading ? (
          <ActivityIndicator color={t.accent.pillText} />
        ) : (
          <Text style={styles.primaryCtaText}>{label}</Text>
        )}
      </Animated.View>
    </Pressable>
  );
};

const SectionIconBadge: React.FC<{
  icon: keyof typeof Ionicons.glyphMap;
  gradient?: boolean;
}> = ({ icon, gradient = false }) => {
  if (gradient) {
    return (
      <LinearGradient
        colors={t.accent.badgeGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.sectionIconBadge}
      >
        <Ionicons name={icon} size={22} color="#1A1008" />
      </LinearGradient>
    );
  }
  return (
    <View style={styles.sectionIconBadge}>
      <Ionicons name={icon} size={22} color={t.text.primary} />
    </View>
  );
};

const PlanCard: React.FC<{
  plan: HungryPlusPlan;
  selected: boolean;
  onSelect: (plan: HungryPlusPlan) => void;
}> = ({ plan, selected, onSelect }) => {
  const inner = (
    <View style={[styles.planCardInner, selected && styles.planCardInnerSelected]}>
      <Text style={styles.planLabel}>{plan.label}</Text>
      <Text style={styles.planPrice}>{plan.priceString}</Text>
      <Text style={styles.planSubtitle}>{plan.billingSubtitle}</Text>

      {plan.badgeText ? (
        plan.isRecommended ? (
          <LinearGradient
            colors={t.accent.badgeGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.planBadge}
          >
            <Text style={styles.planBadgeRecommendedText}>{plan.badgeText}</Text>
          </LinearGradient>
        ) : (
          <View style={styles.planBadgeMuted}>
            <Text style={styles.planBadgeMutedText}>{plan.badgeText}</Text>
          </View>
        )
      ) : (
        <View style={styles.planBadgeSpacer} />
      )}
    </View>
  );

  return (
    <Pressable
      onPress={() => onSelect(plan)}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={styles.planCardPressable}
    >
      {selected ? (
        <LinearGradient
          colors={t.border.activeGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.planCardGradientBorder}
        >
          {inner}
        </LinearGradient>
      ) : (
        <View style={styles.planCardUnselectedBorder}>{inner}</View>
      )}
    </Pressable>
  );
};

export const HungryPlusPaywall: React.FC<HungryPlusPaywallProps> = ({
  source,
  munchyRivSource,
  munchyFallbackImage,
  heroCostume = null,
  isBetaMode = false,
  analyticsClient,
  termsUrl = "https://hungry.app/terms",
  privacyUrl = "https://hungry.app/privacy",
  onClose,
  onSubscribed,
}) => {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const pricingSectionY = useRef<number>(0);
  const detailsSectionY = useRef<number>(0);
  const seenSections = useRef<Set<string>>(new Set());

  const [selectedPlanId, setSelectedPlanId] = useState<PlanId>("yearly");
  const [heroMood, setHeroMood] = useState<MunchyMood>("happy");

  const analytics = useMemo(() => createPaywallAnalytics(analyticsClient), [analyticsClient]);

  const { plans, isPurchasing, isRestoring, purchasePlan, restorePurchases } =
    useHungryPlusPurchases();

  useEffect(() => {
    analytics.trackViewed({
      source,
      costumeSlug: heroCostume?.slug,
    });
  }, [analytics, heroCostume?.slug, source]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      for (const marker of SECTION_MARKERS) {
        if (y >= marker.yThreshold && !seenSections.current.has(marker.id)) {
          seenSections.current.add(marker.id);
          analytics.trackSectionScrolled(marker.id, source);
        }
      }
    },
    [analytics, source],
  );

  const handleSelectPlan = useCallback(
    (plan: HungryPlusPlan) => {
      tapHaptic();
      setSelectedPlanId(plan.id);
      analytics.trackPlanSelected(plan.id, plan.priceString);
    },
    [analytics],
  );

  const handleMascotPress = useCallback(() => {
    setHeroMood((prev) => (prev === "excited" ? "yummy" : "excited"));
    analytics.trackMascotTapped(heroCostume?.slug ?? "base");
  }, [analytics, heroCostume?.slug]);

  const handlePrimaryPurchase = useCallback(async () => {
    tapHaptic();
    analytics.trackPurchaseStarted(selectedPlanId, source);

    const outcome = await purchasePlan(selectedPlanId);
    if (outcome.success) {
      confirmHaptic();
      analytics.trackPurchaseSucceeded(selectedPlanId, source);
      onSubscribed?.(selectedPlanId);
      return;
    }

    analytics.trackPurchaseFailed(
      selectedPlanId,
      outcome.errorMessage ?? "cancelled",
      Boolean(outcome.cancelled),
    );

    if (!outcome.cancelled && outcome.errorMessage) {
      Alert.alert("Unable to complete purchase", outcome.errorMessage);
    }
  }, [analytics, onSubscribed, purchasePlan, selectedPlanId, source]);

  const handleRestore = useCallback(async () => {
    tapHaptic();
    const active = await restorePurchases();
    analytics.trackRestored(active);
    if (active) {
      Alert.alert("Hungry Plus restored", "Welcome back! Your benefits are active.");
      onSubscribed?.(selectedPlanId);
    } else {
      Alert.alert(
        "No active subscription found",
        "We could not find an active Hungry Plus entitlement for this account.",
      );
    }
  }, [analytics, onSubscribed, restorePurchases, selectedPlanId]);

  const handleDismiss = useCallback(() => {
    analytics.trackDismissed(source);
    onClose();
  }, [analytics, onClose, source]);

  const yearlyPlan = plans.find((p) => p.id === "yearly");
  const heroCtaLabel = isBetaMode ? "Try Hungry Plus free" : "Start 7-Day Free Trial";

  return (
    <View style={styles.root}>
      {/* Sticky Translucent Header */}
      <BlurView
        intensity={45}
        tint="dark"
        style={[styles.stickyHeader, { paddingTop: insets.top + 8 }]}
      >
        <Pressable
          onPress={handleDismiss}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.headerSideLeft}
        >
          <Ionicons name="arrow-back" size={22} color={t.text.primary} />
        </Pressable>

        <Text style={styles.wordmark}>hungry</Text>

        <Pressable
          onPress={handleDismiss}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Not now"
          style={styles.headerSideRight}
        >
          <Text style={styles.notNowText}>Not now</Text>
        </Pressable>
      </BlurView>

      <ScrollView
        ref={scrollRef}
        onScroll={handleScroll}
        scrollEventThrottle={120}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: insets.top + 68, paddingBottom: insets.bottom + 36 },
        ]}
      >
        {/* SECTION 1: HERO CARD */}
        <LinearGradient
          colors={["#251811", "#18100C"]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.heroCard}
        >
          <View style={styles.heroStage}>
            <View style={styles.heroAmbientGlow} />
            <HeroFloatingBadges />
            <MunchyMascot
              rivSource={munchyRivSource}
              fallbackImage={munchyFallbackImage}
              mood={heroMood}
              costume={heroCostume}
              size={210}
              onPress={handleMascotPress}
            />
          </View>

          <Text style={styles.heroTitle}>Try Hungry Plus ✦</Text>
          <Text style={styles.heroSubtitle}>
            Find your next favourite stall faster. Smart taste tuning, Home Screen widgets, squad
            picks, and daily Munchy outfits.
          </Text>

          <View style={styles.heroCtaWrap}>
            <SpringPillButton
              label={heroCtaLabel}
              loading={isPurchasing}
              onPress={() => {
                scrollRef.current?.scrollTo({
                  y: pricingSectionY.current,
                  animated: true,
                });
              }}
            />
          </View>

          <Text style={styles.heroAnchorCopy}>
            {isBetaMode ? (
              <>
                <Text style={styles.boldWhite}>Free during beta. </Text>
                Plans from {yearlyPlan?.billingSubtitle ?? "S$2.50 a month"} after launch.
              </>
            ) : (
              <>
                <Text style={styles.boldWhite}>7 days free. </Text>
                From {yearlyPlan?.billingSubtitle ?? "S$2.50 a month"} after trial.
              </>
            )}
          </Text>
        </LinearGradient>

        <Pressable
          onPress={() =>
            scrollRef.current?.scrollTo({
              y: detailsSectionY.current,
              animated: true,
            })
          }
          style={styles.learnMoreRow}
        >
          <Text style={styles.learnMoreText}>Learn more</Text>
          <Ionicons name="arrow-down" size={16} color={t.text.secondary} />
        </Pressable>

        {/* SECTION 2: HOME SCREEN WIDGETS */}
        <View
          style={styles.chapterSection}
          onLayout={(e) => {
            detailsSectionY.current = e.nativeEvent.layout.y - 24;
          }}
        >
          <View style={styles.hairlineDivider} />
          <SectionIconBadge icon="notifications-outline" />
          <Text style={styles.chapterTitle}>Hungry Widgets for your Home Screen</Text>
          <Text style={styles.chapterBody}>
            See what’s worth eating nearby without opening the app, keep your hawker streak in
            sight, and let Munchy nudge you before lunch peak.
          </Text>
          <WidgetsShowcase />
        </View>

        {/* SECTION 3: HUNGRY SQUADS */}
        <View style={styles.chapterSection}>
          <View style={styles.hairlineDivider} />
          <SectionIconBadge icon="people-outline" />
          <Text style={styles.chapterOverline}>HUNGRY SQUADS</Text>
          <Text style={styles.chapterTitle}>End the “eat what?” loop.</Text>
          <Text style={styles.chapterBody}>
            Combine everyone’s taste profiles and dietary filters—Hungry finds the exact hawker
            centre or mall spot your whole group agrees on.
          </Text>
          <SquadsShowcase />
          <Text style={styles.chapterFootnote}>
            Pick a spot in 10 seconds. Not 40 WhatsApp messages.
          </Text>
        </View>

        {/* SECTION 4: ADAPTIVE TASTE ENGINE & FLOOR MAPS */}
        <View style={styles.chapterSection}>
          <View style={styles.hairlineDivider} />
          <SectionIconBadge icon="sparkles-outline" />
          <Text style={styles.chapterTitle}>Dial in your exact cravings.</Text>
          <Text style={styles.chapterBody}>
            Unlock unlimited adaptive taste decks, live budget and spice filters, and instant
            floor-by-floor stall navigation across malls and hawker centres.
          </Text>
          <TasteEngineShowcase />
        </View>

        {/* SECTION 5: DAILY TINGKAT CRATES */}
        <View style={styles.chapterSection}>
          <View style={styles.hairlineDivider} />
          <SectionIconBadge icon="gift-outline" />
          <Text style={styles.chapterTitle}>One more crate, every day.</Text>
          <Text style={styles.chapterBody}>
            Open a Plus Tingkat at 7 AM local time just for being a member, on top of check-in
            crates. Unlock Singapore Noodle, Kopitiam, and Dessert costumes for Munchy.
          </Text>
          <TingkatCratesShowcase />
        </View>

        {/* SECTION 6: PLAN PICKER & CONVERSION FINALE */}
        <View
          style={styles.chapterSection}
          onLayout={(e) => {
            pricingSectionY.current = e.nativeEvent.layout.y - 24;
          }}
        >
          <View style={styles.hairlineDivider} />
          <SectionIconBadge icon="sparkles" gradient />
          <Text style={styles.chapterTitle}>Pick your plan</Text>
          <Text style={styles.chapterBody}>Every plan includes all of Hungry Plus.</Text>

          <View style={styles.perkList}>
            {HUNGRY_PLUS_PERKS.map((perk) => (
              <View key={perk.id} style={styles.perkRow}>
                <View style={styles.perkIconBox}>
                  <Ionicons
                    name={perk.icon as keyof typeof Ionicons.glyphMap}
                    size={18}
                    color={t.accent.gold}
                  />
                </View>
                <Text style={styles.perkText}>{perk.title}</Text>
              </View>
            ))}
          </View>

          <View style={styles.planGrid}>
            {plans.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                selected={plan.id === selectedPlanId}
                onSelect={handleSelectPlan}
              />
            ))}
          </View>

          <Text style={styles.reassuranceBold}>Cancel anytime in Settings. No fees.</Text>
          {isBetaMode ? (
            <Text style={styles.reassuranceSub}>
              <Text style={styles.boldWhite}>Free during beta. </Text>
              These prices start at launch.
            </Text>
          ) : null}

          <View style={styles.bottomCtaWrap}>
            <SpringPillButton
              label={heroCtaLabel}
              loading={isPurchasing}
              onPress={handlePrimaryPurchase}
            />
          </View>

          <View style={styles.footerLinksRow}>
            <Pressable onPress={handleRestore} disabled={isRestoring}>
              <Text style={styles.footerLink}>
                {isRestoring ? "Restoring…" : "Restore Purchases"}
              </Text>
            </Pressable>
            <Text style={styles.footerDot}>·</Text>
            <Pressable onPress={() => void Linking.openURL(termsUrl)}>
              <Text style={styles.footerLink}>Terms</Text>
            </Pressable>
            <Text style={styles.footerDot}>·</Text>
            <Pressable onPress={() => void Linking.openURL(privacyUrl)}>
              <Text style={styles.footerLink}>Privacy</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  );
};

export const HungryPlusPaywallScreen: React.FC<HungryPlusPaywallProps> = (props) => (
  <SafeAreaView style={styles.root} edges={[]}>
    <HungryPlusPaywall {...props} />
  </SafeAreaView>
);

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: t.bg.canvas,
  },
  stickyHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: t.spacing.screenPadding,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: t.border.hairline,
  },
  headerSideLeft: {
    width: 72,
    alignItems: "flex-start",
  },
  headerSideRight: {
    width: 72,
    alignItems: "flex-end",
  },
  wordmark: {
    color: t.text.primary,
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: -0.6,
  },
  notNowText: {
    color: t.text.secondary,
    fontSize: 15,
    fontWeight: "600",
  },
  scrollContent: {
    paddingHorizontal: t.spacing.screenPadding,
  },
  heroCard: {
    borderRadius: t.radii.hero,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 24,
    borderWidth: 1,
    borderColor: t.border.subtle,
    alignItems: "center",
  },
  heroStage: {
    width: "100%",
    height: 224,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  heroAmbientGlow: {
    position: "absolute",
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: t.bg.heroGlow,
  },
  heroTitle: {
    color: t.text.primary,
    fontSize: 32,
    fontWeight: "900",
    letterSpacing: -0.8,
    textAlign: "center",
  },
  heroSubtitle: {
    color: t.text.secondary,
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
    marginTop: 10,
    marginBottom: 22,
    maxWidth: 310,
  },
  heroCtaWrap: {
    width: "100%",
  },
  primaryCta: {
    width: "100%",
    height: 54,
    borderRadius: t.radii.cta,
    backgroundColor: t.accent.pillBg,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryCtaText: {
    color: t.accent.pillText,
    fontSize: 17,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  heroAnchorCopy: {
    color: t.text.secondary,
    fontSize: 13,
    textAlign: "center",
    marginTop: 14,
  },
  boldWhite: {
    color: t.text.primary,
    fontWeight: "700",
  },
  learnMoreRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 18,
  },
  learnMoreText: {
    color: t.text.secondary,
    fontSize: 14,
    fontWeight: "600",
  },
  chapterSection: {
    alignItems: "center",
    paddingBottom: t.spacing.sectionGap,
  },
  hairlineDivider: {
    width: "100%",
    height: 1,
    backgroundColor: t.border.hairline,
    marginBottom: 28,
  },
  sectionIconBadge: {
    width: 46,
    height: 46,
    borderRadius: t.radii.icon,
    backgroundColor: t.bg.elevated,
    borderWidth: 1,
    borderColor: t.border.subtle,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  chapterOverline: {
    color: t.accent.gold,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.4,
    marginBottom: 8,
  },
  chapterTitle: {
    color: t.text.primary,
    fontSize: 26,
    fontWeight: "900",
    letterSpacing: -0.6,
    textAlign: "center",
    marginBottom: 10,
  },
  chapterBody: {
    color: t.text.secondary,
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
    marginBottom: 24,
    maxWidth: 330,
  },
  chapterFootnote: {
    color: t.text.muted,
    fontSize: 13,
    textAlign: "center",
    marginTop: 16,
  },
  perkList: {
    width: "100%",
    gap: 12,
    marginBottom: 24,
  },
  perkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  perkIconBox: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: t.bg.elevated,
    borderWidth: 1,
    borderColor: t.border.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  perkText: {
    flex: 1,
    color: t.text.primary,
    fontSize: 15,
    fontWeight: "700",
    lineHeight: 20,
  },
  planGrid: {
    width: "100%",
    flexDirection: "row",
    gap: 10,
    marginBottom: 20,
  },
  planCardPressable: {
    flex: 1,
  },
  planCardGradientBorder: {
    borderRadius: t.radii.card,
    padding: 2,
  },
  planCardUnselectedBorder: {
    borderRadius: t.radii.card,
    padding: 1,
    backgroundColor: t.border.subtle,
  },
  planCardInner: {
    backgroundColor: t.bg.card,
    borderRadius: t.radii.card - 2,
    paddingVertical: 16,
    paddingHorizontal: 8,
    alignItems: "center",
    minHeight: 136,
    justifyContent: "space-between",
  },
  planCardInnerSelected: {
    backgroundColor: t.bg.elevated,
  },
  planLabel: {
    color: t.text.secondary,
    fontSize: 13,
    fontWeight: "700",
  },
  planPrice: {
    color: t.text.primary,
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: -0.5,
    marginTop: 4,
  },
  planSubtitle: {
    color: t.text.muted,
    fontSize: 11,
    marginTop: 2,
    textAlign: "center",
  },
  planBadge: {
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  planBadgeRecommendedText: {
    color: "#1A1008",
    fontSize: 11,
    fontWeight: "800",
  },
  planBadgeMuted: {
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  planBadgeMutedText: {
    color: t.text.secondary,
    fontSize: 11,
    fontWeight: "700",
  },
  planBadgeSpacer: {
    height: 26,
    marginTop: 10,
  },
  reassuranceBold: {
    color: t.text.primary,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
    marginBottom: 6,
  },
  reassuranceSub: {
    color: t.text.secondary,
    fontSize: 13,
    textAlign: "center",
    marginBottom: 18,
  },
  bottomCtaWrap: {
    width: "100%",
    marginTop: 8,
    marginBottom: 16,
  },
  footerLinksRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  footerLink: {
    color: t.text.muted,
    fontSize: 13,
    fontWeight: "600",
  },
  footerDot: {
    color: t.text.muted,
    fontSize: 13,
  },
});
