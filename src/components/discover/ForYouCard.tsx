import { useLayoutEffect } from "react";
import { Pressable, View } from "react-native";
import { Bookmark, Star, Store } from "@/components/ui/appSymbolIcons";

import { AccessibleImage, AppText, NumericText } from "@/components/ui";
import { useCatalogHomeCardVisibility } from "@/features/discover/catalogHomeVisibility";
import type { ForYouPick } from "@/features/discover/mallMode";
import { useHungryTheme } from "@/theme";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { useRailPress } from "@/components/ui/railPress";

interface ForYouCardProps {
  pick: ForYouPick;
  onPress: () => void;
  onPressIn?: () => void;
  measureCatalogPaint?: boolean;
  /** Set when the card sits in a sideways row: a fixed width, and no review quote so cards match. */
  width?: number;
}

const REVIEW_SNIPPET_LENGTH = 110;

/**
 * A recommendation laid out like a review card: photo, name and price, stall, why it suits
 * this diner, and what another diner said.
 */
export function ForYouCard({
  pick,
  onPress,
  onPressIn,
  width,
  measureCatalogPaint,
}: ForYouCardProps) {
  const { colorScheme, componentRadii, palette, radii, shadows, spacing, typography } =
    useHungryTheme();
  const railPress = useRailPress({ onPress });
  const { dish } = pick;
  const paint = useCatalogHomeCardVisibility(Boolean(measureCatalogPaint) && dish.price > 0);
  const imageUrl = dish.imageUrl;
  const onImageSourceChange = paint?.onImageSourceChange;
  useLayoutEffect(() => {
    onImageSourceChange?.(imageUrl || undefined);
  }, [imageUrl, onImageSourceChange]);
  const review = width ? undefined : dish.reviews.find((item) => item.text.trim().length > 0);
  const snippet = review
    ? review.text.trim().length > REVIEW_SNIPPET_LENGTH
      ? `${review.text.trim().slice(0, REVIEW_SNIPPET_LENGTH).trimEnd()}…`
      : review.text.trim()
    : undefined;

  return (
    <Pressable
      ref={paint?.ref}
      collapsable={!paint}
      onLayout={paint?.onLayout}
      accessibilityRole="button"
      accessibilityLabel={`${dish.name} at ${dish.venueName}${
        pick.matchPercent !== undefined ? `, ${pick.matchPercent} percent match` : ""
      }`}
      {...railPress}
      onPressIn={onPressIn}
      style={[
        shadows.card,
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderRadius: componentRadii.card,
          borderWidth: colorScheme === "dark" ? 0 : 1,
          overflow: "hidden",
          ...(width ? { width } : {}),
        },
      ]}
      testID="for-you-card"
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: palette.bgSoft,
          height: width ? width : 220,
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        {imageUrl ? (
          <AccessibleImage
            key={imageUrl}
            source={{ uri: imageUrl }}
            decorative
            contentFit="cover"
            onDisplay={paint ? () => paint.onImageDisplay(imageUrl) : undefined}
            onError={paint ? () => paint.onImageError(imageUrl) : undefined}
            style={{ height: "100%", width: "100%" }}
          />
        ) : (
          <AppSymbol name="noPhoto" size={width ? 28 : 36} color={palette.textMuted} />
        )}
        {pick.matchPercent !== undefined ? (
          <View
            style={{
              backgroundColor: palette.orangeControl,
              borderRadius: radii.pill,
              left: spacing[3],
              paddingHorizontal: spacing[3],
              paddingVertical: spacing[1],
              position: "absolute",
              top: spacing[3],
            }}
          >
            <AppText variant="bodySmallBold" style={{ color: palette.textOnPrimary }}>
              {pick.matchPercent}% match
            </AppText>
          </View>
        ) : null}
      </View>
      <View
        style={{ gap: width ? spacing[1.5] : spacing[2], padding: width ? spacing[3] : spacing[4] }}
      >
        {width ? (
          <AppText
            variant="bodyBold"
            numberOfLines={2}
            ellipsizeMode="tail"
            style={{ minHeight: typography.bodyBold.lineHeight * 2 }}
          >
            {dish.name}
          </AppText>
        ) : (
          <View style={{ alignItems: "flex-start", flexDirection: "row", gap: spacing[2] }}>
            <AppText variant="h2" numberOfLines={2} style={{ flex: 1 }}>
              {dish.name}
            </AppText>
            {dish.price > 0 ? (
              <NumericText value={`S$${dish.price.toFixed(2)}`} variant="h2" />
            ) : null}
          </View>
        )}
        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
          <AppSymbol name="storefront" fallback={Store} size={15} color={palette.textSecondary} />
          <AppText variant="bodySmall" tone="secondary" numberOfLines={1} style={{ flex: 1 }}>
            {dish.venueName}
            {dish.unitNumber ? ` · ${dish.unitNumber}` : ""}
          </AppText>
        </View>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            flexWrap: "wrap",
            gap: spacing[2],
            minHeight: width ? typography.bodySmallBold.lineHeight : undefined,
          }}
        >
          {width && dish.price > 0 ? (
            <NumericText value={`S$${dish.price.toFixed(2)}`} variant="bodySmallBold" />
          ) : null}
          {dish.reviewCount > 0 ? (
            <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
              <AppSymbol
                name="star.fill"
                fallback={Star}
                filled
                size={15}
                color={palette.starStroke}
              />
              <AppText variant="bodySmallBold">{dish.rating.toFixed(1)}</AppText>
              <AppText variant="bodySmall" tone="secondary">
                ({dish.reviewCount})
              </AppText>
            </View>
          ) : null}
          {dish.savedCount ? (
            <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
              <AppSymbol
                name="bookmark"
                fallback={Bookmark}
                size={14}
                color={palette.textSecondary}
              />
              <AppText variant="bodySmall" tone="secondary">
                {dish.savedCount} saved
              </AppText>
            </View>
          ) : null}
        </View>
        <View
          style={{
            alignSelf: "flex-start",
            backgroundColor: palette.orangeLight,
            borderRadius: radii.pill,
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[1],
          }}
        >
          <AppText variant="micro" style={{ color: palette.accentText }}>
            {pick.reason}
          </AppText>
        </View>
        {snippet ? (
          <View
            style={{
              backgroundColor: palette.surfaceRaised,
              borderRadius: componentRadii.card,
              gap: spacing[1],
              padding: spacing[3],
            }}
          >
            <AppText variant="bodySmall" tone="secondary" numberOfLines={3}>
              {`“${snippet}”`}
            </AppText>
            {review ? (
              <AppText variant="micro" tone="muted">
                {review.authorName}
              </AppText>
            ) : null}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
