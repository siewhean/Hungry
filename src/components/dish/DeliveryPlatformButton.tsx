import { StyleSheet, View } from "react-native";

import { OpenExternalSymbol } from "./dishSymbols";
import { BRAND_COLORS } from "@/constants/brandColors";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { openTrustedDeliveryUrl } from "@/lib/security/safeLinking";
import type { DeliveryLink } from "@/types/domain";
import { useHungryTheme } from "@/theme";
import { AppText, Chip } from "../ui";
import { DeliveryBrandLogo, hasDeliveryBrandLogo } from "./DeliveryBrandLogo";

interface DeliveryPlatformButtonProps {
  link: DeliveryLink;
  dishId?: string;
  venueId?: string;
}

const BRANDS: Record<string, { label: string; color: string }> = {
  grabfood: { label: "GrabFood", color: BRAND_COLORS.grab },
  foodpanda: { label: "Foodpanda", color: BRAND_COLORS.foodpanda },
  deliveroo: { label: "Deliveroo", color: BRAND_COLORS.deliveroo },
};

export function DeliveryPlatformButton({ link, dishId, venueId }: DeliveryPlatformButtonProps) {
  const { palette } = useHungryTheme();
  const brand = BRANDS[link.platform];
  const label = brand?.label ?? link.platform;

  const handlePress = async () => {
    trackAnalyticsEvent("delivery_link_tapped", {
      dish_id: dishId,
      venue_id: venueId,
      platform: link.platform,
    });

    await openTrustedDeliveryUrl(link.platform, link.nativeUrl, link.webUrl);
  };

  return (
    <Chip
      label={label}
      accessibilityLabel={`Order on ${label}`}
      leftIcon={
        hasDeliveryBrandLogo(link.platform) ? (
          <DeliveryBrandLogo
            platform={link.platform}
            color={brand?.color ?? palette.text}
            size={16}
          />
        ) : (
          <View style={[styles.dot, { backgroundColor: brand?.color ?? palette.textMuted }]} />
        )
      }
      rightIcon={<OpenExternalSymbol size={14} color={palette.textSecondary} />}
      onPress={() => void handlePress()}
    />
  );
}

const styles = StyleSheet.create({
  dot: {
    borderRadius: 5,
    height: 10,
    width: 10,
  },
});

/** Delivery apps as quiet chips, with the reminder that their prices are not the counter's. */
export function DeliveryButtonRow({
  links,
  dishId,
  venueId,
}: {
  links: DeliveryLink[];
  dishId?: string;
  venueId?: string;
}) {
  const { spacing } = useHungryTheme();
  if (links.length === 0) return null;
  return (
    <View style={{ gap: spacing[2] }}>
      <View style={{ columnGap: spacing[2], flexDirection: "row", flexWrap: "wrap" }}>
        {links.map((link) => (
          <DeliveryPlatformButton
            key={`${link.platform}:${link.webUrl}`}
            link={link}
            dishId={dishId}
            venueId={venueId}
          />
        ))}
      </View>
      <AppText variant="micro" tone="secondary">
        Delivery prices may be higher than at the stall.
      </AppText>
    </View>
  );
}
