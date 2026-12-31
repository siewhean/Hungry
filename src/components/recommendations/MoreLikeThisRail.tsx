import { View, type TextStyle } from "react-native";

import { PagedRailScrollView } from "@/components/discover/home/PagedRailScrollView";
import { railSnapProps } from "@/components/discover/home/homeLayout";
import { AccessibleImage, AppText, PressableScale } from "@/components/ui";
import { formatDishPrice } from "@/features/detail/dishPrice";
import { formatAwayLabel } from "@/features/detail/similarDishes";
import { tapHaptic } from "@/lib/haptics";
import { resolveThumbnailImageUrl, sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";
import { useHungryTheme } from "@/theme";
import type { DishDetail } from "@/types/domain";

const PRICE_FONT: TextStyle = { fontFamily: "Nunito_700Bold", fontVariant: ["tabular-nums"] };
const TILE_WIDTH = 168;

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
  infiniteLoop = false,
  testID,
}: MoreLikeThisRailProps) {
  const { componentRadii, palette, spacing, typography } = useHungryTheme();
  const resolvedWidth = cardWidth ?? TILE_WIDTH;
  if (items.length === 0) return null;
  const hasPhotos = items.some((dish) => sanitizeCatalogImageUrl(dish.imageUrl));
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
        style={{
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderRadius: componentRadii.card,
          borderWidth: 1,
          overflow: "hidden",
          width: resolvedWidth,
        }}
      >
        {imageUrl ? (
          <AccessibleImage
            source={{ uri: imageUrl }}
            contentFit="cover"
            style={{ width: "100%", height: resolvedWidth }}
            decorative
          />
        ) : hasPhotos ? (
          <View
            style={{
              backgroundColor: palette.bgSoft,
              height: resolvedWidth,
              width: "100%",
            }}
          />
        ) : null}
        <View style={{ gap: spacing[1], padding: spacing[3] }}>
          <AppText variant="bodyBold" numberOfLines={1} ellipsizeMode="tail">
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
          <View
            style={{ flexDirection: "row", gap: spacing[2], minHeight: 22, alignItems: "center" }}
          >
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
