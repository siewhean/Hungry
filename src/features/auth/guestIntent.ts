import { getHungryService } from "@/lib/services/serviceProvider";
import { triedDishFacts } from "@/store/useAchievementTallyStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useSocialStore } from "@/store/useSocialStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import { markDishTried, saveDishAfterSignIn, saveStallAfterSignIn } from "./finishGuestAction";

export type GuestIntent = {
  kind: "save-dish" | "save-stall" | "try-dish" | "try-stall" | "follow-user";
  targetId: string;
};

export type PendingGuestIntent = GuestIntent & { expiresAt: number };

const RETURN_TARGET = {
  "save-dish": ["DishDetail", "dishId"],
  "try-dish": ["DishDetail", "dishId"],
  "try-stall": ["StallDetail", "venueId"],
  "save-stall": ["StallDetail", "venueId"],
  "follow-user": ["UserProfile", "authorId"],
} as const;

export function makeGuestIntent(intent: GuestIntent): PendingGuestIntent | undefined {
  if (
    !Object.hasOwn(RETURN_TARGET, intent.kind) ||
    !/^[a-z\d][a-z\d._:-]{0,127}$/i.test(intent.targetId)
  ) {
    return undefined;
  }
  return { ...intent, expiresAt: Date.now() + 24 * 60 * 60 * 1000 };
}

export function isGuestIntentReturn(
  intent: GuestIntent,
  route: { name: string; params?: object } | undefined,
): boolean {
  const [routeName, idParam] = RETURN_TARGET[intent.kind] ?? [];
  return (
    !!route &&
    route.name === routeName &&
    (route.params as Record<string, unknown> | undefined)?.[idParam] === intent.targetId
  );
}

export async function runGuestIntent(intent: GuestIntent, userId: string): Promise<boolean> {
  const isOwner = () =>
    useSessionStore.getState().authenticatedUserId === userId &&
    useProfileStore.getState().profile.id === userId;
  if (!isOwner()) return false;
  const service = getHungryService();
  switch (intent.kind) {
    case "save-dish": {
      const dish = await service.discovery.getDish(intent.targetId);
      return !!dish && isOwner() && (await saveDishAfterSignIn(dish, isOwner));
    }
    case "save-stall":
      return saveStallAfterSignIn(intent.targetId, undefined, isOwner);
    case "try-dish": {
      const dish = await service.discovery.getDish(intent.targetId);
      if (!dish || !isOwner()) return false;
      return (await markDishTried(dish, triedDishFacts(dish, false), isOwner)).saved;
    }
    case "try-stall": {
      const stalls = useStallInteractionStore.getState();
      await stalls.loadInteractions(userId);
      if (!isOwner()) return false;
      if (!stalls.getInteraction(intent.targetId)?.isTried) {
        await stalls.markTried(userId, intent.targetId, "StallDetail");
      }
      return true;
    }
    case "follow-user": {
      if (intent.targetId === userId) return false;
      const relationship = await service.social.followUser(intent.targetId, userId);
      if (!isOwner()) return false;
      const social = useSocialStore.getState();
      social.setFollowedUserId(intent.targetId, relationship === "approved");
      social.setFollowRequested(intent.targetId, relationship === "pending");
      return true;
    }
  }
}
