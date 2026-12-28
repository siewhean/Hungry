import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "@/lib/haptics";

import { ReviewShareStudio } from "@/components/share/ReviewShareStudio";
import { MedalOfferRow, type MedalOfferStatus } from "@/components/foodRanking/MedalOfferRow";
import { AccessibleImage, AppSymbol, AppText, Badge, Button } from "@/components/ui";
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
  /** Opens the ranking of a food, where the medals above this one are given first. */
  onRankFood?: (foodType: string) => void;
}

const PHOTO_SIZE = 104;

/** The dish on the edge of the sheet; a tick where there is no picture of it. */
function PostedPhoto({ uri }: { uri?: string }) {
  const { palette, radii } = useHungryTheme();
  const [failed, setFailed] = useState(false);
  const frame = {
    alignItems: "center",
    alignSelf: "center",
    backgroundColor: palette.surface,
    borderRadius: radii.xl,
    height: PHOTO_SIZE,
    justifyContent: "center",
    marginTop: -PHOTO_SIZE / 2,
    padding: 4,
    width: PHOTO_SIZE,
  } as const;
  return (
    <View style={frame}>
      {uri && !failed ? (
        <AccessibleImage
          source={{ uri }}
          accessibilityLabel=""
          contentFit="cover"
          onError={() => setFailed(true)}
          style={{ borderRadius: radii.lg, height: "100%", width: "100%" }}
        />
      ) : (
        <AppSymbol name="done" color={palette.success} size={48} />
      )}
    </View>
  );
}

export function ReviewSuccessModal({
  onOpenHistory,
  onOpenReview,
  onRankFood,
}: ReviewSuccessModalProps) {
  const { palette, radii, spacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  const payload = useUIStore((state) => state.reviewSuccess);
  const hideReviewSuccess = useUIStore((state) => state.hideReviewSuccess);

  const [shareStudioOpen, setShareStudioOpen] = useState(false);
  const [medal, setMedal] = useState<MedalOfferStatus>("none");
  const medalOffered = medal !== "none";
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
    setMedal("none");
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

  const isPrivate = payload?.visibility === "private";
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
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <Pressable
            accessible={false}
            onPress={hideReviewSuccess}
            style={[StyleSheet.absoluteFill, { backgroundColor: palette.overlay }]}
          />
          <View
            style={{
              backgroundColor: palette.surface,
              borderTopLeftRadius: radii.xl,
              borderTopRightRadius: radii.xl,
              gap: spacing[4],
              paddingBottom: insets.bottom + spacing[3],
              paddingHorizontal: spacing[5],
              paddingTop: spacing[3],
            }}
          >
            <PostedPhoto uri={payload?.photoUrl ?? payload?.dishImageUrl} />
            <View style={{ alignItems: "center", gap: spacing[1] }}>
              <AppText variant="h2" accessibilityRole="header">
                {isPrivate ? "Saved to your diary" : "Posted"}
              </AppText>
              {medalOffered ? null : (
                <AppText tone="secondary" style={{ textAlign: "center" }}>
                  {isPrivate ? "Only you can see your entry for" : "Your review is now on"}
                  {` ${payload?.dishName ?? "this dish"}`}
                  {payload?.venueName ? ` at ${payload.venueName}.` : "."}
                </AppText>
              )}
              {/* Points exist only where gamification is on; never show a made-up score. */}
              {FEATURE_FLAGS.gamificationEnabled && payload?.pointsEarned ? (
                <Badge label={`+${payload.pointsEarned} points`} tone="success" />
              ) : null}
            </View>

            {payload?.portfolioPostId && payload.foodType ? (
              <MedalOfferRow
                key={payload.portfolioPostId}
                postId={payload.portfolioPostId}
                foodType={payload.foodType}
                onStatus={setMedal}
                onRankFood={(foodType) => {
                  hideReviewSuccess();
                  onRankFood?.(foodType);
                }}
              />
            ) : null}

            <View style={{ gap: spacing[2] }}>
              {payload?.reviewId ? (
                <Button
                  label="Share"
                  variant={medalOffered ? "secondary" : "primary"}
                  leftIcon={
                    <AppSymbol
                      name="share"
                      size={18}
                      color={medalOffered ? palette.text : palette.textOnPrimary}
                    />
                  }
                  onPress={() => {
                    const reviewId = payload.reviewId;
                    if (!reviewId) return;
                    // A picture card where this build can make one; a link otherwise.
                    if (canShareCardImage()) setShareStudioOpen(true);
                    else void shareAsLink(reviewId);
                  }}
                />
              ) : null}
              {medalOffered ? null : canViewReview && payload?.reviewId && onOpenReview ? (
                <Button
                  label="View review"
                  variant="secondary"
                  onPress={() => {
                    const reviewId = payload.reviewId;
                    hideReviewSuccess();
                    if (reviewId) onOpenReview(reviewId);
                  }}
                />
              ) : (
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
              <Button
                label={medal === "offered" ? "Not now" : "Done"}
                variant="ghost"
                accessibilityHint="Dismisses the review confirmation"
                onPress={hideReviewSuccess}
              />
            </View>
          </View>
        </View>
      )}
    </Modal>
  );
}
