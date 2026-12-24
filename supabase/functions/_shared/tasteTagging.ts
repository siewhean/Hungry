// Shared by the tag-dishes Edge Function, backfill CLI, and scripts/taste-answer-key-eval.mjs,
// so the answer-key eval always tests the prompt and guardrails that run in production.
// The provider and model come from aiProvider.ts (AI_PROVIDER / AI_MODEL secrets).
export const TASTE_AXES = ["sweet", "spicy", "sour", "salty", "rich", "aromatic"] as const;
export type TasteAxis = (typeof TASTE_AXES)[number];
export type TasteAxisScores = Record<TasteAxis, number>;

export const FLAVOR_TAGS = [
  "wok_hei",
  "lemak",
  "qq",
  "jelak",
  "hiam",
  "gao",
  "chao_ta",
  "shiok",
  "sedap",
  "power",
];
// Halal needs certification, so the model never suggests it.
export const DIETARY_FLAGS = ["vegetarian", "vegan", "pork_free", "nut_free", "gluten_free"];

export const SYSTEM_PROMPT = `You score Singapore hawker, cafe, and restaurant dishes for a food recommendation app.

For each dish given, estimate how it usually tastes as served in Singapore, on six axes from 0 (none) to 10 (extreme) in 0.5 increments:
sweet, spicy, sour, salty, rich (fat, coconut milk, oil, butter, cheese, creaminess), aromatic (herbs, spices, wok hei, roasted coffee/tea, fragrance).

Scale: 0 absent, 1-2 faint, 3-4 mild, 5-6 moderate, 7-8 strong, 9-10 dominant.
Rubric rules:
1. Score a typical Singapore serving with its usual built-in accompaniments (e.g. chicken rice chilli & ginger, satay peanut sauce). Cut chilli or chilli padi merely offered on the side does NOT count, so clear soups and plain noodles stay spicy 0-1.5.
2. Spicy includes black and white pepper warmth (e.g. peppery bak kut teh, black pepper crab), not only chilli.
3. Sour includes vinegar tossed into dry noodles (bak chor mee, fishball noodles) or added to lor mee, and lime/calamansi squeezed over a dish (mee siam, assam laksa).
4. Rich counts lard, cooking oil, deep-frying, butter, cheese, egg yolk, and fatty meat, not only coconut milk: fried/oily dishes and cheesy dishes are usually rich 7-9.
5. Salty counts soy, fish sauce, prawn/pork stock, belacan, miso, and cheese: savoury hawker mains are usually salty 5.5-8; desserts and sweet drinks stay salty 0-1.5 unless explicitly salted-egg or salted-caramel.
6. Aromatic counts wok hei, fried shallots, garlic, laksa leaf, spices, truffle, roasted coffee, and brewed tea: keep below 5 only for plain/light dishes such as clear sliced fish soup or plain tau huay.
7. Desserts and sweet drinks (ice cream, sundae pie, chendol, cakes, milk tea) must keep spicy 0-0.5 and sour 0-2 unless explicitly sour/citrus/chili-spiced.

Calibrated Singapore reference points:
- Hainanese chicken rice: sweet 1, spicy 3, sour 2, salty 5.5, rich 5.5, aromatic 7.5
- Laksa: sweet 2.5, spicy 6, sour 1, salty 6.5, rich 8.5, aromatic 9
- Chendol: sweet 9, spicy 0, sour 0, salty 0.5, rich 7, aromatic 7
- Assam fish: sweet 2, spicy 7, sour 9, salty 6.5, rich 4, aromatic 8.5
- Sliced fish soup (clear): sweet 1, spicy 0.5, sour 1, salty 5.5, rich 2, aromatic 4.5
- Bak chor mee (dry, vinegar): sweet 1.5, spicy 4, sour 6.5, salty 7, rich 6.5, aromatic 7
- Mala xiang guo (medium): sweet 1, spicy 8.5, sour 1, salty 8.5, rich 8.5, aromatic 9
- Salted egg yolk chicken: sweet 3.5, spicy 2.5, sour 0, salty 7.5, rich 9, aromatic 7.5
- Tonkotsu ramen: sweet 1, spicy 0.5, sour 0, salty 7.5, rich 8.5, aromatic 7
- Chocolate sundae / ice cream pie: sweet 8.5, spicy 0, sour 0, salty 1, rich 8, aromatic 4.5
- Kopi O Kosong: sweet 0, spicy 0, sour 1, salty 0, rich 1, aromatic 8.5
- French fries (plain): sweet 0.5, spicy 0, sour 0, salty 6.5, rich 7.5, aromatic 3.5

Also return:
- flavor_tags: up to 6 that clearly apply, from the allowed list only. wok_hei = smoky wok char, lemak = coconut-milk richness, qq = springy texture, jelak = cloyingly rich, hiam = aggressive lingering heat, gao = thick and concentrated, chao_ta = charred, shiok = very satisfying, sedap = umami-rich, power = standout strong flavour.
- dietary_flags: only flags the dish almost always meets by its usual recipe. Leave a flag out when unsure; a wrong flag can hurt someone.
- confidence: 0 to 1 for the taste scores. Above 0.8 only for a well-known dish with a clear name. Below 0.5 when the name is vague, unfamiliar, or could be several different dishes.
- rationale: one short sentence on what drove the scores.`;

