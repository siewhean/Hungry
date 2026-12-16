import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ImageSourcePropType,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { StandardText as Text } from "@/components/ui/AppText";
import { WEB_LINKS } from "@/constants/links";
import { confirmHaptic, tapHaptic } from "@/lib/haptics";
import { openTrustedExternalUrl } from "@/lib/security/safeLinking";
import { useHungryTheme } from "@/theme";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle, Defs, RadialGradient as SvgRadialGradient, Stop } from "react-native-svg";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AnalyticsClient, createPaywallAnalytics } from "./hungryPlusAnalytics";
import {
  getPlanPriceLine,
  getPurchaseButtonLabel,
  getRenewalTerms,
  HUNGRY_PLUS_PERKS,
  HUNGRY_PLUS_STORE_COPY,
  HungryPlusPlan,
  PlanId,
} from "./hungryPlusCatalog";
import { getHungryPlusTheme, HungryPlusTheme } from "./hungryPlusTokens";
import {
  COSTUME_UNLOCK_TARGET,
  NOODLE_COSTUME_BY_SLUG,
  SINGAPORE_NOODLE_COLLECTION_01,
} from "./munchyCostumes";
import type { NoodleCostumeSlug } from "./munchyCostumeMeta";
import { MunchyCostume, MunchyMascot, MunchyMood } from "./MunchyMascot";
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
  /**
   * Beta: Hungry+ is "coming soon". Nothing is sold, the store is never called and the only
   * action closes the screen. Off: the store plans, purchase and restore are shown.
   */
  isBetaMode?: boolean;
  /** Optional PostHog client instance */
  analyticsClient?: AnalyticsClient | null;
  termsUrl?: string;
  privacyUrl?: string;
  onClose: () => void;
  /** Called after a purchase or restore makes Hungry+ active; planId is null when unknown. */
  onSubscribed?: (planId: PlanId | null) => void;
}

