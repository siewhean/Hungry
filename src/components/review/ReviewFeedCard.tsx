import { memo, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";

import { AccessibleImage } from "@/components/ui/AccessibleImage";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { AppText } from "@/components/ui/AppText";
import { Avatar } from "@/components/ui/Avatar";
import { PressableScale } from "@/components/ui/PressableScale";
import { Images } from "@/components/ui/appSymbolIcons";
import type { ReviewFeedItem } from "@/features/review/reviewFeed";
import { useHungryTheme } from "@/theme";
import { ReviewStars } from "./ReviewStars";

const PHOTO_SIZE = 72;
const AVATAR_SIZE = 40;
/** Below this width the avatar goes, so the words keep a readable column. */
const AVATAR_MIN_WINDOW = 360;
const MAX_TAGS = 3;

type Props = {
  item: ReviewFeedItem;
  index: number;
  /** "3h ago" or a date. */
  dateLabel: string;
  /** What holding the card does: manage your own review, report someone else's, or nothing. */
  holdAction: "manage" | "report" | null;
  onPress: (item: ReviewFeedItem, index: number) => void;
  onLongPress: (item: ReviewFeedItem) => void;
};

/**
 * One review on the Reviews page: who, how many stars, which dish and where, and their words.
 * A photo sits at the side when there is one. Without one (or when it fails to load) the words
 * get the room instead, so a review is never a grey box.
 */
export const ReviewFeedCard = memo(function ReviewFeedCard({
  item,
  index,
  dateLabel,
  holdAction,
  onPress,
  onLongPress,
}: Props) {
  const { componentCornerCurve, componentRadii, palette, radii, spacing } = useHungryTheme();
  const { width } = useWindowDimensions();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const { review } = item;
  const photo = (review.photoThumbnails?.[0] || review.photos[0])?.trim();
  const showPhoto = Boolean(photo) && photo !== failedUri;
  const rating = review.rating ?? 0;
  const words = review.text.trim();
  const tags = (review.tags ?? []).slice(0, MAX_TAGS).join(" · ");

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${review.authorName}'s review of ${item.dishName} at ${item.venueName}${rating > 0 ? `, rated ${rating} of 5` : ""}${dateLabel ? `, ${dateLabel}` : ""}${words ? `. ${words}` : ""}`}
      accessibilityHint={
        holdAction === "manage"
          ? "Opens the review. Hold to edit or delete it"
          : holdAction === "report"
            ? "Opens the review. Hold to report it or block its author"
            : "Opens the review"
      }
      accessibilityActions={
        holdAction
          ? [
              {
                name: "longpress",
                label: holdAction === "manage" ? "Edit or delete" : "Report or block",
              },
            ]
          : undefined
      }
      onAccessibilityAction={(event) => {
        if (holdAction && event.nativeEvent.actionName === "longpress") onLongPress(item);
      }}
      testID={`review-tile-${review.id}`}
      onPress={() => onPress(item, index)}
      onLongPress={holdAction ? () => onLongPress(item) : undefined}
      style={{
        ...componentCornerCurve,
        backgroundColor: showPhoto ? palette.surface : palette.bgSoft,
        borderColor: showPhoto ? palette.border : palette.bgSoft,
        borderRadius: componentRadii.card,
        borderWidth: StyleSheet.hairlineWidth,
        flexDirection: "row",
        gap: spacing[3],
        padding: spacing[3],
      }}
    >
      {width >= AVATAR_MIN_WINDOW ? (
        <Avatar uri={review.authorAvatarUrl} name={review.authorName} size={AVATAR_SIZE} />
      ) : null}
      {/* The card's label already says all of this, so a screen reader hears it once. */}
      <View
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={{ flex: 1, gap: spacing[0.5] }}
      >
        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1.5] }}>
          <AppText variant="bodySmall" tone="secondary" numberOfLines={1} style={{ flexShrink: 1 }}>
            {review.authorName}
          </AppText>
          {rating > 0 ? <ReviewStars rating={rating} size={14} /> : null}
        </View>
        <AppText variant="bodyBold" numberOfLines={2}>
          {item.dishName}
        </AppText>
        <View style={{ flexDirection: "row" }}>
          <AppText variant="micro" tone="secondary" numberOfLines={1} style={{ flexShrink: 1 }}>
            {item.venueName}
          </AppText>
          {dateLabel ? (
            <AppText variant="micro" tone="secondary" numberOfLines={1} style={{ flexShrink: 0 }}>
              {item.venueName ? `\u00a0· ${dateLabel}` : dateLabel}
            </AppText>
          ) : null}
        </View>
        {words ? (
          <AppText
            variant={showPhoto ? "bodySmall" : "body"}
            numberOfLines={showPhoto ? 2 : 4}
            style={{ marginTop: spacing[1] }}
          >
            {showPhoto ? words : `“${words}”`}
          </AppText>
        ) : tags ? (
          <AppText variant="bodySmall" tone="secondary" style={{ marginTop: spacing[1] }}>
            {tags}
          </AppText>
        ) : null}
      </View>
      {showPhoto ? (
        <View>
          <AccessibleImage
            testID="review-card-photo"
            source={{ uri: photo }}
            recyclingKey={photo}
            transition={0}
            style={{
              backgroundColor: palette.bgSoft,
              borderRadius: radii.md,
              height: PHOTO_SIZE,
              width: PHOTO_SIZE,
            }}
            contentFit="cover"
            decorative
            onError={() => setFailedUri(photo ?? null)}
          />
          {review.photos.length > 1 ? (
            <View
              style={{
                backgroundColor: palette.mediaScrimStrong,
                borderRadius: radii.pill,
                padding: spacing[1],
                position: "absolute",
                right: spacing[1],
                top: spacing[1],
              }}
            >
              <AppSymbol
                name="square.on.square"
                fallback={Images}
                color={palette.white}
                size={12}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </PressableScale>
  );
});
