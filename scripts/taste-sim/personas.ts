/**
 * 1,000-Persona Generator & Stochastic Human Oracle
 *
 * Models 8 realistic Singapore diner archetypes with individual taste jitter,
 * non-linear ideal-point preferences, favorite cuisines/tags, hidden personal
 * ingredient vetoes, hard dietary flags, repetition fatigue, and human noise.
 */

import type { DietaryFlag, TasteVector } from "@/types/domain";
import type { SwipeAction } from "../../src/lib/ai/adaptiveTasteEngine";
import type { SimDish } from "./catalog";

export type PersonaArchetype =
  | "hawker_wok_hei"
  | "spice_mala_hunter"
  | "halal_diner"
  | "clean_comfort"
  | "cafe_jp_kr"
  | "picky_eater"
  | "dietary_edge"
  | "omnivore";

export interface SimulatedPersona {
  id: string;
  archetype: PersonaArchetype;
  /** User's ground-truth ideal taste point (0-10 per axis) */
  idealTaste: TasteVector;
  /** How strictly the user cares about matching each axis (0-1.5) */
  axisImportance: TasteVector;
  /** Hard dietary restrictions passed to Hungry's dietaryGate */
  dietaryFlags: DietaryFlag[];
  /** Hidden personal ingredient vetoes (the engine must LEARN these from swipes) */
  hiddenIngredientVetoes: string[];
  /** Favorite tags, cuisines & food types (+utility) */
  lovedTags: string[];
  /** Disliked tags, cuisines & food types (-utility) */
  hatedTags: string[];
  /** Specific favorite dish IDs (non-linear exceptions) */
  favouriteDishIds: Set<string>;
  /** Selectivity bias: negative = picky, positive = easygoing */
  baseSelectivity: number;
  /** Human decision noise standard deviation */
  noiseStd: number;
}

/** Deterministic Mulberry32 PRNG for reproducible 1,000-user benchmarks */
export function createSeededRng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rng: () => number, mean = 0, std = 1): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return mean + std * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function jitterVector(rng: () => number, base: TasteVector, std = 1.3): TasteVector {
  return {
    sweet: clamp(base.sweet + gaussian(rng, 0, std), 0, 10),
    spicy: clamp(base.spicy + gaussian(rng, 0, std), 0, 10),
    sour: clamp(base.sour + gaussian(rng, 0, std), 0, 10),
    salty: clamp(base.salty + gaussian(rng, 0, std), 0, 10),
    rich: clamp(base.rich + gaussian(rng, 0, std), 0, 10),
    aromatic: clamp(base.aromatic + gaussian(rng, 0, std), 0, 10),
  };
}

interface ArchetypeBlueprint {
  archetype: PersonaArchetype;
  share: number;
  ideal: TasteVector;
  importance: TasteVector;
  lovedTags: string[];
  hatedTags: string[];
  selectivityRange: [number, number];
  noiseStd: number;
}

