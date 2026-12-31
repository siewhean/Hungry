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
  /\b(?:beef|steak|brisket|wagyu|sirloin|ribeye|rendang|oxtail|short\s*ribs?)\b|牛肉|牛排/i;
const PORK =
  /\b(?:pork|bacon|lard|char\s*siu|char\s*siew|siew\s*yok|bak\s*kut\s*teh|bak\s*chor|lor\s*bak|lap\s*cheong|tonkotsu|chashu|kurobuta|iberico|spam|ham)\b|猪肉|豬肉|猪油|豬油|叉烧|叉燒/i;
const MEAT =
  /\b(?:chickens?|mutton|lamb|duck|turkey|goose|venison|sausages?|ayam)\b|鸡肉|雞肉|羊肉/i;
const FISH =
  /\b(?:fish|fishballs?|salmon|tuna|cod|saba|mackarel|mackerel|anchov(?:y|ies)|ikan\s*bilis)\b|鱼肉|魚肉|鱼丸|魚丸/i;
const MOLLUSC =
  /\b(?:clams?|mussels?|oysters?|scallops?|cockles?|hum|sotong|squid|octopus|lala)\b/i;
const SHELLFISH = /\b(?:prawns?|shrimps?|crabs?|lobsters?|crayfish|belacan)\b|虾|蝦|蟹/i;
const EGG = /\b(?:eggs?|mayo|mayonnaise|custard)\b|鸡蛋|雞蛋/i;
const DAIRY =
  /\b(?:cheese|mozzarella|cheddar|parmesan|milk|butter|cream|yogh?urt|whey|ghee)\b|牛奶|奶酪/i;
const PEANUT = /\b(?:peanuts?|satay\s+sauce|kacang)\b|花生/i;
const NUT =
  /\b(?:nuts?|almonds?|cashews?|walnuts?|pistachios?|hazelnuts?|pecans?|macadamias?|praline|nutella)\b/i;

