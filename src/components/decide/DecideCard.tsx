import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import { StallLogoMark } from "@/components/stall/StallLogoMark";
import { AccessibleImage, AppText } from "@/components/ui";
import type { DishDetail } from "@/types/domain";
import { useHungryTheme } from "@/theme";

/** What one card in the Decide for me deck shows. */
export interface DecideCardModel {
  dish: DishDetail;
  /** Why it was picked ("Like the chicken rice you saved"); see decideReasonChip. */
  reason: string;
  tags: { price: string; walk?: string; third?: string };
  stallName: string;
  /** The stall's logo, for the no-photo card; initials are drawn without one. */
  logoUrl?: string;
}

/** The share of a no-photo card its band takes; the words get the rest. */
const NO_PHOTO_BAND_SHARE = 0.44;
const SHORT_NO_PHOTO_BAND_SHARE = 0.28;
/** Below this the card has room for a smaller dish name only. */
const SHORT_CARD_HEIGHT = 360;

/** What a screen reader says for a card: dish, stall, reason and the tags. */
export function decideCardLabel(card: DecideCardModel): string {
  return [
    `${card.dish.name} at ${card.stallName}`,
    card.reason,
    card.tags.price,
    card.tags.walk,
    card.tags.third,
  ]
    .filter(Boolean)
    .join(". ");
}

/** True while a dish has a photo that has not failed to load. */
export function useDishPhoto(dish: DishDetail) {
  const [failedUrl, setFailedUrl] = useState<string>();
  return {
    hasPhoto: Boolean(dish.imageUrl) && failedUrl !== dish.imageUrl,
    onPhotoError: () => setFailedUrl(dish.imageUrl),
  };
}

/** The soft orange band most cards carry, since most dishes have no photo: whose food it is. */
export function DecideNoPhotoBand({
  stallName,
  logoUrl,
  height,
  logoSize = 72,
  padding,
}: {
  stallName: string;
  logoUrl?: string;
  height: number;
  logoSize?: number;
  padding?: number;
}) {
  const { palette, spacing } = useHungryTheme();
  return (
    <View
      style={{
        alignItems: "flex-end",
        backgroundColor: palette.orangeLight,
        flexDirection: "row",
        height,
        justifyContent: "space-between",
        padding: padding ?? spacing[5],
      }}
      testID="decide-no-photo"
    >
      <StallLogoMark logoUrl={logoUrl} name={stallName} size={logoSize} borderWidth={2} />
      <AppText variant="micro" tone="secondary">
        No photo yet
      </AppText>
    </View>
  );
}

function PlainTag({ label }: { label: string }) {
  const { palette, radii, spacing } = useHungryTheme();
  return (
    <View
      style={{
        backgroundColor: palette.bgSoft,
        borderRadius: radii.pill,
        paddingHorizontal: spacing[3],
        paddingVertical: spacing[1],
      }}
    >
      <AppText variant="bodySmallBold" numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

/** A card with no photo is about the words: why, the dish, the stall, then the facts. */
function DecideTextCard({
  card,
  width,
  height,
}: {
  card: DecideCardModel;
  width: number;
  height: number;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const { dish, reason, stallName, tags } = card;
  const isShort = height < SHORT_CARD_HEIGHT;
  return (
    <View
      style={{
        backgroundColor: palette.surface,
        borderColor: palette.border,
        borderRadius: radii.xl,
        borderWidth: 1,
        height,
        overflow: "hidden",
        width,
      }}
    >
      <DecideNoPhotoBand
        stallName={stallName}
        logoUrl={card.logoUrl}
        height={Math.round(height * (isShort ? SHORT_NO_PHOTO_BAND_SHARE : NO_PHOTO_BAND_SHARE))}
        logoSize={isShort ? 44 : 72}
        padding={isShort ? spacing[4] : spacing[5]}
      />
      <View
        style={{
          flex: 1,
          justifyContent: "space-between",
          padding: isShort ? spacing[4] : spacing[5],
        }}
      >
        <View style={{ flexShrink: 1, gap: spacing[1] }}>
          <AppText
            variant="bodySmallBold"
            numberOfLines={isShort ? 1 : 2}
            style={{ color: palette.orangeText }}
          >
            {reason}
          </AppText>
          <AppText variant={isShort ? "h2" : "display"} numberOfLines={isShort ? 2 : 3}>
            {dish.name}
          </AppText>
          <AppText tone="secondary" numberOfLines={1}>
            {stallName}
          </AppText>
        </View>
        <View
          style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}
        >
          <AppText variant="price">{tags.price}</AppText>
          {tags.walk ? <PlainTag label={tags.walk} /> : null}
          {tags.third && !isShort ? <PlainTag label={tags.third} /> : null}
        </View>
      </View>
    </View>
  );
}

function Tag({ label, price = false }: { label: string; price?: boolean }) {
  const { palette, radii, spacing } = useHungryTheme();
  return (
    <View
      style={{
        backgroundColor: palette.mediaScrim,
        borderColor: palette.inverseSurfaceSoft,
        borderRadius: radii.pill,
        borderWidth: 1,
        paddingHorizontal: spacing[3],
        paddingVertical: spacing[1],
      }}
    >
      <AppText
        variant={price ? "price" : "bodySmallBold"}
        numberOfLines={1}
        style={{ color: palette.textOnDark }}
      >
        {label}
      </AppText>
    </View>
  );
}

/**
 * One card of the deck: the photo fills it, a scrim at the bottom carries the orange "why" chip,
 * the dish name, the stall and three tags (price, walking time, open state or Halal). A dish with
 * no photo, or one that fails to load, gets the text card instead. The stack around it
 * owns the gesture and the screen-reader label; the card is drawing only.
 */
export function DecideCard({
  card,
  width,
  height,
}: {
  card: DecideCardModel;
  width: number;
  height: number;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const { dish, reason, stallName, tags } = card;
  const { hasPhoto, onPhotoError } = useDishPhoto(dish);
  if (!hasPhoto) return <DecideTextCard card={card} width={width} height={height} />;
  return (
    <View
      style={{
        backgroundColor: palette.navy,
        borderRadius: radii.xl,
        height,
        overflow: "hidden",
        width,
      }}
    >
      <AccessibleImage
        source={{ uri: dish.imageUrl }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        decorative
        onError={onPhotoError}
      />
      <LinearGradient
        colors={["transparent", palette.mediaScrim, palette.mediaScrimStrong]}
        locations={[0.35, 0.65, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View
        style={{
          bottom: 0,
          gap: spacing[2],
          left: 0,
          padding: spacing[4],
          position: "absolute",
          right: 0,
        }}
      >
        <View
          style={{
            alignSelf: "flex-start",
            backgroundColor: palette.orange,
            borderRadius: radii.pill,
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[1],
          }}
        >
          <AppText
            variant="bodySmallBold"
            numberOfLines={1}
            style={{ color: palette.textOnOrange }}
          >
            {reason}
          </AppText>
        </View>
        <AppText variant="h1" numberOfLines={2} style={{ color: palette.textOnDark }}>
          {dish.name}
        </AppText>
        <AppText variant="bodySmall" numberOfLines={1} style={{ color: palette.textOnDark }}>
          {stallName}
        </AppText>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}>
          <Tag label={tags.price} price />
          {tags.walk ? <Tag label={tags.walk} /> : null}
          {tags.third ? <Tag label={tags.third} /> : null}
        </View>
      </View>
    </View>
  );
}
