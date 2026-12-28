import { useEffect, useState } from "react";

import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { ReviewPortfolioLabel } from "@/lib/services/types";
import { useSessionStore } from "@/store/useSessionStore";

/** The server reads at most this many reviews at once. */
export const REVIEW_LABELS_BATCH = 50;

const EMPTY: ReadonlyMap<string, ReviewPortfolioLabel> = new Map();

/**
 * The words beside a review of its author's gold dish: "Emma's best laksa". Null for a place in
 * the older top three across all foods, which rankings per food replaced.
 */
export function portfolioLabelText(
  label: Pick<ReviewPortfolioLabel, "foodType">,
  authorName: string,
): string | null {
  const foodType = label.foodType?.trim().toLowerCase();
  if (!foodType) return null;
  const name = authorName.trim();
  return `${name ? `${name}'s` : "Their"} best ${foodType}`;
}

/**
 * The Food Portfolio label of each review on screen, by review id: one batched read. The server
 * returns a label only when the review's dish is its author's best of that dish type (or in an
 * older top three, which shows nothing) and the author has at least five public dishes. A failed read is reported and shows
 * no labels.
 */
export function useReviewPortfolioLabels(
  reviewIds: string[],
): ReadonlyMap<string, ReviewPortfolioLabel> {
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const enabled = FEATURE_FLAGS.foodPortfolioEnabled && isAuthenticated;
  const key = enabled ? [...new Set(reviewIds)].slice(0, REVIEW_LABELS_BATCH).join(",") : "";
  const [labels, setLabels] = useState<{
    key: string;
    map: ReadonlyMap<string, ReviewPortfolioLabel>;
  }>({ key: "", map: EMPTY });

  useEffect(() => {
    if (!key) return undefined;
    let active = true;
    getHungryService()
      .foodPortfolio.getReviewPortfolioLabels(key.split(","))
      .then((rows) => {
        if (active) setLabels({ key, map: new Map(rows.map((row) => [row.reviewId, row])) });
      })
      .catch((error: unknown) => {
        // The label is extra: the review shows without it.
        reportError(error, { screen: "Reviews", action: "load_portfolio_labels" });
      });
    return () => {
      active = false;
    };
  }, [key]);

  return key && labels.key === key ? labels.map : EMPTY;
}
