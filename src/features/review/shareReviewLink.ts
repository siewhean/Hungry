import { webShareUrl } from "@/constants/links";
import { shareLink } from "@/features/share/messagingShare";
import { reportError } from "@/lib/monitoring/reportError";
import { useUIStore } from "@/store/useUIStore";

/** Opens the phone's share sheet with a link to one review. A failure is reported and said. */
export async function shareReviewLink(
  target: { reviewId: string; authorName: string; dishName: string; venueName?: string },
  screen: string,
): Promise<void> {
  try {
    await shareLink(
      {
        kind: "review",
        id: target.reviewId,
        message: `${target.authorName} reviewed ${target.dishName}${target.venueName ? ` at ${target.venueName}` : ""} on Hungry`,
        url: webShareUrl("review", target.reviewId),
      },
      "system_share",
    );
  } catch (error) {
    reportError(error, { screen, action: "share_review" });
    useUIStore
      .getState()
      .showToast({ message: "Couldn't open sharing. Try again.", tone: "warning" });
  }
}
