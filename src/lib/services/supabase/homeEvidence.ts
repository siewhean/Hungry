import type {
  CertificationStatus,
  CookingMethod,
  DietaryClaimScope,
  DietaryClaimSourceType,
  DietaryClaimStatus,
  DietaryEvidenceLevel,
  DishCourseType,
  DishDetail,
  DishDietaryClaim,
  DishPreparationState,
  DishProductType,
  DishServingType,
  DietaryFlag,
  MealClassificationReviewStatus,
  PortionType,
} from "@/types/domain";
type Row = Record<string, unknown>;
const toString = (value: unknown) => (typeof value === "string" ? value : "");
const toStringArray = (value: unknown[]) => value.map(toString).filter(Boolean);

const PRODUCT_TYPES = new Set<DishProductType>([
  "prepared_food",
  "beverage",
  "grocery",
  "merchandise",
  "ingredient",
  "add_on",
  "unknown",
]);
const COURSE_TYPES = new Set<DishCourseType>(["main", "side", "snack", "dessert", "condiment"]);
const SERVING_TYPES = new Set<DishServingType>(["individual", "sharing", "family", "catering"]);
const PREP_STATES = new Set<DishPreparationState>([
  "ready_to_eat",
  "frozen",
  "raw",
  "requires_preparation",
]);
const REVIEW_STATUSES = new Set<MealClassificationReviewStatus>([
  "verified",
  "pending_review",
  "rejected",
]);
const EVIDENCE_LEVELS = new Set<DietaryEvidenceLevel>([
  "certified",
  "verified",
  "declared",
  "inferred",
  "unknown",
]);
const CERT_STATUSES = new Set<CertificationStatus>([
  "muis_halal",
  "self_declared_halal",
  "muslim_owned",
  "vegan_certified",
  "vegetarian_declared",
  "unverified",
  "none",
]);
const CLAIM_STATUSES = new Set<DietaryClaimStatus>([
  "verified",
  "contradicted",
  "expired",
  "unknown",
]);
const CLAIM_SOURCES = new Set<DietaryClaimSourceType>([
  "merchant_declaration",
  "certification",
  "ingredient_source",
  "manual_review",
  "catalog_tag",
]);
const CLAIM_SCOPES = new Set<DietaryClaimScope>(["dish", "outlet", "brand", "unknown"]);
const COOKING_METHODS = new Set<CookingMethod>([
  "fried",
  "grilled",
  "steamed",
  "soup",
  "stir_fry",
  "braised",
  "baked",
  "raw",
  "roasted",
  "mixed",
]);
const PORTION_TYPES = new Set<PortionType>(["light", "regular", "sharing"]);

export function mapEvidenceProjectionFields(row: Row): Partial<DishDetail> {
  const out: Partial<DishDetail> = {};
  const pt = toString(row.product_type) as DishProductType;
  if (PRODUCT_TYPES.has(pt)) out.productType = pt;
  const ct = toString(row.course_type) as DishCourseType;
  if (COURSE_TYPES.has(ct)) out.courseType = ct;
  const st = toString(row.serving_type) as DishServingType;
  if (SERVING_TYPES.has(st)) out.servingType = st;
  const ps = toString(row.preparation_state) as DishPreparationState;
  if (PREP_STATES.has(ps)) out.preparationState = ps;
  const cv = toString(row.classification_version);
  if (cv) out.classificationVersion = cv;
  const rs = toString(row.review_status) as MealClassificationReviewStatus;
  if (REVIEW_STATUSES.has(rs)) out.classificationReviewStatus = rs;
  if (Array.isArray(row.ingredients)) out.ingredients = toStringArray(row.ingredients);
  if (Array.isArray(row.allergens)) out.allergens = toStringArray(row.allergens);
  if (Array.isArray(row.possible_cross_contact)) {
    out.possibleCrossContact = toStringArray(row.possible_cross_contact);
  }
  const cm = toString(row.cooking_method) as CookingMethod;
  if (COOKING_METHODS.has(cm)) out.cookingMethod = cm;
  const po = toString(row.portion_type) as PortionType;
  if (PORTION_TYPES.has(po)) out.portionType = po;
  const el = toString(row.dietary_evidence_level) as DietaryEvidenceLevel;
  if (EVIDENCE_LEVELS.has(el)) out.dietaryEvidenceLevel = el;
  const es = toString(row.dietary_evidence_source);
  if (es) out.dietaryEvidenceSource = es;
  const va = toString(row.dietary_verified_at);
  if (va) out.dietaryVerifiedAt = va;
  const cs = toString(row.certification_status) as CertificationStatus;
  if (CERT_STATUSES.has(cs)) out.certificationStatus = cs;
  const csc = toString(row.certification_scope) as DietaryClaimScope;
  if (CLAIM_SCOPES.has(csc)) out.certificationScope = csc;
  const ce = toString(row.certification_expiry_date);
  if (ce) out.certificationExpiryDate = ce;
  if (Array.isArray(row.dietary_claims)) {
    const claims: DishDietaryClaim[] = [];
    for (const raw of row.dietary_claims) {
      if (!raw || typeof raw !== "object") continue;
      const obj = raw as Record<string, unknown>;
      if (!toString(obj.venue_id).trim() || obj.venue_id !== row.venue_id) continue;
      if (!toString(obj.dish_id).trim() || obj.dish_id !== (row.dish_id ?? row.id)) continue;
      const req = toString(obj.requirement) as DietaryFlag;
      const status = toString(obj.status) as DietaryClaimStatus;
      const sourceType = toString(obj.source_type) as DietaryClaimSourceType;
      if (!req || !CLAIM_STATUSES.has(status) || !CLAIM_SOURCES.has(sourceType)) continue;
      const scopeRaw = toString(obj.scope) as DietaryClaimScope;
      claims.push({
        requirement: req,
        status,
        sourceType,
        sourceReference: toString(obj.source_reference) || undefined,
        scope: CLAIM_SCOPES.has(scopeRaw) ? scopeRaw : undefined,
        verifiedAt: toString(obj.verified_at) || undefined,
        expiresAt: toString(obj.expires_at) || undefined,
        reviewedBy: toString(obj.reviewed_by) || undefined,
      });
    }
    if (claims.length > 0) out.dietaryClaims = claims;
  }
  return out;
}
