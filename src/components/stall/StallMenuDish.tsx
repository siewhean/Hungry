import { Pressable, StyleSheet, View } from "react-native";
import { PriceWithBasis } from "@/components/dish/PriceLabels";
import { useEffect, useMemo, useState } from "react";

import { AccessibleImage, AppSymbol, AppText } from "@/components/ui";
import { PressableScale } from "@/components/ui/PressableScale";
import { RatingStarSymbol } from "@/components/dish/dishSymbols";
import { NoDishPhoto } from "@/components/dish/NoDishPhoto";
import { cleanDishDescription } from "@/features/detail/dishDescription";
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

/**
 * With no photos in the whole menu, tiles drop the photo area: a wall of grey squares says
 * nothing. Decided on the loaded menu, so filtering does not flip the layout.
 */
export function menuHasPhotos(dishes: readonly DishDetail[]) {
  return dishes.some((dish) => getStallDishPhotos(dish).length > 0);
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
};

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

export function StallMenuDishCard({
  dish,
  onPress,
  likelyMatch = false,
  showPhotoArea = true,
  width,
  isLeftColumn: _isLeftColumn,
}: MenuDishProps & {
  width: number;
  /** False when nothing on the menu has a photo (menuHasPhotos). */
  showPhotoArea?: boolean;
  /** Kept for compatibility; modern cards use clean spacing gutters instead of shared hairlines. */
  isLeftColumn: boolean;
}) {
  const { componentCornerCurve, componentSizes, palette, radii, shadows, spacing, typography } =
    useHungryTheme();
  // One still photo per tile: no per-tile timers or measuring, and a swipe never fights the tap.
  const photo = useMemo(() => getStallDishPhotos(dish)[0], [dish]);
  const description = useMemo(() => cleanDishDescription(dish.description), [dish.description]);
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => {
    setImageFailed(false);
  }, [photo]);
  const featured = isStallsPick(dish.availabilityFlags);
  // Square: at two columns a shorter crop cuts most dishes off.
  const photoHeight = Math.round(width);
  const imageStyle = {
    width: "100%" as const,
    height: photoHeight,
  };
  const bodyMinHeight =
    spacing[3] * 2 +
    (showPhotoArea ? 0 : spacing[6] + spacing[1]) +
    typography.bodySmallBold.lineHeight * 2 +
    spacing[1] +
    typography.micro.lineHeight +
    spacing[2] +
    Math.max(typography.price.lineHeight, spacing[6]);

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
      <View style={{ borderRadius: radii.lg, flex: 1, overflow: "hidden" }}>
        {!showPhotoArea ? null : photo && !imageFailed ? (
          <AccessibleImage
            source={{ uri: photo }}
            accessibilityLabel={`${dish.name} photo`}
            style={imageStyle}
            contentFit="cover"
            placeholder={dish.blurhash}
            transition={180}
            onError={() => setImageFailed(true)}
          />
        ) : (
          <NoDishPhoto dishName={dish.name} style={imageStyle} />
        )}
        {showPhotoArea && (dish.mustOrder || featured) ? (
          <View
            style={{
              // The amber chip is see-through in dark mode, so it needs its own ground on a photo.
              backgroundColor: featured ? undefined : palette.surface,
              borderRadius: radii.pill,
              left: spacing[2],
              position: "absolute",
              top: spacing[2],
            }}
          >
            {featured ? <StallPickLabel onPhoto /> : <MustOrderChip />}
          </View>
        ) : null}
        <View
          style={{
            flex: 1,
            justifyContent: "space-between",
            minHeight: bodyMinHeight,
            padding: spacing[3],
          }}
        >
          <View style={{ gap: spacing[1] }}>
            {showPhotoArea ? null : featured ? (
              <StallPickLabel />
            ) : dish.mustOrder ? (
              <MustOrderChip />
            ) : null}
            {likelyMatch ? <LikelyMatchLabel /> : null}
            <AppText variant="bodySmallBold" numberOfLines={2}>
              {dish.name}
            </AppText>
            {description ? (
              <AppText variant="micro" tone="secondary" numberOfLines={1}>
                {description}
              </AppText>
            ) : null}
          </View>
          {/* Price anchored to the bottom left, rating on the bottom right across both columns. */}
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: spacing[1],
              justifyContent: "space-between",
              marginTop: spacing[2],
            }}
          >
            <View style={{ flex: 1, flexShrink: 1 }}>
              {isSoldOut(dish.availabilityFlags) ? (
                <AppText variant="bodySmallBold" style={{ color: palette.error }}>
                  Sold out today
                </AppText>
              ) : (
                <PriceWithBasis dish={dish} color={palette.text} />
              )}
            </View>
            {dish.reviewCount > 0 ? <MenuDishRating rating={dish.rating} /> : null}
          </View>
        </View>
      </View>
    </PressableScale>
  );
}

/** Thumbnail size when a list row has a photo. */
const ROW_THUMBNAIL = 56;

/**
 * A full-width menu row: thumbnail (or dish-icon placeholder) on the left, name and description
 * in the middle, and price on the right. Used when most of a menu has no photos.
 */
export function StallMenuDishRow({ dish, onPress, likelyMatch = false }: MenuDishProps) {
  const { palette, radii, spacing } = useHungryTheme();
  const photo = useMemo(() => getStallDishPhotos(dish)[0], [dish]);
  const description = useMemo(() => cleanDishDescription(dish.description), [dish.description]);
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => {
    setImageFailed(false);
  }, [photo]);
  const soldOut = isSoldOut(dish.availabilityFlags);
  const featured = isStallsPick(dish.availabilityFlags);

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={menuDishAccessibilityLabel(dish, likelyMatch)}
      accessibilityHint="Opens this dish detail page"
      onPress={() => onPress(dish)}
      scaleTo={0.985}
      style={{
        alignItems: "center",
        backgroundColor: palette.surface,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderColor: palette.border,
        flexDirection: "row",
        gap: spacing[3],
        minHeight: 64,
        paddingHorizontal: spacing[4],
        paddingVertical: spacing[3],
        width: "100%",
      }}
    >
      {photo && !imageFailed ? (
        <AccessibleImage
          source={{ uri: photo }}
          accessibilityLabel={`${dish.name} photo`}
          style={{ borderRadius: radii.md, height: ROW_THUMBNAIL, width: ROW_THUMBNAIL }}
          contentFit="cover"
          placeholder={dish.blurhash}
          transition={180}
          onError={() => setImageFailed(true)}
        />
      ) : (
        <View
          style={{
            alignItems: "center",
            backgroundColor: palette.bgSoft,
            borderRadius: radii.md,
            height: ROW_THUMBNAIL,
            justifyContent: "center",
            width: ROW_THUMBNAIL,
          }}
        >
          <AppSymbol name="dish" size={20} color={palette.textMuted} />
        </View>
      )}
      <View style={{ flex: 1, gap: spacing[0.5] }}>
        <AppText variant="bodyBold" numberOfLines={2}>
          {dish.name}
        </AppText>
        {description ? (
          <AppText variant="bodySmall" tone="secondary" numberOfLines={2}>
            {description}
          </AppText>
        ) : null}
        {dish.mustOrder || featured || likelyMatch || dish.reviewCount > 0 ? (
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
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
    </PressableScale>
  );
}