const BLUEPRINTS: ArchetypeBlueprint[] = [
  {
    archetype: "hawker_wok_hei",
    share: 0.15,
    ideal: { sweet: 3, spicy: 5, sour: 2, salty: 8, rich: 8, aromatic: 9 },
    importance: { sweet: 0.6, spicy: 0.5, sour: 0.4, salty: 0.9, rich: 0.9, aromatic: 1.0 },
    lovedTags: ["wok hei", "hawker", "chinese", "noodles", "dry", "savory", "braised"],
    hatedTags: ["cafe", "dessert", "cold", "healthy"],
    selectivityRange: [-0.3, 0.25],
    noiseStd: 0.35,
  },
  {
    archetype: "spice_mala_hunter",
    share: 0.14,
    ideal: { sweet: 2, spicy: 9.5, sour: 4, salty: 8, rich: 7, aromatic: 9 },
    importance: { sweet: 0.5, spicy: 1.3, sour: 0.5, salty: 0.7, rich: 0.6, aromatic: 0.9 },
    lovedTags: ["spicy", "mala", "sambal", "numbing", "sichuan", "thai", "curry", "shiok"],
    hatedTags: ["light", "clean", "dessert", "morning"],
    selectivityRange: [-0.4, 0.2],
    noiseStd: 0.3,
  },
  {
    archetype: "halal_diner",
    share: 0.15,
    ideal: { sweet: 4, spicy: 7, sour: 3, salty: 7, rich: 8, aromatic: 9 },
    importance: { sweet: 0.5, spicy: 0.8, sour: 0.5, salty: 0.7, rich: 0.8, aromatic: 0.9 },
    lovedTags: ["malay", "indonesian", "indian", "lemak", "sambal", "crispy", "curry", "rice"],
    hatedTags: ["raw_fish"],
    selectivityRange: [-0.25, 0.3],
    noiseStd: 0.35,
  },
  {
    archetype: "clean_comfort",
    share: 0.12,
    ideal: { sweet: 2, spicy: 1, sour: 2, salty: 5, rich: 3, aromatic: 6 },
    importance: { sweet: 0.5, spicy: 1.2, sour: 0.5, salty: 0.6, rich: 1.1, aromatic: 0.6 },
    lovedTags: ["light", "clean", "soup", "healthy", "comfort", "fresh", "herbal"],
    hatedTags: ["oily", "mala", "spicy", "sambal", "rich"],
    selectivityRange: [-0.45, 0.15],
    noiseStd: 0.32,
  },
  {
    archetype: "cafe_jp_kr",
    share: 0.14,
    ideal: { sweet: 6, spicy: 3, sour: 2, salty: 6, rich: 8, aromatic: 7 },
    importance: { sweet: 0.8, spicy: 0.6, sour: 0.4, salty: 0.6, rich: 0.9, aromatic: 0.7 },
    lovedTags: ["japanese", "korean", "cafe", "creamy", "dessert", "western", "umami", "qq"],
    hatedTags: ["offal", "herbal", "hawker_snack"],
    selectivityRange: [-0.3, 0.25],
    noiseStd: 0.35,
  },
  {
    archetype: "picky_eater",
    share: 0.1,
    ideal: { sweet: 3, spicy: 2, sour: 1, salty: 6, rich: 6, aromatic: 5 },
    importance: { sweet: 0.8, spicy: 1.2, sour: 1.1, salty: 0.7, rich: 0.7, aromatic: 0.6 },
    lovedTags: ["crispy", "chicken", "comfort", "western", "rice"],
    hatedTags: ["offal", "seafood", "sour", "herbal", "mala", "durian", "cockles"],
    selectivityRange: [-1.1, -0.55],
    noiseStd: 0.28,
  },
  {
    archetype: "dietary_edge",
    share: 0.1,
    ideal: { sweet: 4, spicy: 5, sour: 4, salty: 6, rich: 6, aromatic: 8 },
    importance: { sweet: 0.5, spicy: 0.8, sour: 0.6, salty: 0.6, rich: 0.7, aromatic: 0.8 },
    lovedTags: ["indian", "thai", "healthy", "herbal", "fresh", "crispy"],
    hatedTags: ["oily", "offal"],
    selectivityRange: [-0.4, 0.2],
    noiseStd: 0.35,
  },
  {
    archetype: "omnivore",
    share: 0.1,
    ideal: { sweet: 5, spicy: 6, sour: 4, salty: 7, rich: 7, aromatic: 8 },
    importance: { sweet: 0.4, spicy: 0.5, sour: 0.4, salty: 0.5, rich: 0.5, aromatic: 0.6 },
    lovedTags: ["wok hei", "umami", "crispy", "lemak", "japanese", "thai"],
    hatedTags: ["durian"],
    selectivityRange: [0.1, 0.55],
    noiseStd: 0.48,
  },
];

const POSSIBLE_HIDDEN_VETOES = ["offal", "durian", "coriander", "raw_fish", "shellfish"];

