import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  type ImageSourcePropType,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle, Defs, RadialGradient as SvgRadialGradient, Stop } from "react-native-svg";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import {
  AccessibleImage,
  AppSymbol,
  type AppSymbolName,
  AppText,
  Badge,
  CircularGlassButton,
  GlassSurface,
  PressableScale,
} from "@/components/ui";
import { WEB_LINKS } from "@/constants/links";
import { getCostumeProgress } from "@/features/mascot/costumeUnlocks";
import { confirmHaptic, tapHaptic } from "@/lib/haptics";
import { openTrustedExternalUrl } from "@/lib/security/safeLinking";
import { useMascotStore } from "@/store/useMascotStore";
import { useHungryTheme } from "@/theme";
import { AnalyticsClient, createPaywallAnalytics } from "./hungryPlusAnalytics";
import { HUNGRY_PLUS_PERKS, HungryPlusPlan, PlanId } from "./hungryPlusCatalog";
import { getHungryPlusTheme, HungryPlusTheme } from "./hungryPlusTokens";
import { COSTUME_UNLOCK_TARGET, SINGAPORE_NOODLE_COLLECTION_01 } from "./munchyCostumes";
import type { NoodleCostumeSlug } from "./munchyCostumeMeta";
import { MunchyCostume, MunchyMascot, MunchyMood } from "./MunchyMascot";
import {
  HeroFloatingBadges,
  MascotDropsShowcase,
  MealSquadShowcase,
  PlanComparisonShowcase,
  SmartNotesShowcase,
  WidgetsShowcase,
} from "./PaywallPreviews";
import { useHungryPlusPurchases } from "./useHungryPlusPurchases";

export interface HungryPlusPaywallProps {
  /** Entry point for attribution (e.g. "profile", "settings", "taste_limit") */
  source: string;
  /** Optional local require() to compiled munchy.riv file */
  munchyRivSource?: number;
  /** Transparent clay fallback image while munchy.riv is loading or before rigging */
  munchyFallbackImage?: ImageSourcePropType;
  /** Optional flagship costume object equipped on the paywall hero */
  heroCostume?: MunchyCostume | null;
  /** Optional noodle costume slug equipped on the paywall hero */
  heroCostumeSlug?: NoodleCostumeSlug | null;
  /** Toggle pilot/beta messaging ("Free during beta") vs launch 7-day trial */
  isBetaMode?: boolean;
  analyticsClient?: AnalyticsClient | null;
  termsUrl?: string;
  privacyUrl?: string;
  onClose: () => void;
  onSubscribed?: (planId: PlanId) => void;
  onOpenWardrobe?: () => void;
}

const SECTION_MARKERS = [
  { id: "widgets", yThreshold: 440 },
  { id: "daily_tingkat", yThreshold: 980 },
  { id: "pricing", yThreshold: 1500 },
] as const;

const PERK_SYMBOL_MAP: Record<string, AppSymbolName> = {
  "grid-outline": "dish",
  "gift-outline": "saved",
  "sparkles-outline": "streak",
  "bookmark-outline": "passport",
};

