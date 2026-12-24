import { formatTimeAgo } from "@/lib/date/formatTimeAgo";

/** "Updated 3d ago" for a dish, or undefined when the catalog has no usable timestamp. */
export function formatDishUpdated(updatedAt: string | undefined): string | undefined {
  if (!updatedAt || Number.isNaN(new Date(updatedAt).getTime())) return undefined;
  return `Updated ${formatTimeAgo(updatedAt)}`;
}

/** The dated provenance for the displayed price, when its check time is known. */
export function formatDishPriceChecked(checkedAt: string | undefined): string | undefined {
  if (!checkedAt || Number.isNaN(new Date(checkedAt).getTime())) return undefined;
  return `Price checked ${formatTimeAgo(checkedAt)}`;
}
