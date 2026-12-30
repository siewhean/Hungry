import { useState } from "react";
import { View, useWindowDimensions } from "react-native";

import { HelpfulSymbol } from "@/components/dish/dishSymbols";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { AppText } from "@/components/ui/AppText";
import { PressableScale } from "@/components/ui/PressableScale";
import type { ReviewFeedItem } from "@/features/review/reviewFeed";
import type { ReviewHelpfulState } from "@/features/review/reviewHelpful";
import { saveDishAfterSignIn } from "@/features/auth/finishGuestAction";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { tapHaptic } from "@/lib/haptics";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { shareReviewLink } from "@/features/review/shareReviewLink";
import { useHungryTheme } from "@/theme";
import { useReviewLike } from "./ReviewReaderActions";

const BUTTON_SIZE = 44;
/** On a small phone the buttons sit closer, and their touch area reaches over the gap. */
const NARROW_BUTTON_WIDTH = 36;
const NARROW_SCREEN = 360;
/** Room for the number beside a like. */
const COUNT_WIDTH = 28;
const ICON_SIZE = 20;

/** How wide share, save and like are together, so the name beside them stops in time. */
export function reviewCardActionsWidth(screenWidth: number, isOwn: boolean): number {
  const button = screenWidth < NARROW_SCREEN ? NARROW_BUTTON_WIDTH : BUTTON_SIZE;
  return isOwn ? button * 2 : button * 3 + COUNT_WIDTH;
}

/** Saves a review's dish to Want to try, or takes it off again. */
function useDishSave(item: ReviewFeedItem) {
  const requireAccount = useRequireAccount();
  const showToast = useUIStore((state) => state.showToast);
  const saved = useProfileStore((state) => state.profile.favouriteDishIds.includes(item.dishId));
  const toggleFavourite = useProfileStore((state) => state.toggleFavourite);
  const [busy, setBusy] = useState(false);
  const onSavePress = async () => {
    const dish = item.dish ?? { id: item.dishId, venueId: item.venueId };
    const finish = () => void saveDishAfterSignIn(dish, () => true);
    if (!requireAccount(`Sign in to save ${item.dishName}`, { name: "Reviews" }, finish)) return;
    if (busy) return;
    setBusy(true);
    tapHaptic();
    try {
      const result = await toggleFavourite(dish, { surface: "review_feed" });
      if (result.status === "saved") {
        showToast({ message: "Saved to Want to try.", tone: "success" });
      } else if (result.status === "failed" && result.reason !== "pending") {
        showToast({ message: result.message, tone: "error" });
      }
    } finally {
      setBusy(false);
    }
  };
  return { saved, onSavePress };
}

type Props = {
  item: ReviewFeedItem;
  /** The viewer wrote it: they can share it, not like it. */
  isOwn: boolean;
  onLikeChange: (reviewId: string, state: ReviewHelpfulState) => void;
};

/** Share, save the dish, then like, at the bottom right of a card on the Reviews page. */
export function ReviewCardActions({ item, isOwn, onLikeChange }: Props) {
  const { palette, spacing } = useHungryTheme();
  const { review } = item;
  const { liked, onLikePress } = useReviewLike(review, { name: "Reviews" }, (state) =>
    onLikeChange(review.id, state),
  );
  const { saved, onSavePress } = useDishSave(item);
  const { width } = useWindowDimensions();
  const isNarrow = width < NARROW_SCREEN;
  const hitSlop = isNarrow ? (BUTTON_SIZE - NARROW_BUTTON_WIDTH) / 2 : undefined;
  const color = liked.helpful ? palette.orange : palette.textSecondary;
  const button = {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[1],
    justifyContent: "center",
    minHeight: BUTTON_SIZE,
    minWidth: isNarrow ? NARROW_BUTTON_WIDTH : BUTTON_SIZE,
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
          hitSlop={hitSlop}
          style={button}
        >
          <AppSymbol name="share" color={palette.textSecondary} size={ICON_SIZE} />
        </PressableScale>
      )}
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`Save ${item.dishName}`}
        accessibilityHint={saved ? "Takes it off Want to try" : "Adds it to Want to try"}
        accessibilityState={{ selected: saved }}
        hitSlop={hitSlop}
        onPress={() => void onSavePress()}
        style={button}
      >
        <AppSymbol
          name={saved ? "savedMark" : "saveMark"}
          color={saved ? palette.orange : palette.textSecondary}
          size={ICON_SIZE}
        />
      </PressableScale>
      {isOwn ? null : (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Like ${review.authorName}'s review${liked.count > 0 ? `, ${liked.count} ${liked.count === 1 ? "like" : "likes"}` : ""}`}
          accessibilityState={{ selected: liked.helpful }}
          hitSlop={hitSlop}
          onPress={onLikePress}
          // The thumb keeps its place whether or not a number follows it.
          style={{
            ...button,
            justifyContent: "flex-start",
            paddingLeft: (button.minWidth - ICON_SIZE) / 2,
          }}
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
