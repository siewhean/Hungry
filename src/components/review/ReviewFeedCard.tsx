import { memo, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";

import { DishPhotoBanner } from "@/components/dish/DishPhotoBanner";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { AppText } from "@/components/ui/AppText";
import { Avatar } from "@/components/ui/Avatar";
import { PressableScale } from "@/components/ui/PressableScale";
import { Images } from "@/components/ui/appSymbolIcons";
import type { ReviewFeedItem } from "@/features/review/reviewFeed";
import { useHungryTheme } from "@/theme";
import type { ReviewHelpfulState } from "@/features/review/reviewHelpful";
import { ReviewCardActions, reviewCardActionsWidth } from "./ReviewCardActions";
import { ReviewStars } from "./ReviewStars";

const AVATAR_SIZE = 40;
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
  isOwn: boolean;
  onLikeChange: (reviewId: string, state: ReviewHelpfulState) => void;
};

/**
 * One review on the Reviews page: which dish and where, the words, then who wrote it and their
 * stars, with share, save and like at the bottom right.
 * A photo leads, full width, when there is one. Without one (or when it fails to load) the words
 * get the room instead, so a review is never a grey box.
 */
export const ReviewFeedCard = memo(function ReviewFeedCard({
  item,
  index,
  dateLabel,
  holdAction,
  onPress,
  onLongPress,
  isOwn,
  onLikeChange,
}: Props) {
  const { componentCornerCurve, componentRadii, palette, radii, spacing } = useHungryTheme();
  const { width } = useWindowDimensions();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const { review } = item;
  const photo = (review.photos[0] || review.photoThumbnails?.[0])?.trim();
  const showPhoto = Boolean(photo) && photo !== failedUri;
  const rating = review.rating ?? 0;
  const words = review.text.trim();
  const tags = (review.tags ?? []).slice(0, MAX_TAGS).join(" · ");

  return (
    <View>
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
        }}
      >
        {photo && showPhoto ? (
          <DishPhotoBanner
            testID="review-card-photo"
            uri={photo}
            onError={() => setFailedUri(photo)}
            style={{
              borderTopLeftRadius: componentRadii.card,
              borderTopRightRadius: componentRadii.card,
            }}
          >
            {review.photos.length > 1 ? (
              <View
                style={{
                  backgroundColor: palette.mediaScrimStrong,
                  borderRadius: radii.pill,
                  padding: spacing[1.5],
                  position: "absolute",
                  right: spacing[2],
                  top: spacing[2],
                }}
              >
                <AppSymbol
                  name="square.on.square"
                  fallback={Images}
                  color={palette.white}
                  size={16}
                />
              </View>
            ) : null}
          </DishPhotoBanner>
        ) : null}
        {/* The card's label already says all of this, so a screen reader hears it once. */}
        <View
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={{ gap: spacing[0.5], padding: spacing[3] }}
        >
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
              variant="body"
              numberOfLines={showPhoto ? 3 : 4}
              style={{ marginTop: spacing[1] }}
            >
              {showPhoto ? words : `“${words}”`}
            </AppText>
          ) : tags ? (
            <AppText variant="bodySmall" tone="secondary" style={{ marginTop: spacing[1] }}>
              {tags}
            </AppText>
          ) : null}
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: spacing[2],
              marginTop: spacing[2],
              minHeight: 44,
              paddingRight: reviewCardActionsWidth(width, isOwn) - spacing[1],
            }}
          >
            <Avatar uri={review.authorAvatarUrl} name={review.authorName} size={AVATAR_SIZE} />
            <View style={{ alignItems: "flex-start", flex: 1, gap: spacing[0.5] }}>
              <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
                {review.authorName}
              </AppText>
              {rating > 0 ? <ReviewStars rating={rating} size={14} /> : null}
            </View>
          </View>
        </View>
      </PressableScale>
      {/* Beside the card's button, not inside it, so a tap here never opens the review. */}
      <View style={{ bottom: spacing[3], position: "absolute", right: spacing[2] }}>
        <ReviewCardActions key={review.id} item={item} isOwn={isOwn} onLikeChange={onLikeChange} />
      </View>
    </View>
  );
});
