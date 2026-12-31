import type {
  CertificationStatus,
  DietaryClaimScope,
  DietaryEvidenceLevel,
  DietaryFlag,
  DishDietaryClaim,
  DishSummary,
} from "@/types/domain";

// Veto explicit conflicts only. A matching label is still required, and the
// absence of a keyword is not evidence about ingredients or certification.
const BEEF =
  /\b(?:beef(?:balls?|cakes?|steak)?|daging\s+lembu|steak|brisket|wagyu|sirloin|ribeye|rendang|oxtail|short\s*ribs?)\b|牛肉|牛丸|牛排|牛腩|牛筋|牛肚|^牛$/i;
const PORK =
  /\b(?:pork|babi|bacon|lard|char\s*siu|char\s*siew|siew\s*yok|bak\s*kut\s*teh|bak\s*chor|lor\s*bak|lap\s*cheong|tonkotsu|chashu|kurobuta|iberico|spam|ham)\b|肉骨茶|肉脞|[猪豬](?:肉|肝|排|脚|腳)|^[猪豬]$|猪油|豬油|叉烧|叉燒/i;
const MEAT =
  /\b(?:meat(?:\s*balls?)?|poultry|chickens?|mutton|lamb|duck|turkey|goose|venison|sausages?|ayam)\b|^[鸡雞鸭鴨]$|[鸡雞](?:肉|饭|飯|腿|翅|汤|湯|排)|[鸭鴨](?:肉|饭|飯|腿|汤|湯)|羊肉|[烧燒炸烤白斩斬油盐鹽]鸡|[燒炸烤白斬油鹽]雞/i;
const FISH =
  /\b(?:fish(?:heads?|balls?|cakes?|paste|sauce|stock)?|sardines?|salmon|tuna|cod|saba|mackarel|mackerel|anchov(?:y|ies)|ikan(?:\s*bilis)?)\b|^[鱼魚]$|[鱼魚](?:片|汤|湯|头|頭|排|饼|餅)|三文[鱼魚]|鲑鱼|鮭魚|鱼露|魚露|鱼肉|魚肉|鱼丸|魚丸/i;
const SEAFOOD = /\bseafood\b|海鲜|海鮮/i;
const MOLLUSC =
  /\b(?:mollus[ck]s?|clams?|mussels?|oysters?|scallops?|cockles?|hum|sotong|squid|octopus|lala)\b/i;
const SHELLFISH =
  /\b(?:crustaceans?|shellfish|hae\s+bee|udang|prawns?|shrimps?|crabs?|lobsters?|crayfish|belacan)\b|虾|蝦|蟹/i;
const EGG =
  /\b(?:eggs?|telur|omelettes?|omelets?|mayo|mayonnaise|custard)\b|[鸡雞鸭鴨煎炒咸鹹蒸卤滷]蛋|荷包蛋|蛋[挞撻塔]|蛋包[饭飯]|蛋炒[饭飯]|^蛋$|蛋黄|蛋黃|蛋白液/i;
const DAIRY =
  /\b(?:dairy|susu\s+pekat|cheese|mozzarella|cheddar|parmesan|milk|butter|cream|yogh?urt|whey|casein(?:ates?)?|ghee)\b|牛奶|奶油|奶酪|酪蛋白/i;
const PEANUT = /\b(?:peanuts?|satay\s+sauce|kacang)\b|花生/i;
const NUT =
  /\b(?:nuts?|almonds?|cashews?|walnuts?|pistachios?|hazelnuts?|pecans?|macadamias?|praline|nutella)\b/i;

