import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import { StallLogoMark } from "@/components/stall/StallLogoMark";
import { AccessibleImage, AppSymbol, AppText } from "@/components/ui";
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

/**
 * The dish's photo, or (most catalog dishes have none) a plain orange plate with a large food
 * symbol and the stall's logo chip. Never a stock or sample photo.
 */
export function DecideDishArt({
  dish,
  stallName,
  logoUrl,
  iconSize = 96,
}: {
  dish: DishDetail;
  stallName: string;
  logoUrl?: string;
  iconSize?: number;
}) {
  const { palette, spacing } = useHungryTheme();
  const plate = (
    <View
      style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: palette.orange }]}
      testID="decide-no-photo"
    >
      <AppSymbol name="dish" color={palette.white} size={iconSize} />
      <StallLogoMark
        logoUrl={logoUrl}
        name={stallName}
        size={44}
        borderWidth={2}
        style={{ left: spacing[4], position: "absolute", top: spacing[4] }}
      />
    </View>
  );
  if (!dish.imageUrl) return plate;
  return (
    <AccessibleImage
      source={{ uri: dish.imageUrl }}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      decorative
      fallback={plate}
    />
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
 * the dish name and three tags (price, walking time, open state or Halal). The stack around it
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
  const { dish, reason, tags } = card;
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
      <DecideDishArt dish={dish} stallName={card.stallName} logoUrl={card.logoUrl} />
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
        <AppText
          variant={dish.name.length > 36 || width < 280 ? "h2" : "h1"}
          numberOfLines={4}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          style={{ color: palette.textOnDark }}
        >
          {dish.name}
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

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
});