const CONFLICTS: Partial<Record<DietaryFlag, RegExp[]>> = {
  beef_free: [BEEF],
  pork_free: [PORK],
  halal: [PORK],
  vegetarian: [MEAT, BEEF, PORK, FISH, MOLLUSC, SHELLFISH],
  vegan: [MEAT, BEEF, PORK, FISH, MOLLUSC, SHELLFISH, EGG, DAIRY, /\bhoney\b/i],
  pescatarian: [MEAT, BEEF, PORK],
  fish_free: [FISH],
  mollusc_free: [MOLLUSC],
  shellfish_free: [MOLLUSC, SHELLFISH],
  egg_free: [EGG],
  dairy_free: [DAIRY],
  peanut_free: [PEANUT],
  nut_free: [NUT, PEANUT],
  soy_free: [/\b(?:soya?|tofu|tempeh|edamame)\b|豆腐|豆浆/i],
  sesame_free: [/\b(?:sesame|tahini)\b|芝麻/i],
  mustard_free: [/\bmustard\b/i],
  celery_free: [/\bcelery\b/i],
  allium_free: [/\b(?:garlic|onions?|shallots?|leeks?|chives?|scallions?)\b/i],
  lupin_free: [/\blupins?\b/i],
  sulphite_free: [/\bsulphites?\b|\bsulfites?\b/i],
  gluten_free: [/\b(?:gluten|wheat|barley|rye)\b/i],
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

const HALAL_CERT_STATUSES = new Set<CertificationStatus>(["muis_halal", "muslim_owned"]);
const AUTHORITATIVE_LEVELS = new Set<DietaryEvidenceLevel>(["certified", "verified"]);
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
    .replace(
      /\b(?:peanut|nut|egg|dairy|milk|gluten|wheat|soy|pork|beef|fish|shellfish|sesame|mustard|celery|lupin|allium|sulphite|sulfite|mollusc)[- ]free\b/gi,
      " ",
    )
    .replace(
      /\b(?:plant[- ]?based|vegan|vegetarian|mock|impossible|beyond|meatless)\s+(?:beef(?:\s+rendang)?|chicken|pork|fish|bacon|ham|sausage|prawn|duck|lamb)\b/gi,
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

function isExpired(isoDate: string | undefined, nowMs: number): boolean {
  if (!isoDate?.trim()) return false;
  const parsed = Date.parse(isoDate);
  return Number.isFinite(parsed) && parsed < nowMs;
}

function findClaim(
  dish: DietaryEvidenceDishInput,
  flag: DietaryFlag,
): DishDietaryClaim | undefined {
  return dish.dietaryClaims?.find((c) => c.requirement === flag);
}

function matchesStructuredAllergen(
  values: readonly string[] | undefined,
  flag: DietaryFlag,
): boolean {
  if (!values?.length) return false;
  const patterns = CONFLICTS[flag];
  if (!patterns?.length) return false;
  const needleBase = flag.replace(/_free$/, "").toLowerCase();
  return values.some((raw) => {
    const clean = raw.normalize("NFKC").toLowerCase().trim();
    if (!clean) return false;
    if (clean === needleBase || clean.includes(needleBase)) return true;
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
  const structuredText = [
    ingredientText(dish.name ?? ""),
    ingredientText(dish.description ?? ""),
    ...(dish.ingredients ?? []).map((item) => ingredientText(item)),
  ].join(" ");

  return requiredFlags.filter((flag) => {
    const claim = findClaim(dish, flag);
    if (claim?.status === "contradicted") return true;
    if (claim?.status === "expired" || isExpired(claim?.expiresAt, nowMs)) return true;
    if (flag === "halal" && isExpired(dish.certificationExpiryDate, nowMs)) return true;
    if (CONFLICTS[flag]?.some((pattern) => pattern.test(structuredText))) return true;
    if (ALLERGEN_FLAGS.has(flag)) {
      if (matchesStructuredAllergen(dish.allergens, flag)) return true;
      if (matchesStructuredAllergen(dish.possibleCrossContact, flag)) return true;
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
  const claim = findClaim(dish, flag);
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

  const hasIngredients = Boolean(dish.ingredients && dish.ingredients.length > 0);
  const hasFlag = Boolean(dish.dietaryFlags?.includes(flag));
  const hasAuthLevel = Boolean(
    dish.dietaryEvidenceLevel && AUTHORITATIVE_LEVELS.has(dish.dietaryEvidenceLevel),
  );
  const claimVerified =
    claim?.status === "verified" && AUTHORITATIVE_CLAIM_SOURCES.has(claim.sourceType);

  if (flag === "halal") {
    const certOk = Boolean(
      dish.certificationStatus &&
      HALAL_CERT_STATUSES.has(dish.certificationStatus) &&
      dish.certificationScope &&
      dish.certificationScope !== "unknown",
    );
    const certClaimOk = Boolean(
      claim?.status === "verified" &&
      claim.sourceType === "certification" &&
      claim.scope &&
      claim.scope !== "unknown",
    );
    if (certOk || certClaimOk) {
      return { flag, status: "verified", reason: "halal_certification_verified" };
    }
    return { flag, status: "unverified", reason: "halal_requires_valid_certification" };
  }

  if (flag === "vegetarian") {
    const declaredOk =
      dish.certificationStatus === "vegetarian_declared" ||
      dish.certificationStatus === "vegan_certified" ||
      (hasFlag && hasAuthLevel);
    if (claimVerified || (hasFlag && hasIngredients) || declaredOk) {
      return { flag, status: "verified", reason: "vegetarian_evidence_verified" };
    }
    return { flag, status: "unverified", reason: "vegetarian_missing_ingredients_or_declaration" };
  }

  if (flag === "vegan") {
    const veganCertOk = dish.certificationStatus === "vegan_certified" || (hasFlag && hasAuthLevel);
    if (claimVerified || (hasFlag && hasIngredients) || veganCertOk) {
      return { flag, status: "verified", reason: "vegan_evidence_verified" };
    }
    return { flag, status: "unverified", reason: "vegan_missing_ingredients_or_declaration" };
  }

  if (flag === "pork_free" || flag === "beef_free") {
    if (claimVerified || (hasFlag && (hasIngredients || hasAuthLevel))) {
      return { flag, status: "verified", reason: `${flag}_evidence_verified` };
    }
    return { flag, status: "unverified", reason: `${flag}_missing_authoritative_evidence` };
  }

  if (ALLERGEN_FLAGS.has(flag)) {
    const allergenClaimVerified =
      claim?.status === "verified" &&
      (claim.sourceType === "ingredient_source" ||
        claim.sourceType === "merchant_declaration" ||
        claim.sourceType === "manual_review");
    if (allergenClaimVerified || (hasFlag && hasIngredients && dish.allergens !== undefined)) {
      return { flag, status: "verified", reason: "allergen_evidence_verified" };
    }
    return { flag, status: "unverified", reason: "allergen_missing_ingredient_or_allergen_data" };
  }

  if (claimVerified || (hasFlag && hasAuthLevel)) {
    return { flag, status: "verified", reason: "requirement_evidence_verified" };
  }
  return { flag, status: "unverified", reason: "missing_authoritative_evidence" };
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
  // Always reject explicit contradictions, cross-contact warnings, and expired certs.
  if (detectDietaryContradictions(dish, requiredFlags, nowMs).length > 0) return false;
  if (options?.strictProvenance) {
    return evaluateDietaryEvidenceStrict(dish, requiredFlags, nowMs).passed;
  }
  // Shadow-mode baseline gate: require every flag to be present (or explicitly verified claim)
  // and free of contradictions / expiry.
  return requiredFlags.every((flag) => {
    const claim = findClaim(dish, flag);
    if (claim?.status === "verified") return true;
    if (claim && claim.status !== "unknown") return false;
    return Boolean(dish.dietaryFlags?.includes(flag));
  });
}
