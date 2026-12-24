import { Pressable, StyleSheet, View } from "react-native";

import { PersonFollowPill } from "@/components/social/PersonFollowPill";
import { AppText, Avatar } from "@/components/ui";
import {
  CaptionPreview,
  OwnReviewActions,
  ReviewModerationNotice,
  ReviewMoreButton,
  ReviewPhotoStrip,
  ReviewReaderActions,
  ReviewStars,
} from "@/components/review";
import type { StallCommunityReview } from "@/features/detail/detailTransforms";
import { formatTimeAgo } from "@/lib/date/formatTimeAgo";
import { useHungryTheme } from "@/theme";

type Props = {
  review: StallCommunityReview;
  venueId: string;
  /** The signed-in diner wrote this review: they can edit or delete it. */
  isOwn: boolean;
  onOpenAuthor: () => void;
  onOpenDish: () => void;
  onUpdated: (patch: { rating: number; text: string }) => void;
  /** The review was deleted or hidden: drop it from the list. */
  onRemoved: () => void;
  /** Follows are on: a Follow pill beside an author you do not follow yet. */
  followable?: boolean;
};

/**
 * One community review on the stall page, laid out like a dish page's review: who, how many stars
 * and which dish, then the text, photos and owner reply, then one footer with the date and Helpful.
 */
export function StallReviewCard({
  review,
  venueId,
  isOwn,
  onOpenAuthor,
  onOpenDish,
  onUpdated,
  onRemoved,
  followable = false,
}: Props) {
  const { componentCornerCurve, componentRadii, palette, spacing } = useHungryTheme();
  return (
    <View
      style={[
        {
          padding: spacing[4],
          borderRadius: componentRadii.card,
          backgroundColor: palette.surface,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: palette.border,
        },
        componentCornerCurve,
      ]}
    >
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: spacing[3],
        }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Pressable
            accessible
            accessibilityRole={review.authorId ? "link" : undefined}
            accessibilityLabel={`Open ${review.authorName}'s profile`}
            disabled={!review.authorId}
            onPress={onOpenAuthor}
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: spacing[3],
              minHeight: 44,
            }}
          >
            <Avatar uri={review.avatarUrl} name={review.authorName} size={40} />
            <View style={{ flex: 1 }}>
              <AppText style={{ fontWeight: "900" }} numberOfLines={1}>
                {review.authorName}
              </AppText>
              {review.rating > 0 ? <ReviewStars rating={review.rating} /> : null}
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`Open ${review.dishName}`}
            onPress={onOpenDish}
            style={{ justifyContent: "center", minHeight: 44 }}
          >
            <AppText variant="bodySmall" tone="accent" numberOfLines={1}>
              on {review.dishName}
            </AppText>
          </Pressable>
        </View>
        {followable && !isOwn ? (
          <PersonFollowPill
            userId={review.authorId}
            name={review.authorName}
            avatarUrl={review.avatarUrl}
          />
        ) : null}
        {isOwn ? null : (
          <ReviewMoreButton
            review={{
              id: review.reviewId,
              authorId: review.authorId,
              authorName: review.authorName,
            }}
            returnRoute={{ name: "StallDetail", params: { venueId } }}
            onRemoved={onRemoved}
          />
        )}
      </View>
      <View style={{ marginTop: spacing[2], gap: spacing[1] }}>
        {isOwn && review.moderationState ? (
          <ReviewModerationNotice
            state={review.moderationState}
            reviewId={review.reviewId}
            dishName={review.dishName}
          />
        ) : null}
        <CaptionPreview text={review.text} />
      </View>

      {review.photos.length > 0 ? (
        <View style={{ marginTop: spacing[2] }}>
          <ReviewPhotoStrip
            photos={review.photos}
            thumbnails={review.photoThumbnails?.filter((item): item is string => Boolean(item))}
            subject={`${review.dishName}, review by ${review.authorName}`}
          />
        </View>
      ) : null}

      {isOwn ? (
        <View style={{ marginTop: spacing[2] }}>
          <OwnReviewActions
            review={{
              id: review.reviewId,
              rating: review.rating,
              text: review.text,
            }}
            onUpdated={onUpdated}
            onDeleted={onRemoved}
          />
        </View>
      ) : null}

      {review.merchantReply ? (
        <View
          accessible
          accessibilityLabel={`Reply from the owner: ${review.merchantReply.text}`}
          style={[
            {
              marginTop: spacing[2],
              padding: spacing[3],
              borderRadius: componentRadii.card,
              backgroundColor: palette.bgSoft,
              gap: spacing[1],
            },
            componentCornerCurve,
          ]}
        >
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              justifyContent: "space-between",
              gap: spacing[2],
            }}
          >
            <AppText variant="micro" style={{ fontWeight: "700" }}>
              Reply from the owner
            </AppText>
            {review.merchantReply.repliedAt ? (
              <AppText variant="micro" tone="muted">
                {formatTimeAgo(review.merchantReply.repliedAt)}
              </AppText>
            ) : null}
          </View>
          <AppText variant="bodySmall" tone="secondary">
            {review.merchantReply.text}
          </AppText>
        </View>
      ) : null}

      {/* One footer line: when it was written, and "Helpful" on someone else's review. */}
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          justifyContent: "space-between",
          marginTop: spacing[2],
        }}
      >
        <AppText variant="micro" tone="muted">
          {`${formatTimeAgo(review.createdAt)}${review.editedAt ? " · edited" : ""}`}
        </AppText>
        <ReviewReaderActions
          key={review.reviewId}
          review={{
            id: review.reviewId,
            authorId: review.authorId,
            authorName: review.authorName,
            helpfulCount: review.helpfulCount,
            viewerFoundHelpful: review.viewerFoundHelpful,
          }}
          isOwn={isOwn}
          returnRoute={{ name: "StallDetail", params: { venueId } }}
          onRemoved={onRemoved}
        />
      </View>
    </View>
  );
}
