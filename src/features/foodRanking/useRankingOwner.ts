import { useEffect, useState } from "react";

import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";

export interface RankingOwner {
  name?: string;
  avatarUrl?: string;
  /** No such account, or it is hidden from this viewer. */
  missing: boolean;
}

/** The owner's name and photo, for a page opened from a link that only knows the id. */
export function useRankingOwner(userId: string, isSelf: boolean): RankingOwner {
  const [owner, setOwner] = useState<RankingOwner>({ missing: false });
  useEffect(() => {
    if (isSelf) return undefined;
    let isActive = true;
    setOwner({ missing: false });
    void getHungryService()
      .profile.getPublicProfile(userId)
      .then((row) => {
        if (!isActive) return;
        setOwner(
          row
            ? { name: row.displayName?.trim(), avatarUrl: row.avatarUrl, missing: false }
            : { missing: true },
        );
      })
      .catch((error) => {
        reportError(error, { screen: "FoodRanking", action: "load_owner" });
      });
    return () => {
      isActive = false;
    };
  }, [isSelf, userId]);
  return owner;
}
