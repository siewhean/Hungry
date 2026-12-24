/**
 * Stratified Live Evaluation Deck Builder
 *
 * Reads Hungry's real `src/lib/services/excel/excelCatalog.generated.json` (22,042+ dishes)
 * and curates a balanced, mains-first 160-dish evaluation deck (`src/lib/ai/liveEvalDeck.generated.json`)
 * for real-life human testing in `TasteEvalLabScreen.tsx`.
 *
 * Rules applied:
 * 1. Only licensed, displayable images (`sanitizeOfflineCatalogImageUrl`).
 * 2. Only dishes with real non-neutral taste signals (`hasDishTasteSignal`).
 * 3. Strictly excludes beverages/drinks (coffee, tea, juice, bubble tea, soda, alcohol, etc.)
 *    and generic add-ons/sides (plain rice, extra sauce, cutlery, top-ups).
 * 4. Enriches `cuisineTags` from the dish's venue when absent, and inherits MUIS venue-level
 *    `halal` ONLY when the venue itself is tagged `halal` AND the dish has zero pork/alcohol keywords.
 * 5. Deduplicates identical dish names (ignoring size/set suffixes), keeping the highest-quality entry.
 * 6. Balances across 6 flavor quadrants with max 8 dishes per `foodTypeTag` and desserts capped <= 14 (~9%),
 *    prioritizing `halal` and `vegetarian` dishes inside every quadrant to maximize dietary-safe coverage.
 *
 * Run from repo root:
 *   TSX_TSCONFIG_PATH=tsconfig.json npx tsx scripts/taste-sim/buildLiveEvalDeck.ts
 */

import fs from "node:fs";
import path from "node:path";

import { hasDishTasteSignal } from "../../src/lib/ai/tasteEngine";
import { sanitizeOfflineCatalogImageUrl } from "../../src/lib/services/catalog/media";
import type { DietaryFlag, DishSummary, TasteVector } from "@/types/domain";

const TARGET_DECK_SIZE = 160;
const MAX_PER_FOOD_TYPE = 8;
const MAX_DESSERTS = 14;

type Quadrant =
  | "high_spice"
  | "clean_light"
  | "rich_savory"
  | "tangy_aromatic"
  | "sweet_dessert_cafe"
  | "balanced_everyday";

const QUADRANT_TARGETS: Record<Quadrant, number> = {
  high_spice: 28,
  clean_light: 26,
  rich_savory: 34,
  tangy_aromatic: 24,
  sweet_dessert_cafe: MAX_DESSERTS,
  balanced_everyday: 34,
};

interface RawExcelCatalog {
  metadata?: { dishCount?: number; venueCount?: number };
  venueColumns: string[];
  venues: unknown[][];
  dishColumns: string[];
  dishes: unknown[][];
}

interface EnrichedCandidate {
  dish: DishSummary;
  quadrant: Quadrant;
  isDessert: boolean;
  qualityScore: number;
  normalizedName: string;
  dishLevelHalal: boolean;
  venueInheritedHalal: boolean;
}

// ─── Exclusion & Classification Patterns ─────────────────────────────────────

const BEVERAGE_FOOD_TYPES = new Set([
  "coffee",
  "tea",
  "juice",
  "milk tea",
  "bubble tea",
  "drink",
  "drinks",
  "beverage",
  "beverages",
  "smoothie",
  "shake",
  "milkshake",
  "soda",
  "soft drink",
  "beer",
  "wine",
  "cocktail",
  "alcohol",
  "water",
  "kopi",
  "teh",
  "milo",
  "latte",
  "espresso",
  "matcha",
  "frappe",
  "lemonade",
]);

const BEVERAGE_NAME_REGEX =
  /\b(coffee|kopi|teh|tea|latte|espresso|americano|cappuccino|mocha|macchiato|frappe|matcha\s+latte|milk\s+tea|bubble\s+tea|boba|juice|smoothie|milkshake|shake|soda|coke|cola|sprite|pepsi|fanta|7up|water|mineral\s+water|beer|lager|stout|wine|cocktail|whisky|soju|sake|milo|horlicks|ovaltine|bandung|barley|chrysanthemum|sugarcane|lime\s+juice|lemonade|iced\s+lemon|yakult|calamansi|drink|beverage|float|cooler|refresher|slush|sparkling)\b/i;

const ADDON_NAME_REGEX =
  /\b(add[\s-]?on|top[\s-]?up|extra\s+(rice|noodle|egg|sauce|gravy|chili|chilli|meat|veg)|plain\s+rice|white\s+rice|steamed\s+rice|cutlery|utensil|plastic\s+bag|takeaway\s+box|condiment|dipping\s+sauce|upgrade\s+to|side\s+of\s+rice)\b/i;

