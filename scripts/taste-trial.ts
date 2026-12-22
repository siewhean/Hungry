import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import {
  applyPreferenceFeedback,
  createInitialPreferenceStateV3,
  extractPreferenceFeatures,
  rankDishesV3,
  scoreDishV3,
  seedPreferencesFromInput,
  summarizePreferenceStateV3,
  type AxisPenaltyKey,
  type DislikeReason,
  type PreferenceAction,
  type PreferenceDishInput,
  type PreferenceStateV3,
} from "../src/lib/ai/preferenceEngineV3";

const SCRATCH_DIR =
  "/Users/Siew Hean/.gemini/antigravity/brain/a9822ee9-cded-42a7-b08a-6cb4c198dd7c/scratch";
const CATALOG_PATH = resolve(SCRATCH_DIR, "jw_trial_catalog.json");
const SESSION_PATH = resolve(SCRATCH_DIR, "trial_session.json");

interface RawCatalogRow {
  id: string;
  name: string;
  description?: string;
  venue_id: string;
  venue_name: string;
  building_name?: string;
  distance_meters: number;
  price: number;
  price_range: string;
  rating: number;
  review_count: number;
  food_type?: string;
  course?: string;
  cuisine_tags?: string[];
  taste_tags?: string[];
  sweet: number;
  spicy: number;
  sour: number;
  salty: number;
  rich: number;
  aromatic: number;
  taste_confidence: number;
}

function loadCatalog(): PreferenceDishInput[] {
  if (!existsSync(CATALOG_PATH)) {
    throw new Error(`Catalog snapshot not found at ${CATALOG_PATH}`);
  }
  const raw = JSON.parse(readFileSync(CATALOG_PATH, "utf8")) as RawCatalogRow[];
  return raw.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description || undefined,
    venueId: row.venue_id,
    venueName: row.venue_name,
    buildingName: row.building_name || undefined,
    distanceMeters: row.distance_meters ?? 0,
    price: row.price ?? 0,
    priceRange: row.price_range || "$",
    rating: row.rating ?? 0,
    reviewCount: row.review_count ?? 0,
    foodTypeTag: row.food_type || undefined,
    course: row.course || undefined,
    cuisineTags: row.cuisine_tags ?? [],
    tasteTags: row.taste_tags ?? [],
    tasteVector: {
      sweet: row.sweet ?? 5,
      spicy: row.spicy ?? 5,
      sour: row.sour ?? 5,
      salty: row.salty ?? 5,
      rich: row.rich ?? 5,
      aromatic: row.aromatic ?? 5,
    },
    tasteConfidence: row.taste_confidence ?? 0,
  }));
}

function loadState(): PreferenceStateV3 {
  if (!existsSync(SESSION_PATH)) {
    return createInitialPreferenceStateV3();
  }
  return JSON.parse(readFileSync(SESSION_PATH, "utf8")) as PreferenceStateV3;
}

