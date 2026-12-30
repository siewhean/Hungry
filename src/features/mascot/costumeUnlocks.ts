import {
  COSTUME_UNLOCK_TARGET,
  NOODLE_COSTUME_META_BY_SLUG,
  SINGAPORE_NOODLE_COLLECTION_01_META,
  type NoodleCostumeSlug,
} from "@/features/paywall/munchyCostumeMeta";
import type { DishSummary } from "@/types/domain";

export type DishCostumeMatchInput = Pick<DishSummary, "id" | "name"> & {
  tags?: readonly string[];
  category?: string;
  dishType?: string;
};

/** Lower-case words only: punctuation and hyphens become spaces ("Char-Kway-Teow" -> "char kway teow"). */
function normaliseWords(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const TOKEN_PATTERNS = new Map<string, RegExp>();

/**
 * A token matches as a whole phrase, with an optional plural "s"/"es" on its last word, so
 * "bcm" never matches inside another word and "fishball noodle" still matches "Fishball Noodles".
 */
function tokenPattern(token: string): RegExp {
  const key = normaliseWords(token);
  let pattern = TOKEN_PATTERNS.get(key);
  if (!pattern) {
    pattern = new RegExp(`(?:^| )${escapeRegExp(key)}(?:e?s)?(?= |$)`);
    TOKEN_PATTERNS.set(key, pattern);
  }
  return pattern;
}

/**
 * Matches a dish's name, category/dishType, and tags against the 12 Singapore Noodle Collection 01
 * costumes. Each field is matched on its own, by whole words, case-insensitively.
 */
export function matchDishToCostumeSlugs(dish: DishCostumeMatchInput): NoodleCostumeSlug[] {
  const fields = [dish.name, dish.dishType, dish.category, ...(dish.tags ?? [])]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map(normaliseWords)
    .filter((value) => value.length > 0);

  if (fields.length === 0) return [];

  const matched: NoodleCostumeSlug[] = [];
  for (const costume of SINGAPORE_NOODLE_COLLECTION_01_META) {
    const hit = costume.matchTokens.some((token) => {
      const pattern = tokenPattern(token);
      return fields.some((field) => pattern.test(field));
    });
    if (hit) matched.push(costume.slug);
  }
  return matched;
}

export interface DistinctDishTryResult {
  nextTriedDishIdsByCostume: Partial<Record<NoodleCostumeSlug, string[]>>;
  nextUnlockedSlugs: NoodleCostumeSlug[];
  newlyUnlocked: NoodleCostumeSlug[];
  matchedSlugs: NoodleCostumeSlug[];
}

/**
 * Pure 20-distinct-dish unlock evaluator.
 * - Strictly deduplicates by dish.id per costume slug (retrying the same dish never increments).
 * - Never grants early unlock from Hungry+ or any subscription tier.
 */
export function recordDistinctDishTry(params: {
  dish: DishCostumeMatchInput;
  triedDishIdsByCostume: Partial<Record<NoodleCostumeSlug, readonly string[]>>;
  unlockedSlugs: readonly NoodleCostumeSlug[];
}): DistinctDishTryResult {
  const { dish, triedDishIdsByCostume, unlockedSlugs } = params;
  const matchedSlugs = matchDishToCostumeSlugs(dish);

  const nextTried: Partial<Record<NoodleCostumeSlug, string[]>> = {};
  for (const [slug, ids] of Object.entries(triedDishIdsByCostume) as [
    NoodleCostumeSlug,
    readonly string[] | undefined,
  ][]) {
    if (ids) nextTried[slug] = [...ids];
  }

  const unlockedSet = new Set<NoodleCostumeSlug>(unlockedSlugs);
  const newlyUnlocked: NoodleCostumeSlug[] = [];

  for (const slug of matchedSlugs) {
    const existing = nextTried[slug] ?? [];
    if (!existing.includes(dish.id)) {
      existing.push(dish.id);
      nextTried[slug] = existing;
    }
    if (existing.length >= COSTUME_UNLOCK_TARGET && !unlockedSet.has(slug)) {
      unlockedSet.add(slug);
      newlyUnlocked.push(slug);
    }
  }

  return {
    nextTriedDishIdsByCostume: nextTried,
    nextUnlockedSlugs: Array.from(unlockedSet),
    newlyUnlocked,
    matchedSlugs,
  };
}

export function getCostumeProgress(
  slug: NoodleCostumeSlug,
  triedDishIdsByCostume: Partial<Record<NoodleCostumeSlug, readonly string[]>>,
  unlockedSlugs: readonly NoodleCostumeSlug[],
): { count: number; target: number; remaining: number; unlocked: boolean; ratio: number } {
  const count = triedDishIdsByCostume[slug]?.length ?? 0;
  const unlocked = unlockedSlugs.includes(slug) || count >= COSTUME_UNLOCK_TARGET;
  const clamped = Math.min(COSTUME_UNLOCK_TARGET, count);
  return {
    count,
    target: COSTUME_UNLOCK_TARGET,
    remaining: Math.max(0, COSTUME_UNLOCK_TARGET - count),
    unlocked,
    ratio: clamped / COSTUME_UNLOCK_TARGET,
  };
}

export function isValidCostumeSlug(slug: unknown): slug is NoodleCostumeSlug {
  return (
    typeof slug === "string" &&
    Object.prototype.hasOwnProperty.call(NOODLE_COSTUME_META_BY_SLUG, slug)
  );
}
