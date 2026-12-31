import { View, useWindowDimensions, type TextStyle } from "react-native";

import { PagedRailScrollView } from "@/components/discover/home/PagedRailScrollView";
import { useDiscoverCardChrome } from "@/components/discover/home/homeCardChrome";
import {
  discoverRailCardWidth,
  discoverRailImageHeight,
  railSnapProps,
} from "@/components/discover/home/homeLayout";
import { NoDishPhoto } from "@/components/dish/NoDishPhoto";
import { StallLogoMark } from "@/components/stall/StallLogoMark";
import { AccessibleImage, AppText, PressableScale } from "@/components/ui";
import { formatDishPrice } from "@/features/detail/dishPrice";
import { formatAwayLabel } from "@/features/detail/similarDishes";
import { tapHaptic } from "@/lib/haptics";
import { resolveThumbnailImageUrl } from "@/lib/services/catalog/media";
import { useHungryTheme } from "@/theme";
import type { DishDetail } from "@/types/domain";

const PRICE_FONT: TextStyle = { fontFamily: "Nunito_700Bold", fontVariant: ["tabular-nums"] };

interface MoreLikeThisRailProps {
  title: string;
  /** One line under the title saying why these are here. */
  subtitle?: string;
  items: readonly DishDetail[];
  /** "dish": the dish leads, its stall underneath. "stall": the stall leads, "Try the <dish>". */
  mode: "dish" | "stall";
  cardWidth?: number;
  venueNameOf: (dish: DishDetail) => string | undefined;
  onOpen: (dish: DishDetail, position: number) => void;
  infiniteLoop?: boolean;
  testID?: string;
}

/** A sideways rail of dishes or stalls that taste like the one on screen. Hidden when empty. */
export function MoreLikeThisRail({
  title,
  subtitle,
  items,
  mode,
  cardWidth,
  venueNameOf,
  onOpen,
  testID,
}: MoreLikeThisRailProps) {
  const { palette, spacing, typography } = useHungryTheme();
  const { width: screenWidth } = useWindowDimensions();
  const chrome = useDiscoverCardChrome();
  const resolvedWidth = cardWidth ?? discoverRailCardWidth(screenWidth);
  const imageHeight = discoverRailImageHeight(resolvedWidth);
  const bodyMinHeight =
    spacing[3] * 2 +
    typography.bodyBold.lineHeight +
    spacing[1] +
    typography.bodySmall.lineHeight +
    spacing[1] * 2 +
    typography.price.lineHeight;

  if (items.length === 0) return null;

  const renderTile = (dish: DishDetail, position: number) => {
    const venueName = venueNameOf(dish);
    const imageUrl = resolveThumbnailImageUrl(dish.imageUrl);
    const heading = mode === "stall" ? (venueName ?? dish.name) : dish.name;
    const detail = mode === "stall" ? `Try the ${dish.name}` : venueName;
    const away = formatAwayLabel(dish.distanceMeters);
    const price = formatDishPrice(dish);
    const label = [`Open ${heading}`, detail, price, away].filter(Boolean).join(", ");
    return (
      <PressableScale
        key={dish.id}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => {
          tapHaptic();
          onOpen(dish, position);
        }}
        style={chrome.biteCardShell(resolvedWidth)}
      >
        {imageUrl ? (
          <AccessibleImage
            source={{ uri: imageUrl }}
            contentFit="cover"
            style={{ width: "100%", height: imageHeight }}
            decorative
          />
        ) : mode === "stall" ? (
          <View
            style={{
              alignItems: "center",
              backgroundColor: palette.bgSoft,
              height: imageHeight,
              justifyContent: "center",
              width: "100%",
            }}
          >
            <StallLogoMark borderWidth={2} name={heading} size={56} />
          </View>
        ) : (
          <NoDishPhoto dishName={dish.name} style={{ width: "100%", height: imageHeight }} />
        )}
        <View
          style={{
            flex: 1,
            justifyContent: "space-between",
            minHeight: bodyMinHeight,
            padding: spacing[3],
          }}
        >
          <View style={{ gap: spacing[1] }}>
            <AppText variant="bodyBold" numberOfLines={1}>
              {heading}
            </AppText>
            <AppText
              variant="bodySmall"
              tone="secondary"
              numberOfLines={1}
              ellipsizeMode="tail"
              style={{ minHeight: typography.bodySmall.lineHeight }}
            >
              {detail || " "}
            </AppText>
          </View>
          <View style={chrome.biteCardPriceRow}>
            {price ? (
              <AppText variant="price" style={[PRICE_FONT, { color: palette.text }]}>
                {price}
              </AppText>
            ) : null}
            {away ? (
              <AppText variant="micro" tone="muted" style={{ alignSelf: "center" }}>
                {away}
              </AppText>
            ) : null}
          </View>
        </View>
      </PressableScale>
    );
  };
  return (
    <View style={{ gap: spacing[2] }} testID={testID}>
      <View style={{ gap: spacing[1] }}>
        <AppText variant="h2" accessibilityRole="header" numberOfLines={1} ellipsizeMode="tail">
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="bodySmall" tone="secondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <PagedRailScrollView
        items={items}
        initialCount={8}
        getItemKey={(item) => item.id}
        resetKey={title}
        wrapAround
        wrapDividerLabel="Start"
        style={{ marginHorizontal: -spacing[4] }}
        contentContainerStyle={{ gap: spacing[3], paddingHorizontal: spacing[4] }}
        {...railSnapProps(resolvedWidth, spacing[3])}
        renderItem={renderTile}
      />
    </View>
  );
}
