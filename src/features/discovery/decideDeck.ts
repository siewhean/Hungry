/**
 * Decide for me, as a swipe deck: the pure rules behind the card stack.
 *
 * - `decideMealTitle`: the screen title from the Singapore clock.
 * - `decideCardTags` / `decideWalkLabel` / `decideOpenTag`: the three tags on a card.
 * - `decideReasonChip`: why a card was picked, from real signals only.
 * - `createDeck` / `swipeDeck` / `undoDeck` / `rerankDeck`: the session deck.
 * - `matchingStalls`: other stalls in the loaded pool that sell the same dish.
 *
 * Learning and undo: a swipe right records "dish_like", a swipe left "dismissed" (the profile
 * store persists them for a signed-in diner and keeps them on the device for a guest). Undo puts
 * the card back but does not try to take the signal back from the server. Instead the deck
 * remembers which way each dish was already recorded, and swiping it the same way again sends
 * nothing (`shouldRecord` is false). Swiping it the other way is new information and is sent.
 */

import { decideTasteScore } from "@/features/discovery/decideForMeCandidates";
import { formatDishPrice } from "@/features/detail/dishPrice";
import { normalizeFoodType } from "@/lib/ai/foodHistory";
import { tasteTrust } from "@/lib/ai/tasteTrust";
import { getSingaporeMinutes, type OpenState } from "@/utils/operatingHours";
import type { DishDetail, DishSummary, TasteVector } from "@/types/domain";

export type DecideSwipeDirection = "left" | "right";

// ---------------------------------------------------------------------------------------------
// Title

export type DecideMealTitle = "Breakfast" | "Lunch" | "Tea time" | "Dinner" | "Supper";

/** Breakfast 05:00-10:59, Lunch 11:00-14:59, Tea time 15:00-17:29, Dinner 17:30-21:29, else Supper. */
export function decideMealTitle(now: Date = new Date()): DecideMealTitle {
  const minutes = getSingaporeMinutes(now);
  if (minutes >= 5 * 60 && minutes < 11 * 60) return "Breakfast";
  if (minutes >= 11 * 60 && minutes < 15 * 60) return "Lunch";
  if (minutes >= 15 * 60 && minutes < 17 * 60 + 30) return "Tea time";
  if (minutes >= 17 * 60 + 30 && minutes < 21 * 60 + 30) return "Dinner";
  return "Supper";
}

// ---------------------------------------------------------------------------------------------
// Card tags

/** Walking pace used for "N min walk": about 80 metres a minute. */
export const WALK_METERS_PER_MINUTE = 80;

export function decideWalkMinutes(distanceMeters: number): number | undefined {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return undefined;
  return Math.max(1, Math.round(distanceMeters / WALK_METERS_PER_MINUTE));
}

export function decideWalkLabel(distanceMeters: number): string | undefined {
  const minutes = decideWalkMinutes(distanceMeters);
  return minutes ? `${minutes} min walk` : undefined;
}

/** A stall that closes within this many minutes says "Closes 9pm" instead of "Open till 9pm". */
export const CLOSING_SOON_MINUTES = 60;

function minutesUntilClock(detail: string, verb: string, now: Date): number | undefined {
  const match = new RegExp(`${verb} (\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)`, "i").exec(detail);
  if (!match) return undefined;
  const hour = (Number(match[1]) % 12) + (match[3].toLowerCase() === "pm" ? 12 : 0);
  const wait = hour * 60 + Number(match[2] ?? 0) - getSingaporeMinutes(now);
  return wait >= 0 ? wait : wait + 24 * 60;
}

/** "Open till 10pm", "Closes 9pm" (within the hour), "Open now", "Opens 7am", "Closed today". */
export function decideOpenTag(
  state: OpenState | undefined,
  now: Date = new Date(),
): string | undefined {
  if (!state || state.status === "unknown") return undefined;
  const detail = state.detail?.trim();
  if (state.status === "open") {
    if (!detail) return "Open now";
    const closesIn = minutesUntilClock(detail, "closes", now);
    if (closesIn === undefined) return detail;
    return closesIn <= CLOSING_SOON_MINUTES ? detail : detail.replace(/^closes/i, "Open till");
  }
  return detail || "Closed";
}

