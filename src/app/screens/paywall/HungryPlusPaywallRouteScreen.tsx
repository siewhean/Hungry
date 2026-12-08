import React, { useMemo } from "react";
import { Image } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { HungryPlusPaywallScreen } from "@/features/paywall/HungryPlusPaywall";
import type { AnalyticsClient } from "@/features/paywall/hungryPlusAnalytics";
import { trackAnalyticsEvent } from "@/lib/analytics";

type Props = NativeStackScreenProps<RootStackParamList, "HungryPlusPaywall">;

const MUNCHY_FALLBACK_IMAGE = require("../../../../assets/munchy-hero-dark.webp");
const MUNCHY_RIV_SOURCE = require("../../../../assets/rive/munchy.riv");
const LAKSA_FRONT_ASSET = require("../../../../assets/rive/costumes/laksa/front.webp");

/**
 * Navigation route wrapper for HungryPlusPaywallScreen.
 * Renders the live Rive Munchy rig with the Laksa costume and clay fallback.
 */
export function HungryPlusPaywallRouteScreen({ navigation, route }: Props) {
  const source = route.params?.source ?? "settings";
  const heroCostume = useMemo(() => {
    const resolved = Image.resolveAssetSource(LAKSA_FRONT_ASSET);
    return resolved?.uri ? { slug: "laksa", frontUrl: resolved.uri } : undefined;
  }, []);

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
      isBetaMode={true}
      munchyRivSource={MUNCHY_RIV_SOURCE}
      munchyFallbackImage={MUNCHY_FALLBACK_IMAGE}
      heroCostume={heroCostume}
      analyticsClient={analyticsClient}
      onClose={() => navigation.goBack()}
      onSubscribed={() => navigation.goBack()}
    />
  );
}
