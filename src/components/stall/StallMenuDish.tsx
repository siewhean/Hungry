import { Pressable, StyleSheet, View } from "react-native";
import { PriceWithBasis } from "@/components/dish/PriceLabels";
import { memo, useMemo } from "react";

import { AccessibleImage, AppText } from "@/components/ui";
import { PressableScale } from "@/components/ui/PressableScale";
import { RatingStarSymbol } from "@/components/dish/dishSymbols";
import { NoDishPhoto } from "@/components/dish/NoDishPhoto";
import { formatPriceWithBasis } from "@/features/detail/priceBasis";
import { isSoldOut, isStallsPick } from "@/features/merchant/menuSections";
import { resolveThumbnailImageUrl } from "@/lib/services/catalog/media";
import { useHungryTheme } from "@/theme";
import type { DishDetail } from "@/types/domain";

/** The dish's own photos, deduplicated and sanitised: a menu tile never shows the stall's. */
export function getStallDishPhotos(dish: DishDetail) {
  // A menu tile only ever cycles the dish's own photos, so the image, name,
  // price and tap target always describe the same dish. URLs go through the
  // shared catalog sanitizer (preferring 480w thumbnails) so unsafe or placeholder hosts fall back to NoDishPhoto.
  return Array.from(
    new Set(
      [dish.imageUrl, ...(dish.gallery ?? [])]
        .map((url) => resolveThumbnailImageUrl(url))
        .filter((url): url is string => Boolean(url?.trim())),
    ),
  );
}

/**
 * Photo tiles need photos. When fewer than half of a stall's dishes have one (every dish in
 * production today), a grid of grey squares looks broken: list rows read as complete without
 * photos, as on foodpanda and GrabFood. Decided on the whole loaded menu, so filtering or
 * paging does not flip the layout.
 */
export function shouldUseMenuList(dishes: readonly DishDetail[]) {
  if (dishes.length === 0) return false;
  const withPhoto = dishes.filter((dish) => getStallDishPhotos(dish).length > 0).length;
  return withPhoto * 2 < dishes.length;
}

