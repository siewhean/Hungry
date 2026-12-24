import { View } from "react-native";

import { HelpfulSymbol } from "@/components/dish/dishSymbols";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { AppText } from "@/components/ui/AppText";
import { PressableScale } from "@/components/ui/PressableScale";
import type { ReviewFeedItem } from "@/features/review/reviewFeed";
import type { ReviewHelpfulState } from "@/features/review/reviewHelpful";
import { shareReviewLink } from "@/features/review/shareReviewLink";
import { useHungryTheme } from "@/theme";
import { useReviewLike } from "./ReviewReaderActions";

const BUTTON_SIZE = 44;
const ICON_SIZE = 20;

type Props = {
  item: ReviewFeedItem;
  /** The viewer wrote it: they can share it, not like it. */
  isOwn: boolean;
  onLikeChange: (reviewId: string, state: ReviewHelpfulState) => void;
};

/** Share, then like, at the bottom right of a card on the Reviews page. */
export function ReviewCardActions({ item, isOwn, onLikeChange }: Props) {
  const { palette, spacing } = useHungryTheme();
  const { review } = item;
  const { liked, onLikePress } = useReviewLike(review, { name: "Reviews" }, (state) =>
    onLikeChange(review.id, state),
  );
  const color = liked.helpful ? palette.orange : palette.textSecondary;
  const button = {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[1],
    justifyContent: "center",
    minHeight: BUTTON_SIZE,
    minWidth: BUTTON_SIZE,
  } as const;

  return (
    <View style={{ flexDirection: "row" }}>
      {/* A hidden or removed review is not shared. */}
      {review.moderationState ? null : (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Share ${review.authorName}'s review`}
          onPress={() =>
            void shareReviewLink(
              {
                reviewId: review.id,
                authorName: review.authorName,
                dishName: item.dishName,
                venueName: item.venueName,
              },
              "ReviewFeedScreen",
            )
          }
          style={button}
        >
          <AppSymbol name="share" color={palette.textSecondary} size={ICON_SIZE} />
        </PressableScale>
      )}
      {isOwn ? null : (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Like ${review.authorName}'s review${liked.count > 0 ? `, ${liked.count} ${liked.count === 1 ? "like" : "likes"}` : ""}`}
          accessibilityState={{ selected: liked.helpful }}
          onPress={onLikePress}
          style={button}
        >
          <HelpfulSymbol
            color={color}
            fill={liked.helpful ? palette.orange : "none"}
            size={ICON_SIZE}
          />
          {liked.count > 0 ? (
            <AppText variant="bodySmall" style={{ color, fontWeight: "600" }}>
              {String(liked.count)}
            </AppText>
          ) : null}
        </PressableScale>
      )}
    </View>
  );
}