const DESSERT_TYPE_OR_NAME_REGEX =
  /\b(cake|cheesecake|dessert|ice\s+cream|gelato|sorbet|pudding|tart|pastry|croissant|brownie|cookie|muffin|cupcake|waffle|pancake|crepe|chendol|cendol|ice\s+kachang|bingsu|tiramisu|mousse|donut|doughnut|churro|sago|beancurd|tau\s+huay|tang\s+yuan|kueh|kuih|mochi|macaron|pie|scone)\b/i;

const NON_HALAL_SAFETY_REGEX =
  /\b(pork|bacon|ham|lard|char\s*siew|char\s*siu|siew\s*yoke|siu\s*yuk|bak\s*kut|bak\s*chor|lu\s*rou|tonkotsu|prosciutto|pepperoni|salami|chorizo|beer|wine|rum|whisky|brandy|sake|soju|alcohol|liquor|bourbon|baileys)\b/i;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function asRecord(columns: string[], row: unknown[]): Record<string, unknown> {
  return Object.fromEntries(columns.map((c, i) => [c, row[i]]));
}

function asString(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}

function asNumber(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v)
    ? v.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

function asTasteVector(v: unknown): TasteVector {
  if (!v || typeof v !== "object") {
    return { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 };
  }
  const r = v as Record<string, unknown>;
  return {
    sweet: asNumber(r.sweet, 5),
    spicy: asNumber(r.spicy, 5),
    sour: asNumber(r.sour, 5),
    salty: asNumber(r.salty, 5),
    rich: asNumber(r.rich, 5),
    aromatic: asNumber(r.aromatic, 5),
  };
}

function normalizeDishName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\b(regular|large|medium|small|mini|upsize|set|meal|combo|ala\s*carte|signature|special|original|classic|single|double)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isExcludedItem(name: string, foodTypeTag: string | undefined, course?: string): boolean {
  const ft = (foodTypeTag ?? "").trim().toLowerCase();
  const c = (course ?? "").trim().toLowerCase();
  if (c === "drink" || c === "drinks" || c === "beverage") return true;
  if (ft && BEVERAGE_FOOD_TYPES.has(ft)) return true;
  if (BEVERAGE_NAME_REGEX.test(name)) return true;
  if (ADDON_NAME_REGEX.test(name)) return true;
  if (name.trim().length < 3 || name.trim().length > 68) return true;
  return false;
}

function isDessertItem(name: string, foodTypeTag: string | undefined, course?: string): boolean {
  const c = (course ?? "").trim().toLowerCase();
  if (c.includes("dessert") || c.includes("bakery")) return true;
  const ft = (foodTypeTag ?? "").trim().toLowerCase();
  return DESSERT_TYPE_OR_NAME_REGEX.test(ft) || DESSERT_TYPE_OR_NAME_REGEX.test(name);
}

function classifyQuadrant(dish: DishSummary, isDessert: boolean): Quadrant {
  const v = dish.tasteVector;
  if (isDessert || (v.sweet >= 7 && v.spicy <= 2 && v.salty <= 4)) {
    return "sweet_dessert_cafe";
  }
  if (v.spicy >= 6.5) return "high_spice";
  if (v.spicy <= 2.5 && v.rich <= 4.5) return "clean_light";
  if (v.rich >= 7 && v.salty >= 6) return "rich_savory";
  if (v.sour >= 4.5 || v.aromatic >= 8) return "tangy_aromatic";
  return "balanced_everyday";
}