const CONFLICTS: Partial<Record<DietaryFlag, RegExp[]>> = {
  beef_free: [BEEF],
  pork_free: [PORK],
  halal: [PORK],
  vegetarian: [MEAT, BEEF, PORK, SEAFOOD, FISH, MOLLUSC, SHELLFISH],
  vegan: [MEAT, BEEF, PORK, SEAFOOD, FISH, MOLLUSC, SHELLFISH, EGG, DAIRY, /\bhoney\b/i],
  pescatarian: [MEAT, BEEF, PORK],
  fish_free: [FISH],
  mollusc_free: [MOLLUSC],
  shellfish_free: [MOLLUSC, SHELLFISH],
  egg_free: [EGG],
  dairy_free: [DAIRY],
  peanut_free: [PEANUT],
  nut_free: [NUT, PEANUT],
  soy_free: [/\b(?:soya?(?:beans?)?|tau\s+(?:kwa|pok|hu)|tofu|tempeh|edamame)\b|豆腐|豆浆/i],
  sesame_free: [/\b(?:sesame|tahini)\b|芝麻/i],
  mustard_free: [/\bmustard\b/i],
  celery_free: [/\bcelery\b/i],
  allium_free: [/\b(?:allium|garlic|onions?|shallots?|leeks?|chives?|scallions?)\b/i],
  lupin_free: [/\blupins?\b/i],
  sulphite_free: [/\bsulphites?\b|\bsulfites?\b/i],
  gluten_free: [/\b(?:gluten|wheat|barley|rye)\b|小[麦麥]/i],
};

const ALLERGEN_FLAGS = new Set<DietaryFlag>([
  "shellfish_free",
  "mollusc_free",
  "fish_free",
  "egg_free",
  "dairy_free",
  "peanut_free",
  "nut_free",
  "soy_free",
  "sesame_free",
  "mustard_free",
  "celery_free",
  "allium_free",
  "lupin_free",
  "sulphite_free",
  "gluten_free",
]);

const AUTHORITATIVE_CLAIM_SOURCES = new Set([
  "certification",
  "merchant_declaration",
  "ingredient_source",
  "manual_review",
]);

export type DietaryEvidenceDishInput = Pick<DishSummary, "name" | "dietaryFlags"> & {
  description?: string;
  ingredients?: readonly string[];
  allergens?: readonly string[];
  possibleCrossContact?: readonly string[];
  dietaryEvidenceLevel?: DietaryEvidenceLevel;
  dietaryEvidenceSource?: string;
  dietaryVerifiedAt?: string;
  certificationStatus?: CertificationStatus;
  certificationScope?: DietaryClaimScope;
  certificationExpiryDate?: string;
  dietaryClaims?: readonly DishDietaryClaim[];
};

export interface DietaryRequirementAssessment {
  flag: DietaryFlag;
  status: "verified" | "unverified" | "contradicted" | "expired";
  reason: string;
}

