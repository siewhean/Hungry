/**
 * Pure rules for varying the dishes on Home between visits without losing the personal order.
 * The rails arrive already ranked for the diner (palate, liked dishes, openness). Variety only
 * lets a dish drift a few places either way, by a seeded amount that stays the same for the whole
 * visit, and pushes back the dishes the diner was shown last time. Nothing is dropped: a new
 * seed (a new visit, or a pull to refresh) just deals the same ranked pool differently.
 */

/** The most places a dish far down the ranking can drift. */
export const VARIETY_SPREAD = 10;
/** Places a dish shown on a recent visit is pushed back, so the top of the rail looks new. */
export const RECENT_PENALTY = 16;
/** How many recently shown dishes Home remembers on this phone. */
export const RECENT_SHOWN_LIMIT = 120;
/** Away from Home this long, the next visit gets a fresh seed. */
export const VISIT_GAP_MS = 20 * 60 * 1000;

/** A steady number from 0 up to (not including) 1 for one dish under one seed. */
export function seededUnit(seed: number, id: string): number {
  // FNV-1a over the id, started from the seed, then a final mix so near ids spread apart.
  let hash = (2166136261 ^ seed) >>> 0;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 2246822519) >>> 0;
  hash ^= hash >>> 13;
  return (hash >>> 0) / 4294967296;
}

/** A fresh seed for a new visit. Never 0, which means "no variety". */
export function newVarietySeed(random: () => number = Math.random): number {
  return Math.floor(random() * 0x7fffffff) + 1;
}

/**
 * The items in the same order, each one nudged by the seed and pushed back if `avoid` holds it.
 * The best-ranked items move least (the top one at most two places), so the first dish a diner
 * sees is still a strong match. Seed 0 returns the order untouched.
 */
export function varyOrder<T>(
  items: readonly T[],
  idOf: (item: T) => string,
  options: { seed: number; avoid?: ReadonlySet<string>; spread?: number },
): T[] {
  if (options.seed === 0 || items.length < 2) return [...items];
  const spread = options.spread ?? VARIETY_SPREAD;
  return items
    .map((item, index) => {
      const id = idOf(item);
      const drift = Math.min(spread, 2 + index * 0.75);
      const pushed = options.avoid?.has(id) ? RECENT_PENALTY : 0;
      return { item, index, key: index + seededUnit(options.seed, id) * drift + pushed };
    })
    .sort((a, b) => a.key - b.key || a.index - b.index)
    .map(({ item }) => item);
}

/** The remembered list with `shownIds` first (newest), no repeats, cut to the limit. */
export function rememberShown(
  recent: readonly string[],
  shownIds: readonly string[],
  limit: number = RECENT_SHOWN_LIMIT,
): string[] {
  return [...new Set([...shownIds, ...recent])].slice(0, limit);
}

/**
 * Instagram-style refresh rotation: strictly surfaces unseen dishes ahead of recently shown ones
 * (keeping palate rank order with subtle seeded variety among unseen items), and when the pool
 * wraps around, resurfaces the oldest-seen dishes first instead of repeating the latest batch.
 */
export function rotateFreshOrder<T>(
  items: readonly T[],
  idOf: (item: T) => string,
  options: { seed: number; seenOrder?: readonly string[]; spread?: number },
): T[] {
  if (options.seed === 0 || items.length < 2) return [...items];
  const seenRank = new Map<string, number>();
  const seenOrder = options.seenOrder ?? [];
  for (let index = 0; index < seenOrder.length; index += 1) {
    const id = seenOrder[index];
    if (!seenRank.has(id)) {
      seenRank.set(id, index);
    }
  }
  const unseen: T[] = [];
  const seen: { item: T; rank: number; unit: number }[] = [];
  for (const item of items) {
    const id = idOf(item);
    const rank = seenRank.get(id);
    if (rank === undefined) {
      unseen.push(item);
    } else {
      seen.push({ item, rank, unit: seededUnit(options.seed, id) });
    }
  }
  const orderedUnseen = varyOrder(unseen, idOf, {
    seed: options.seed,
    spread: options.spread,
  });
  const orderedSeen = seen
    .sort((a, b) => b.rank - a.rank || a.unit - b.unit)
    .map(({ item }) => item);
  return [...orderedUnseen, ...orderedSeen];
}