/** Price, walk, then open state; a halal dish with no known hours shows Halal instead. */
export function decideCardTags(
  dish: Pick<DishDetail, "price" | "priceRange" | "distanceMeters" | "dietaryFlags">,
  openState: OpenState | undefined,
  now: Date = new Date(),
): { price: string; walk?: string; third?: string } {
  const openTag = decideOpenTag(openState, now);
  return {
    price: formatDishPrice(dish),
    walk: decideWalkLabel(dish.distanceMeters),
    third: openTag ?? (dish.dietaryFlags.includes("halal") ? "Halal" : undefined),
  };
}

// ---------------------------------------------------------------------------------------------
// Reason chip

/** The food type a dish is counted under: its food type tag, else its first cuisine. */
export function decideFoodTypeKey(
  dish: Pick<DishSummary, "foodTypeTag" | "cuisineTags">,
): string | undefined {
  return normalizeFoodType(dish.foodTypeTag) ?? normalizeFoodType(dish.cuisineTags?.[0]);
}

/** Dish names compared across stalls: case, punctuation and "(Large)"-style notes ignored. */
export function normalizeDishName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const TASTE_AXES: (keyof TasteVector)[] = ["spicy", "rich", "sweet", "sour", "salty", "aromatic"];
/** Both the diner and the dish sit at or above this on an axis for it to count as a shared taste. */
export const STRONG_TASTE_AXIS = 6.5;
/** "Popular" needs this many ratings and this average. */
const POPULAR_MIN_REVIEWS = 5;
const POPULAR_MIN_RATING = 4;

export interface DecideReasonContext {
  /** Dishes the diner saved (favourites), newest first. */
  saved: DishSummary[];
  /** Dishes the diner liked (food history), newest first. */
  liked: DishSummary[];
  tasteVector: TasteVector;
  /** A trusted taste profile (hasTrustedTasteProfile). Without one, no taste reason is given. */
  hasTasteProfile: boolean;
  /** The deck placed this dish as a "new for you" exploration pick. */
  isExploration: boolean;
}

function isSimilar(dish: DishSummary, other: DishSummary): boolean {
  if (normalizeDishName(dish.name) === normalizeDishName(other.name)) return true;
  const type = decideFoodTypeKey(dish);
  return Boolean(type) && type === decideFoodTypeKey(other);
}

/**
 * Why this card was picked, from real signals only, in this order: an exploration pick says it is
 * new; a dish like one the diner saved or liked names that dish; a trusted taste match names the
 * shared strong axes (an estimated dish says "likely"); then a dish diners rate well says so. With
 * none of these the chip says only what is always true of the deck: the stall is close.
 */
export function decideReasonChip(dish: DishSummary, context: DecideReasonContext): string {
  if (context.isExploration) {
    const label =
      dish.foodTypeTag?.trim().toLowerCase() ||
      dish.cuisineTags?.[0]?.trim().toLowerCase() ||
      dish.name.toLowerCase();
    return `New for you: ${label}`;
  }
  if (context.saved.some((saved) => saved.id === dish.id)) return "You saved this one";
  const savedLike = context.saved.find((saved) => saved.id !== dish.id && isSimilar(dish, saved));
  if (savedLike) return `Like the ${savedLike.name.toLowerCase()} you saved`;
  const likedLike = context.liked.find((liked) => isSimilar(dish, liked));
  if (likedLike) {
    return likedLike.id === dish.id
      ? "You liked this before"
      : `Like the ${likedLike.name.toLowerCase()} you liked`;
  }
  const trust = tasteTrust(dish);
  if (context.hasTasteProfile && trust !== "unknown") {
    const shared = TASTE_AXES.filter(
      (axis) =>
        context.tasteVector[axis] >= STRONG_TASTE_AXIS &&
        dish.tasteVector[axis] >= STRONG_TASTE_AXIS,
    )
      .sort((a, b) => context.tasteVector[b] - context.tasteVector[a])
      .slice(0, 2);
    if (shared.length > 0 && trust === "estimated") return "Likely your taste";
    if (shared.length === 2) return `You like ${shared[0]} and ${shared[1]}`;
    if (shared.length === 1) return `You like it ${shared[0]}`;
  }
  return (dish.reviewCount ?? 0) >= POPULAR_MIN_REVIEWS && (dish.rating ?? 0) >= POPULAR_MIN_RATING
    ? "Popular near you"
    : "Close to you";
}