// Only remove the qualified ingredient, never waive a whole dish on the
// strength of a single word like 'halal', 'vegan' or 'egg-free'.
function ingredientText(value: string): string {
  return value
    .normalize("NFKC")
    .replaceAll("_", " ")
    .replace(
      /(?:素|仿)(?:[烧燒烤炸][鸡雞]|三文[鱼魚]|肉骨茶|肉脞|牛腩|[牛猪豬鸡雞鸭鴨鱼魚](?:肉|片|丸|排|腿|翅)?)/g,
      " ",
    )
    .replace(
      /\b(?:meat|seafood|peanut|nut|egg|dairy|milk|gluten|wheat|soy|pork|beef|fish|shellfish|sesame|mustard|celery|lupin|allium|sulphite|sulfite|mollusc)[- ]free\b/gi,
      " ",
    )
    .replace(
      /\b(?:plant[- ]?based|vegan|vegetarian|mock|impossible|beyond|meatless)\s+(?:meat(?:\s*balls?)?|seafood|oyster\s+sauce|beef(?:balls?|\s+rendang)?|chicken|pork|fish|bacon|ham|sausage|prawn|duck|lamb)\b/gi,
      " ",
    )
    .replace(/\b(chicken|mutton|lamb|duck)\s+rendang\b/gi, "$1")
    .replace(
      /\b((?:lion(?:'s)?\s+mane\s+)?(?:mushroom|tofu|tempeh|jackfruit|soy|soya|vegetable|veg))\s+rendang\b/gi,
      "$1",
    )
    .replace(/\b(pork|chicken|fish|salmon|tofu|tuna|ham)\s+steak\b/gi, "$1")
    .replace(/\b(turkey|beef|chicken)\s+(?:bacon|ham)\b/gi, "$1")
    .replace(/\bchicken\s+(?:char\s*siew|bak\s*kut\s*teh)\b/gi, "chicken")
    .replace(/\b(oat|soy|soya|almond|coconut|rice|cashew)\s+milk\b/gi, "$1")
    .replace(/\b(peanut|almond|cashew)\s+butter\b/gi, "$1")
    .replace(/\bcoconut\s+cream\b/gi, "coconut");
}

// PG emits dates and timestamptz. Reject ambiguous local times and invalid dates
// rather than allowing Date.parse to normalise a bad validity period.
function evidenceTime(date: string): number {
  const value = date.trim();
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value))
    return NaN;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return NaN;
  const day = value.slice(0, 10);
  if (new Date(day).toISOString().slice(0, 10) !== day) return NaN;
  return parsed;
}

function isExpired(isoDate: string | undefined, nowMs: number): boolean {
  if (isoDate === undefined) return false;
  const parsed = evidenceTime(isoDate);
  return !Number.isFinite(parsed) || parsed <= nowMs;
}

function hasCurrentSource(claim: DishDietaryClaim, nowMs: number): boolean {
  return (
    claim.status === "verified" &&
    AUTHORITATIVE_CLAIM_SOURCES.has(claim.sourceType) &&
    (claim.scope === "dish" || claim.scope === "outlet") &&
    Boolean(claim.sourceReference?.trim()) &&
    Boolean(claim.verifiedAt && evidenceTime(claim.verifiedAt) <= nowMs) &&
    (claim.sourceType !== "manual_review" || Boolean(claim.reviewedBy?.trim())) &&
    (claim.sourceType !== "certification" || Boolean(claim.expiresAt)) &&
    !isExpired(claim.expiresAt, nowMs)
  );
}

function matchesStructuredAllergen(
  values: readonly string[] | undefined,
  flag: DietaryFlag,
): boolean {
  if (!values?.length) return false;
  const patterns = CONFLICTS[flag];
  if (!patterns?.length) return false;
  return values.some((raw) => {
    const clean = raw.normalize("NFKC").toLowerCase().trim().replaceAll("_", " ");
    if (!clean) return false;
    // Handle parent canonical tags stored in public.dishes.allergens (e.g. 'seafood', 'meat', 'tree_nut').
    if (
      /\bseafood\b/.test(clean) &&
      (flag === "vegetarian" ||
        flag === "vegan" ||
        flag === "fish_free" ||
        flag === "shellfish_free" ||
        flag === "mollusc_free")
    ) {
      return true;
    }
    if (
      /\bmeat\b/.test(clean) &&
      (flag === "vegetarian" || flag === "vegan" || flag === "pescatarian")
    ) {
      return true;
    }
    return patterns.some((p) => p.test(clean));
  });
}

export function detectDietaryContradictions(
  dish: DietaryEvidenceDishInput,
  requiredFlags: readonly DietaryFlag[],
  nowMs = Date.now(),
): DietaryFlag[] {
  if (!requiredFlags.length) return [];
  // Do not let a qualifier in the title change the meaning of the description or ingredients.
  const fields = [
    ingredientText(dish.name ?? ""),
    ingredientText(dish.description ?? ""),
    ...(dish.ingredients ?? []).map((item) => ingredientText(item)),
  ]
    .map((field) => field.trim())
    .filter(Boolean);

  return requiredFlags.filter((flag) => {
    if (
      dish.dietaryClaims?.some(
        (claim) =>
          claim.requirement === flag &&
          (claim.status === "contradicted" ||
            claim.status === "expired" ||
            isExpired(claim.expiresAt, nowMs)),
      )
    )
      return true;
    if (flag === "halal" && isExpired(dish.certificationExpiryDate, nowMs)) return true;
    if (CONFLICTS[flag]?.some((pattern) => fields.some((field) => pattern.test(field))))
      return true;
    // Declared/structured allergens contradict ALL dietary requirements (incl. vegan, vegetarian,
    // pescatarian, halal, beef_free, pork_free), not just explicit *_free flags.
    if (matchesStructuredAllergen(dish.allergens, flag)) return true;
    // Cross-contact remains scoped to explicit allergen-free requirements.
    if (ALLERGEN_FLAGS.has(flag) && matchesStructuredAllergen(dish.possibleCrossContact, flag)) {
      return true;
    }
    return false;
  });
}

/**
 * Requirement-specific provenance assessment. Never applies a blanket halal-certification
 * requirement to vegetarian, vegan, pork-free, beef-free, or allergen claims.
 */
export function evaluateDietaryRequirement(
  dish: DietaryEvidenceDishInput,
  flag: DietaryFlag,
  nowMs = Date.now(),
): DietaryRequirementAssessment {
  const claims = dish.dietaryClaims?.filter((c) => c.requirement === flag) ?? [];
  const claim = claims[0];
  if (claim?.status === "contradicted") {
    return { flag, status: "contradicted", reason: "claim_contradicted" };
  }
  if (claim?.status === "expired" || isExpired(claim?.expiresAt, nowMs)) {
    return { flag, status: "expired", reason: "claim_expired" };
  }
  if (flag === "halal" && isExpired(dish.certificationExpiryDate, nowMs)) {
    return { flag, status: "expired", reason: "certification_expired" };
  }
  if (detectDietaryContradictions(dish, [flag], nowMs).length > 0) {
    return { flag, status: "contradicted", reason: "ingredient_or_allergen_conflict" };
  }

  // The catalogue has a unique (dish, requirement) key. Unknown, conflicting
  // or incomplete records cannot be promoted by tags or a partial ingredient list.
  if (!claim || claims.length !== 1 || !hasCurrentSource(claim, nowMs)) {
    return { flag, status: "unverified", reason: "missing_authoritative_evidence" };
  }

  if (flag === "halal") {
    if (
      claim.sourceType === "certification" &&
      dish.certificationStatus === "muis_halal" &&
      (dish.certificationScope === undefined || dish.certificationScope === claim.scope)
    ) {
      return { flag, status: "verified", reason: "halal_certification_verified" };
    }
    return { flag, status: "unverified", reason: "halal_requires_valid_certification" };
  }

  if (ALLERGEN_FLAGS.has(flag)) {
    if (
      claim.sourceType === "certification" ||
      !Array.isArray(dish.allergens) ||
      !Array.isArray(dish.possibleCrossContact)
    ) {
      return { flag, status: "unverified", reason: "allergen_missing_ingredient_or_allergen_data" };
    }
    return { flag, status: "verified", reason: "allergen_evidence_verified" };
  }

  return { flag, status: "verified", reason: "requirement_evidence_verified" };
}

export function evaluateDietaryEvidenceStrict(
  dish: DietaryEvidenceDishInput,
  requiredFlags: readonly DietaryFlag[],
  nowMs = Date.now(),
): { passed: boolean; assessments: DietaryRequirementAssessment[] } {
  if (!requiredFlags.length) return { passed: true, assessments: [] };
  const assessments = requiredFlags.map((flag) => evaluateDietaryRequirement(dish, flag, nowMs));
  return {
    passed: assessments.every((a) => a.status === "verified"),
    assessments,
  };
}

export function hasVerifiedDietaryEvidence(
  dish: DietaryEvidenceDishInput,
  requiredFlags: readonly DietaryFlag[],
  options?: { strictProvenance?: boolean; nowMs?: number },
): boolean {
  if (!requiredFlags.length) return true;
  const nowMs = options?.nowMs ?? Date.now();
  if (options?.strictProvenance !== false) {
    return requiredFlags.every(
      (flag) => evaluateDietaryRequirement(dish, flag, nowMs).status === "verified",
    );
  }
  // Explicit opt-out only for the pre-cutover comparison in the shadow audit.
  if (detectDietaryContradictions(dish, requiredFlags, nowMs).length > 0) return false;
  return requiredFlags.every((flag) => {
    const claim = dish.dietaryClaims?.find((c) => c.requirement === flag);
    if (claim?.status === "verified") return true;
    if (claim && claim.status !== "unknown") return false;
    return Boolean(dish.dietaryFlags?.includes(flag));
  });
}
