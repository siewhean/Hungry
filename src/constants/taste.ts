import type {
  FoodOpenness,
  HawkerTasteTag,
  TasteKey,
  TasteProfile,
  TasteVector,
  TextureArchetype,
} from "@/types/domain";

export const TASTE_DIMENSIONS: {
  key: TasteKey;
  label: string;
  shortLabel: string;
  icon: string;
}[] = [
  { key: "sweet", label: "Sweet", shortLabel: "Sw", icon: "Sparkles" },
  { key: "spicy", label: "Spicy", shortLabel: "Sp", icon: "Flame" },
  { key: "sour", label: "Sour", shortLabel: "So", icon: "Citrus" },
  { key: "salty", label: "Salty", shortLabel: "Sa", icon: "Waves" },
  { key: "rich", label: "Rich", shortLabel: "Ri", icon: "Soup" },
  { key: "aromatic", label: "Aromatic", shortLabel: "Ar", icon: "Leaf" },
];

export const TASTE_LABELS = TASTE_DIMENSIONS.reduce(
  (labels, dimension) => ({
    ...labels,
    [dimension.key]: dimension.label,
  }),
  {} as Record<TasteKey, string>,
);

export const NEUTRAL_TASTE_VECTOR: TasteVector = {
  sweet: 5,
  spicy: 5,
  sour: 5,
  salty: 5,
  rich: 5,
  aromatic: 5,
};

/** Neutral baseline taste profile for new users / skipped quiz */
export const NEUTRAL_TASTE_PROFILE: TasteProfile = {
  vector: NEUTRAL_TASTE_VECTOR,
  bitterTolerance: 5,
  fatAffinity: 5,
  textureArchetype: "mixed" as TextureArchetype,
  neophiliaIndex: 5,
  spiceSeeking: 5,
};

/** Onboarding / Settings: "How open are you to trying new food?" */
export const FOOD_OPENNESS_OPTIONS: {
  value: FoodOpenness;
  label: string;
  description: string;
}[] = [
  {
    value: "favourites",
    label: "Stick to my favourites",
    description: "Mostly dishes you know, and the same food from other stalls.",
  },
  {
    value: "mix",
    label: "Mix it up",
    description: "Some favourites, some similar dishes, a few new ones.",
  },
  {
    value: "adventurous",
    label: "Always try new food",
    description: "Mostly new dishes, picked from flavours you already enjoy.",
  },
];

export function foodOpennessLabel(value: FoodOpenness): string {
  return FOOD_OPENNESS_OPTIONS.find((option) => option.value === value)?.label ?? "Mix it up";
}

// ─── Review Tags ──────────────────────────────────────────────────────────────

export const REVIEW_TAGS = [
  "Spicy",
  "Sweet",
  "Sour",
  "Savoury",
  "Rich",
  "Light",
  "Fragrant",
  "Crispy",
  "Soft",
];

// ─── Localized Hawker Taste Tag Taxonomy ──────────────────────────────────────

/**
 * Each hawker tag maps community vocabulary to quantifiable AI vector deltas.
 * When a user applies a tag to a dish review, the engine uses `vectorImpact`
 * to calibrate both the dish's community vector and the user's personal vector.
 */