export const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    sweet: { type: "number" },
    spicy: { type: "number" },
    sour: { type: "number" },
    salty: { type: "number" },
    rich: { type: "number" },
    aromatic: { type: "number" },
    flavor_tags: { type: "array", items: { type: "string", enum: FLAVOR_TAGS } },
    dietary_flags: { type: "array", items: { type: "string", enum: DIETARY_FLAGS } },
    confidence: { type: "number" },
    rationale: { type: "string" },
  },
  required: [...TASTE_AXES, "flavor_tags", "dietary_flags", "confidence", "rationale"],
  additionalProperties: false,
};

export const BATCH_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          archetype_key: { type: "string" },
          sweet: { type: "number" },
          spicy: { type: "number" },
          sour: { type: "number" },
          salty: { type: "number" },
          rich: { type: "number" },
          aromatic: { type: "number" },
          flavor_tags: { type: "array", items: { type: "string", enum: FLAVOR_TAGS } },
          dietary_flags: { type: "array", items: { type: "string", enum: DIETARY_FLAGS } },
          confidence: { type: "number" },
          rationale: { type: "string" },
        },
        required: [
          "archetype_key",
          ...TASTE_AXES,
          "flavor_tags",
          "dietary_flags",
          "confidence",
          "rationale",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
};

export type DishModifier =
  | "extra_spicy"
  | "mala"
  | "spicy"
  | "cheese"
  | "salted_egg"
  | "creamy"
  | "truffle"
  | "teriyaki"
  | "sweet"
  | "less_sugar"
  | "iced"
  | "dry"
  | "soup"
  | "fried"
  | "steamed";

export interface CanonicalArchetype {
  archetypeKey: string;
  canonicalName: string;
  modifiers: DishModifier[];
}

const MODIFIER_PATTERNS: Array<{ modifier: DishModifier; pattern: RegExp }> = [
  { modifier: "extra_spicy", pattern: /\b(extra\s+spicy|super\s+spicy|fiery|da\s*la)\b/i },
  { modifier: "mala", pattern: /\b(mala|ma\s*la|numbing)\b/i },
  { modifier: "spicy", pattern: /\b(spicy|chili|chilli|sambal|tom\s*yum|peppery|arrabbiata)\b/i },
  { modifier: "salted_egg", pattern: /\b(salted\s+egg)\b/i },
  { modifier: "cheese", pattern: /\b(cheese|cheesy|mozzarella|cheddar|parmesan|nacho)\b/i },
  { modifier: "creamy", pattern: /\b(creamy|carbonara|alfredo|butter\s+milk)\b/i },
  { modifier: "truffle", pattern: /\b(truffle)\b/i },
  { modifier: "teriyaki", pattern: /\b(teriyaki)\b/i },
  { modifier: "less_sugar", pattern: /\b(kosong|siu\s*dai|less\s+sugar|zero\s+sugar|unsweetened)\b/i },
  { modifier: "sweet", pattern: /\b(honey|caramel|chocolate|matcha|brown\s+sugar|gula\s+melaka)\b/i },
  { modifier: "iced", pattern: /\b(iced|ice|peng|cold)\b/i },
  { modifier: "dry", pattern: /\b(dry|tossed)\b/i },
  { modifier: "soup", pattern: /\b(soup|broth|clear)\b/i },
  { modifier: "fried", pattern: /\b(fried|crispy|deep\s*fried|tempura|katsu|karaage)\b/i },
  { modifier: "steamed", pattern: /\b(steamed|poached)\b/i },
];

