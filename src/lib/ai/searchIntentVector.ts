import { tasteMatchPercent } from "@/lib/ai/tasteEngine";
import type { TasteVector } from "@/types/domain";

export type SessionIntentSource =
  | "search_query"
  | "search_suggestion"
  | "search_click"
  | "detail_dwell";

export interface SessionIntentSignal {
  id: string;
  query?: string;
  foodFamily?: string;
  cuisineTag?: string;
  tasteVector?: TasteVector;
  weight: number;
  source: SessionIntentSource;
  createdAt: string;
}

export interface SearchTaxonomyMatch {
  foodFamily: string;
  cuisineTag: string;
  tasteVector: TasteVector;
}

export const SESSION_INTENT_HALF_LIFE_MS = 24 * 60 * 60 * 1000;
export const SESSION_INTENT_MAX_AGE_MS = 72 * 60 * 60 * 1000;
export const MAX_SESSION_INTENT_BOOST = 14;

const SG_SEARCH_TAXONOMY: { keywords: string[]; match: SearchTaxonomyMatch }[] = [
  {
    keywords: ["laksa", "katong laksa"],
    match: {
      foodFamily: "laksa",
      cuisineTag: "peranakan",
      tasteVector: { sweet: 2.5, spicy: 6, sour: 1, salty: 6.5, rich: 8.5, aromatic: 9 },
    },
  },
  {
    keywords: ["mala", "ma la", "xiang guo", "hotpot"],
    match: {
      foodFamily: "mala",
      cuisineTag: "sichuan",
      tasteVector: { sweet: 1, spicy: 8.5, sour: 1, salty: 8.5, rich: 8.5, aromatic: 9 },
    },
  },
  {
    keywords: ["chicken rice", "hainanese", "roasted chicken"],
    match: {
      foodFamily: "chicken rice",
      cuisineTag: "hainanese",
      tasteVector: { sweet: 1, spicy: 3, sour: 2, salty: 5.5, rich: 5.5, aromatic: 7.5 },
    },
  },
  {
    keywords: ["bak kut teh", "bkt"],
    match: {
      foodFamily: "bak kut teh",
      cuisineTag: "teochew",
      tasteVector: { sweet: 1, spicy: 4.5, sour: 0.5, salty: 7, rich: 5, aromatic: 8.5 },
    },
  },
  {
    keywords: ["fish soup", "sliced fish", "ban mian"],
    match: {
      foodFamily: "fish soup",
      cuisineTag: "teochew",
      tasteVector: { sweet: 1, spicy: 0.5, sour: 1, salty: 5.5, rich: 2, aromatic: 4.5 },
    },
  },
  {
    keywords: ["yong tau foo", "ytf"],
    match: {
      foodFamily: "yong tau foo",
      cuisineTag: "hakka",
      tasteVector: { sweet: 1.5, spicy: 2, sour: 1, salty: 6, rich: 3.5, aromatic: 5.5 },
    },
  },
  {
    keywords: ["bak chor mee", "bcm", "minced meat noodle", "fishball noodle", "mee pok"],
    match: {
      foodFamily: "bak chor mee",
      cuisineTag: "teochew",
      tasteVector: { sweet: 1.5, spicy: 4, sour: 6.5, salty: 7, rich: 6.5, aromatic: 7 },
    },
  },
  {
    keywords: ["nasi lemak"],
    match: {
      foodFamily: "nasi lemak",
      cuisineTag: "malay",
      tasteVector: { sweet: 3, spicy: 5.5, sour: 1, salty: 6.5, rich: 8, aromatic: 8.5 },
    },
  },
  {
    keywords: ["char kway teow", "ckt", "hokkien mee"],
    match: {
      foodFamily: "char kway teow",
      cuisineTag: "chinese",
      tasteVector: { sweet: 3, spicy: 4, sour: 1, salty: 7.5, rich: 8.5, aromatic: 8.5 },
    },
  },
  {
    keywords: ["prata", "briyani", "biryani", "naan", "curry"],
    match: {
      foodFamily: "indian",
      cuisineTag: "indian",
      tasteVector: { sweet: 2, spicy: 6, sour: 2, salty: 6.5, rich: 7.5, aromatic: 9 },
    },
  },
  {
    keywords: ["ramen", "tonkotsu", "udon", "donburi", "sushi", "katsu", "japanese"],
    match: {
      foodFamily: "japanese",
      cuisineTag: "japanese",
      tasteVector: { sweet: 2, spicy: 1, sour: 1, salty: 7, rich: 7.5, aromatic: 7 },
    },
  },
  {
    keywords: ["dim sum", "wanton", "dumpling", "bao", "xiao long bao"],
    match: {
      foodFamily: "dim sum",
      cuisineTag: "cantonese",
      tasteVector: { sweet: 1.5, spicy: 1, sour: 1.5, salty: 6.5, rich: 6.5, aromatic: 6.5 },
    },
  },
  {
    keywords: [
      "chendol",
      "cendol",
      "ice kachang",
      "waffle",
      "ice cream",
      "gelato",
      "cake",
      "dessert",
    ],
    match: {
      foodFamily: "dessert",
      cuisineTag: "dessert",
      tasteVector: { sweet: 8.5, spicy: 0, sour: 0.5, salty: 1, rich: 7, aromatic: 5.5 },
    },
  },
  {
    keywords: ["kopi", "teh", "matcha", "bubble tea", "boba", "coffee", "latte"],
    match: {
      foodFamily: "beverage",
      cuisineTag: "cafe",
      tasteVector: { sweet: 5.5, spicy: 0, sour: 0.5, salty: 0.5, rich: 4.5, aromatic: 8 },
    },
  },
  {
    keywords: ["salad", "poke", "grain bowl", "acai"],
    match: {
      foodFamily: "bowl",
      cuisineTag: "healthy",
      tasteVector: { sweet: 2, spicy: 1, sour: 4, salty: 4.5, rich: 3.5, aromatic: 5.5 },
    },
  },
];