const PlanCard: React.FC<{
  plan: HungryPlusPlan;
  selected: boolean;
  theme: HungryPlusTheme;
  onSelect: (id: PlanId) => void;
}> = ({ plan, selected, theme, onSelect }) => {
  const cardBody = (
    <View
      style={[
        styles.planCardInner,
        {
          backgroundColor: selected ? theme.bg.surface : theme.bg.card,
          borderRadius: theme.radii.card - 1.5,
          borderColor: selected ? "transparent" : theme.border.hairline,
          borderWidth: selected ? 0 : 1,
        },
      ]}
    >
      {plan.badgeText ? (
        <View
          style={[
            styles.planBadge,
            {
              backgroundColor: plan.isRecommended
                ? theme.accent.primaryControl
                : theme.accent.primarySoft,
              borderRadius: theme.radii.cta,
            },
          ]}
        >
          <AppText
            variant="micro"
            numberOfLines={1}
            style={{
              color: plan.isRecommended ? theme.accent.ctaText : theme.accent.primaryText,
            }}
          >
            {plan.badgeText}
          </AppText>
        </View>
      ) : (
        <View style={styles.planBadgeSpacer} />
      )}

      <AppText variant="bodySmallBold" numberOfLines={1} style={{ color: theme.text.secondary }}>
        {plan.label}
      </AppText>
      <AppText
        variant="h3"
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{
          color: theme.text.primary,
          fontVariant: ["tabular-nums"],
          marginTop: 4,
          marginBottom: 4,
        }}
      >
        {plan.priceString}
      </AppText>
      <AppText
        variant="micro"
        numberOfLines={2}
        style={{ color: theme.text.muted, textAlign: "center" }}
      >
        {plan.billingSubtitle}
      </AppText>
    </View>
  );

  return (
    <PressableScale
      onPress={() => {
        tapHaptic();
        onSelect(plan.id);
      }}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${plan.label}, ${plan.priceString}, ${plan.billingSubtitle}`}
      style={styles.planCardPressable}
    >
      {selected ? (
        <LinearGradient
          colors={theme.border.activeGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.planCardGradientWrap, { borderRadius: theme.radii.card }]}
        >
          {cardBody}
        </LinearGradient>
      ) : (
        <View style={styles.planCardUnselectedWrap}>{cardBody}</View>
      )}
    </PressableScale>
  );
};

const SectionHeading: React.FC<{
  icon: AppSymbolName;
  title: string;
  subtitle: string;
  theme: HungryPlusTheme;
}> = ({ icon, title, subtitle, theme }) => (
  <View style={styles.chapterHeader}>
    <View
      style={[
        styles.sectionBadge,
        {
          backgroundColor: theme.accent.primarySoft,
          borderColor: theme.border.hairline,
          borderRadius: theme.radii.cta,
        },
      ]}
    >
      <AppSymbol name={icon} size={22} color={theme.accent.primaryText} />
    </View>
    <AppText variant="h1" style={{ color: theme.text.primary, textAlign: "center" }}>
      {title}
    </AppText>
    <AppText
      variant="body"
      style={{ color: theme.text.secondary, textAlign: "center", maxWidth: 320 }}
    >
      {subtitle}
    </AppText>
  </View>
);

const PaywallBody: React.FC<HungryPlusPaywallProps> = ({
  source,
  munchyRivSource,
  munchyFallbackImage,
  heroCostume = null,
  heroCostumeSlug = null,
  isBetaMode = false,
  analyticsClient = null,
  termsUrl = WEB_LINKS.terms,
  privacyUrl = WEB_LINKS.privacy,
  onClose,
  onSubscribed,
  onOpenWardrobe,
}) => {
  const insets = useSafeAreaInsets();
  const { colorScheme, palette, reducedMotion } = useHungryTheme();
  const pt = useMemo(() => getHungryPlusTheme(palette, colorScheme), [palette, colorScheme]);

  const unlockedSlugs = useMascotStore((state) => state.unlockedSlugs);
  const triedDishIdsByCostume = useMascotStore((state) => state.triedDishIdsByCostume);
  const equippedCostumeSlug = useMascotStore((state) => state.equippedCostumeSlug);
  const [previewCostumeSlug, setPreviewCostumeSlug] = useState<NoodleCostumeSlug | null>(
    heroCostumeSlug ?? equippedCostumeSlug,
  );

  const analytics = useMemo(
    () => createPaywallAnalytics(analyticsClient ?? undefined),
    [analyticsClient],
  );
  const { plans, storePlanIds, isPurchasing, isRestoring, purchasePlan, restorePurchases } =
    useHungryPlusPurchases({ isBetaMode });

  const [selectedPlanId, setSelectedPlanId] = useState<PlanId>("yearly");
  const [heroMood, setHeroMood] = useState<MunchyMood>("happy");
  const [noodleGridExpanded, setNoodleGridExpanded] = useState(false);

  const scrollRef = useRef<ScrollView>(null);
  const pricingSectionY = useRef<number>(1700);
  const trackedSections = useRef<Set<string>>(new Set());

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) ?? plans[1] ?? plans[0],
    [plans, selectedPlanId],
  );
  const yearlyPlan = useMemo(() => plans.find((p) => p.id === "yearly"), [plans]);

  useEffect(() => {
    analytics.trackViewed({ source, costumeSlug: previewCostumeSlug ?? "base" });
  }, [analytics, previewCostumeSlug, source]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      for (const marker of SECTION_MARKERS) {
        if (y >= marker.yThreshold && !trackedSections.current.has(marker.id)) {
          trackedSections.current.add(marker.id);
          analytics.trackSectionScrolled(marker.id, source);
        }
      }
    },
    [analytics, source],
  );

  const handleHeroMascotTap = useCallback(() => {
    analytics.trackMascotTapped(previewCostumeSlug ?? "base");
    setHeroMood((prev) => (prev === "happy" ? "excited" : prev === "excited" ? "yummy" : "happy"));
  }, [analytics, previewCostumeSlug]);

  const handleSelectPlan = useCallback(
    (planId: PlanId) => {
      setSelectedPlanId(planId);
      const matched = plans.find((p) => p.id === planId);
      analytics.trackPlanSelected(planId, matched?.priceString ?? "");
    },
    [analytics, plans],
  );

  const handlePrimaryPurchase = useCallback(async () => {
    analytics.trackPurchaseStarted(selectedPlanId, source);
    const outcome = await purchasePlan(selectedPlanId);

    if (outcome.success) {
      confirmHaptic();
      analytics.trackPurchaseSucceeded(selectedPlanId, source);
      onSubscribed?.(selectedPlanId);
      return;
    }

    if (outcome.cancelled) {
      analytics.trackPurchaseFailed(selectedPlanId, "user_cancelled", true);
      return;
    }

    analytics.trackPurchaseFailed(selectedPlanId, outcome.errorMessage ?? "unknown", false);
    Alert.alert("Couldn't complete purchase", outcome.errorMessage ?? "Please try again.");
  }, [analytics, onSubscribed, purchasePlan, selectedPlanId, source]);

  const handleRestore = useCallback(async () => {
    const restored = await restorePurchases();
    analytics.trackRestored(restored);
    if (restored) {
      confirmHaptic();
      Alert.alert("Hungry+ restored", "Your membership is active on this device.", [
        { text: "Continue", onPress: () => onSubscribed?.(selectedPlanId) },
      ]);
    } else {
      Alert.alert("No subscription found", "We couldn't find an active Hungry+ subscription.");
    }
  }, [analytics, onSubscribed, restorePurchases, selectedPlanId]);

  const handleDismiss = useCallback(() => {
    analytics.trackDismissed(source);
    onClose();
  }, [analytics, onClose, source]);

  // "Free during beta" only while the button really gives the free pass: once the store sells the
  // chosen plan, tapping it opens a real purchase, so the price is shown instead.
  const isFreeBeta = isBetaMode && !storePlanIds.has(selectedPlan.id);
  const heroCtaLabel = isFreeBeta ? "Try Hungry+ free" : "Subscribe to Hungry+";
  const bottomCtaLabel = isFreeBeta
    ? "Activate Hungry+ Beta"
    : selectedPlanId === "lifetime"
      ? `Unlock Lifetime · ${selectedPlan.priceString}`
      : `Subscribe · ${selectedPlan.priceString}`;

  const selectedPlanTrialLine = isFreeBeta
    ? selectedPlan.id === "yearly"
      ? `Yearly plan (${selectedPlan.priceString}/yr) after free beta.`
      : selectedPlan.id === "monthly"
        ? `Monthly plan (${selectedPlan.priceString}/mo) after free beta.`
        : `One-time Lifetime unlock (${selectedPlan.priceString}) after free beta.`
    : selectedPlan.id === "yearly"
      ? `Billed yearly (${selectedPlan.priceString}/yr). Cancel anytime.`
      : selectedPlan.id === "monthly"
        ? `Billed monthly (${selectedPlan.priceString}/mo). Cancel anytime.`
        : `One-time purchase (${selectedPlan.priceString}) for lifetime access.`;

  return (
    <View
      testID="hungry-plus-paywall"
      style={[styles.container, { backgroundColor: pt.bg.canvas }]}
    >
      {/* Sticky Liquid Glass Header */}
      <GlassSurface
        variant="elevated"
        borderRadius={0}
        style={[
          styles.stickyHeader,
          {
            paddingTop: insets.top + 8,
            borderBottomColor: pt.border.hairline,
          },
        ]}
      >
        <CircularGlassButton icon="back" onPress={handleDismiss} accessibilityLabel="Back" />

        <View style={styles.wordmarkRow}>
          <AppText variant="h2" style={{ color: pt.accent.primaryText }}>
            hungry+
          </AppText>
        </View>

        <PressableScale
          onPress={handleDismiss}
          accessibilityRole="button"
          accessibilityLabel="Not now"
          haptic
          style={styles.notNowButton}
        >
          <AppText variant="bodySmallBold" style={{ color: pt.text.secondary }}>
            Not now
          </AppText>
        </PressableScale>
      </GlassSurface>

      <ScrollView
        ref={scrollRef}
        onScroll={handleScroll}
        scrollEventThrottle={120}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 36 }}
      >
        {/* SECTION 1: ABOVE-THE-FOLD HERO */}
        <LinearGradient
          colors={[pt.bg.heroCardGradient[0], pt.bg.canvas]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={[styles.heroSection, { paddingTop: insets.top + 72 }]}
        >
          <View style={styles.heroStage}>
            <Svg width={270} height={240} style={styles.heroGlowSvg} pointerEvents="none">
              <Defs>
                <SvgRadialGradient id="munchyGlow" cx="50%" cy="50%" r="50%">
                  <Stop
                    offset="0%"
                    stopColor={pt.accent.primary}
                    stopOpacity={pt.isDark ? 0.34 : 0.24}
                  />
                  <Stop offset="55%" stopColor={pt.accent.amber} stopOpacity={0.12} />
                  <Stop offset="100%" stopColor={pt.bg.canvas} stopOpacity={0} />
                </SvgRadialGradient>
              </Defs>
              <Circle cx="135" cy="120" r="118" fill="url(#munchyGlow)" />
            </Svg>

            <HeroFloatingBadges theme={pt} reducedMotion={reducedMotion} />

            <MunchyMascot
              rivSource={munchyRivSource}
              fallbackImage={munchyFallbackImage}
              mood={heroMood}
              costume={previewCostumeSlug ? null : heroCostume}
              costumeSlug={previewCostumeSlug}
              size={232}
              entrance="hop"
              showShadow
              interactive
              onPress={handleHeroMascotTap}
            />
          </View>

          <AppText
            variant="displaySm"
            accessibilityRole="header"
            style={{ color: pt.text.primary, textAlign: "center", marginTop: 8 }}
          >
            Try Hungry+
          </AppText>
          <AppText
            variant="body"
            style={{
              color: pt.text.secondary,
              textAlign: "center",
              maxWidth: 320,
              marginTop: 8,
            }}
          >
            Find your next favourite stall faster with Home Screen widgets, Meal Squad voting, daily
            Plus Tingkat crates, and monthly drops.
          </AppText>

          <View style={styles.heroCtaWrap}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={heroCtaLabel}
              disabled={isPurchasing}
              haptic
              onPress={() => {
                scrollRef.current?.scrollTo({
                  y: pricingSectionY.current,
                  animated: !reducedMotion,
                });
              }}
              style={[
                styles.primaryPillButton,
                { backgroundColor: pt.accent.ctaBg, borderRadius: pt.radii.cta },
              ]}
            >
              {isPurchasing ? (
                <ActivityIndicator color={pt.accent.ctaText} />
              ) : (
                <AppText variant="bodyBold" style={{ color: pt.accent.ctaText }}>
                  {heroCtaLabel}
                </AppText>
              )}
            </PressableScale>
          </View>

          <AppText variant="bodySmall" style={{ color: pt.text.secondary, textAlign: "center" }}>
            {isFreeBeta ? (
              <>
                <AppText variant="bodySmallBold" style={{ color: pt.text.primary }}>
                  Free during beta.{" "}
                </AppText>
                Plans from {yearlyPlan?.billingSubtitle ?? "S$2.50 a month"} after launch.
              </>
            ) : (
              <>
                <AppText variant="bodySmallBold" style={{ color: pt.text.primary }}>
                  Cancel anytime.{" "}
                </AppText>
                Plans from {yearlyPlan?.billingSubtitle ?? "S$2.50 a month"}.
              </>
            )}
          </AppText>
        </LinearGradient>

        <PressableScale
          onPress={() => scrollRef.current?.scrollTo({ y: 520, animated: !reducedMotion })}
          accessibilityRole="button"
          accessibilityLabel="Learn more about Hungry+ features"
          style={styles.learnMoreBtn}
        >
          <AppText variant="bodySmallBold" style={{ color: pt.text.muted }}>
            Learn more
          </AppText>
          <AppSymbol name="chevronDown" size={16} color={pt.text.muted} />
        </PressableScale>

        {/* SECTION 2: BENTO WIDGETS & STREAK */}
        <View style={[styles.chapterSection, { marginTop: pt.spacing.sectionGap }]}>
          <SectionHeading
            icon="dish"
            title="Live Craving & Streak Widgets"
            subtitle="Pin your top local matches and 7-day hawker streak straight to your Home Screen."
            theme={pt}
          />
          <WidgetsShowcase theme={pt} />
        </View>

        {/* SECTION 3: GROUP MEAL SQUAD */}
        <View style={[styles.chapterSection, { marginTop: pt.spacing.sectionGap }]}>
          <SectionHeading
            icon="tasteCompare"
            title="Decide faster with Meal Squad"
            subtitle="Combine spice tolerance and dietary filters for up to 6 friends in seconds."
            theme={pt}
          />
          <MealSquadShowcase theme={pt} />
        </View>

        {/* SECTION 4: SMART FOOD NOTES (2x2 GRID) */}
        <View style={[styles.chapterSection, { marginTop: pt.spacing.sectionGap }]}>
          <SectionHeading
            icon="halal"
            title="Smart Food Notes"
            subtitle="Remember halal confirmations, quiet hours, and exact stall order tweaks."
            theme={pt}
          />
          <SmartNotesShowcase theme={pt} />
        </View>

        {/* SECTION 5: FREE vs HUNGRY+ COMPARISON */}
        <View style={[styles.chapterSection, { marginTop: pt.spacing.sectionGap }]}>
          <SectionHeading
            icon="passport"
            title="Free vs Hungry+"
            subtitle="Core dish discovery stays free. Hungry+ supercharges planning, squads, and perks."
            theme={pt}
          />
          <PlanComparisonShowcase theme={pt} />
        </View>

        {/* SECTION 6: 3-UP SEASONAL DROPS + STRICT 20-DISH NOODLE COLLECTION */}
        <View style={[styles.chapterSection, { marginTop: pt.spacing.sectionGap }]}>
          <SectionHeading
            icon="streak"
            title="Monthly Drops & Noodle Mastery"
            subtitle="Claim seasonal Hungry+ crests and Passport stamps every month. The 12 Singapore Noodle costumes stay earned strictly by trying 20 distinct dishes."
            theme={pt}
          />
          <MascotDropsShowcase theme={pt} onOpenWardrobe={onOpenWardrobe} />

          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={
              noodleGridExpanded
                ? "Hide Singapore Noodle Collection 01 checklist"
                : "View Singapore Noodle Collection 01 checklist"
            }
            onPress={() => setNoodleGridExpanded((prev) => !prev)}
            style={[
              styles.noodleToggleBtn,
              {
                backgroundColor: pt.bg.card,
                borderColor: pt.border.hairline,
                borderRadius: pt.radii.card,
              },
            ]}
          >
            <AppText variant="bodySmallBold" style={{ color: pt.text.primary }}>
              {noodleGridExpanded
                ? "Hide 12 Noodle Mastery Costumes"
                : `Preview 12 Noodle Mastery Costumes (${unlockedSlugs.length}/${SINGAPORE_NOODLE_COLLECTION_01.length} unlocked)`}
            </AppText>
            <AppSymbol
              name={noodleGridExpanded ? "chevronUp" : "chevronDown"}
              size={16}
              color={pt.text.secondary}
            />
          </PressableScale>

          {noodleGridExpanded ? (
            <View
              style={[
                styles.noodleCollectionBox,
                {
                  backgroundColor: pt.bg.card,
                  borderColor: pt.border.hairline,
                  borderRadius: pt.radii.card,
                },
              ]}
            >
              <View style={styles.noodleCollectionGrid}>
                {SINGAPORE_NOODLE_COLLECTION_01.map((costume) => {
                  const { count, unlocked } = getCostumeProgress(
                    costume.slug,
                    triedDishIdsByCostume,
                    unlockedSlugs,
                  );
                  const selected = previewCostumeSlug === costume.slug;
                  return (
                    <PressableScale
                      key={costume.slug}
                      onPress={() => {
                        setPreviewCostumeSlug(costume.slug);
                        scrollRef.current?.scrollTo({ y: 0, animated: !reducedMotion });
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`${costume.name} costume preview, ${
                        unlocked ? "Unlocked" : `${count} of ${COSTUME_UNLOCK_TARGET} tried`
                      }`}
                      style={[
                        styles.noodleCostumeTile,
                        {
                          backgroundColor: pt.bg.surface,
                          borderColor: selected ? pt.accent.primary : pt.border.hairline,
                          borderRadius: pt.radii.icon,
                        },
                      ]}
                    >
                      <View
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 24,
                          overflow: "hidden",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <AccessibleImage
                          source={costume.previewImage}
                          style={[styles.noodleTileImage, { transform: [{ scale: 1.18 }] }]}
                          contentFit="contain"
                          decorative
                        />
                      </View>
                      <AppText
                        variant="micro"
                        numberOfLines={1}
                        style={{ color: pt.text.primary, textAlign: "center" }}
                      >
                        {costume.name}
                      </AppText>
                      <AppText
                        variant="micro"
                        style={{
                          color: unlocked ? pt.accent.statusFast : pt.text.muted,
                          textAlign: "center",
                        }}
                      >
                        {unlocked ? "Unlocked" : `${count}/${COSTUME_UNLOCK_TARGET} tried`}
                      </AppText>
                    </PressableScale>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>

        {/* SECTION 7: PICK YOUR PLAN (3-COLUMN) */}
        <View
          style={[styles.chapterSection, { marginTop: pt.spacing.sectionGap }]}
          onLayout={(e) => {
            pricingSectionY.current = e.nativeEvent.layout.y - 24;
          }}
        >
          <View style={[styles.hairlineDivider, { backgroundColor: pt.border.hairline }]} />
          <SectionHeading
            icon="streak"
            title="Pick your plan"
            subtitle="Every plan includes all Hungry+ features and monthly drops."
            theme={pt}
          />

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
                    name={PERK_SYMBOL_MAP[perk.icon] ?? "streak"}
                    size={18}
                    color={pt.accent.primaryText}
                  />
                </View>
                <AppText variant="bodyBold" style={{ color: pt.text.primary, flex: 1 }}>
                  {perk.title}
                </AppText>
              </View>
            ))}
          </View>

          <View style={styles.planGrid} accessibilityRole="radiogroup">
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

          <AppText variant="bodyBold" style={{ color: pt.text.primary, textAlign: "center" }}>
            Cancel anytime in Settings. No fees.
          </AppText>
          <AppText
            variant="bodySmall"
            style={{ color: pt.text.secondary, textAlign: "center", maxWidth: 320 }}
          >
            {isFreeBeta ? (
              <>
                <AppText variant="bodySmallBold" style={{ color: pt.text.primary }}>
                  Free during beta.{" "}
                </AppText>
                {selectedPlanTrialLine}
              </>
            ) : (
              selectedPlanTrialLine
            )}
          </AppText>

          <View style={styles.bottomCtaWrap}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={bottomCtaLabel}
              disabled={isPurchasing}
              haptic
              onPress={() => void handlePrimaryPurchase()}
              style={[
                styles.primaryPillButton,
                { backgroundColor: pt.accent.ctaBg, borderRadius: pt.radii.cta },
              ]}
            >
              {isPurchasing ? (
                <ActivityIndicator color={pt.accent.ctaText} />
              ) : (
                <AppText variant="bodyBold" style={{ color: pt.accent.ctaText }}>
                  {bottomCtaLabel}
                </AppText>
              )}
            </PressableScale>
          </View>

          <View style={styles.footerLinksRow}>
            <Pressable
              onPress={() => void handleRestore()}
              disabled={isRestoring}
              accessibilityRole="button"
              accessibilityLabel="Restore Purchases"
              style={styles.footerLinkBtn}
            >
              <AppText variant="bodySmallBold" style={{ color: pt.text.muted }}>
                {isRestoring ? "Restoring…" : "Restore Purchases"}
              </AppText>
            </Pressable>
            <AppText variant="bodySmall" style={{ color: pt.text.muted }}>
              ·
            </AppText>
            <Pressable
              onPress={() => void openTrustedExternalUrl(termsUrl)}
              accessibilityRole="button"
              accessibilityLabel="Terms"
              style={styles.footerLinkBtn}
            >
              <AppText variant="bodySmallBold" style={{ color: pt.text.muted }}>
                Terms
              </AppText>
            </Pressable>
            <AppText variant="bodySmall" style={{ color: pt.text.muted }}>
              ·
            </AppText>
            <Pressable
              onPress={() => void openTrustedExternalUrl(privacyUrl)}
              accessibilityRole="button"
              accessibilityLabel="Privacy"
              style={styles.footerLinkBtn}
            >
              <AppText variant="bodySmallBold" style={{ color: pt.text.muted }}>
                Privacy
              </AppText>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  );
};

export const HungryPlusPaywallScreen: React.FC<HungryPlusPaywallProps> = (props) => {
  const { colorScheme, palette } = useHungryTheme();
  const pt = getHungryPlusTheme(palette, colorScheme);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: pt.bg.canvas }]} edges={[]}>
      <PaywallBody {...props} />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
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
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  wordmarkRow: {
    alignItems: "center",
    justifyContent: "center",
  },
  notNowButton: {
    minHeight: 44,
    minWidth: 64,
    justifyContent: "center",
    alignItems: "flex-end",
  },
  heroSection: {
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  heroStage: {
    width: 280,
    height: 224,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  heroGlowSvg: {
    position: "absolute",
    top: -10,
  },
  heroCtaWrap: {
    width: "100%",
    maxWidth: 320,
    marginTop: 18,
    marginBottom: 12,
  },
  primaryPillButton: {
    minHeight: 54,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  learnMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 44,
  },
  chapterSection: {
    paddingHorizontal: 20,
    gap: 16,
  },
  chapterHeader: {
    alignItems: "center",
    gap: 8,
  },
  sectionBadge: {
    width: 48,
    height: 48,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  noodleToggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  noodleCollectionBox: {
    borderWidth: 1,
    padding: 14,
  },
  noodleCollectionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  noodleCostumeTile: {
    width: "30.5%",
    borderWidth: 1.5,
    paddingHorizontal: 6,
    paddingVertical: 10,
    alignItems: "center",
    gap: 4,
  },
  noodleTileImage: {
    width: 48,
    height: 48,
  },
  hairlineDivider: {
    height: StyleSheet.hairlineWidth,
    width: "100%",
    marginBottom: 8,
  },
  perkList: {
    gap: 12,
    marginVertical: 4,
  },
  perkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  perkIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  planGrid: {
    flexDirection: "row",
    gap: 8,
    alignItems: "stretch",
  },
  planCardPressable: {
    flex: 1,
  },
  planCardGradientWrap: {
    flex: 1,
    padding: 1.5,
  },
  planCardUnselectedWrap: {
    flex: 1,
  },
  planCardInner: {
    flex: 1,
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 8,
    minHeight: 148,
  },
  planBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 6,
  },
  planBadgeSpacer: {
    height: 22,
    marginBottom: 6,
  },
  bottomCtaWrap: {
    width: "100%",
    marginTop: 4,
  },
  footerLinksRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 4,
  },
  footerLinkBtn: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 6,
  },
});
