import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import { useReviewDraftStore, type PendingReviewTasteVote } from "@/store/useReviewDraftStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";

let activeDrain: Promise<void> | undefined;

function currentOwner(): string | null {
  const session = useSessionStore.getState();
  return session.isAuthenticated ? (session.authenticatedUserId ?? null) : null;
}

/**
 * Retry taste evidence independently of publishing. The RPC replaces a diner's rating for
 * the dish, so an ambiguous response can be tried again. Serializing prevents an older
 * in-flight attempt overwriting a newer vote from this device.
 */
export function flushReviewTasteVotes(): Promise<void> {
  if (activeDrain) return activeDrain;
  if (!currentOwner() || useUIStore.getState().isOffline) return Promise.resolve();

  async function drain() {
    const attempted = new Set<PendingReviewTasteVote>();
    while (!useUIStore.getState().isOffline) {
      const ownerId = currentOwner();
      if (!ownerId) return;
      const vote = useReviewDraftStore.getState().pendingTasteVotes.find(
        (item) => item.ownerId === ownerId && !attempted.has(item),
      );
      if (!vote) return;
      attempted.add(vote);
      try {
        await getHungryService().ai.adjustCommunityTasteVector(
          vote.dishId,
          vote.rating,
          vote.reviewId,
          ownerId,
        );
        useReviewDraftStore.getState().acknowledgeTasteVote(vote);
      } catch (error) {
        reportError(error, { screen: "ReviewScreen", action: "adjust_taste_vector" });
      }
    }
  }

  activeDrain = drain().finally(() => {
    activeDrain = undefined;
  });
  return activeDrain;
}