export const HAWKER_TASTE_TAGS: {
  key: HawkerTasteTag;
  label: string;
  emoji: string;
  description: string;
  /** Additive adjustment to taste vector axes when this tag is applied */
  vectorImpact: Partial<TasteVector>;
}[] = [
  {
    key: "wok_hei",
    label: "Wok Hei",
    emoji: "🔥",
    description: "Smoky charred aroma from the wok",
    vectorImpact: { aromatic: 2, salty: 1, rich: 1 },
  },
  {
    key: "lemak",
    label: "Lemak",
    emoji: "🥥",
    description: "Rich & creamy coconut-based",
    vectorImpact: { rich: 3, sweet: 1 },
  },
  {
    key: "qq",
    label: "QQ",
    emoji: "🟠",
    description: "Bouncy & springy texture",
    vectorImpact: {}, // pure texture signal — no taste vector impact
  },
  {
    key: "jelak",
    label: "Jelak",
    emoji: "😵",
    description: "Too rich, cloying, overwhelming",
    vectorImpact: { rich: -2, sweet: -1 }, // negative signal
  },
  {
    key: "hiam",
    label: "Hiam",
    emoji: "🌶️",
    description: "Intense, aggressive spiciness",
    vectorImpact: { spicy: 3 },
  },
  {
    key: "gao",
    label: "Gao",
    emoji: "☕",
    description: "Thick & concentrated",
    vectorImpact: { rich: 2, aromatic: 1 },
  },
  {
    key: "chao_ta",
    label: "Chao Ta",
    emoji: "🖤",
    description: "Charred or burnt edge",
    vectorImpact: { aromatic: 1 },
  },
  {
    key: "shiok",
    label: "Shiok",
    emoji: "👌",
    description: "Intensely satisfying, perfect balance",
    vectorImpact: { sweet: 1, salty: 1, rich: 1 }, // broad positive
  },
  {
    key: "sedap",
    label: "Sedap",
    emoji: "😋",
    description: "Deeply delicious, umami-rich",
    vectorImpact: { salty: 1, rich: 1, aromatic: 1 },
  },
  {
    key: "power",
    label: "Power!",
    emoji: "💪",
    description: "Exceptionally strong flavor",
    vectorImpact: { spicy: 1, salty: 1, aromatic: 1 },
  },
];

/** Extended review tags = basic English tags + hawker-specific Singlish tags */
export const EXTENDED_REVIEW_TAGS = [
  ...REVIEW_TAGS,
  "Wok Hei",
  "Lemak",
  "QQ",
  "Jelak",
  "Hiam",
  "Gao",
  "Chao Ta",
  "Shiok",
  "Sedap",
];

/** Value tags that matter most for hawker reviews. */
export const REVIEW_VALUE_TAGS = ["Good value"];

/** No longer offered in the editor (the app does not talk about queues) but the server still accepts it. */
const RETIRED_REVIEW_TAGS = ["Worth the queue"];

/**
 * Tags the review editor offers: a short, hawker-flavoured set. The basic English tags and the
 * rest of the extended list stay valid on existing reviews.
 */
export const REVIEW_EDITOR_TAGS = [
  "Spicy",
  "Savoury",
  "Rich",
  "Crispy",
  "Wok Hei",
  "Lemak",
  "QQ",
  "Jelak",
  "Shiok",
  ...REVIEW_VALUE_TAGS,
];

/** The tags the editor shows before "More": the ones people reach for first. */
export const REVIEW_QUICK_TAGS = ["Shiok", "Wok Hei", "Lemak", "Crispy", "QQ", "Spicy", "Rich"];

export type ReviewTagIconKey =
  | "tasteSpicy"
  | "tasteSavoury"
  | "tasteRichBroth"
  | "tasteHotFresh"
  | "tasteChewyNoodles"
  | "tasteSweet"
  | "thumbsUp"
  | "tasteWorthIt";

export const REVIEW_TAG_META: Record<string, { icon: ReviewTagIconKey; hint: string }> = {
  Spicy: { icon: "tasteSpicy", hint: "Noticeable heat" },
  Savoury: { icon: "tasteSavoury", hint: "Deep umami" },
  Rich: { icon: "tasteRichBroth", hint: "Full-bodied" },
  Crispy: { icon: "tasteHotFresh", hint: "Crunchy bite" },
  "Wok Hei": { icon: "tasteSpicy", hint: "Smoky wok char" },
  Lemak: { icon: "tasteRichBroth", hint: "Creamy coconut" },
  QQ: { icon: "tasteChewyNoodles", hint: "Springy texture" },
  Jelak: { icon: "tasteSweet", hint: "Very heavy" },
  Shiok: { icon: "thumbsUp", hint: "Hits the spot" },
  "Good value": { icon: "tasteWorthIt", hint: "Worth the price" },
};

/** Most tags one review can carry. Mirrors the server check (reviews_validate_tags). */
export const REVIEW_MAX_TAGS = 8;

/**
 * Every tag a review may store. Mirrors the server list in
 * 20261022060000_review_integrity_and_moderation_notice.sql: change both together.
 */
export const ALLOWED_REVIEW_TAGS: readonly string[] = [
  ...EXTENDED_REVIEW_TAGS,
  ...REVIEW_VALUE_TAGS,
  ...RETIRED_REVIEW_TAGS,
];
