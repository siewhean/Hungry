import { useEffect, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "@/lib/haptics";

import { ReviewShareStudio } from "@/components/share/ReviewShareStudio";
import { AppSymbol, AppText, Badge, Button, Card } from "@/components/ui";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { webShareUrl } from "@/constants/links";
import { shareLink } from "@/features/share/messagingShare";
import { canShareCardImage } from "@/features/share/shareCardImage";
import { reportError } from "@/lib/monitoring/reportError";
import { getServiceProvider } from "@/lib/services/serviceProvider";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";

interface ReviewSuccessModalProps {
  onOpenHistory: () => void;
  /** Opens the posted review on its own page (live data only; mock reviews live on the dish). */
  onOpenReview?: (reviewId: string) => void;
}

export function ReviewSuccessModal({ onOpenHistory, onOpenReview }: ReviewSuccessModalProps) {
  const { componentRadii, palette, radii, spacing } = useHungryTheme();
  const payload = useUIStore((state) => state.reviewSuccess);
  const hideReviewSuccess = useUIStore((state) => state.hideReviewSuccess);

  const [shareStudioOpen, setShareStudioOpen] = useState(false);
  const canViewReview = Boolean(
    payload?.reviewId && onOpenReview && getServiceProvider().mode !== "mock",
  );

  useEffect(() => {
    if (payload) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  }, [payload]);

  // A new confirmation starts on the confirmation, not on the share screen.
  useEffect(() => {
    setShareStudioOpen(false);
  }, [payload?.reviewId]);

  const shareAsLink = (reviewId: string) =>
    shareLink(
      {
        kind: "review",
        id: reviewId,
        message: `I reviewed ${payload?.dishName ?? "a dish"}${payload?.venueName ? ` at ${payload.venueName}` : ""} on Hungry`,
        url: webShareUrl("review", reviewId),
      },
      "system_share",
    ).catch((error: unknown) =>
      reportError(error, { screen: "ReviewSuccessModal", action: "share_review" }),
    );

  const studioReviewId = shareStudioOpen ? payload?.reviewId : undefined;

  return (
    <Modal
      animationType="fade"
      transparent
      visible={Boolean(payload)}
      onRequestClose={studioReviewId ? () => setShareStudioOpen(false) : hideReviewSuccess}
      accessibilityViewIsModal
    >
      {studioReviewId && payload ? (
        // Share opens the card screen in the same window, over the confirmation.
        <ReviewShareStudio
          source="review_posted"
          link={webShareUrl("review", studioReviewId)}
          card={{
            reviewId: studioReviewId,
            dishName: payload.dishName,
            venueName: payload.venueName,
            rating: payload.rating ?? 0,
            text: payload.text,
            tags: payload.tags,
            photoUrl: payload.photoUrl,
            authorName: payload.authorName ?? "",
          }}
          onClose={() => setShareStudioOpen(false)}
        />
      ) : (
        <SafeAreaView
          edges={["top", "bottom", "left", "right"]}
          accessibilityViewIsModal
          style={{
            flex: 1,
            backgroundColor: palette.overlay,
            alignItems: "center",
            justifyContent: "center",
            padding: spacing[5],
          }}
        >
          <Card style={{ width: "100%", gap: spacing[4], padding: spacing[5] }}>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between", gap: spacing[3] }}
            >
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: spacing[3], flex: 1 }}
              >
                <View
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: radii.pill,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: palette.successSoft,
                  }}
                >
                  <AppSymbol name="done" color={palette.success} size={28} />
                </View>
                <View style={{ flex: 1, gap: spacing[1] }}>
                  <AppText variant="h3">
                    {payload?.visibility === "private" ? "Saved to your diary" : "Review posted"}
                  </AppText>
                  <AppText tone="secondary">
                    {payload?.visibility === "private"
                      ? `Only you can see this entry for ${payload?.dishName ?? "this dish"}`
                      : `Thanks for sharing. It is now on ${payload?.dishName ?? "this dish"}`}
                    {payload?.venueName ? ` · ${payload.venueName}` : ""}
                  </AppText>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Done"
                accessibilityHint="Dismisses the review confirmation"
                onPress={hideReviewSuccess}
                style={{
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: 44,
                  minWidth: 44,
                }}
              >
                <AppText variant="bodySmallBold" style={{ color: palette.orangeText }}>
                  Done
                </AppText>
              </Pressable>
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}>
              {payload?.rating && payload.rating > 0 ? (
                <Badge label={`${payload.rating}/5 rating`} tone="orange" />
              ) : null}
              {payload?.tagCount ? (
                <Badge
                  label={`${payload.tagCount} ${payload.tagCount === 1 ? "taste tag" : "taste tags"}`}
                  tone="amber"
                />
              ) : null}
              {/* Points exist only where gamification is on; never show a made-up score. */}
              {FEATURE_FLAGS.gamificationEnabled && payload?.pointsEarned ? (
                <Badge label={`+${payload.pointsEarned} points`} tone="success" />
              ) : null}
            </View>

            {payload?.reviewId ? (
              <Button
                label="Share"
                onPress={() => {
                  const reviewId = payload.reviewId;
                  if (!reviewId) return;
                  // A picture card where this build can make one; a link otherwise.
                  if (canShareCardImage()) setShareStudioOpen(true);
                  else void shareAsLink(reviewId);
                }}
              />
            ) : null}
            {canViewReview && payload?.reviewId && onOpenReview ? (
              <Button
                label="View review"
                variant="secondary"
                onPress={() => {
                  const reviewId = payload.reviewId;
                  hideReviewSuccess();
                  if (reviewId) onOpenReview(reviewId);
                }}
              />
            ) : null}
            {canViewReview ? null : (
              // Without a review page (mock data) the history is the one place to see it.
              <Button
                label="Open review history"
                variant="secondary"
                onPress={() => {
                  hideReviewSuccess();
                  onOpenHistory();
                }}
              />
            )}
          </Card>
        </SafeAreaView>
      )}
    </Modal>
  );
}