// ---------------------------------------------------------------------------------------------
// Session deck

/** Left swipes on one food type before it moves to the back of the deck for the session. */
export const DOWNRANK_AFTER_LEFT_SWIPES = 3;
/** About one card in this many is a "new for you" pick, when the diner has known favourites. */
export const EXPLORATION_EVERY = 6;

export interface DeckSwipe {
  dishId: string;
  direction: DecideSwipeDirection;
  /** 0 for the first swipe of the session, 1 for the next, and so on. */
  position: number;
  typeKey?: string;
}

export interface DeckState {
  /** Dish ids still to swipe, top card first. */
  order: string[];
  /** Swipes made this session, oldest first; undo takes the last one back. */
  swipes: DeckSwipe[];
  /** Which way each dish's taste signal was already recorded this session. */
  recorded: Record<string, DecideSwipeDirection>;
  /** Left swipes per food type this session. */
  leftByType: Record<string, number>;
  /** Food types pushed to the back for the rest of the session (kept after an undo). */
  downranked: string[];
  /** Food types swiped right this session. */
  likedTypes: string[];
  /** Ids the last rerank placed as "new for you". */
  exploration: string[];
}

export function createDeck(dishIds: string[]): DeckState {
  return {
    order: [...new Set(dishIds)],
    swipes: [],
    recorded: {},
    leftByType: {},
    downranked: [],
    likedTypes: [],
    exploration: [],
  };
}

export interface SwipeResult {
  state: DeckState;
  swipe?: DeckSwipe;
  /** False when this dish was already recorded this way (a re-swipe after undo). */
  shouldRecord: boolean;
  /** A food type that just reached the left-swipe limit ("Got it, fewer laksa tonight"). */
  newlyDownranked?: string;
}

/** Swipes the top card. `typeKey` is the dish's food type (decideFoodTypeKey). */
export function swipeDeck(
  state: DeckState,
  direction: DecideSwipeDirection,
  typeKey?: string,
): SwipeResult {
  const dishId = state.order[0];
  if (!dishId) return { state, shouldRecord: false };
  const swipe: DeckSwipe = { dishId, direction, position: state.swipes.length, typeKey };
  const shouldRecord = state.recorded[dishId] !== direction;
  const leftByType = { ...state.leftByType };
  let downranked = state.downranked;
  let likedTypes = state.likedTypes;
  let newlyDownranked: string | undefined;
  if (typeKey && direction === "left") {
    leftByType[typeKey] = (leftByType[typeKey] ?? 0) + 1;
    if (leftByType[typeKey] >= DOWNRANK_AFTER_LEFT_SWIPES && !downranked.includes(typeKey)) {
      downranked = [...downranked, typeKey];
      newlyDownranked = typeKey;
    }
  }
  if (typeKey && direction === "right" && !likedTypes.includes(typeKey)) {
    likedTypes = [...likedTypes, typeKey];
  }
  return {
    state: {
      ...state,
      order: state.order.slice(1),
      swipes: [...state.swipes, swipe],
      recorded: { ...state.recorded, [dishId]: direction },
      leftByType,
      downranked,
      likedTypes,
    },
    swipe,
    shouldRecord,
    newlyDownranked,
  };
}

/** Puts the last swiped card back on top. The recorded signal stays recorded (see the header). */
export function undoDeck(state: DeckState): { state: DeckState; undone?: DeckSwipe } {
  const undone = state.swipes[state.swipes.length - 1];
  if (!undone) return { state };
  const leftByType = { ...state.leftByType };
  if (undone.typeKey && undone.direction === "left") {
    leftByType[undone.typeKey] = Math.max(0, (leftByType[undone.typeKey] ?? 0) - 1);
  }
  const likedTypes =
    undone.typeKey &&
    undone.direction === "right" &&
    !state.swipes
      .slice(0, -1)
      .some((swipe) => swipe.direction === "right" && swipe.typeKey === undone.typeKey)
      ? state.likedTypes.filter((type) => type !== undone.typeKey)
      : state.likedTypes;
  return {
    state: {
      ...state,
      order: [undone.dishId, ...state.order.filter((id) => id !== undone.dishId)],
      swipes: state.swipes.slice(0, -1),
      leftByType,
      likedTypes,
    },
    undone,
  };
}

