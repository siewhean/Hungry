export interface ChainOutletCard {
  id: string;
  name: string;
  buildingName?: string;
  unitNumber?: string;
  floor?: string;
  distanceMeters?: number;
  isOpen?: boolean;
  logoUrl?: string;
  imageUrl?: string;
  rating?: number;
  reviewCount?: number;
}

const GENERIC_SINGLE_WORD_BRANDS = new Set([
  "cafe",
  "bakery",
  "kitchen",
  "coffee",
  "bistro",
  "bar",
  "grill",
  "house",
  "express",
  "corner",
  "delight",
  "delights",
  "food",
  "foods",
  "stall",
  "canteen",
  "kopitiam",
  "eatery",
  "restaurant",
  "noodles",
  "rice",
  "drinks",
  "desserts",
  "snacks",
  "tea",
  "western",
  "malay",
  "indian",
  "chinese",
  "thai",
  "japanese",
  "korean",
  "halal",
]);

function normalizeSpacing(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function brandKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts the core brand name from a stall name by stripping branch/outlet qualifiers
 * (e.g. "Tori-Q (Jurong Point)" -> "Tori-Q", "Toast Box @ Jem" -> "Toast Box")
 * and rejects generic 1-word names so unrelated independent stalls are never grouped.
 */
export function extractChainBrandName(stallName: string, buildingName?: string): string {
  let cleaned = normalizeSpacing(stallName);
  if (!cleaned) return "";

  // Strip trailing corporate suffixes first.
  cleaned = normalizeSpacing(cleaned.replace(/\b(pte\.?\s*ltd\.?|sdn\.?\s*bhd\.?|llp)\b\.?$/i, ""));

  // Strip parenthetical branch qualifiers like "(Jurong Point)" or "(#01-12)".
  cleaned = normalizeSpacing(cleaned.replace(/\s*\([^)]*\)\s*$/g, ""));

  // Strip delimiter-based branch suffixes: " - Westgate", " @ Jem", " | Pioneer Mall".
  cleaned = normalizeSpacing(cleaned.replace(/\s+(?:-|–|—|@|\|)\s+.+$/g, ""));

  // Strip trailing building name if appended without punctuation (e.g. "KFC Jurong Point").
  const trimmedBuilding = normalizeSpacing(buildingName ?? "");
  if (trimmedBuilding.length >= 3) {
    const trailingBuilding = new RegExp(`\\s+${escapeRegExp(trimmedBuilding)}$`, "i");
    cleaned = normalizeSpacing(cleaned.replace(trailingBuilding, ""));
  }

  const key = brandKey(cleaned);
  if (key.length < 2) return "";
  const words = key.split(" ").filter(Boolean);
  if (words.length === 1 && GENERIC_SINGLE_WORD_BRANDS.has(words[0])) {
    return "";
  }
  return cleaned;
}

/**
 * Filters candidate venues down to verified sibling outlets of the same brand,
 * excluding the current stall, deduplicating by ID, and sorting nearest-first.
 */
export function filterOtherChainOutlets(
  current: { id: string; name: string; buildingName?: string },
  candidates: readonly ChainOutletCard[],
): ChainOutletCard[] {
  const targetBrand = extractChainBrandName(current.name, current.buildingName);
  const targetKey = brandKey(targetBrand);
  if (!targetKey) return [];

  const seen = new Set<string>();
  const matches: ChainOutletCard[] = [];

  for (const candidate of candidates) {
    if (!candidate.id || candidate.id === current.id || seen.has(candidate.id)) continue;
    const candidateBrand = extractChainBrandName(candidate.name, candidate.buildingName);
    if (!candidateBrand || brandKey(candidateBrand) !== targetKey) continue;
    seen.add(candidate.id);
    matches.push(candidate);
  }

  return matches.sort((left, right) => {
    const leftDist =
      typeof left.distanceMeters === "number" && Number.isFinite(left.distanceMeters)
        ? left.distanceMeters
        : Number.POSITIVE_INFINITY;
    const rightDist =
      typeof right.distanceMeters === "number" && Number.isFinite(right.distanceMeters)
        ? right.distanceMeters
        : Number.POSITIVE_INFINITY;
    if (leftDist !== rightDist) return leftDist - rightDist;
    return (left.buildingName ?? left.name).localeCompare(right.buildingName ?? right.name);
  });
}
