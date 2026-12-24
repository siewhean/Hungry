import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { AccessibleImage } from "@/components/ui/AccessibleImage";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { AppText } from "@/components/ui/AppText";
import { Button } from "@/components/ui/Button";
import { PressableScale } from "@/components/ui/PressableScale";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { EASE_OUT } from "@/lib/motion/uiMotion";
import { savedDishPlaceLine } from "@/features/saved/savedDishes";
import type { SavedDishCard as SavedDish } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";

export type SavedDishLayout = "card" | "row";

type Props = {
  dish: SavedDish;
  layout: SavedDishLayout;
  /** "450m away" once the position and the stall's point are both known. */
  distanceLabel?: string;
  tried: boolean;
  /** Only dishes on the Want to try tab can be un-saved from here. */
  canRemove: boolean;
  removing?: boolean;
  /** Absent when the stall has no name to search Google Maps by. */
  onDirections?: () => void;
  onOpen: () => void;
  onPressIn?: () => void;
  onRemove: () => void;
  onToggleTried: () => void;
  onReview: () => void;
};

/**
 * The dish photo, or a placeholder tile when there is none or it fails to load: the stall's logo
 * when it has one (so the tile says whose dish this is), else the fork-and-knife mark.
 */
function DishPhoto({
  uri,
  logoUri,
  size,
}: {
  uri?: string;
  logoUri?: string;
  size: { width: number | "100%"; height: number };
}) {
  const { palette } = useHungryTheme();
  const [failed, setFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  if (!uri || failed) {
    const logoSize = size.height >= 120 ? 72 : 48;
    return (
      <View
        testID="saved-dish-photo-placeholder"
        style={{
          ...size,
          alignItems: "center",
          backgroundColor: palette.bgSoft,
          justifyContent: "center",
        }}
      >
        {logoUri && !logoFailed ? (
          <AccessibleImage
            source={{ uri: logoUri }}
            decorative
            style={{ borderRadius: logoSize / 2, height: logoSize, width: logoSize }}
            contentFit="contain"
            onError={() => setLogoFailed(true)}
          />
        ) : (
          <AppSymbol name="noPhoto" color={palette.textMuted} size={size.height >= 120 ? 32 : 24} />
        )}
      </View>
    );
  }
  return (
    <AccessibleImage
      source={{ uri }}
      style={size}
      contentFit="cover"
      decorative
      onError={() => setFailed(true)}
    />
  );
}

/** The Tried tick: it springs once when a dish becomes tried (no motion under Reduce Motion). */
function TriedMark({ tried, size }: { tried: boolean; size: number }) {
  const { palette } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const scale = useSharedValue(1);
  const previous = useRef(tried);
  useEffect(() => {
    if (tried && !previous.current && !reduceMotion) {
      scale.set(
        withSequence(
          withTiming(1.3, { duration: 120, easing: EASE_OUT }),
          withTiming(1, { duration: 160, easing: EASE_OUT }),
        ),
      );
    }
    previous.current = tried;
  }, [reduceMotion, scale, tried]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <Animated.View style={style}>
      <AppSymbol
        name={tried ? "triedFilled" : "tried"}
        color={tried ? palette.success : palette.textSecondary}
        size={size}
      />
    </Animated.View>
  );
}

/**
 * One saved dish, as a large photo card or a compact row. The same component serves the live
 * and the mock Saved page, so a diner never gets a thinner card than the design shows.
 */
export function SavedDishCard({
  dish,
  layout,
  distanceLabel,
  tried,
  canRemove,
  removing = false,
  onDirections,
  onOpen,
  onPressIn,
  onRemove,
  onToggleTried,
  onReview,
}: Props) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  const place = savedDishPlaceLine(dish);
  const stallLine = [dish.venueName, place].filter(Boolean).join(" · ");
  const hasRating = dish.rating !== undefined && (dish.reviewCount ?? 0) > 0;
  const openLabel = `Open ${dish.name}${dish.venueName ? ` at ${dish.venueName}` : ""}`;

  const removeButton = canRemove ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Remove ${dish.name} from Saved`}
      accessibilityState={{ busy: removing }}
      disabled={removing}
      hitSlop={6}
      onPress={onRemove}
      style={{
        alignItems: "center",
        backgroundColor: palette.surfaceTranslucent,
        borderRadius: componentRadii.iconButton,
        height: 44,
        justifyContent: "center",
        width: 44,
      }}
    >
      <AppSymbol name="savedMark" color={palette.orange} size={18} />
    </Pressable>
  ) : null;

  const triedIcon = <TriedMark tried={tried} size={layout === "row" ? 20 : 15} />;
  const triedLabel = tried ? "Tried" : "Mark as tried";

  const details = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={openLabel}
      onPress={onOpen}
      onPressIn={onPressIn}
      style={{ flex: layout === "row" ? 1 : undefined, gap: spacing[1] }}
    >
      <View style={{ flexDirection: "row", gap: spacing[2], justifyContent: "space-between" }}>
        <AppText
          variant={layout === "row" ? "bodyBold" : "h2"}
          style={{ flex: 1 }}
          numberOfLines={layout === "row" ? 1 : 2}
        >
          {dish.name}
        </AppText>
        {dish.price !== undefined ? (
          <AppText variant="price" style={{ color: palette.text }}>
            S${dish.price.toFixed(2)}
          </AppText>
        ) : null}
      </View>
      {stallLine ? (
        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
          <AppSymbol name="stall" color={palette.orangeText} size={14} />
          <AppText variant="bodySmall" tone="secondary" numberOfLines={1} style={{ flex: 1 }}>
            {stallLine}
          </AppText>
        </View>
      ) : null}
      {hasRating || distanceLabel ? (
        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[3] }}>
          {hasRating ? (
            <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
              <AppSymbol name="rating" color={palette.starFill} size={14} />
              <AppText variant="bodySmallBold">{dish.rating?.toFixed(1)}</AppText>
              <AppText variant="bodySmall" tone="secondary">
                ({dish.reviewCount})
              </AppText>
            </View>
          ) : null}
          {distanceLabel ? (
            <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
              <AppSymbol name="nearYou" color={palette.textSecondary} size={14} />
              <AppText variant="bodySmall" tone="secondary">
                {distanceLabel}
              </AppText>
            </View>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );

  if (layout === "row") {
    return (
      <View
        style={{
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderRadius: componentRadii.card,
          borderWidth: 1,
          flexDirection: "row",
          gap: spacing[3],
          overflow: "hidden",
          padding: spacing[2],
        }}
      >
        <PressableScale
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          onPress={onOpen}
          onPressIn={onPressIn}
          style={{ borderRadius: componentRadii.card, overflow: "hidden" }}
        >
          <DishPhoto uri={dish.imageUrl} logoUri={dish.logoUrl} size={{ width: 72, height: 72 }} />
        </PressableScale>
        <View style={{ flex: 1, gap: spacing[0.5] }}>
          {details}
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
            {onDirections ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Get directions to ${dish.venueName}`}
                hitSlop={6}
                onPress={onDirections}
                style={{ alignItems: "center", height: 44, justifyContent: "center", width: 44 }}
              >
                <AppSymbol name="directions" color={palette.orangeText} size={20} />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel={triedLabel}
              accessibilityState={{ checked: tried }}
              aria-checked={tried}
              hitSlop={6}
              onPress={onToggleTried}
              style={{ alignItems: "center", height: 44, justifyContent: "center", width: 44 }}
            >
              {triedIcon}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Write a review of ${dish.name}`}
              hitSlop={6}
              onPress={onReview}
              style={{ alignItems: "center", height: 44, justifyContent: "center", width: 44 }}
            >
              <AppSymbol name="writeReview" color={palette.textSecondary} size={20} />
            </Pressable>
            <View style={{ flex: 1 }} />
            {removeButton}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View
      style={{
        backgroundColor: palette.surface,
        borderColor: palette.border,
        borderRadius: componentRadii.card,
        borderWidth: 1,
        overflow: "hidden",
      }}
    >
      <View style={{ height: 180, position: "relative" }}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={openLabel}
          onPress={onOpen}
          onPressIn={onPressIn}
          style={{ height: "100%" }}
        >
          <DishPhoto
            uri={dish.imageUrl}
            logoUri={dish.logoUrl}
            size={{ width: "100%", height: 180 }}
          />
        </PressableScale>
        {removeButton ? (
          <View style={{ position: "absolute", right: spacing[2], top: spacing[2] }}>
            {removeButton}
          </View>
        ) : null}
      </View>
      <View style={{ gap: spacing[3], padding: spacing[4] }}>
        {details}
        {onDirections ? (
          <Button
            label="Get directions"
            leftIcon={<AppSymbol name="directions" color={palette.textOnPrimary} size={18} />}
            onPress={onDirections}
          />
        ) : (
          <Button label="View dish" onPress={onOpen} />
        )}
        <View style={{ flexDirection: "row", gap: spacing[2] }}>
          <Button
            label={triedLabel}
            variant="secondary"
            size="sm"
            fullWidth={false}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: tried }}
            aria-checked={tried}
            leftIcon={triedIcon}
            onPress={onToggleTried}
            style={{ flex: 1 }}
          />
          <Button
            label="Write a review"
            variant="secondary"
            size="sm"
            fullWidth={false}
            leftIcon={<AppSymbol name="writeReview" color={palette.textSecondary} size={15} />}
            onPress={onReview}
            style={{ flex: 1 }}
          />
        </View>
      </View>
    </View>
  );
}
