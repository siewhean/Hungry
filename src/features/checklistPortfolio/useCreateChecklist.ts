import { useState } from "react";

import { runListMutation } from "@/features/checklistPortfolio/runListMutation";
import { useChecklistStore } from "@/store/useChecklistStore";
import type { Checklist } from "@/types/domain";

/**
 * Starts a list with progress and opens it right away, so it can be named there. A failure is
 * shown to the diner and opens nothing.
 */
export function useCreateChecklist(onCreated: (checklistId: string) => void) {
  const createChecklist = useChecklistStore((state) => state.createChecklist);
  const [isCreating, setIsCreating] = useState(false);

  const create = async () => {
    if (isCreating) return;
    setIsCreating(true);
    let created: Checklist | undefined;
    const ok = await runListMutation(
      async () => {
        created = await createChecklist("New Checklist");
      },
      { failure: "Couldn't create the checklist." },
    );
    setIsCreating(false);
    if (ok && created) onCreated(created.id);
  };

  return { create, isCreating };
}