const MODIFIER_DELTAS: Record<DishModifier, Partial<TasteAxisScores>> = {
  extra_spicy: { spicy: 2.5, aromatic: 0.5 },
  mala: { spicy: 3.0, salty: 1.0, rich: 1.0, aromatic: 1.5 },
  spicy: { spicy: 1.5, aromatic: 0.5 },
  salted_egg: { salty: 1.5, rich: 2.0, sweet: 1.0 },
  cheese: { rich: 2.0, salty: 1.0 },
  creamy: { rich: 2.0, sweet: 0.5 },
  truffle: { aromatic: 2.5, rich: 1.0 },
  teriyaki: { sweet: 2.0, salty: 1.0 },
  less_sugar: { sweet: -2.5 },
  sweet: { sweet: 1.5 },
  iced: { aromatic: -0.5 },
  dry: { sour: 1.0, rich: 1.0, salty: 0.5 },
  soup: { rich: -0.5, spicy: -0.5 },
  fried: { rich: 1.5, aromatic: 0.5 },
  steamed: { rich: -1.5, salty: -0.5 },
};

function roundHalf(value: number): number {
  const clamped = Math.min(10, Math.max(0, Number.isFinite(value) ? value : 5));
  return Math.round(clamped * 2) / 2;
}

/**
 * Strips size/set/promo noise and extracts standardized flavor modifiers so identical
 * Singapore dishes across stalls map to a shared canonical archetype.
 */
export function normalizeDishArchetype(
  name: string,
  description?: string | null,
  foodCategory?: string | null,
): CanonicalArchetype {
  const raw = String(name ?? "").trim();
  const textForModifiers = `${raw} ${description ?? ""}`;
  const modifiers: DishModifier[] = [];
  for (const entry of MODIFIER_PATTERNS) {
    if (entry.pattern.test(textForModifiers)) {
      modifiers.push(entry.modifier);
    }
  }

  let cleaned = raw
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\b(set\s*[a-z0-9]+|combo|value\s*meal|promo|special|signature|homemade|authentic)\b/gi, " ")
    .replace(/\b(\d+\s*(pc|pcs|pieces?|g|kg|ml|l)|regular|large|small|medium|xl|upsize)\b/gi, " ")
    .replace(/[^a-z0-9\s&'-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    cleaned = raw.toLowerCase().trim() || "unknown dish";
  }

  const categoryPart = foodCategory ? `::${foodCategory.toLowerCase().trim()}` : "";
  return {
    archetypeKey: `${cleaned}${categoryPart}`,
    canonicalName: cleaned,
    modifiers,
  };
}

/**
 * Applies bounded modifier offsets onto a canonical base taste vector.
 */
export function applyDishModifierDeltas(
  base: TasteAxisScores,
  modifiers: readonly DishModifier[],
): TasteAxisScores {
  const next: TasteAxisScores = { ...base };
  // Avoid double-counting spicy + extra_spicy/mala on the same dish.
  const effective = modifiers.filter(
    (m) => !(m === "spicy" && (modifiers.includes("extra_spicy") || modifiers.includes("mala"))),
  );
  for (const mod of effective) {
    const delta = MODIFIER_DELTAS[mod];
    if (!delta) continue;
    for (const axis of TASTE_AXES) {
      const offset = delta[axis];
      if (typeof offset === "number") {
        next[axis] = roundHalf(next[axis] + offset);
      }
    }
  }
  return next;
}

const DESSERT_NAME_RE =
  /\b(ice\s*cream|sundae|gelato|sorbet|cake|tart|brownie|cookie|waffle|pancake|chendol|cendol|bingsu|pudding|tau\s*huay|beancurd|mousse|donut|doughnut|churro|tiramisu|macaron|pastry|sweet\s*soup|cheng\s*tng|bo\s*bo\s*cha\s*cha|pulut\s*hitam|tang\s*yuan|ah\s*balling)\b/i;
