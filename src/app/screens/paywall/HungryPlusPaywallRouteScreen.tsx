import React, { useEffect, useMemo } from "react";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { HungryPlusPaywallScreen } from "@/features/paywall/HungryPlusPaywall";
import type { AnalyticsClient } from "@/features/paywall/hungryPlusAnalytics";
import { trackAnalyticsEvent } from "@/lib/analytics";

type Props = NativeStackScreenProps<RootStackParamList, "HungryPlusPaywall">;

const MUNCHY_FALLBACK_IMAGE = require("../../../../assets/rive/munchy_reference_laksa.webp");
const MUNCHY_RIV_SOURCE = require("../../../../assets/rive/munchy.riv");

/**
 * No Hungry+ perk ships yet, so the paywall runs in beta mode: "coming soon", nothing for sale
 * and no store calls. Turn this off only in the release that ships a perk and its store products.
 */
const HUNGRY_PLUS_BETA = true;

/**
 * Navigation route wrapper for HungryPlusPaywallScreen.
 * Renders the live Rive Munchy rig with transparent clay fallback.
 */
export function HungryPlusPaywallRouteScreen({ navigation, route }: Props) {
  const source = route.params?.source ?? "settings";
  const enabled = FEATURE_FLAGS.hungryPlusPaywallEnabled;

  // A deep link or stale navigation state can still reach this route when the flag is off.
  useEffect(() => {
    if (!enabled && navigation.canGoBack()) navigation.goBack();
  }, [enabled, navigation]);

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

  if (!enabled) return null;

  return (
    <HungryPlusPaywallScreen
      source={source}
      isBetaMode={HUNGRY_PLUS_BETA}
      munchyRivSource={MUNCHY_RIV_SOURCE}
      munchyFallbackImage={MUNCHY_FALLBACK_IMAGE}
      heroCostume={null}
      analyticsClient={analyticsClient}
      onClose={() => navigation.goBack()}
      onSubscribed={() => navigation.goBack()}
    />
  );
}
