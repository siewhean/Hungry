import { formatTimeAgo } from "@/lib/date/formatTimeAgo";

/** The dated provenance for the displayed price, when its check time is known. */
export function formatDishPriceChecked(checkedAt: string | undefined): string | undefined {
  if (!checkedAt || Number.isNaN(new Date(checkedAt).getTime())) return undefined;
  return `Price checked ${formatTimeAgo(checkedAt)}`;
}
