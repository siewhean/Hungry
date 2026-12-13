import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  ImageSourcePropType,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppSymbol, type AppSymbolName } from "@/components/ui/AppSymbol";
import { StandardText as Text } from "@/components/ui/AppText";
import { WEB_LINKS } from "@/constants/links";
import { getCostumeProgress } from "@/features/mascot/costumeUnlocks";
import { confirmHaptic, tapHaptic } from "@/lib/haptics";
import { openTrustedExternalUrl } from "@/lib/security/safeLinking";
import { useMascotStore } from "@/store/useMascotStore";
import { useHungryTheme } from "@/theme";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle, Defs, RadialGradient as SvgRadialGradient, Stop } from "react-native-svg";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { AnalyticsClient, createPaywallAnalytics } from "./hungryPlusAnalytics";
import { HUNGRY_PLUS_PERKS, HungryPlusPlan, PlanId } from "./hungryPlusCatalog";
import { getHungryPlusTheme, HungryPlusTheme } from "./hungryPlusTokens";
import { COSTUME_UNLOCK_TARGET, SINGAPORE_NOODLE_COLLECTION_01 } from "./munchyCostumes";
import type { NoodleCostumeSlug } from "./munchyCostumeMeta";
import { MunchyCostume, MunchyMascot, MunchyMood } from "./MunchyMascot";
import { HeroFloatingBadges, TingkatCratesShowcase, WidgetsShowcase } from "./PaywallPreviews";
import { useHungryPlusPurchases } from "./useHungryPlusPurchases";

export interface HungryPlusPaywallProps {
  /** Entry point for PostHog attribution (e.g. "home_banner", "taste_limit", "profile_tab") */
  source: string;
  /** Optional local require() to compiled munchy.riv file */
  munchyRivSource?: number;
  /** Transparent clay fallback image while munchy.riv is loading or before rigging */
  munchyFallbackImage?: ImageSourcePropType;
  /** Optional flagship costume equipped on the paywall hero (e.g. Laksa) */
  heroCostume?: MunchyCostume | null;
  /** Toggle pilot/beta messaging ("Free during beta") vs launch 7-day trial */
  isBetaMode?: boolean;
  /** Optional PostHog client instance */
  analyticsClient?: AnalyticsClient | null;
  termsUrl?: string;
  privacyUrl?: string;
  onClose: () => void;
  onSubscribed?: (planId: PlanId) => void;
}

const SECTION_MARKERS = [
  { id: "widgets", yThreshold: 440 },
  { id: "daily_tingkat", yThreshold: 980 },
  { id: "pricing", yThreshold: 1500 },
] as const;

const SpringPillButton: React.FC<{
  label: string;
  theme: HungryPlusTheme;
  reducedMotion?: boolean;
  loading?: boolean;
  onPress: () => void;
}> = ({ label, theme, reducedMotion = false, loading = false, onPress }) => {
  const scale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Pressable
      onPressIn={() => {
        if (!reducedMotion) {
          scale.value = withSpring(0.97, { damping: 20, stiffness: 380 });
        }
      }}
      onPressOut={() => {
        if (!reducedMotion) {
          scale.value = withSpring(1, { damping: 20, stiffness: 320 });
        }
      }}
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Animated.View
        style={[
          styles.primaryCta,
          { backgroundColor: theme.accent.ctaBg, borderRadius: theme.radii.cta },
          animStyle,
        ]}
      >
        {loading ? (
          <ActivityIndicator color={theme.accent.ctaText} />
        ) : (
          <Text
            style={[
              styles.primaryCtaText,
              {
                color: theme.accent.ctaText,
                fontFamily: theme.typography.displayFont,
              },
            ]}
          >
            {label}
          </Text>
        )}
      </Animated.View>
    </Pressable>
  );
};

const PERK_SYMBOL_MAP: Record<string, AppSymbolName> = {
  "grid-outline": "saved",
  "gift-outline": "streak",
  "ribbon-outline": "aiSearch",
  "sparkles-outline": "aiSearch",
  "bookmark-outline": "saved",
};

