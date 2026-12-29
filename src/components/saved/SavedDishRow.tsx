import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { DishPhotoBanner } from "@/components/dish/DishPhotoBanner";
import { AccessibleImage } from "@/components/ui/AccessibleImage";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { AppText } from "@/components/ui/AppText";
import { Badge } from "@/components/ui/Badge";
import { Chip, useChipInk } from "@/components/ui/Chip";
import { Medal, medalName } from "@/components/ui/Medal";
import { ReviewStars } from "@/components/review/ReviewStars";
import { OverflowMenu, type OverflowMenuItem } from "@/components/ui/OverflowMenu";
import { PressableScale } from "@/components/ui/PressableScale";
import { savedDishPlaceLine } from "@/features/saved/savedDishes";
import type { DishMarks } from "@/features/saved/useMyDishMarks";
import type { SavedDishCard as SavedDish } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";
import { RatingStar } from "@/components/ui/RatingStar";

type Props = {
  dish: SavedDish;
  /** "450m away" once the position and the stall's point are both known. */
  distanceLabel?: string;
  tried: boolean;
  /** Whether the stall is open, once its hours are known. */
  openLabel?: { text: string; open: boolean };
  /** On the Tried list: your stars and medal take the place of the price and everyone's rating. */
  marks?: DishMarks;
  /** Only dishes that are still saved can be un-saved from here. */
  canRemove: boolean;
  /** Absent when the stall has no name to search Google Maps by. */
  onDirections?: () => void;
  onOpen: () => void;
  onPressIn?: () => void;
  onRemove: () => void;
  onToggleTried: () => void;
  /** Absent when the dish's stall is not known, so there is nothing to review. */
  onReview?: () => void;
};

const PHOTO_SIZE = 72;
const LOGO_SIZE = 48;

/**
 * The tile of a dish with no photo: the stall's logo when it has one (so the tile says whose dish
 * this is), else the fork-and-knife mark.
 */
function NoPhotoTile({ logoUri }: { logoUri?: string }) {
  const { palette, radii } = useHungryTheme();
  const [logoFailed, setLogoFailed] = useState(false);
  const box = { borderRadius: radii.md, height: PHOTO_SIZE, width: PHOTO_SIZE };
  return (
    <View
      testID="saved-dish-photo-placeholder"
      style={{
        ...box,
        alignItems: "center",
        backgroundColor: palette.bgSoft,
        justifyContent: "center",
      }}
    >
      {logoUri && !logoFailed ? (
        <AccessibleImage
          source={{ uri: logoUri }}
          decorative
          style={{ borderRadius: LOGO_SIZE / 2, height: LOGO_SIZE, width: LOGO_SIZE }}
          contentFit="contain"
          onError={() => setLogoFailed(true)}
        />
      ) : (
        <AppSymbol name="noPhoto" color={palette.textMuted} size={24} />
      )}
    </View>
  );
}

/**
 * One saved dish: what it is, where it is and how far, what it costs and how it is rated. The
 * whole row opens the dish, and its photo leads, full width, when there is one. Directions is one
 * tap; everything else is in the row's More menu.
 */
