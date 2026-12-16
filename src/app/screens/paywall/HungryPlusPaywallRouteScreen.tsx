import React, { useEffect, useMemo, useState } from "react";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { HungryPlusPaywallScreen } from "@/features/paywall/HungryPlusPaywall";
import { HungryPlusWelcomeSplash } from "@/features/paywall/HungryPlusWelcomeSplash";
import type { AnalyticsClient } from "@/features/paywall/hungryPlusAnalytics";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { useHungryPlusStore } from "@/store/useHungryPlusStore";
import { useMascotStore } from "@/store/useMascotStore";

type Props = NativeStackScreenProps<RootStackParamList, "HungryPlusPaywall">;

const MUNCHY_FALLBACK_IMAGE = require("../../../../assets/rive/munchy_reference_laksa.webp");
const MUNCHY_RIV_SOURCE = require("../../../../assets/rive/munchy.riv");

/**
 * Navigation route wrapper for HungryPlusPaywallScreen.
 * Shows HungryPlusWelcomeSplash upon joining and hands off into the 6-step guided tour.
 */
export function HungryPlusPaywallRouteScreen({ navigation, route }: Props) {
  const source = route.params?.source ?? "settings";
  const equippedCostumeSlug = useMascotStore((state) => state.equippedCostumeSlug);
  const startTour = useHungryPlusStore((state) => state.startTour);
  const [showWelcomeSplash, setShowWelcomeSplash] = useState(false);

  const analyticsClient = useMemo<AnalyticsClient>(
    () => ({
      capture(event, properties) {
        trackAnalyticsEvent(
          event as Parameters<typeof trackAnalyticsEvent>[0],
          properties as Parameters<typeof trackAnalyticsEvent>[1],
        );
      },
    }),
    [],
  );

  // Hungry+ has no shipped perk yet, so production builds never show it (featureFlags.ts). A deep
  // link that still lands here goes straight back.
  const paywallEnabled = FEATURE_FLAGS.hungryPlusPaywallEnabled;
  useEffect(() => {
    if (!paywallEnabled && navigation.canGoBack()) navigation.goBack();
  }, [navigation, paywallEnabled]);
  if (!paywallEnabled) return null;

  if (showWelcomeSplash) {
    return (
      <HungryPlusWelcomeSplash
        munchyRivSource={MUNCHY_RIV_SOURCE}
        munchyFallbackImage={MUNCHY_FALLBACK_IMAGE}
        onStartTour={() => {
          startTour();
          navigation.goBack();
        }}
        onFinish={() => navigation.goBack()}
      />
    );
  }

  return (
    <HungryPlusPaywallScreen
      source={source}
      isBetaMode={true}
      munchyRivSource={MUNCHY_RIV_SOURCE}
      munchyFallbackImage={MUNCHY_FALLBACK_IMAGE}
      heroCostumeSlug={equippedCostumeSlug}
      analyticsClient={analyticsClient}
      onClose={() => navigation.goBack()}
      onSubscribed={() => setShowWelcomeSplash(true)}
    />
  );
}