function main() {
  const repoRoot = process.cwd();
  const sourcePath = path.join(
    repoRoot,
    "src",
    "lib",
    "services",
    "excel",
    "excelCatalog.generated.json",
  );
  const outPath = path.join(repoRoot, "src", "lib", "ai", "liveEvalDeck.generated.json");

  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Missing source catalog at ${sourcePath}`);
  }

  const raw = JSON.parse(fs.readFileSync(sourcePath, "utf8")) as RawExcelCatalog;

  // Index venues for cuisine enrichment & stall-level halal inheritance
  const venuesById = new Map<
    string,
    {
      name: string;
      unitNumber: string;
      floor: string;
      rating: number;
      reviewCount: number;
      cuisineTags: string[];
      dietaryFlags: DietaryFlag[];
    }
  >();

  for (const row of raw.venues) {
    const rec = asRecord(raw.venueColumns, row);
    venuesById.set(asString(rec.id), {
      name: asString(rec.name),
      unitNumber: asString(rec.unitNumber),
      floor: asString(rec.floor),
      rating: asNumber(rec.rating),
      reviewCount: asNumber(rec.reviewCount),
      cuisineTags: asStringArray(rec.cuisineTags),
      dietaryFlags: asStringArray(rec.dietaryFlags) as DietaryFlag[],
    });
  }

  let totalRaw = 0;
  let validPhotoAndSignal = 0;
  let excludedDrinksOrAddons = 0;
  let dishLevelHalalPool = 0;
  let venueInheritedHalalPool = 0;

  const dedupedByName = new Map<string, EnrichedCandidate>();

  for (const row of raw.dishes) {
    totalRaw += 1;
    const rec = asRecord(raw.dishColumns, row);
    const imageUrl = sanitizeOfflineCatalogImageUrl(asString(rec.imageUrl));
    if (!imageUrl) continue;

    const tasteVector = asTasteVector(rec.tasteVector);
    const tasteConfidence = rec.tasteConfidence == null ? 1 : asNumber(rec.tasteConfidence, 1);
    if (!hasDishTasteSignal({ tasteVector, tasteConfidence })) continue;

    validPhotoAndSignal += 1;

    const name = asString(rec.name).trim();
    const foodTypeTag = asString(rec.foodTypeTag).trim() || undefined;
    const course = asString(rec.course).trim() || undefined;
    if (isExcludedItem(name, foodTypeTag, course)) {
      excludedDrinksOrAddons += 1;
      continue;
    }

    const venue = venuesById.get(asString(rec.venueId));
    const tasteTags = asStringArray(rec.tasteTags);
    const rawFlags = asStringArray(rec.dietaryFlags) as DietaryFlag[];
    const flagSet = new Set<DietaryFlag>(rawFlags);

    const dishLevelHalal = flagSet.has("halal");
    let venueInheritedHalal = false;
    const safetyText = `${name} ${tasteTags.join(" ")}`;
    if (
      !dishLevelHalal &&
      venue?.dietaryFlags.includes("halal") &&
      !NON_HALAL_SAFETY_REGEX.test(safetyText)
    ) {
      flagSet.add("halal");
      venueInheritedHalal = true;
    }

    if (dishLevelHalal) dishLevelHalalPool += 1;
    if (venueInheritedHalal) venueInheritedHalalPool += 1;

    const dishCuisineTags = asStringArray(rec.cuisineTags);
    const cuisineTags =
      dishCuisineTags.length > 0 ? dishCuisineTags : (venue?.cuisineTags ?? []);

    const dish: DishSummary = {
      id: asString(rec.id),
      venueId: asString(rec.venueId),
      buildingId: asString(rec.buildingId),
      venueName: venue?.name ?? "",
      unitNumber: venue?.unitNumber ?? "",
      floor: venue?.floor ?? "",
      name,
      foodTypeTag,
      course,
      cuisineTags: cuisineTags.length > 0 ? cuisineTags : undefined,
      imageUrl,
      distanceMeters: 0,
      rating: venue?.rating ?? 0,
      reviewCount: venue?.reviewCount ?? 0,
      price: asNumber(rec.price),
      priceRange: asString(rec.priceRange) || "$",
      tasteTags,
      tasteVector,
      tasteConfidence,
      dietaryFlags: [...flagSet],
    };

    const isDessert = isDessertItem(name, foodTypeTag, course);
    const quadrant = classifyQuadrant(dish, isDessert);
    const normalizedName = normalizeDishName(name) || dish.id;

    // Quality heuristic: prioritize dietary coverage, rich tags, confidence, ratings
    const qualityScore =
      (flagSet.has("vegetarian") ? 4.0 : 0) +
      (flagSet.has("halal") ? 2.5 : 0) +
      (rec.mustOrder === true || rec.mustOrder === "true" ? 1.2 : 0) +
      tasteConfidence * 2.0 +
      Math.min(1.5, tasteTags.length * 0.25) +
      Math.min(1.0, (venue?.rating ?? 0) / 5) +
      Math.min(1.0, Math.log10((venue?.reviewCount ?? 0) + 1) / 3) +
      (foodTypeTag ? 0.5 : 0);

    const existing = dedupedByName.get(normalizedName);
    if (!existing || qualityScore > existing.qualityScore) {
      dedupedByName.set(normalizedName, {
        dish,
        quadrant,
        isDessert,
        qualityScore,
        normalizedName,
        dishLevelHalal,
        venueInheritedHalal,
      });
    }
  }

  // Group unique candidates by quadrant and sort by qualityScore descending
  const byQuadrant: Record<Quadrant, EnrichedCandidate[]> = {
    high_spice: [],
    clean_light: [],
    rich_savory: [],
    tangy_aromatic: [],
    sweet_dessert_cafe: [],
    balanced_everyday: [],
  };

  for (const cand of dedupedByName.values()) {
    byQuadrant[cand.quadrant].push(cand);
  }
  for (const q of Object.keys(byQuadrant) as Quadrant[]) {
    byQuadrant[q].sort(
      (a, b) => b.qualityScore - a.qualityScore || a.dish.id.localeCompare(b.dish.id),
    );
  }

  // Stratified selection honoring MAX_PER_FOOD_TYPE & MAX_DESSERTS
  const selected: EnrichedCandidate[] = [];
  const selectedIds = new Set<string>();
  const foodTypeCounts = new Map<string, number>();
  let dessertCount = 0;

  const canTake = (cand: EnrichedCandidate): boolean => {
    if (selectedIds.has(cand.dish.id)) return false;
    if (cand.isDessert && dessertCount >= MAX_DESSERTS) return false;
    const ft = (cand.dish.foodTypeTag ?? "other").toLowerCase();
    if ((foodTypeCounts.get(ft) ?? 0) >= MAX_PER_FOOD_TYPE) return false;
    return true;
  };

  const take = (cand: EnrichedCandidate) => {
    selected.push(cand);
    selectedIds.add(cand.dish.id);
    if (cand.isDessert) dessertCount += 1;
    const ft = (cand.dish.foodTypeTag ?? "other").toLowerCase();
    foodTypeCounts.set(ft, (foodTypeCounts.get(ft) ?? 0) + 1);
  };

  // Pass 1: Fill each quadrant up to its quota
  for (const q of Object.keys(QUADRANT_TARGETS) as Quadrant[]) {
    let taken = 0;
    const target = QUADRANT_TARGETS[q];
    for (const cand of byQuadrant[q]) {
      if (taken >= target) break;
      if (!canTake(cand)) continue;
      take(cand);
      taken += 1;
    }
  }

  // Pass 2: Top up to TARGET_DECK_SIZE from remaining non-dessert high-quality mains
  if (selected.length < TARGET_DECK_SIZE) {
    const overflow = [...dedupedByName.values()]
      .filter((c) => !selectedIds.has(c.dish.id))
      .sort((a, b) => b.qualityScore - a.qualityScore || a.dish.id.localeCompare(b.dish.id));
    for (const cand of overflow) {
      if (selected.length >= TARGET_DECK_SIZE) break;
      if (!canTake(cand)) continue;
      take(cand);
    }
  }

  // Write artifact
  const artifact = {
    version: 1,
    generatedAt: new Date().toISOString(),
    sourceCatalog: "src/lib/services/excel/excelCatalog.generated.json",
    dishes: selected.map((s) => s.dish),
  };
  fs.writeFileSync(outPath, JSON.stringify(artifact, null, 2) + "\n", "utf8");

  // Print diagnostic summary
  const halalDeck = selected.filter((s) => s.dish.dietaryFlags.includes("halal"));
  const vegDeck = selected.filter((s) => s.dish.dietaryFlags.includes("vegetarian"));
  const topTypes = [...foodTypeCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);

  console.log(`\n════════════════════════════════════════════════════════════════════════════`);
  console.log(`  LIVE HUNGRY EVAL DECK BUILT -> src/lib/ai/liveEvalDeck.generated.json`);
  console.log(`════════════════════════════════════════════════════════════════════════════`);
  console.log(`  Raw catalog dishes scanned:          ${totalRaw}`);
  console.log(`  With licensed photo + taste signal:  ${validPhotoAndSignal}`);
  console.log(`  Excluded beverages & add-ons:        ${excludedDrinksOrAddons}`);
  console.log(`  Unique deduplicated main candidates: ${dedupedByName.size}`);
  console.log(
    `  Halal pool (dish-level / venue-inh): ${dishLevelHalalPool} / +${venueInheritedHalalPool}`,
  );
  console.log(`\n  Final Curated Deck Size:             ${selected.length} dishes`);
  console.log(`    - Desserts / sweet cafes:          ${dessertCount} (cap ${MAX_DESSERTS})`);
  console.log(
    `    - Halal-tagged in deck:            ${halalDeck.length} (${
      halalDeck.filter((s) => s.dishLevelHalal).length
    } dish-level, ${halalDeck.filter((s) => s.venueInheritedHalal).length} venue-inherited)`,
  );
  console.log(`    - Vegetarian-tagged in deck:       ${vegDeck.length}`);

  console.log(`\n  Quadrant Breakdown (with sample dishes):`);
  for (const q of Object.keys(QUADRANT_TARGETS) as Quadrant[]) {
    const items = selected.filter((s) => s.quadrant === q);
    const samples = items
      .slice(0, 3)
      .map((s) => s.dish.name)
      .join(", ");
    console.log(`    - ${q.padEnd(20)} ${String(items.length).padStart(3)} | e.g. ${samples}`);
  }

  console.log(`\n  Top 12 foodTypeTag Counts in Curated Deck (max ${MAX_PER_FOOD_TYPE}):`);
  for (const [ft, count] of topTypes) {
    console.log(`    - ${ft.padEnd(24)} ${count}`);
  }
  console.log("");
}

main();