/** Screen-reader label for a menu tile: name, price or sold out. */
export function menuDishAccessibilityLabel(dish: DishDetail, likelyMatch = false) {
  const status = isSoldOut(dish.availabilityFlags)
    ? "sold out today"
    : formatPriceWithBasis(dish).text;
  return [
    dish.name,
    isStallsPick(dish.availabilityFlags) ? "stall's pick" : null,
    dish.mustOrder ? "must order" : null,
    likelyMatch ? "likely a match for your taste" : null,
    status,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The dish's rating: a filled star symbol and the number, never a typed glyph. */
function MenuDishRating({ rating }: { rating: number }) {
  const { palette, spacing } = useHungryTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${rating.toFixed(1)} stars`}
      style={{ alignItems: "center", flexDirection: "row", gap: spacing[0.5] }}
    >
      <RatingStarSymbol size={11} color={palette.starFill} />
      <AppText variant="micro" tone="secondary">
        {rating.toFixed(1)}
      </AppText>
    </View>
  );
}

type MenuDishProps = {
  dish: DishDetail;
  onPress: (dish: DishDetail) => void;
  /** Close to the diner's palate (features/detail/menuPalate). */
  likelyMatch?: boolean;
  /** Reduce Motion is on: photos appear without a fade. Read once by the screen, not per row. */
  reduceMotion?: boolean;
};

/** Photo fade-in, off under Reduce Motion. */
const PHOTO_FADE_MS = 180;

function LikelyMatchLabel() {
  const { palette } = useHungryTheme();
  return (
    <AppText variant="micro" style={{ color: palette.successText, fontWeight: "800" }}>
      LIKELY A MATCH
    </AppText>
  );
}

/** Same amber chip as the dish page, so "Must order" looks the same everywhere (one treatment per meaning). */
function MustOrderChip() {
  const { palette, radii, spacing } = useHungryTheme();
  return (
    <View
      style={{
        alignSelf: "flex-start",
        backgroundColor: palette.amberLight,
        borderRadius: radii.pill,
        paddingHorizontal: spacing[2],
        paddingVertical: 2,
      }}
    >
      <AppText variant="micro" style={{ color: palette.warningText, fontWeight: "800" }}>
        Must order
      </AppText>
    </View>
  );
}

function StallPickLabel({ onPhoto = false }: { onPhoto?: boolean }) {
  const { palette, radii, spacing } = useHungryTheme();
  if (!onPhoto) {
    return (
      <AppText variant="micro" style={{ color: palette.orangeText, fontWeight: "800" }}>
        {"STALL'S PICK"}
      </AppText>
    );
  }
  return (
    <View
      style={{
        backgroundColor: palette.mediaScrim,
        borderRadius: radii.pill,
        paddingHorizontal: spacing[2],
        paddingVertical: 2,
      }}
    >
      <AppText
        variant="micro"
        style={{ color: palette.white, fontWeight: "800", letterSpacing: 0.5 }}
      >
        {"STALL'S PICK"}
      </AppText>
    </View>
  );
}

/**
 * Memoised: the menu can hold hundreds of tiles and the stall page re-renders on every review,
 * filter or page load. With a stable onPress a tile only re-renders when its own dish changes.
 */
export const StallMenuDishCard = memo(function StallMenuDishCard({
  dish,
  onPress,
  likelyMatch = false,
  reduceMotion = false,
  width,
  isLeftColumn: _isLeftColumn,
}: MenuDishProps & {
  width: number;
  /** Kept for compatibility; modern cards use clean spacing gutters instead of shared hairlines. */
  isLeftColumn: boolean;
}) {
  const { componentCornerCurve, palette, radii, shadows, spacing } = useHungryTheme();
  // One still photo per tile: no per-tile timers or measuring, and a swipe never fights the tap.
  const photo = useMemo(() => getStallDishPhotos(dish)[0], [dish]);
  const featured = isStallsPick(dish.availabilityFlags);
  const photoHeight = Math.round(width * 0.72);
  const imageStyle = {
    width: "100%" as const,
    height: photoHeight,
  };

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={menuDishAccessibilityLabel(dish, likelyMatch)}
      accessibilityHint="Opens this dish detail page"
      onPress={() => onPress(dish)}
      style={[
        {
          width,
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderRadius: radii.lg,
          borderWidth: StyleSheet.hairlineWidth,
          overflow: "hidden",
        },
        componentCornerCurve,
        shadows.card,
      ]}
    >
      <View>
        {photo ? (
          <AccessibleImage
            source={{ uri: photo }}
            accessibilityLabel={`${dish.name} photo`}
            style={imageStyle}
            contentFit="cover"
            placeholder={dish.blurhash}
            transition={reduceMotion ? 0 : PHOTO_FADE_MS}
          />
        ) : (
          <NoDishPhoto dishName={dish.name} style={imageStyle} />
        )}
        {dish.mustOrder || featured ? (
          <View
            style={{
              left: spacing[2],
              position: "absolute",
              top: spacing[2],
            }}
          >
            {featured ? <StallPickLabel onPhoto /> : <MustOrderChip />}
          </View>
        ) : null}
        <View style={{ gap: spacing[1], padding: spacing[3] }}>
          {likelyMatch ? <LikelyMatchLabel /> : null}
          <AppText variant="bodySmallBold" numberOfLines={2}>
            {dish.name}
          </AppText>
          {dish.description?.trim() ? (
            <AppText variant="micro" tone="secondary" numberOfLines={1}>
              {dish.description}
            </AppText>
          ) : null}
          {/* Price on the left, rating on the right of the same row. */}
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              justifyContent: "space-between",
              marginTop: spacing[0.5],
            }}
          >
            {isSoldOut(dish.availabilityFlags) ? (
              <AppText variant="bodySmallBold" style={{ color: palette.error }}>
                Sold out today
              </AppText>
            ) : (
              <PriceWithBasis dish={dish} color={palette.text} />
            )}
            {dish.reviewCount > 0 ? <MenuDishRating rating={dish.rating} /> : null}
          </View>
        </View>
      </View>
    </PressableScale>
  );
});

/** Thumbnail size when a list row has a photo. */
const ROW_THUMBNAIL = 56;

/**
 * A full-width menu row: name and description on the left, price on the right, a small
 * photo only when the dish has one. Used when most of a menu has no photos.
 */
export const StallMenuDishRow = memo(function StallMenuDishRow({
  dish,
  onPress,
  likelyMatch = false,
  reduceMotion = false,
}: MenuDishProps) {
  const { palette, radii, spacing } = useHungryTheme();
  const photo = useMemo(() => getStallDishPhotos(dish)[0], [dish]);
  const soldOut = isSoldOut(dish.availabilityFlags);
  const featured = isStallsPick(dish.availabilityFlags);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={menuDishAccessibilityLabel(dish, likelyMatch)}
      accessibilityHint="Opens this dish detail page"
      onPress={() => onPress(dish)}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: pressed ? palette.bgSoft : palette.surface,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderColor: palette.border,
        flexDirection: "row",
        gap: spacing[3],
        minHeight: 64,
        paddingHorizontal: spacing[4],
        paddingVertical: spacing[3],
        width: "100%",
      })}
    >
      <View style={{ flex: 1, gap: spacing[0.5] }}>
        <AppText variant="bodyBold" numberOfLines={2}>
          {dish.name}
        </AppText>
        {dish.description?.trim() ? (
          <AppText variant="bodySmall" tone="secondary" numberOfLines={2}>
            {dish.description}
          </AppText>
        ) : null}
        {dish.mustOrder || featured || likelyMatch || dish.reviewCount > 0 ? (
          // Wraps at large text sizes instead of pushing the price off the row.
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              flexWrap: "wrap",
              gap: spacing[2],
            }}
          >
            {likelyMatch ? <LikelyMatchLabel /> : null}
            {featured ? <StallPickLabel /> : null}
            {dish.mustOrder ? <MustOrderChip /> : null}
            {dish.reviewCount > 0 ? <MenuDishRating rating={dish.rating} /> : null}
          </View>
        ) : null}
      </View>
      {soldOut ? (
        <AppText variant="bodySmallBold" style={{ color: palette.error }}>
          Sold out today
        </AppText>
      ) : (
        <PriceWithBasis dish={dish} color={palette.text} />
      )}
      {photo ? (
        <AccessibleImage
          source={{ uri: photo }}
          accessibilityLabel={`${dish.name} photo`}
          style={{ borderRadius: radii.md, height: ROW_THUMBNAIL, width: ROW_THUMBNAIL }}
          contentFit="cover"
          placeholder={dish.blurhash}
          transition={reduceMotion ? 0 : PHOTO_FADE_MS}
        />
      ) : null}
    </Pressable>
  );
});
