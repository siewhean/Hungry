import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";

/** Saved stall ids, newest first; reads them first when this visit has not yet. */
export async function readSavedStallIds(): Promise<string[]> {
  if (useSessionStore.getState().isAuthenticated && !useStallInteractionStore.getState().isLoaded) {
    await useStallInteractionStore
      .getState()
      .loadInteractions(useProfileStore.getState().profile.id);
  }
  return Object.values(useStallInteractionStore.getState().interactions)
    .filter((interaction) => interaction.isSaved)
    .sort((left, right) => (right.savedAt ?? "").localeCompare(left.savedAt ?? ""))
    .map((interaction) => interaction.stallId);
}