export function SavedDishRow({
  dish,
  distanceLabel,
  tried,
  openLabel,
  marks,
  canRemove,
  onDirections,
  onOpen,
  onPressIn,
  onRemove,
  onToggleTried,
  onReview,
}: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const chipInk = useChipInk();
  const [failedUrl, setFailedUrl] = useState<string>();
  const photo = dish.imageUrl && dish.imageUrl !== failedUrl ? dish.imageUrl : undefined;
  const placeLine = [dish.venueName, savedDishPlaceLine(dish)].filter(Boolean).join(" · ");
  const hasRating = dish.rating !== undefined && (dish.reviewCount ?? 0) > 0;
  const rowLabel = `Open ${dish.name}${dish.venueName ? ` at ${dish.venueName}` : ""}${openLabel ? `, ${openLabel.text}` : ""}${
    tried && canRemove ? ", tried" : ""
  }`;
  const iconButton = {
    alignItems: "center",
    height: 44,
    justifyContent: "center",
    width: 44,
  } as const;

  const actions: OverflowMenuItem[] = [
    {
      id: "tried",
      title: tried ? "Remove from Tried" : "Mark as tried",
      symbol: tried ? "triedFilled" : "tried",
      onPress: onToggleTried,
    },
    ...(onReview
      ? [
          {
            id: "review",
            title: "Write a review",
            symbol: "writeReview",
            onPress: onReview,
          } as const,
        ]
      : []),
    ...(canRemove
      ? [
          {
            id: "remove",
            title: "Remove from Saved",
            symbol: "trash",
            destructive: true,
            onPress: onRemove,
          } as const,
        ]
      : []),
  ];

  return (
    <View
      style={{
        borderBottomColor: palette.border,
        borderBottomWidth: StyleSheet.hairlineWidth,
        paddingVertical: spacing[2],
      }}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={rowLabel}
          onPress={onOpen}
          onPressIn={onPressIn}
          style={
            photo
              ? { flex: 1, gap: spacing[2] }
              : { alignItems: "center", flex: 1, flexDirection: "row", gap: spacing[3] }
          }
        >
          {photo ? (
            <DishPhotoBanner
              testID="saved-dish-photo"
              uri={photo}
              onError={() => setFailedUrl(photo)}
              style={{ borderRadius: radii.lg }}
            >
              {/* On the Tried list every row is tried, so only a saved dish needs the mark. */}
              {tried && canRemove ? (
                <Badge
                  label="Tried"
                  tone="photo"
                  icon={(color) => <AppSymbol name="selected" color={color} size={12} />}
                  style={{ left: spacing[2], position: "absolute", top: spacing[2] }}
                />
              ) : null}
            </DishPhotoBanner>
          ) : (
            <NoPhotoTile logoUri={dish.logoUrl} />
          )}
          <View
            style={{
              gap: spacing[0.5],
              // Room for the two buttons beside the words, under the photo.
              ...(photo ? { minHeight: 44, paddingRight: 44 * 2 } : { flex: 1 }),
            }}
          >
            <AppText variant="bodyBold" numberOfLines={2}>
              {dish.name}
            </AppText>
            {/* The distance never gets cut: a long stall name shortens first. */}
            <View style={{ flexDirection: "row" }}>
              <AppText
                variant="bodySmall"
                tone="secondary"
                numberOfLines={1}
                style={{ flexShrink: 1 }}
              >
                {distanceLabel ? dish.venueName : placeLine}
              </AppText>
              {distanceLabel ? (
                <AppText
                  variant="bodySmall"
                  tone="secondary"
                  numberOfLines={1}
                  style={{ flexShrink: 0 }}
                >
                  {dish.venueName ? `\u00a0· ${distanceLabel}` : distanceLabel}
                </AppText>
              ) : null}
            </View>
            {marks ? (
              marks.rating ? (
                <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1.5] }}>
                  {marks.medal ? (
                    <View accessible accessibilityLabel={`${medalName(marks.medal)} medal`}>
                      <Medal place={marks.medal} size={24} />
                    </View>
                  ) : null}
                  <AppText variant="bodySmall" tone="secondary">
                    You gave it
                  </AppText>
                  <ReviewStars rating={marks.rating} />
                </View>
              ) : null
            ) : (
              <View
                style={{
                  alignItems: "center",
                  columnGap: spacing[2],
                  flexDirection: "row",
                  flexWrap: "wrap",
                }}
              >
                {openLabel ? (
                  <AppText
                    variant="bodySmallBold"
                    style={{ color: openLabel.open ? palette.success : palette.textMuted }}
                  >
                    {openLabel.text}
                  </AppText>
                ) : null}
                {dish.price !== undefined ? (
                  <AppText variant="price" style={{ color: palette.text }}>
                    S${dish.price.toFixed(2)}
                  </AppText>
                ) : null}
                {hasRating ? (
                  <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
                    <RatingStar size={14} />
                    <AppText variant="bodySmallBold">{dish.rating?.toFixed(1)}</AppText>
                    <AppText variant="bodySmall" tone="secondary">
                      ({dish.reviewCount})
                    </AppText>
                  </View>
                ) : (
                  <AppText variant="bodySmall" tone="secondary">
                    No ratings yet
                  </AppText>
                )}
                {!photo && tried && canRemove ? <Badge label="Tried" tone="success" /> : null}
              </View>
            )}
          </View>
        </PressableScale>
        <View
          style={
            photo
              ? { bottom: 0, flexDirection: "row-reverse", position: "absolute", right: 0 }
              : { alignItems: "center", flexDirection: "row-reverse" }
          }
        >
          <OverflowMenu
            inList
            accessibilityLabel={`More options for ${dish.name}`}
            items={actions}
            triggerStyle={iconButton}
          >
            <AppSymbol name="rowActions" color={palette.textSecondary} size={20} />
          </OverflowMenu>
          {onDirections ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Get directions to ${dish.venueName}`}
              onPress={onDirections}
              style={iconButton}
            >
              <AppSymbol name="directions" color={palette.orangeText} size={20} />
            </Pressable>
          ) : null}
        </View>
      </View>
      {marks && !marks.rating && onReview ? (
        <Chip
          label="Rate it"
          accessibilityLabel={`Rate ${dish.name}`}
          tone="action"
          leftIcon={<AppSymbol name="ratingEmpty" color={chipInk(false, "action")} size={14} />}
          onPress={onReview}
          style={{ alignSelf: "flex-start" }}
        />
      ) : null}
    </View>
  );
}
