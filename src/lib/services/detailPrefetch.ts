import { getServiceProvider, stallReadsV2Enabled } from "@/lib/services/serviceProvider";
import {
  prefetchDishPageViaRpc,
  prefetchStallPageViaRpc,
} from "@/lib/services/supabase/supabaseRepository";

/**
 * Press-in read-ahead for the stall and dish pages (see prefetchStallPageViaRpc). A press-in also
 * fires when a scroll starts on a card, so the read-ahead has a budget: at most PRESS_BUDGET reads
 * ahead per PRESS_WINDOW_MS. A real tap past the budget just reads when the page opens.
 */
export const PRESS_BUDGET = 8;
export const PRESS_WINDOW_MS = 30_000;
let recentPresses: number[] = [];

/** Spends one read-ahead from the budget; false once it is used up for this window. */
export function takePressBudget(now: number): boolean {
  recentPresses = recentPresses.filter((at) => now - at < PRESS_WINDOW_MS);
  if (recentPresses.length >= PRESS_BUDGET) return false;
  recentPresses.push(now);
  return true;
}

/** Live (Supabase) builds only: the other data sources answer from memory already. */
function readsAhead(): boolean {
  return getServiceProvider().mode === "supabase";
}

/** The stall read the pages will make in this build, so the read ahead is that one. */
export function stallReadAhead(): { legacy: boolean } {
  return { legacy: !stallReadsV2Enabled() };
}

export function prefetchStallPage(venueId: string | undefined, now = Date.now()): void {
  if (!venueId || !readsAhead() || !takePressBudget(now)) return;
  prefetchStallPageViaRpc(venueId, stallReadAhead());
}

export function prefetchDishPage(
  dishId: string | undefined,
  venueId?: string,
  now = Date.now(),
): void {
  if (!dishId || !readsAhead() || !takePressBudget(now)) return;
  prefetchDishPageViaRpc(dishId, venueId, stallReadAhead());
}

/** Tests: start with a full budget. */
export function resetPressBudget(): void {
  recentPresses = [];
}
