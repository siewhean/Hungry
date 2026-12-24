/**
 * Symmetric Singapore hawker & casual-dining dish aliases + common spelling variants/typos.
 * Every group maps any member symmetrically to the rest of its group so queries like
 * "ckt", "economy rice", "laska", or "har mee" find the full set of dishes.
 */
export const SG_DISH_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ["char kway teow", "char kuey teow", "char kway tiao", "ckt", "fried kway teow"],
  ["bak chor mee", "bcm", "minced meat noodle", "mushroom minced meat noodle"],
  ["bak kut teh", "bkt", "pork rib soup"],
  ["cai png", "cai fan", "economy rice", "mixed veg rice", "mixed vegetable rice", "chap chye png"],
  ["laksa", "laska", "katong laksa", "curry laksa"],
  ["thosai", "dosai", "dosa"],
  ["prawn mee", "prawn noodle", "har mee", "hae mee"],
  ["wanton mee", "wonton mee", "wanton noodle", "wonton noodle"],
  ["mee goreng", "maggi goreng", "mi goreng"],
  ["roti prata", "prata", "roti canai"],
  ["fishball noodle", "fish ball noodle", "fishball mee", "fishball kway teow"],
  ["hokkien mee", "hokkien prawn mee", "fried hokkien mee"],
  ["chicken rice", "hainanese chicken rice"],
  ["nasi lemak", "nasi lemak ayam"],
];

const TYPO_CANONICAL_MAP: Record<string, string> = {
  laska: "laksa",
  "char kuey teow": "char kway teow",
  "char kway tiao": "char kway teow",
  ckt: "char kway teow",
  bcm: "bak chor mee",
  bkt: "bak kut teh",
  dosai: "thosai",
  dosa: "thosai",
};

/** Normalises known Singapore hawker typos and shorthands to their canonical search phrase. */
export function canonicalizeSearchTypo(rawQuery: string): string {
  const normalized = rawQuery.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized) return "";
  return TYPO_CANONICAL_MAP[normalized] ?? normalized;
}

/**
 * Expands a query into all symmetric Singapore alias variants (preserving the original query first).
 */
export function expandSingaporeSearchQuery(rawQuery: string): string[] {
  const normalized = rawQuery.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized) return [];

  const variants = new Set<string>([normalized]);
  const canonical = canonicalizeSearchTypo(normalized);
  if (canonical) variants.add(canonical);

  for (const group of SG_DISH_ALIAS_GROUPS) {
    if (group.some((term) => term === normalized || term === canonical)) {
      for (const term of group) {
        variants.add(term);
      }
    }
  }

  return Array.from(variants);
}