export function generateSimulatedPersonas(
  count: number,
  catalog: SimDish[],
  seed = 20261120,
): SimulatedPersona[] {
  const rng = createSeededRng(seed);
  const personas: SimulatedPersona[] = [];

  for (let i = 0; i < count; i += 1) {
    const r = rng();
    let acc = 0;
    let bp = BLUEPRINTS[BLUEPRINTS.length - 1];
    for (const candidate of BLUEPRINTS) {
      acc += candidate.share;
      if (r <= acc) {
        bp = candidate;
        break;
      }
    }

    const dietaryFlags: DietaryFlag[] = [];
    if (bp.archetype === "halal_diner") {
      dietaryFlags.push("halal");
    } else if (bp.archetype === "dietary_edge") {
      const roll = rng();
      if (roll < 0.35) dietaryFlags.push("pork_free");
      else if (roll < 0.65) dietaryFlags.push("shellfish_free");
      else if (roll < 0.85) dietaryFlags.push("beef_free");
      else dietaryFlags.push("vegetarian");
    }

    const hiddenIngredientVetoes: string[] = [];
    for (const ing of POSSIBLE_HIDDEN_VETOES) {
      if (rng() < 0.22) hiddenIngredientVetoes.push(ing);
    }

    const favouriteDishIds = new Set<string>();
    for (let k = 0; k < 4; k += 1) {
      const d = catalog[Math.floor(rng() * catalog.length)];
      if (d) favouriteDishIds.add(d.id);
    }

    const [minSel, maxSel] = bp.selectivityRange;
    const baseSelectivity = minSel + rng() * (maxSel - minSel);

    personas.push({
      id: `sim-user-${String(i + 1).padStart(4, "0")}`,
      archetype: bp.archetype,
      idealTaste: jitterVector(rng, bp.ideal, 1.3),
      axisImportance: bp.importance,
      dietaryFlags,
      hiddenIngredientVetoes,
      lovedTags: bp.lovedTags,
      hatedTags: bp.hatedTags,
      favouriteDishIds,
      baseSelectivity,
      noiseStd: bp.noiseStd,
    });
  }

  return personas;
}

/**
 * Evaluate how a simulated human responds to a dish photo.
 * Models ideal-point taste distance, tag/cuisine affinity, personal vetoes,
 * recent-category fatigue, and realistic decision noise.
 */
export function simulatePersonaResponse(
  persona: SimulatedPersona,
  dish: SimDish,
  recentFoodTypes: string[],
  rng: () => number,
): { action: SwipeAction; trueLikeProb: number; violatedDiet: boolean } {
  const violatedDiet = persona.dietaryFlags.some((flag) => !dish.dietaryFlags.includes(flag));
  if (violatedDiet) {
    return { action: "dislike", trueLikeProb: 0, violatedDiet: true };
  }

  if (dish.simIngredients.some((ing) => persona.hiddenIngredientVetoes.includes(ing))) {
    return { action: "dislike", trueLikeProb: 0.03, violatedDiet: false };
  }

  const axes: (keyof TasteVector)[] = ["sweet", "spicy", "sour", "salty", "rich", "aromatic"];
  let weightedDist = 0;
  let totalImp = 0;
  for (const axis of axes) {
    const imp = persona.axisImportance[axis];
    weightedDist += imp * Math.abs(persona.idealTaste[axis] - dish.tasteVector[axis]);
    totalImp += imp;
  }
  const avgDist = weightedDist / Math.max(1e-6, totalImp);
  const flavorUtility = 1.35 - 0.42 * avgDist;

  const dishTagSet = new Set([
    ...dish.tasteTags.map((t) => t.toLowerCase()),
    ...(dish.cuisineTags ?? []).map((c) => c.toLowerCase()),
    (dish.foodTypeTag ?? "").toLowerCase(),
  ]);
  let tagUtility = 0;
  for (const t of persona.lovedTags) {
    if (dishTagSet.has(t)) tagUtility += 0.52;
  }
  for (const t of persona.hatedTags) {
    if (dishTagSet.has(t)) tagUtility -= 0.95;
  }

  const favBonus = persona.favouriteDishIds.has(dish.id) ? 1.1 : 0;

  const sameTypeCount = recentFoodTypes.filter((t) => t === dish.foodTypeTag).length;
  const fatiguePenalty = sameTypeCount >= 2 ? 0.55 * (sameTypeCount - 1) : 0;

  const deterministicUtility =
    persona.baseSelectivity + flavorUtility + tagUtility + favBonus - fatiguePenalty;
  const trueLikeProb = 1 / (1 + Math.exp(-deterministicUtility));

  const noisyUtility = deterministicUtility + gaussian(rng, 0, persona.noiseStd);
  if (noisyUtility >= 1.55) {
    return { action: "love", trueLikeProb, violatedDiet: false };
  }
  if (noisyUtility >= 0) {
    return { action: "like", trueLikeProb, violatedDiet: false };
  }
  return { action: "dislike", trueLikeProb, violatedDiet: false };
}
