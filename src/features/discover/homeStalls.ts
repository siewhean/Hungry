/**
 * Pure rules for the stall list on Home: the open-state line and the order. The screen passes
 * the cards it already holds; nothing here reads a service.
 */
import type { DishDetail, VenueSummary } from "@/types/domain";
import { getClosureLabel, isClosureActive } from "@/features/merchant/closure";
import {
  FRESH_REVIEW_LIMIT,
  MAX_QUALITY_POINTS,
  qualityPoints,
} from "@/features/discover/rankingBalance";
import { DISTANCE_DECAY_FLOOR, distanceDecayFactor } from "@/lib/ai/tasteEngine";
import { getVenueOpenState } from "@/utils/operatingHours";
import { getScheduleOpenState, hasWeeklyHours } from "@/utils/openingSchedule";

type OpenStateVenue = Pick<
  VenueSummary,
  | "operatingHours"
  | "isOpen"
  | "closedUntil"
  | "openingSchedule"
  | "closureNotice"
  | "availabilityUnverified"
>;

/** The stall page's rule on Home too: a merchant's "Closed today" / "Reopens 3 Nov" comes first. */
export function openStateOf(venue: OpenStateVenue, now: Date = new Date()) {
  if (venue.availabilityUnverified) return { status: "unknown" as const, detail: undefined };
  if (isClosureActive(venue.closedUntil, now)) {
    return { status: "closed" as const, detail: getClosureLabel(venue.closedUntil, now) };
  }
  // The structured schedule (a merchant's, or the one read from the hours board) wins over the
  // listed text, as on the stall page.
  // A false flag only means "closed" when the stall also says why; on its own it is a stale
  // default and the hours decide, as on the stall page (R5-STALL-13).
  const isOpen = venue.isOpen || !venue.closureNotice?.trim();
  return hasWeeklyHours(venue.openingSchedule)
    ? getScheduleOpenState(venue.openingSchedule, isOpen, now)
    : getVenueOpenState(venue.operatingHours, isOpen, now);
}

/** Whether a stall is open now (or unverified during partial/fallback load so lists never blank). */
export function isVenueOpenNow(venue: OpenStateVenue, now: Date = new Date()): boolean {
  if (venue.availabilityUnverified) return true;
  return openStateOf(venue, now).status === "open";
}

/** Whether a stall is open now from its hours, or undefined when they cannot be read. */
export function isOpenFromHours(venue: OpenStateVenue): boolean | undefined {
  const { status } = openStateOf(venue);
  return status === "unknown" ? undefined : status === "open";
}

/**
 * The shortest honest words for a row: "Open now", "Opens 5pm" or "Closed"; nothing when the
 * hours cannot be read.
 */
export function getShortOpenLabel(venue: OpenStateVenue) {
  const { status, detail } = openStateOf(venue);
  if (status === "unknown") return undefined;
  if (status === "open") return { text: "Open now", open: true };
  return { text: detail && /^opens/i.test(detail) ? detail : "Closed", open: false };
}

export type HomeStallCard = { venue: VenueSummary; topDish?: DishDetail };

/** "Open · Closes 9pm" / "Closed · Opens 5pm" for stall rows; nothing when hours are unknown. */
export function getStallRowOpenLabel(venue: OpenStateVenue) {
  const state = openStateOf(venue);
  if (state.status === "unknown") return undefined;
  const status = state.status === "open" ? "Open" : "Closed";
  // "Open 24 hours" says it all; "Closed today" and "Closed for today" only repeat the status.
  if (status === "Open" && /^open/i.test(state.detail ?? "")) return state.detail;
  return state.detail && !/^closed/i.test(state.detail) ? `${status} · ${state.detail}` : status;
}

const OPEN_RANK = { open: 0, unknown: 1, closed: 2 } as const;

export function isStallClosed(venue: OpenStateVenue) {
  return openStateOf(venue).status === "closed";
}

export function distanceOf({ venue, topDish }: HomeStallCard) {
  return venue.distanceMeters ?? topDish?.distanceMeters ?? Number.POSITIVE_INFINITY;
}

export function ratingScore({ topDish }: HomeStallCard) {
  return (topDish?.rating ?? 0) * 100 + (topDish?.reviewCount ?? 0);
}

/**
 * How good a stall looks for the list: near beats far, and a well-reviewed stall beats a poorly
 * reviewed one at a similar distance. Quality is worth up to 30% of the score, only as far as the
 * number of reviews backs it (see qualityPoints).
 */
export function stallListScore(card: HomeStallCard): number {
  const distance = distanceOf(card);
  const nearness = Number.isFinite(distance) ? distanceDecayFactor(distance) : DISTANCE_DECAY_FLOOR;
  const points = card.topDish ? qualityPoints(card.topDish.rating, card.topDish.reviewCount) : 0;
  const quality = 0.5 + points / (2 * MAX_QUALITY_POINTS);
  return nearness * (0.7 + 0.3 * quality);
}

/** True for a stall whose top dish has too few reviews to judge: it is new to the list. */
export function isUnprovenStall(card: HomeStallCard): boolean {
  return Boolean(card.topDish) && (card.topDish?.reviewCount ?? 0) < FRESH_REVIEW_LIMIT;
}

/** Open first, then stalls with a menu, then the best near-and-good score, then nearest. */
export function compareHomeStalls(a: HomeStallCard, b: HomeStallCard): number {
  const openOrder = OPEN_RANK[openStateOf(a.venue).status] - OPEN_RANK[openStateOf(b.venue).status];
  if (openOrder !== 0) return openOrder;
  const menuOrder = Number(!a.topDish) - Number(!b.topDish);
  if (menuOrder !== 0) return menuOrder;
  const scoreOrder = stallListScore(b) - stallListScore(a);
  if (Math.abs(scoreOrder) > 1e-9) return scoreOrder;
  const distanceA = distanceOf(a);
  const distanceB = distanceOf(b);
  if (distanceA !== distanceB) return distanceA < distanceB ? -1 : 1;
  return ratingScore(b) - ratingScore(a);
}