/**
 * Resolves a search bar query into a calibrated Singapore food-family & 6-axis taste intent
 * even before the user taps a specific dish or when the offline repository is empty.
 */
export function resolveSearchQueryToIntent(query?: string): SearchTaxonomyMatch | undefined {
  const normalized = query?.trim().toLowerCase();
  if (!normalized) return undefined;
  for (const entry of SG_SEARCH_TAXONOMY) {
    if (entry.keywords.some((kw) => normalized.includes(kw))) {
      return entry.match;
    }
  }
  return undefined;
}

/**
 * Scores a candidate dish against recent search/click intents (TikTok / Xiaohongshu
 * Search-to-Feed fusion) with a 24h exponential half-life, capped at +14 points.
 */
export function scoreSessionIntentBoost(
  dish: {
    name?: string;
    foodFamily?: string;
    cuisineTags?: readonly string[];
    tasteVector?: TasteVector;
    tasteConfidence?: number;
  },
  intents: readonly SessionIntentSignal[],
  nowMs: number = Date.now(),
): { boost: number; matchedQuery?: string; matchedFamily?: string } {
  if (!intents || intents.length === 0) return { boost: 0 };

  const dishName = (dish.name ?? "").toLowerCase();
  const dishFamily = (dish.foodFamily ?? "").toLowerCase();
  const dishCuisines = new Set((dish.cuisineTags ?? []).map((c) => c.toLowerCase()));

  let bestBoost = 0;
  let matchedQuery: string | undefined;
  let matchedFamily: string | undefined;

  for (const intent of intents) {
    const createdMs = Date.parse(intent.createdAt);
    if (!Number.isFinite(createdMs)) continue;
    const ageMs = Math.max(0, nowMs - createdMs);
    if (ageMs > SESSION_INTENT_MAX_AGE_MS) continue;
    const decay = Math.pow(0.5, ageMs / SESSION_INTENT_HALF_LIFE_MS);

    let matchStrength = 0;
    const q = intent.query?.trim().toLowerCase();
    const fam = intent.foodFamily?.trim().toLowerCase();
    const cui = intent.cuisineTag?.trim().toLowerCase();

    if (q && q.length >= 2 && dishName.includes(q)) {
      matchStrength = Math.max(matchStrength, 1.0);
    }
    if (fam && (dishFamily === fam || dishName.includes(fam))) {
      matchStrength = Math.max(matchStrength, 0.9);
    }
    if (cui && dishCuisines.has(cui)) {
      matchStrength = Math.max(matchStrength, 0.55);
    }
    if (intent.tasteVector && dish.tasteVector && (dish.tasteConfidence ?? 0.5) >= 0.3) {
      const fit = tasteMatchPercent(intent.tasteVector, dish.tasteVector) / 100;
      if (fit >= 0.78) {
        matchStrength = Math.max(matchStrength, (fit - 0.7) * 2.2);
      }
    }

    if (matchStrength > 0) {
      const score = Math.min(
        MAX_SESSION_INTENT_BOOST,
        intent.weight * decay * matchStrength * MAX_SESSION_INTENT_BOOST,
      );
      if (score > bestBoost) {
        bestBoost = score;
        matchedQuery = intent.query;
        matchedFamily = intent.foodFamily;
      }
    }
  }

  return {
    boost: Math.round(bestBoost * 10) / 10,
    matchedQuery,
    matchedFamily,
  };
}