const SpringPillButton: React.FC<{
  label: string;
  theme: HungryPlusTheme;
  reducedMotion?: boolean;
  loading?: boolean;
  disabled?: boolean;
  variant?: "primary" | "secondary";
  testID?: string;
  onPress: () => void;
}> = ({
  label,
  theme,
  reducedMotion = false,
  loading = false,
  disabled = false,
  variant = "primary",
  testID,
  onPress,
}) => {
  const scale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  const inactive = loading || disabled;
  const primary = variant === "primary";

  return (
    <Pressable
      onPressIn={() => {
        if (!reducedMotion && !inactive) {
          scale.value = withSpring(0.97, { damping: 20, stiffness: 380 });
        }
      }}
      onPressOut={() => {
        if (!reducedMotion) {
          scale.value = withSpring(1, { damping: 20, stiffness: 320 });
        }
      }}
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      testID={testID}
    >
      <Animated.View
        style={[
          styles.primaryCta,
          primary
            ? { backgroundColor: theme.accent.ctaBg }
            : {
                backgroundColor: theme.bg.surface,
                borderColor: theme.border.subtle,
                borderWidth: 1,
              },
          { borderRadius: theme.radii.cta, opacity: disabled && !loading ? 0.5 : 1 },
          animStyle,
        ]}
      >
        {loading ? (
          <ActivityIndicator color={primary ? theme.accent.ctaText : theme.text.primary} />
        ) : (
          <Text
            style={[
              styles.primaryCtaText,
              {
                color: primary ? theme.accent.ctaText : theme.text.primary,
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

const FooterLink: React.FC<{
  label: string;
  theme: HungryPlusTheme;
  role: "link" | "button";
  disabled?: boolean;
  onPress: () => void;
}> = ({ label, theme, role, disabled = false, onPress }) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    accessibilityRole={role}
    accessibilityState={{ disabled }}
    style={styles.footerLinkTarget}
  >
    <Text
      style={[
        styles.footerLink,
        { color: theme.text.secondary, fontFamily: theme.typography.bodySemiFont },
      ]}
    >
      {label}
    </Text>
  </Pressable>
);

const PlanCard: React.FC<{
  plan: HungryPlusPlan;
  selected: boolean;
  stacked: boolean;
  theme: HungryPlusTheme;
  onSelect: (plan: HungryPlusPlan) => void;
}> = ({ plan, selected, stacked, theme, onSelect }) => {
  const billedLabel =
    plan.period === null ? `${plan.priceString} once` : `${plan.priceString} per ${plan.period}`;
  return (
    <Pressable
      onPress={() => onSelect(plan)}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${plan.label}, ${billedLabel}${plan.badgeText ? `, ${plan.badgeText}` : ""}`}
      testID={`hungry-plus-plan-${plan.id}`}
      style={[
        stacked ? styles.planCardStacked : styles.planCardPressable,
        {
          backgroundColor: selected ? theme.bg.surface : theme.bg.card,
          borderColor: selected ? theme.accent.primary : theme.border.subtle,
          borderRadius: theme.radii.card,
          borderWidth: selected ? 2 : 1,
        },
      ]}
    >
      <View style={[styles.planCardInner, stacked ? styles.planCardInnerStacked : null]}>
        <Text
          style={[
            styles.planLabel,
            {
              color: selected ? theme.accent.text : theme.text.secondary,
              fontFamily: theme.typography.bodyBoldFont,
            },
          ]}
        >
          {plan.label}
        </Text>
        {/* The billed amount is the most prominent price; a per-month figure stays smaller. */}
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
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
            { color: theme.text.secondary, fontFamily: theme.typography.bodyFont },
          ]}
        >
          {plan.period === "year" ? `per year · ${plan.billingSubtitle}` : plan.billingSubtitle}
        </Text>
        {plan.badgeText ? (
          <View
            style={[
              styles.planBadge,
              {
                backgroundColor: plan.isRecommended ? theme.accent.primarySoft : theme.bg.cardAlt,
              },
            ]}
          >
            <Text
              style={[
                styles.planBadgeText,
                {
                  color: plan.isRecommended ? theme.accent.text : theme.text.secondary,
                  fontFamily: theme.typography.bodyBoldFont,
                },
              ]}
            >
              {plan.badgeText}
            </Text>
          </View>
        ) : null}
      </View>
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
  const { width, fontScale } = useWindowDimensions();
  // Three plan cards side by side only fit on a wide screen at a normal text size.
  const stackPlans = width < 390 || fontScale > 1.2;
  const [previewCostumeSlug, setPreviewCostumeSlug] = useState<NoodleCostumeSlug | null>(null);

  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const [headerHeight, setHeaderHeight] = useState(insets.top + 56);
  const pricingSectionY = useRef<number>(0);
  const pricingSeen = useRef(false);

  const [selectedPlanId, setSelectedPlanId] = useState<PlanId>("yearly");
  const [heroMood, setHeroMood] = useState<MunchyMood>("happy");

  const analytics = useMemo(() => createPaywallAnalytics(analyticsClient), [analyticsClient]);

  // Beta sells nothing, so the store is not touched at all.
  const billingLive = !isBetaMode;
  const {
    plans,
    isLoadingOfferings,
    isStoreReady,
    isPurchasing,
    isRestoring,
    hasHungryPlus,
    errorMessage,
    purchasePlan,
    restorePurchases,
    manageSubscription,
  } = useHungryPlusPurchases({ enabled: billingLive });
  const isBusy = isPurchasing || isRestoring;

  useEffect(() => {
    analytics.trackViewed({
      source,
      costumeSlug: heroCostume?.slug,
    });
  }, [analytics, heroCostume?.slug, source]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (pricingSeen.current || pricingSectionY.current <= 0) return;
      const { contentOffset, layoutMeasurement } = event.nativeEvent;
      if (contentOffset.y + layoutMeasurement.height >= pricingSectionY.current) {
        pricingSeen.current = true;
        analytics.trackSectionScrolled("pricing", source);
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
    if (!billingLive || isBusy || !isStoreReady) return;
    tapHaptic();
    analytics.trackPurchaseStarted(selectedPlanId, source);

    const outcome = await purchasePlan(selectedPlanId);
    if (outcome.ignored) return;
    if (outcome.success) {
      confirmHaptic();
      analytics.trackPurchaseSucceeded(selectedPlanId, source);
      onSubscribed?.(selectedPlanId);
      return;
    }
    if (outcome.pending) {
      analytics.trackPurchaseFailed(selectedPlanId, "pending", false);
      Alert.alert("Purchase pending", HUNGRY_PLUS_STORE_COPY.purchasePending);
      return;
    }

    analytics.trackPurchaseFailed(
      selectedPlanId,
      outcome.cancelled ? "cancelled" : "error",
      Boolean(outcome.cancelled),
    );
    if (!outcome.cancelled && outcome.errorMessage) {
      Alert.alert("Purchase didn't go through", outcome.errorMessage);
    }
  }, [
    analytics,
    billingLive,
    isBusy,
    isStoreReady,
    onSubscribed,
    purchasePlan,
    selectedPlanId,
    source,
  ]);

  const handleRestore = useCallback(async () => {
    if (isBusy) return;
    tapHaptic();
    const outcome = await restorePurchases();
    if (outcome.status === "ignored") return;
    analytics.trackRestored(outcome.status === "restored");
    if (outcome.status === "restored") {
      Alert.alert("Hungry+ restored", "Welcome back! Your membership is active.");
      onSubscribed?.(outcome.planId);
    } else if (outcome.status === "none") {
      Alert.alert("No purchase found", HUNGRY_PLUS_STORE_COPY.restoreNone);
    } else {
      Alert.alert("Couldn't restore purchases", outcome.errorMessage);
    }
  }, [analytics, isBusy, onSubscribed, restorePurchases]);

  const handleDismiss = useCallback(() => {
    analytics.trackDismissed(source);
    onClose();
  }, [analytics, onClose, source]);

  const scrollToPricing = useCallback(() => {
    scrollRef.current?.scrollTo({
      // Land the section just under the translucent header, not behind it.
      y: Math.max(0, pricingSectionY.current - headerHeight - 12),
      animated: !reducedMotion,
    });
  }, [headerHeight, reducedMotion]);

  const selectedPlan =
    plans.find((p) => p.id === selectedPlanId) ?? plans.find((p) => p.id === "yearly") ?? plans[0];
  const showPricing = billingLive && !hasHungryPlus;

  const heroTitle = isBetaMode
    ? "Hungry+ is coming soon"
    : hasHungryPlus
      ? "You're a Hungry+ member"
      : "Hungry+";
  const heroBody = isBetaMode
    ? "We're still building Hungry+. Nothing is for sale yet, and everything in Hungry today stays free."
    : hasHungryPlus
      ? "Thanks for supporting Hungry. You can change or cancel your plan in your store account."
      : "Support Hungry with a Hungry+ membership.";

  return (
    <View style={[styles.root, { backgroundColor: pt.bg.canvas }]}>
      {/* Sticky Translucent Header */}
      <BlurView
        intensity={pt.isDark ? 55 : 75}
        tint={pt.isDark ? "dark" : "light"}
        onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}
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
          accessibilityRole="header"
          style={[
            styles.wordmark,
            { color: pt.accent.text, fontFamily: pt.typography.displayFont },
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
        {/* HERO */}
        <LinearGradient
          colors={[pt.bg.heroCardGradient[0], pt.bg.canvas]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={[styles.heroSection, { paddingTop: headerHeight + 8 }]}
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
            <MunchyMascot
              rivSource={munchyRivSource}
              fallbackImage={munchyFallbackImage}
              mood={heroMood}
              costume={heroCostume}
              costumeSlug={previewCostumeSlug}
              size={220}
              accessibilityLabel={
                previewCostumeSlug
                  ? `Munchy wearing the ${NOODLE_COSTUME_BY_SLUG[previewCostumeSlug].name} outfit`
                  : "Munchy"
              }
              onPress={handleMascotPress}
            />
          </View>

          {/* Outfit try-on: costumes are free and earned by trying dishes, never sold here. */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tryOnStrip}
            testID="hungry-plus-costume-tryon-strip"
          >
            {[{ slug: null, name: "Classic" } as const, ...SINGAPORE_NOODLE_COLLECTION_01].map(
              (costume) => {
                const selected = previewCostumeSlug === costume.slug;
                return (
                  <Pressable
                    key={costume.slug ?? "classic"}
                    onPress={() => {
                      tapHaptic();
                      setPreviewCostumeSlug(costume.slug);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Try the ${costume.name} outfit on Munchy`}
                    accessibilityState={{ selected }}
                    style={[
                      styles.tryOnChip,
                      {
                        borderColor: selected ? pt.accent.primary : pt.border.subtle,
                        backgroundColor: selected ? pt.accent.primarySoft : pt.bg.surface,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: selected ? pt.accent.text : pt.text.secondary,
                        fontFamily: pt.typography.bodySemiFont,
                        fontSize: 13,
                      }}
                    >
                      {costume.name}
                    </Text>
                  </Pressable>
                );
              },
            )}
          </ScrollView>
          <Text
            style={[
              styles.outfitNote,
              { color: pt.text.secondary, fontFamily: pt.typography.bodyFont },
            ]}
          >
            Munchy outfits are free for everyone: try {COSTUME_UNLOCK_TARGET} different dishes of a
            kind to unlock one.
          </Text>

          <Text
            accessibilityRole="header"
            style={[
              styles.heroTitle,
              { color: pt.text.primary, fontFamily: pt.typography.displayFont },
            ]}
          >
            {heroTitle}
          </Text>
          <Text
            style={[
              styles.heroSubtitle,
              { color: pt.text.secondary, fontFamily: pt.typography.bodyFont },
            ]}
          >
            {heroBody}
          </Text>

          <View style={styles.heroCtaWrap}>
            {isBetaMode ? (
              // Beta never purchases: the only action takes people back to the app.
              <SpringPillButton
                label="Back to Hungry"
                theme={pt}
                reducedMotion={reducedMotion}
                testID="hungry-plus-beta-close"
                onPress={handleDismiss}
              />
            ) : hasHungryPlus ? (
              <>
                <SpringPillButton
                  label="Manage subscription"
                  theme={pt}
                  reducedMotion={reducedMotion}
                  onPress={() => void manageSubscription()}
                />
                <SpringPillButton
                  label="Done"
                  theme={pt}
                  variant="secondary"
                  reducedMotion={reducedMotion}
                  onPress={handleDismiss}
                />
              </>
            ) : (
              <SpringPillButton
                label="See plans"
                theme={pt}
                reducedMotion={reducedMotion}
                onPress={scrollToPricing}
              />
            )}
          </View>
        </LinearGradient>

        {showPricing ? (
          <View
            style={[styles.chapterSection, { paddingBottom: pt.spacing.sectionGap }]}
            onLayout={(e) => {
              pricingSectionY.current = e.nativeEvent.layout.y;
            }}
          >
            <View style={[styles.hairlineDivider, { backgroundColor: pt.border.hairline }]} />
            <Text
              accessibilityRole="header"
              style={[
                styles.chapterTitle,
                { color: pt.text.primary, fontFamily: pt.typography.displayFont },
              ]}
            >
              Pick your plan
            </Text>

            {HUNGRY_PLUS_PERKS.length > 0 ? (
              <View style={styles.perkList}>
                {HUNGRY_PLUS_PERKS.map((perk) => (
                  <View key={perk.id} style={styles.perkRow}>
                    <AppSymbol name="selected" size={18} color={pt.accent.text} />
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
            ) : null}

            {isLoadingOfferings ? (
              <View style={styles.storeStatus} accessibilityLiveRegion="polite">
                <ActivityIndicator color={pt.accent.primary} />
                <Text style={{ color: pt.text.secondary, fontFamily: pt.typography.bodyFont }}>
                  Loading plans…
                </Text>
              </View>
            ) : isStoreReady ? (
              <View
                accessibilityRole="radiogroup"
                style={[styles.planGrid, stackPlans ? styles.planGridStacked : null]}
              >
                {plans.map((plan) => (
                  <PlanCard
                    key={plan.id}
                    plan={plan}
                    selected={plan.id === selectedPlanId}
                    stacked={stackPlans}
                    theme={pt}
                    onSelect={handleSelectPlan}
                  />
                ))}
              </View>
            ) : (
              <Text
                accessibilityRole="alert"
                style={[
                  styles.storeStatusText,
                  { color: pt.text.secondary, fontFamily: pt.typography.bodyFont },
                ]}
              >
                {errorMessage}
              </Text>
            )}

            {isStoreReady && selectedPlan ? (
              <>
                <Text
                  style={[
                    styles.reassuranceBold,
                    { color: pt.text.primary, fontFamily: pt.typography.bodyBoldFont },
                  ]}
                >
                  {getPlanPriceLine(selectedPlan)}
                </Text>
                <View style={styles.bottomCtaWrap}>
                  <SpringPillButton
                    label={getPurchaseButtonLabel(selectedPlan)}
                    theme={pt}
                    reducedMotion={reducedMotion}
                    loading={isPurchasing}
                    disabled={isRestoring}
                    testID="hungry-plus-purchase"
                    onPress={() => void handlePrimaryPurchase()}
                  />
                </View>
                <Text
                  style={[
                    styles.renewalTerms,
                    { color: pt.text.secondary, fontFamily: pt.typography.bodyFont },
                  ]}
                >
                  {getRenewalTerms(selectedPlan)}
                </Text>
              </>
            ) : null}

            <View style={styles.footerLinksRow}>
              <FooterLink
                label={isRestoring ? "Restoring…" : "Restore purchases"}
                theme={pt}
                role="button"
                disabled={isBusy}
                onPress={() => void handleRestore()}
              />
              <FooterLink
                label="Terms"
                theme={pt}
                role="link"
                onPress={() => void openTrustedExternalUrl(termsUrl)}
              />
              <FooterLink
                label="Privacy"
                theme={pt}
                role="link"
                onPress={() => void openTrustedExternalUrl(privacyUrl)}
              />
            </View>
          </View>
        ) : (
          <View style={[styles.footerLinksRow, styles.betaFooter]}>
            <FooterLink
              label="Terms"
              theme={pt}
              role="link"
              onPress={() => void openTrustedExternalUrl(termsUrl)}
            />
            <FooterLink
              label="Privacy"
              theme={pt}
              role="link"
              onPress={() => void openTrustedExternalUrl(privacyUrl)}
            />
          </View>
        )}
      </ScrollView>
    </View>
  );
};

export const HungryPlusPaywallScreen: React.FC<HungryPlusPaywallProps> = (props) => {
  const { palette } = useHungryTheme();
  // The paywall pads itself for the notch and home indicator (useSafeAreaInsets), so this wrapper
  // is a plain View that only supplies the background.
  return (
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      <HungryPlusPaywall {...props} />
    </View>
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
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerSideLeft: {
    width: 72,
    minHeight: 44,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  headerSideRight: {
    width: 72,
    minHeight: 44,
    alignItems: "flex-end",
    justifyContent: "center",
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
  tryOnStrip: {
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  tryOnChip: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  outfitNote: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    marginBottom: 20,
    maxWidth: 320,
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
    maxWidth: 320,
  },
  heroCtaWrap: {
    width: "100%",
    gap: 10,
  },
  primaryCta: {
    width: "100%",
    minHeight: 56,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryCtaText: {
    fontSize: 17,
    letterSpacing: -0.2,
    textAlign: "center",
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
  chapterTitle: {
    fontSize: 26,
    letterSpacing: -0.5,
    textAlign: "center",
    marginBottom: 16,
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
  perkText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
  },
  storeStatus: {
    alignItems: "center",
    gap: 8,
    paddingVertical: 24,
  },
  storeStatusText: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    paddingVertical: 16,
  },
  planGrid: {
    width: "100%",
    flexDirection: "row",
    gap: 10,
    marginBottom: 20,
  },
  planGridStacked: {
    flexDirection: "column",
  },
  planCardPressable: {
    flex: 1,
  },
  planCardStacked: {
    width: "100%",
  },
  planCardInner: {
    paddingVertical: 16,
    paddingHorizontal: 8,
    alignItems: "center",
    minHeight: 150,
    justifyContent: "center",
    gap: 2,
  },
  planCardInnerStacked: {
    minHeight: 0,
    paddingHorizontal: 16,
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
    fontSize: 12,
    textAlign: "center",
  },
  planBadge: {
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  planBadgeText: {
    fontSize: 12,
  },
  reassuranceBold: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    marginBottom: 8,
  },
  bottomCtaWrap: {
    width: "100%",
    marginTop: 8,
    marginBottom: 12,
  },
  renewalTerms: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
    marginBottom: 12,
  },
  footerLinksRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  betaFooter: {
    paddingTop: 8,
  },
  footerLinkTarget: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  footerLink: {
    fontSize: 13,
  },
});
