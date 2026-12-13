import React, { useMemo } from "react";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { HungryPlusPaywallScreen } from "@/features/paywall/HungryPlusPaywall";
import type { AnalyticsClient } from "@/features/paywall/hungryPlusAnalytics";
import { trackAnalyticsEvent } from "@/lib/analytics";

type Props = NativeStackScreenProps<RootStackParamList, "HungryPlusPaywall">;

const MUNCHY_FALLBACK_IMAGE = require("../../../../assets/rive/munchy_reference_laksa.webp");
const MUNCHY_RIV_SOURCE = require("../../../../assets/rive/munchy.riv");

/**
 * Navigation route wrapper for HungryPlusPaywallScreen.
 * Renders the live Rive Munchy rig with transparent clay fallback.
 */
export function HungryPlusPaywallRouteScreen({ navigation, route }: Props) {
  const source = route.params?.source ?? "settings";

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

  return (
    <HungryPlusPaywallScreen
      source={source}
      isBetaMode={false}
      munchyRivSource={MUNCHY_RIV_SOURCE}
      munchyFallbackImage={MUNCHY_FALLBACK_IMAGE}
      heroCostume={null}
      analyticsClient={analyticsClient}
      onClose={() => navigation.goBack()}
      onSubscribed={() => navigation.goBack()}
    />
  );
}