const SectionIconBadge: React.FC<{
  icon: AppSymbolName;
  theme: HungryPlusTheme;
  gradient?: boolean;
}> = ({ icon, theme, gradient = false }) => {
  if (gradient) {
    return (
      <LinearGradient
        colors={theme.accent.badgeGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.sectionIconBadge}
      >
        <AppSymbol name={icon} size={22} color={theme.accent.ctaText} />
      </LinearGradient>
    );
  }
  return (
    <View
      style={[
        styles.sectionIconBadge,
        { backgroundColor: theme.accent.primarySoft, borderColor: theme.border.subtle },
      ]}
    >
      <AppSymbol name={icon} size={22} color={theme.accent.primary} />
    </View>
  );
};

const PlanCard: React.FC<{
  plan: HungryPlusPlan;
  selected: boolean;
  theme: HungryPlusTheme;
  onSelect: (plan: HungryPlusPlan) => void;
}> = ({ plan, selected, theme, onSelect }) => {
  const inner = (
    <View
      style={[
        styles.planCardInner,
        {
          backgroundColor: selected ? theme.bg.surface : theme.bg.card,
          borderRadius: theme.radii.card - 2,
        },
      ]}
    >
      <Text
        style={[
          styles.planLabel,
          {
            color: selected ? theme.accent.primary : theme.text.secondary,
            fontFamily: theme.typography.bodyBoldFont,
          },
        ]}
      >
        {plan.label}
      </Text>
      <Text
        style={[
          styles.planPrice,
          { color: theme.text.primary, fontFamily: theme.typography.displayFont },
        ]}
      >
        {plan.priceString}
      </Text>
      <Text
        style={[
          styles.planSubtitle,
          { color: theme.text.muted, fontFamily: theme.typography.bodyFont },
        ]}
      >
        {plan.billingSubtitle}
      </Text>

      {plan.badgeText ? (
        plan.isRecommended ? (
          <LinearGradient
            colors={theme.accent.badgeGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.planBadge}
          >
            <Text
              style={[
                styles.planBadgeRecommendedText,
                { color: theme.accent.ctaText, fontFamily: theme.typography.displayFont },
              ]}
            >
              {plan.badgeText}
            </Text>
          </LinearGradient>
        ) : (
          <View
            style={[
              styles.planBadgeMuted,
              {
                backgroundColor: theme.isDark ? "rgba(255, 255, 255, 0.08)" : theme.bg.cardAlt,
              },
            ]}
          >
            <Text
              style={[
                styles.planBadgeMutedText,
                { color: theme.text.secondary, fontFamily: theme.typography.bodyBoldFont },
              ]}
            >
              {plan.badgeText}
            </Text>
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
          colors={theme.border.activeGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.planCardGradientBorder, { borderRadius: theme.radii.card }]}
        >
          {inner}
        </LinearGradient>
      ) : (
        <View
          style={[
            styles.planCardUnselectedBorder,
            { borderRadius: theme.radii.card, backgroundColor: theme.border.subtle },
          ]}
        >
          {inner}
        </View>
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
  termsUrl = WEB_LINKS.terms,
  privacyUrl = WEB_LINKS.privacy,
  onClose,
  onSubscribed,
}) => {
  const { palette, colorScheme, reducedMotion } = useHungryTheme();
  const pt = useMemo(() => getHungryPlusTheme(palette, colorScheme), [palette, colorScheme]);
  const [previewCostumeSlug, setPreviewCostumeSlug] = useState<NoodleCostumeSlug | null>(null);
  const triedDishIdsByCostume = useMascotStore((state) => state.triedDishIdsByCostume);
  const unlockedSlugs = useMascotStore((state) => state.unlockedSlugs);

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
  const selectedPlan = plans.find((p) => p.id === selectedPlanId) ?? yearlyPlan ?? plans[0];

  const heroCtaLabel = isBetaMode ? "Try Hungry Plus free" : "Start 7-Day Free Trial";
  const bottomCtaLabel = isBetaMode
    ? "Try Hungry Plus free"
    : selectedPlan?.id === "lifetime"
      ? `Continue with Lifetime · ${selectedPlan.priceString}`
      : "Start 7-Day Free Trial";

  const selectedPlanTrialLine = useMemo(() => {
    if (!selectedPlan) return "";
    if (isBetaMode) {
      return "These prices start at launch.";
    }
    if (selectedPlan.id === "yearly") {
      return `7-day free trial, then ${selectedPlan.priceString}/year.`;
    }
    if (selectedPlan.id === "monthly") {
      return `7-day free trial, then ${selectedPlan.priceString}/month.`;
    }
    return `Pay ${selectedPlan.priceString} once. Yours forever.`;
  }, [isBetaMode, selectedPlan]);

  return (
    <View style={[styles.root, { backgroundColor: pt.bg.canvas }]}>
      {/* Sticky Translucent Header */}
      <BlurView
        intensity={pt.isDark ? 55 : 75}
        tint={pt.isDark ? "dark" : "light"}
        style={[
          styles.stickyHeader,
          {
            paddingTop: insets.top + 8,
            backgroundColor: pt.bg.headerSurface,
            borderBottomColor: pt.border.hairline,
          },
        ]}
      >
        <Pressable
          onPress={handleDismiss}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.headerSideLeft}
        >
          <AppSymbol name="back" size={22} color={pt.text.primary} />
        </Pressable>

        <Text
          style={[
            styles.wordmark,
            { color: pt.accent.primary, fontFamily: pt.typography.displayFont },
          ]}
        >
          hungry
        </Text>

        <Pressable
          onPress={handleDismiss}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Not now"
          style={styles.headerSideRight}
        >
          <Text
            style={[
              styles.notNowText,
              { color: pt.text.secondary, fontFamily: pt.typography.bodySemiFont },
            ]}
          >
            Not now
          </Text>
        </Pressable>
      </BlurView>

      <ScrollView
        ref={scrollRef}
        onScroll={handleScroll}
        scrollEventThrottle={120}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 36 }}
      >
        {/* SECTION 1: FULL-BLEED HERO */}
        <LinearGradient
          colors={[pt.bg.heroCardGradient[0], pt.bg.canvas]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={[styles.heroSection, { paddingTop: insets.top + 64 }]}
        >
          <View style={styles.heroStage}>
            <Svg
              width={280}
              height={280}
              viewBox="0 0 280 280"
              style={styles.heroAmbientSvg}
              pointerEvents="none"
            >
              <Defs>
                <SvgRadialGradient id="heroGlow" cx="50%" cy="50%" r="50%">
                  <Stop
                    offset="0%"
                    stopColor={pt.accent.primary}
                    stopOpacity={pt.isDark ? "0.24" : "0.15"}
                  />
                  <Stop
                    offset="48%"
                    stopColor={pt.accent.primary}
                    stopOpacity={pt.isDark ? "0.08" : "0.05"}
                  />
                  <Stop offset="100%" stopColor={pt.accent.primary} stopOpacity="0" />
                </SvgRadialGradient>
              </Defs>
              <Circle cx="140" cy="140" r="140" fill="url(#heroGlow)" />
            </Svg>
            <HeroFloatingBadges theme={pt} reducedMotion={reducedMotion} />
            <MunchyMascot
              rivSource={munchyRivSource}
              fallbackImage={munchyFallbackImage}
              mood={heroMood}
              costume={heroCostume}
              costumeSlug={previewCostumeSlug}
              size={220}
              onPress={handleMascotPress}
            />
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingBottom: 12 }}
            testID="hungry-plus-costume-tryon-strip"
          >
            <Pressable
              onPress={() => {
                tapHaptic();
                setPreviewCostumeSlug(null);
              }}
              accessibilityRole="button"
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: previewCostumeSlug === null ? pt.accent.primary : pt.border.subtle,
                backgroundColor:
                  previewCostumeSlug === null ? pt.accent.primarySoft : pt.bg.surface,
              }}
            >
              <Text
                style={{
                  color: previewCostumeSlug === null ? pt.accent.primary : pt.text.secondary,
                  fontFamily: pt.typography.bodySemiFont,
                  fontSize: 13,
                }}
              >
                Classic
              </Text>
            </Pressable>
            {SINGAPORE_NOODLE_COLLECTION_01.map((costume) => {
              const selected = previewCostumeSlug === costume.slug;
              return (
                <Pressable
                  key={costume.slug}
                  onPress={() => {
                    tapHaptic();
                    setPreviewCostumeSlug(costume.slug);
                  }}
                  accessibilityRole="button"
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: selected ? pt.accent.primary : pt.border.subtle,
                    backgroundColor: selected ? pt.accent.primarySoft : pt.bg.surface,
                  }}
                >
                  <Text
                    style={{
                      color: selected ? pt.accent.primary : pt.text.secondary,
                      fontFamily: pt.typography.bodySemiFont,
                      fontSize: 13,
                    }}
                  >
                    {costume.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Text
            style={[
              styles.heroTitle,
              { color: pt.text.primary, fontFamily: pt.typography.displayFont },
            ]}
          >
            Try Hungry Plus
          </Text>
          <Text
            style={[
              styles.heroSubtitle,
              { color: pt.text.secondary, fontFamily: pt.typography.bodyFont },
            ]}
          >
            Find your next favourite stall faster. Home Screen widgets, daily Tingkat crates, and
            monthly Munchy outfits.
          </Text>

          <View style={styles.heroCtaWrap}>
            <SpringPillButton
              label={heroCtaLabel}
              theme={pt}
              reducedMotion={reducedMotion}
              loading={isPurchasing}
              onPress={() => {
                scrollRef.current?.scrollTo({
                  y: pricingSectionY.current,
                  animated: !reducedMotion,
                });
              }}
            />
          </View>

          <Text
            style={[
              styles.heroAnchorCopy,
              { color: pt.text.secondary, fontFamily: pt.typography.bodyFont },
            ]}
          >
            {isBetaMode ? (
              <>
                <Text
                  style={[
                    styles.boldLead,
                    { color: pt.text.primary, fontFamily: pt.typography.bodyBoldFont },
                  ]}
                >
                  Free during beta.{" "}
                </Text>
                Plans from {yearlyPlan?.billingSubtitle ?? "S$2.50 a month"} after launch.
              </>
            ) : (
              <>
                <Text
                  style={[
                    styles.boldLead,
                    { color: pt.text.primary, fontFamily: pt.typography.bodyBoldFont },
                  ]}
                >
                  7 days free.{" "}
                </Text>
                From {yearlyPlan?.billingSubtitle ?? "S$2.50 a month"} after trial.
              </>
            )}
          </Text>
        </LinearGradient>

        <Pressable
          onPress={() =>
            scrollRef.current?.scrollTo({
              y: detailsSectionY.current,
              animated: !reducedMotion,
            })
          }
          style={styles.learnMoreRow}
        >
          <Text
            style={[
              styles.learnMoreText,
              { color: pt.text.secondary, fontFamily: pt.typography.bodySemiFont },
            ]}
          >
            Learn more
          </Text>
          <AppSymbol name="chevronDown" size={16} color={pt.text.secondary} />
        </Pressable>

        {/* SECTION 2: HOME SCREEN WIDGETS */}
        <View
          style={[styles.chapterSection, { paddingBottom: pt.spacing.sectionGap }]}
          onLayout={(e) => {
            detailsSectionY.current = e.nativeEvent.layout.y - 24;
          }}
        >
          <View style={[styles.hairlineDivider, { backgroundColor: pt.border.hairline }]} />
          <SectionIconBadge icon="saved" theme={pt} />
          <Text
            style={[
              styles.chapterTitle,
              { color: pt.text.primary, fontFamily: pt.typography.displayFont },
            ]}
          >
            Hungry Widgets for your Home Screen
          </Text>
          <Text
            style={[
              styles.chapterBody,
              { color: pt.text.secondary, fontFamily: pt.typography.bodyFont },
            ]}
          >
            See what’s worth eating nearby without opening the app, and keep your hawker streak in
            sight every day.
          </Text>
          <WidgetsShowcase theme={pt} />
        </View>

        {/* SECTION 3: DAILY TINGKAT CRATES & MUNCHY OUTFITS */}
        <View style={[styles.chapterSection, { paddingBottom: pt.spacing.sectionGap }]}>
          <View style={[styles.hairlineDivider, { backgroundColor: pt.border.hairline }]} />
          <SectionIconBadge icon="streak" theme={pt} />
          <Text
            style={[
              styles.chapterTitle,
              { color: pt.text.primary, fontFamily: pt.typography.displayFont },
            ]}
          >
            One more crate, every day.
          </Text>
          <Text
            style={[
              styles.chapterBody,
              { color: pt.text.secondary, fontFamily: pt.typography.bodyFont },
            ]}
          >
            Open a Plus Tingkat at 7 AM local time just for being a member, on top of check-in
            crates—plus monthly Singapore dish outfits and bonus Passport stamps.
          </Text>
          <TingkatCratesShowcase theme={pt} />

          <View
            style={{ width: "100%", marginTop: 28, gap: 12 }}
            testID="hungry-plus-noodle-gallery"
          >
            <Text
              style={[
                styles.chapterTitle,
                { color: pt.text.primary, fontFamily: pt.typography.displayFont, fontSize: 22 },
              ]}
            >
              Singapore Noodle Collection 01
            </Text>
            <Text
              style={[
                styles.chapterBody,
                { color: pt.text.secondary, fontFamily: pt.typography.bodyFont },
              ]}
            >
              Earn each costume by trying {COSTUME_UNLOCK_TARGET} different dishes of that type. Tap
              any outfit to try it on Munchy above.
            </Text>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 10,
                justifyContent: "space-between",
              }}
            >
              {SINGAPORE_NOODLE_COLLECTION_01.map((costume) => {
                const progress = getCostumeProgress(
                  costume.slug,
                  triedDishIdsByCostume,
                  unlockedSlugs,
                );
                const isPreviewing = previewCostumeSlug === costume.slug;
                return (
                  <Pressable
                    key={costume.slug}
                    onPress={() => {
                      tapHaptic();
                      setPreviewCostumeSlug(costume.slug);
                    }}
                    accessibilityRole="button"
                    style={{
                      width: "31%",
                      padding: 10,
                      borderRadius: 16,
                      borderWidth: 1,
                      borderColor: isPreviewing ? pt.accent.primary : pt.border.subtle,
                      backgroundColor: pt.bg.surface,
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <Image
                      source={costume.previewImage}
                      style={{ width: 64, height: 64, borderRadius: 32 }}
                      resizeMode="contain"
                    />
                    <Text
                      numberOfLines={1}
                      style={{
                        color: pt.text.primary,
                        fontFamily: pt.typography.bodyBoldFont,
                        fontSize: 12,
                        textAlign: "center",
                      }}
                    >
                      {costume.name}
                    </Text>
                    <Text
                      style={{
                        color: progress.unlocked ? pt.accent.primary : pt.text.muted,
                        fontFamily: pt.typography.bodySemiFont,
                        fontSize: 11,
                      }}
                    >
                      {progress.unlocked
                        ? "Unlocked"
                        : `${progress.count}/${progress.target} tried`}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        {/* SECTION 4: PICK YOUR PLAN */}
        <View
          style={[styles.chapterSection, { paddingBottom: pt.spacing.sectionGap }]}
          onLayout={(e) => {
            pricingSectionY.current = e.nativeEvent.layout.y - 24;
          }}
        >
          <View style={[styles.hairlineDivider, { backgroundColor: pt.border.hairline }]} />
          <SectionIconBadge icon="aiSearch" theme={pt} gradient />
          <Text
            style={[
              styles.chapterTitle,
              { color: pt.text.primary, fontFamily: pt.typography.displayFont },
            ]}
          >
            Pick your plan
          </Text>
          <Text
            style={[
              styles.chapterBody,
              { color: pt.text.secondary, fontFamily: pt.typography.bodyFont },
            ]}
          >
            Every plan includes all of Hungry Plus.
          </Text>

          <View style={styles.perkList}>
            {HUNGRY_PLUS_PERKS.map((perk) => (
              <View key={perk.id} style={styles.perkRow}>
                <View
                  style={[
                    styles.perkIconBox,
                    { backgroundColor: pt.accent.primarySoft, borderColor: pt.border.hairline },
                  ]}
                >
                  <AppSymbol
                    name={PERK_SYMBOL_MAP[perk.icon] ?? "aiSearch"}
                    size={18}
                    color={pt.accent.primary}
                  />
                </View>
                <Text
                  style={[
                    styles.perkText,
                    { color: pt.text.primary, fontFamily: pt.typography.bodyBoldFont },
                  ]}
                >
                  {perk.title}
                </Text>
              </View>
            ))}
          </View>

          <View style={styles.planGrid}>
            {plans.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                selected={plan.id === selectedPlanId}
                theme={pt}
                onSelect={handleSelectPlan}
              />
            ))}
          </View>

          <Text
            style={[
              styles.reassuranceBold,
              { color: pt.text.primary, fontFamily: pt.typography.bodyBoldFont },
            ]}
          >
            Cancel anytime in Settings. No fees.
          </Text>
          <Text
            style={[
              styles.reassuranceSub,
              { color: pt.text.secondary, fontFamily: pt.typography.bodyFont },
            ]}
          >
            {isBetaMode ? (
              <>
                <Text
                  style={[
                    styles.boldLead,
                    { color: pt.text.primary, fontFamily: pt.typography.bodyBoldFont },
                  ]}
                >
                  Free during beta.{" "}
                </Text>
                {selectedPlanTrialLine}
              </>
            ) : (
              selectedPlanTrialLine
            )}
          </Text>

          <View style={styles.bottomCtaWrap}>
            <SpringPillButton
              label={bottomCtaLabel}
              theme={pt}
              reducedMotion={reducedMotion}
              loading={isPurchasing}
              onPress={handlePrimaryPurchase}
            />
          </View>

          <View style={styles.footerLinksRow}>
            <Pressable onPress={handleRestore} disabled={isRestoring}>
              <Text
                style={[
                  styles.footerLink,
                  { color: pt.text.muted, fontFamily: pt.typography.bodySemiFont },
                ]}
              >
                {isRestoring ? "Restoring…" : "Restore Purchases"}
              </Text>
            </Pressable>
            <Text style={[styles.footerDot, { color: pt.text.muted }]}>·</Text>
            <Pressable onPress={() => void openTrustedExternalUrl(termsUrl)}>
              <Text
                style={[
                  styles.footerLink,
                  { color: pt.text.muted, fontFamily: pt.typography.bodySemiFont },
                ]}
              >
                Terms
              </Text>
            </Pressable>
            <Text style={[styles.footerDot, { color: pt.text.muted }]}>·</Text>
            <Pressable onPress={() => void openTrustedExternalUrl(privacyUrl)}>
              <Text
                style={[
                  styles.footerLink,
                  { color: pt.text.muted, fontFamily: pt.typography.bodySemiFont },
                ]}
              >
                Privacy
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  );
};

export const HungryPlusPaywallScreen: React.FC<HungryPlusPaywallProps> = (props) => {
  const { palette } = useHungryTheme();
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: palette.bg }]} edges={[]}>
      <HungryPlusPaywall {...props} />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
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
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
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
    fontSize: 21,
    letterSpacing: -0.6,
  },
  notNowText: {
    fontSize: 15,
  },
  heroSection: {
    width: "100%",
    paddingHorizontal: 20,
    paddingBottom: 24,
    alignItems: "center",
  },
  heroStage: {
    width: "100%",
    height: 256,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  heroAmbientSvg: {
    position: "absolute",
  },
  heroTitle: {
    fontSize: 32,
    letterSpacing: -0.8,
    textAlign: "center",
  },
  heroSubtitle: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
    marginTop: 10,
    marginBottom: 24,
    maxWidth: 300,
  },
  heroCtaWrap: {
    width: "100%",
  },
  primaryCta: {
    width: "100%",
    height: 56,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryCtaText: {
    fontSize: 17,
    letterSpacing: -0.2,
  },
  heroAnchorCopy: {
    fontSize: 13,
    textAlign: "center",
    marginTop: 14,
  },
  boldLead: {},
  learnMoreRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 24,
  },
  learnMoreText: {
    fontSize: 14,
  },
  chapterSection: {
    alignItems: "center",
    paddingHorizontal: 20,
  },
  hairlineDivider: {
    width: "100%",
    height: 1,
    marginBottom: 28,
  },
  sectionIconBadge: {
    width: 52,
    height: 52,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  chapterTitle: {
    fontSize: 26,
    letterSpacing: -0.5,
    textAlign: "center",
    marginBottom: 10,
  },
  chapterBody: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
    marginBottom: 24,
    maxWidth: 330,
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
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  perkText: {
    flex: 1,
    fontSize: 15,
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
    padding: 2,
  },
  planCardUnselectedBorder: {
    padding: 1,
  },
  planCardInner: {
    paddingVertical: 16,
    paddingHorizontal: 8,
    alignItems: "center",
    minHeight: 150,
    justifyContent: "space-between",
  },
  planLabel: {
    fontSize: 13,
  },
  planPrice: {
    fontSize: 23,
    letterSpacing: -0.5,
    marginTop: 4,
    fontVariant: ["tabular-nums"],
  },
  planSubtitle: {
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
    fontSize: 11,
  },
  planBadgeMuted: {
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  planBadgeMutedText: {
    fontSize: 11,
  },
  planBadgeSpacer: {
    height: 26,
    marginTop: 10,
  },
  reassuranceBold: {
    fontSize: 14,
    textAlign: "center",
    marginBottom: 6,
  },
  reassuranceSub: {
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
    fontSize: 13,
  },
  footerDot: {
    fontSize: 13,
  },
});