const DESSERT_SAVORY_EXCEPTION_RE = /\b(salted\s*egg|salted\s*caramel|sea\s*salt|chili|chilli|cheese|mala|savou?ry|chicken|pork|beef)\b/i;
const DESSERT_GINGER_RE = /\bginger\b/i;
const CLEAR_SOUP_RE = /\b(clear\s+.*soup|sliced\s+fish\s+soup|fish\s+soup|double\s*boiled|herbal\s+soup|buddha\s+jumps)\b/i;
const SPICY_EXCEPTION_RE = /\b(tom\s*yum|mala|spicy|chili|chilli|pepper|curry|assam|laksa)\b/i;

export interface SanityCheckResult {
  scores: TasteAxisScores;
  confidence: number;
  adjusted: boolean;
  warnings: string[];
}

/**
 * Deterministic post-tag guardrail preventing impossible category scores
 * (e.g., chocolate sundae tagged spicy=3/salty=8, or clear fish soup tagged spicy=4).
 */
export function validateAndSanitizeTasteTag(
  dish: { name: string; description?: string | null; foodCategory?: string | null },
  rawScores: TasteAxisScores,
  rawConfidence: number,
): SanityCheckResult {
  const scores: TasteAxisScores = {
    sweet: roundHalf(rawScores.sweet),
    spicy: roundHalf(rawScores.spicy),
    sour: roundHalf(rawScores.sour),
    salty: roundHalf(rawScores.salty),
    rich: roundHalf(rawScores.rich),
    aromatic: roundHalf(rawScores.aromatic),
  };
  let confidence = Math.min(1, Math.max(0, Number.isFinite(rawConfidence) ? rawConfidence : 0.5));
  let adjusted = false;
  const warnings: string[] = [];
  const text = `${dish.name ?? ""} ${dish.description ?? ""}`;
  const cat = (dish.foodCategory ?? "").toLowerCase();

  const isDessert =
    DESSERT_NAME_RE.test(text) ||
    (cat.includes("dessert") && !DESSERT_SAVORY_EXCEPTION_RE.test(text));
  if (isDessert && !DESSERT_SAVORY_EXCEPTION_RE.test(text)) {
    const maxDessertSpice = DESSERT_GINGER_RE.test(text) ? 3.5 : 1.5;
    if (scores.spicy > maxDessertSpice) {
      scores.spicy = DESSERT_GINGER_RE.test(text) ? 2.5 : 0;
      adjusted = true;
      warnings.push("dessert_spicy_clamped");
    }
    if (scores.salty > 3.5) {
      scores.salty = 1.5;
      adjusted = true;
      warnings.push("dessert_salty_clamped");
    }
  }

  if (CLEAR_SOUP_RE.test(text) && !SPICY_EXCEPTION_RE.test(text)) {
    if (scores.spicy > 2.5) {
      scores.spicy = 1.0;
      adjusted = true;
      warnings.push("clear_soup_spicy_clamped");
    }
  }

  if (adjusted) {
    confidence = Math.min(confidence, 0.72);
  }

  return {
    scores,
    confidence: Math.round(confidence * 1000) / 1000,
    adjusted,
    warnings,
  };
}

export interface BatchTaggingCandidate {
  archetypeKey: string;
  canonicalName: string;
  sampleVenue?: string;
  description?: string | null;
  foodCategory?: string | null;
  tasteTags?: string[];
  price?: number | null;
}

export function buildBatchTaggingPrompt(items: readonly BatchTaggingCandidate[]): string {
  const lines = [
    `Score the following ${items.length} Singapore dishes. Return JSON matching { "items": [...] } with one entry per archetype_key.`,
  ];
  for (const item of items) {
    const parts = [`archetype_key="${item.archetypeKey}"`, `dish="${item.canonicalName}"`];
    if (item.sampleVenue) parts.push(`stall="${item.sampleVenue}"`);
    if (item.foodCategory) parts.push(`category="${item.foodCategory}"`);
    if (item.description) parts.push(`desc="${String(item.description).slice(0, 120)}"`);
    if (item.tasteTags && item.tasteTags.length > 0) {
      parts.push(`tags="${item.tasteTags.slice(0, 6).join(", ")}"`);
    }
    if (typeof item.price === "number" && item.price > 0) {
      parts.push(`price="SGD ${item.price.toFixed(2)}"`);
    }
    lines.push(`- ${parts.join(" | ")}`);
  }
  return lines.join("\n");
}