function saveState(state: PreferenceStateV3): void {
  mkdirSync(dirname(SESSION_PATH), { recursive: true });
  writeFileSync(SESSION_PATH, JSON.stringify(state, null, 2));
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function splitList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function formatDishLine(dish: PreferenceDishInput): string {
  const place = dish.buildingName ? `${dish.venueName} (${dish.buildingName})` : dish.venueName ?? "";
  return `${dish.name} — S$${dish.price.toFixed(2)} @ ${place} · ${dish.distanceMeters}m`;
}

function main() {
  const [, , cmd = "recommend", ...rest] = process.argv;
  const catalog = loadCatalog();

  if (cmd === "init") {
    const fresh = createInitialPreferenceStateV3();
    saveState(fresh);
    const venues = new Set(catalog.map((d) => d.venueId)).size;
    const families = new Map<string, number>();
    for (const d of catalog) {
      const fam = extractPreferenceFeatures(d).foodFamily;
      families.set(fam, (families.get(fam) ?? 0) + 1);
    }
    const topFamilies = [...families.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([f, n]) => `${f}(${n})`);
    console.log(`Trial session initialized.`);
    console.log(`Catalog: ${catalog.length} dishes across ${venues} Jurong West / Pioneer / Boon Lay venues.`);
    console.log(`Top families: ${topFamilies.join(", ")}`);
    return;
  }

  let state = loadState();

  if (cmd === "seed") {
    const likes = splitList(getArg(rest, "--likes"));
    const dislikes = splitList(getArg(rest, "--dislikes"));
    const avoidIngredients = splitList(getArg(rest, "--avoid"));
    const axisPenalties = splitList(getArg(rest, "--axis-penalties")) as AxisPenaltyKey[];
    const spice = getArg(rest, "--spice") as "none" | "mild" | "medium" | "high" | undefined;

    state = seedPreferencesFromInput(state, {
      likes,
      dislikes,
      avoidIngredients,
      axisPenalties,
      spiceLevel: spice,
    });
    saveState(state);
    console.log(`Seeded preferences (updates: ${state.updateCount}).`);
    console.log(JSON.stringify(summarizePreferenceStateV3(state), null, 2));
    return;
  }

  if (cmd === "feedback") {
    const dishQuery = getArg(rest, "--dish");
    const action = (getArg(rest, "--action") ?? "like") as PreferenceAction;
    const reason = getArg(rest, "--reason") as DislikeReason | undefined;
    const avoidTokens = splitList(getArg(rest, "--avoid"));
    if (!dishQuery) {
      throw new Error("Missing --dish <id or substring>");
    }
    const dish =
      catalog.find((d) => d.id === dishQuery) ??
      catalog.find((d) => d.name.toLowerCase().includes(dishQuery.toLowerCase()));
    if (!dish) {
      throw new Error(`No catalog dish matched "${dishQuery}"`);
    }
    const before = scoreDishV3(state, dish);
    state = applyPreferenceFeedback(state, dish, {
      action,
      reason,
      avoidTokens: avoidTokens.length ? avoidTokens : undefined,
    });
    saveState(state);
    const after = scoreDishV3(state, dish);
    console.log(`Applied "${action}"${reason ? ` (${reason})` : ""} to: ${formatDishLine(dish)}`);
    console.log(`Score shift on this dish: ${before.matchPercent}% (${before.verdict}) -> ${after.matchPercent}% (${after.verdict})`);
    console.log(`Updated profile summary:`, JSON.stringify(summarizePreferenceStateV3(state), null, 2));
    return;
  }

  if (cmd === "profile") {
    console.log(`Updates: ${state.updateCount}, Liked: ${state.likedDishIds.length}, Loved: ${state.lovedDishIds.length}, Disliked: ${Object.keys(state.penalties.dislikedDishIds).length}`);
    console.log(JSON.stringify(summarizePreferenceStateV3(state), null, 2));
    return;
  }

  if (cmd === "eval-batch") {
    // Pick 8 diverse, recognisable mains across different families and price bands
    const targetFamilies = [
      "chicken_rice",
      "laksa",
      "western_grill",
      "ayam_penyet",
      "mala",
      "porridge",
      "pasta",
      "fish_soup",
      "nasi_lemak",
      "ramen",
    ];
    const picked: PreferenceDishInput[] = [];
    const usedVenues = new Set<string>();
    for (const fam of targetFamilies) {
      const candidate = catalog.find(
        (d) =>
          extractPreferenceFeatures(d).foodFamily === fam &&
          !usedVenues.has(d.venueId ?? "") &&
          d.name.length <= 45,
      );
      if (candidate) {
        picked.push(candidate);
        usedVenues.add(candidate.venueId ?? "");
      }
      if (picked.length >= 8) break;
    }
    console.log("Round 1 Calibration Dishes (8 diverse Jurong West dishes):");
    picked.forEach((d, idx) => {
      console.log(`${idx + 1}. [${d.id}] ${formatDishLine(d)}`);
    });
    return;
  }

  if (cmd === "recommend") {
    const topN = Number(getArg(rest, "--top") ?? 10);
    const suppressedN = Number(getArg(rest, "--show-suppressed") ?? 5);

    const ranked = rankDishesV3(state, catalog, {
      limit: topN,
      maxPerVenue: 1,
      maxPerBrand: 1,
      maxPerCanonicalDish: 1,
      maxPerFamily: 1,
      maxPerBuilding: 2,
      maxHighSpicyRatio: 0.5,
    });
    const allScored = rankDishesV3(state, catalog, { limit: catalog.length });
    const top = ranked.slice(0, topN);
    const avoidedOrPenalized = allScored
      .filter((x) => x.result.verdict === "Avoided" || x.result.penaltyReasons.length > 0)
      .slice(-suppressedN)
      .reverse();

    const distanceFirst = [...catalog]
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, 5);

    console.log(`\n=== TOP ${top.length} HYBRID V3 RECOMMENDATIONS ===`);
    top.forEach(({ dish, result }, idx) => {
      const why = result.positiveReasons.length
        ? result.positiveReasons.join("; ")
        : result.objectiveFlavourTags.join(", ") || "Local quality pick";
      const flavour = result.objectiveFlavourTags.length
        ? ` [${result.objectiveFlavourTags.join(" · ")}]`
        : "";
      console.log(
        `${idx + 1}. [${result.matchPercent}% · ${result.verdict}] ${formatDishLine(dish)}${flavour}\n   Why: ${why}`,
      );
    });

    if (avoidedOrPenalized.length > 0) {
      console.log(`\n=== SUPPRESSED / PENALIZED EXAMPLES (${avoidedOrPenalized.length}) ===`);
      avoidedOrPenalized.forEach(({ dish, result }) => {
        console.log(
          `- [${result.matchPercent}% · ${result.verdict}] ${formatDishLine(dish)}\n  Penalty: ${result.penaltyReasons.join("; ")}`,
        );
      });
    }

    console.log(`\n=== COMPARISON: OLD DISTANCE-FIRST TOP 5 ===`);
    distanceFirst.forEach((dish, idx) => {
      const v3 = scoreDishV3(state, dish);
      console.log(
        `${idx + 1}. ${formatDishLine(dish)}  -->  v3 verdict: ${v3.matchPercent}% (${v3.verdict})`,
      );
    });
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main();