export interface RerankContext {
  dishById: ReadonlyMap<string, DishDetail>;
  /** The diner's taste vector now, after this session's swipes. */
  tasteVector: TasteVector;
  /** Order by taste (a trusted profile, or a like this session); otherwise keep the pool order. */
  useTaste: boolean;
  /** Food types the diner already likes (food history); exploration picks are outside these. */
  knownTypes: ReadonlySet<string>;
  isClosed: (dish: DishDetail) => boolean;
  /** Matches decideTasteScore's band: picks within it count as equally good. */
  band?: number;
}

/**
 * Reorders the cards still to come after a swipe: open stalls first, then the food types the
 * diner turned down three times go to the back, then by taste with the updated vector (in 5-point
 * bands, so near-equal picks keep their order). Then about one card in six, counted over the
 * whole session, is a food type the diner has not liked before ("new for you").
 */
export function rerankDeck(state: DeckState, context: RerankContext): DeckState {
  const band = context.band ?? 5;
  const downranked = new Set(state.downranked);
  const known = new Set([...context.knownTypes, ...state.likedTypes]);
  const rows = state.order
    .map((id, index) => {
      const dish = context.dishById.get(id);
      if (!dish) return undefined;
      const typeKey = decideFoodTypeKey(dish);
      return {
        id,
        index,
        typeKey,
        closed: context.isClosed(dish),
        down: Boolean(typeKey && downranked.has(typeKey)),
        tier: context.useTaste ? Math.floor(decideTasteScore(context.tasteVector, dish) / band) : 0,
      };
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row));
  rows.sort(
    (a, b) =>
      Number(a.closed) - Number(b.closed) ||
      Number(a.down) - Number(b.down) ||
      b.tier - a.tier ||
      a.index - b.index,
  );
  const isNew = (row: (typeof rows)[number]) =>
    Boolean(row.typeKey) && !known.has(row.typeKey as string) && !row.closed && !row.down;
  const exploration: string[] = [];
  if (known.size > 0) {
    const done = state.swipes.length;
    for (let slot = 0; slot < rows.length; slot += 1) {
      if ((done + slot) % EXPLORATION_EVERY !== EXPLORATION_EVERY - 1) continue;
      if (isNew(rows[slot])) {
        exploration.push(rows[slot].id);
        continue;
      }
      const from = rows.findIndex((row, index) => index > slot && isNew(row));
      if (from < 0) break;
      const [moved] = rows.splice(from, 1);
      rows.splice(slot, 0, moved);
      exploration.push(moved.id);
    }
  }
  return { ...state, order: rows.map((row) => row.id), exploration };
}

// ---------------------------------------------------------------------------------------------
// Match view

/**
 * Stalls in the loaded pool selling the same dish (normalised name): the swiped stall first, then
 * the nearest others, one row per stall, at most `limit`. No extra reads: the pool is in memory.
 */
export function matchingStalls(
  dish: DishDetail,
  pool: readonly DishDetail[],
  limit = 3,
): DishDetail[] {
  const name = normalizeDishName(dish.name);
  const seen = new Set([dish.venueId]);
  const others = pool
    .filter((candidate) => candidate.id !== dish.id && normalizeDishName(candidate.name) === name)
    .sort((a, b) => a.distanceMeters - b.distanceMeters)
    .filter((candidate) => {
      if (seen.has(candidate.venueId)) return false;
      seen.add(candidate.venueId);
      return true;
    });
  return [dish, ...others].slice(0, Math.max(1, limit));
}

/** "Got it, fewer laksa tonight" (today before dinner). */
export function downrankToast(typeKey: string, now: Date = new Date()): string {
  const meal = decideMealTitle(now);
  return `Got it, fewer ${typeKey} ${meal === "Dinner" || meal === "Supper" ? "tonight" : "today"}`;
}
