import { resolveStallOpenInfo } from "@/features/detail/stallOpenState";
import { resolveVenueDistanceMeters } from "@/features/detail/stallLocation";
import { getDiscoverCardImage, getDishImageCandidates } from "@/features/discover/bites";
import { hasVerifiedDietaryEvidence } from "@/features/discover/dietaryEvidence";
import { isVenueOpenNow } from "@/features/discover/homeStalls";
import { toPreferenceDishInput } from "@/features/discover/topPicksRanker";
import { getVenueBrandKey } from "@/features/search/venueDedupe";
import {
  hasActivePreferenceSignals,
  scoreDishV3,
  type PreferenceStateV3,
} from "@/lib/ai/preferenceEngineV3";
import { similarityScore } from "@/lib/ai/similarityScore";
import { isNeutralTasteVector } from "@/lib/ai/tasteEngine";
import { tasteTrust } from "@/lib/ai/tasteTrust";
import { getBuildingById } from "@/lib/geo/singaporeBuildings";
import {
  isHungryAiDishAssetUrl,
  isHungryR2ImageUrl,
  sanitizeCatalogImageUrl,
} from "@/lib/services/catalog/media";
import type {
  Coordinate,
  DietaryFlag,
  DishDetail,
  UserProfile,
  VenueSummary,
} from "@/types/domain";

export const STALL_SPOTLIGHT_COUNT = 5;
const MIN_STRIP_DISHES = 4; // One distinct hero plus three visible dishes and a fourth to swipe to.
export const STALL_SPOTLIGHT_MAX_DISHES = 12;
export const PERCEPTUAL_NEAR_DUPLICATE_HAMMING = 6;

const GENUINE_MEDIA_RIGHTS = new Set([
  "brand_official",
  "operator_owned",
  "merchant_owned",
  "user_submitted",
  "permitted_api",
  "licensed",
]);

const HEX_DHASH_RE = /^[0-9a-f]{16}$/i;

export interface StallSpotlightItem {
  id: string;
  venue: VenueSummary;
  heroImageUrl: string | null;
  heroDish: DishDetail;
  isVenueCover?: boolean;
  stripDishes: DishDetail[];
  photoDishCount: number;
  rating?: number;
  reviewCount: number;
  locationLabel: string;
  kickerLabel: string;
  averageQualityScore?: number;
  isVerifiedClosed?: boolean;
  isVerifiedOpen?: boolean;
}

/**
 * Launch policy: strictly exclude ai_illustrative, placeholder, rejected, and unverified media
 * from Featured stalls. Unknown provenance cannot establish an approved photo.
 */
export function isGenuineFeaturedMedia(rightsStatus?: string): boolean {
  if (!rightsStatus?.trim()) return false;
  return GENUINE_MEDIA_RIGHTS.has(rightsStatus.trim().toLowerCase());
}

/** Hamming distance between two 16-hex-char 64-bit dHashes (64 when incomparable). */
export function perceptualHashHamming(a?: string, b?: string): number {
  const ha = a?.trim().toLowerCase() ?? "";
  const hb = b?.trim().toLowerCase() ?? "";
  if (!HEX_DHASH_RE.test(ha) || !HEX_DHASH_RE.test(hb)) return 64;
  let x = BigInt(`0x${ha}`) ^ BigInt(`0x${hb}`);
  let bits = 0;
  while (x > 0n) {
    bits += Number(x & 1n);
    x >>= 1n;
  }
  return bits;
}

export function arePerceptuallyNearDuplicate(a?: string, b?: string): boolean {
  return perceptualHashHamming(a, b) <= PERCEPTUAL_NEAR_DUPLICATE_HAMMING;
}

export function getVerifiedDishPhotoUrl(dish: DishDetail): string | null {
  if (dish.mediaRightsStatus && !isGenuineFeaturedMedia(dish.mediaRightsStatus)) return null;
  // Live rights and quality belong only to the mapped primary photo, never an arbitrary gallery URL.
  const candidates = getDishImageCandidates(dish);
  const raw = getDiscoverCardImage(
    dish.mediaRightsStatus ? candidates.slice(0, 1) : candidates,
  ).imageUrl;
  const clean = sanitizeCatalogImageUrl(raw);
  return clean && !isHungryAiDishAssetUrl(clean) ? clean : null;
}

/** Approval applies only to the exact primary image that was assessed. */
export function getFeaturedHeroUrl(dish: DishDetail): string | null {
  if (dish.heroEligible !== true || !isGenuineFeaturedMedia(dish.mediaRightsStatus)) return null;
  return getVerifiedDishPhotoUrl(dish);
}

function formatDistanceLabel(distanceMeters?: number): string | null {
  if (
    typeof distanceMeters !== "number" ||
    !Number.isFinite(distanceMeters) ||
    distanceMeters <= 0
  ) {
    return null;
  }
  return distanceMeters < 1000
    ? `${Math.round(distanceMeters)} m`
    : `${(distanceMeters / 1000).toFixed(1)} km`;
}

function buildLocationLabel(
  venue: VenueSummary,
  omitDistance: boolean,
  distanceMeters?: number,
): string {
  const address =
    venue.address?.trim() || venue.buildingName?.trim() || venue.planningArea?.trim() || "";
  const unit = venue.unitNumber?.trim();
  const place =
    unit && !address.toLowerCase().includes(unit.toLowerCase())
      ? [unit, address].filter(Boolean).join(", ")
      : address;
  const distance = omitDistance ? null : formatDistanceLabel(distanceMeters);
  return [place, distance].filter(Boolean).join(" · ");
}

function readDishesForVenue(
  dishesByVenueId:
    | ReadonlyMap<string, readonly DishDetail[]>
    | Record<string, readonly DishDetail[]>,
  venueId: string,
): readonly DishDetail[] {
  if (dishesByVenueId instanceof Map) {
    return dishesByVenueId.get(venueId) ?? [];
  }
  return (dishesByVenueId as Record<string, readonly DishDetail[]>)[venueId] ?? [];
}

// Match common CDN variants without altering the signed URL used to display the photo.
function photoKey(url: string) {
  const [path, query] = url.split("#")[0]!.split("?");
  // Hungry stores one object per path. Signed and cache-busting parameters never identify a new photo.
  if (isHungryR2ImageUrl(url)) return new URL(url).pathname;
  const identity = query
    ?.split("&")
    .filter(
      (part) =>
        !/^(w|h|width|height|quality|q|fit|format|resize|auto|dpr|crop|utm_[^=]+|token|signature|expires|x-amz-[^=]+)=/i.test(
          part,
        ),
    )
    .sort()
    .join("&");
  return identity ? path + "?" + identity : path!;
}

function orderVenuePhotoDishes(dishes: readonly DishDetail[], seenUrls: Set<string>): DishDetail[] {
  const sorted = [...dishes].sort((a, b) => {
    const aHero = a.heroEligible === true ? 2 : a.heroEligible === false ? 0 : 1;
    const bHero = b.heroEligible === true ? 2 : b.heroEligible === false ? 0 : 1;
    if (bHero !== aHero) return bHero - aHero;
    const aQuality = typeof a.imageQualityScore === "number" ? a.imageQualityScore : -1;
    const bQuality = typeof b.imageQualityScore === "number" ? b.imageQualityScore : -1;
    if (aQuality !== -1 || bQuality !== -1) {
      const qa = aQuality === -1 ? 50 : aQuality;
      const qb = bQuality === -1 ? 50 : bQuality;
      if (qb !== qa) return qb - qa;
    }
    const mustDiff = Number(Boolean(b.mustOrder)) - Number(Boolean(a.mustOrder));
    if (mustDiff !== 0) return mustDiff;
    const ratingDiff = (b.rating ?? 0) - (a.rating ?? 0);
    if (ratingDiff !== 0) return ratingDiff;
    return (b.reviewCount ?? 0) - (a.reviewCount ?? 0);
  });

  return distinctFeaturedDishes(sorted, seenUrls);
}

// Preserve the ranked order on cache replay and after image failures. Never
// count a second rendering of the same dish or a resized copy of its photo.
function distinctFeaturedDishes(
  dishes: readonly DishDetail[],
  seenUrls: Set<string>,
): DishDetail[] {
  const seenIds = new Set<string>();
  const uniquePhotoDishes: DishDetail[] = [];
  const seenHashes: string[] = [];
  for (const dish of dishes) {
    const id = dish.id?.trim();
    if (!id || seenIds.has(id)) continue;
    const photoUrl = getVerifiedDishPhotoUrl(dish);
    if (!photoUrl) continue;
    const key = photoKey(photoUrl);
    if (seenUrls.has(key)) continue;
    const phash = dish.imagePerceptualHash?.trim().toLowerCase();
    if (phash && seenHashes.some((existing) => arePerceptuallyNearDuplicate(existing, phash))) {
      continue;
    }
    seenIds.add(id);
    seenUrls.add(key);
    if (phash && HEX_DHASH_RE.test(phash)) seenHashes.push(phash);
    uniquePhotoDishes.push(dish);
  }
  return uniquePhotoDishes;
}

export function remainingFeaturedPhotos(
  item: StallSpotlightItem,
  failed: ReadonlySet<string>,
): DishDetail[] {
  const logo = sanitizeCatalogImageUrl(item.venue.logoUrl);
  const failedKeys = new Set(Array.from(failed, photoKey));
  const eligible = (dish: DishDetail) => {
    if (dish.venueId !== item.venue.id || !isGenuineFeaturedMedia(dish.mediaRightsStatus))
      return false;
    const url = getVerifiedDishPhotoUrl(dish);
    return url && !failedKeys.has(photoKey(url));
  };
  const strip = item.stripDishes.filter(eligible);
  if (
    !item.isVenueCover &&
    item.heroImageUrl &&
    item.heroImageUrl === getFeaturedHeroUrl(item.heroDish) &&
    eligible(item.heroDish)
  )
    strip.unshift(item.heroDish);
  return distinctFeaturedDishes(strip, new Set(logo ? [photoKey(logo)] : []));
}

function dishFamilyKey(dish: DishDetail): string {
  const tag = dish.foodTypeTag?.trim().toLowerCase();
  if (tag) return tag;
  return dish.name
    .trim()
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .split(" ")
    .slice(0, 2)
    .join(" ");
}

const SG_OUTLET_SUFFIX_RE =
  /\b(?:clementi(?:\s*mall)?|jurong\s*(?:point|east|west)(?:\s*\d+)?|pioneer(?:\s*mall)?|boon\s*lay(?:\s*\d+)?|westgate|jem|imm|lot\s*one|bukit\s*(?:batok|panjang|timah)|tampines(?:\s*(?:mall|one|1))?|bedok(?:\s*mall)?|orchard|bugis(?:\s*(?:junction|plus|\+))?|vivocity|nex|amk\s*hub|ang\s*mo\s*kio|woodlands|causeway\s*point|northpoint(?:\s*city)?|waterway\s*point|suntec(?:\s*city)?|plaza\s*singapura|marina\s*square|parkway\s*parade|taman\s*jurong|gek\s*poh|lakeside|nanyang\s*cc|mrt(?:\s*station)?|shopping\s*centre|hawker\s*centre|food\s*court|plaza|mall)\b/gi;

const COMPANY_SUFFIX_RE =
  /\b(?:pte\.?\s*ltd\.?|private\s+limited|ltd\.?|llp|management|singapore)\b/gi;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function spotlightBrandKey(venue: VenueSummary): string {
  const brandKey = getVenueBrandKey(venue);
  if (brandKey.startsWith("logo:")) return brandKey;

  const fallback = venue.name.trim().toLowerCase().replace(/\s+/g, " ");
  let cleaned = venue.name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/@.*$/g, " ")
    .replace(/\s+at\s+.+$/g, " ")
    .replace(/\s+[-–—]\s+.+$/g, " ")
    .replace(COMPANY_SUFFIX_RE, " ");

  for (const place of [venue.buildingName, venue.planningArea]) {
    const trimmed = place?.trim();
    if (!trimmed) continue;
    const candidate = cleaned.replace(new RegExp(`\\b${escapeRegex(trimmed)}\\b`, "gi"), " ");
    if (candidate.replace(/[^a-z0-9]/gi, "").length >= 2) {
      cleaned = candidate;
    }
  }

  const withoutOutlet = cleaned.replace(SG_OUTLET_SUFFIX_RE, " ");
  if (withoutOutlet.replace(/[^a-z0-9]/gi, "").length >= 2) {
    cleaned = withoutOutlet;
  }

  const normalized = cleaned.replace(/[^a-z0-9]+/g, " ").trim();
  return `name:${normalized.length >= 2 ? normalized : fallback}`;
}

/**
 * Orders strip dishes after the hero using greedy farthest-first perceptual & food-family
 * diversity so the 3 visible tiles showcase distinct dishes and visual compositions while
 * keeping quality and rating intact.
 */
export function orderStripForPerceptualDiversity(
  hero: DishDetail,
  candidates: readonly DishDetail[],
  personalScores?: ReadonlyMap<string, number>,
): DishDetail[] {
  if (candidates.length <= 1) return [...candidates];
  const remaining = [...candidates];
  const selected: DishDetail[] = [];
  const pickedHashes: string[] = [];
  const heroHash = hero.imagePerceptualHash?.trim().toLowerCase();
  if (heroHash && HEX_DHASH_RE.test(heroHash)) pickedHashes.push(heroHash);
  const usedFamilies = new Set<string>([dishFamilyKey(hero)]);

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i]!;
      const familyNovelty = usedFamilies.has(dishFamilyKey(cand)) ? 0 : 1;
      const candHash = cand.imagePerceptualHash?.trim().toLowerCase();
      let hashDiversity = 0.5;
      if (candHash && HEX_DHASH_RE.test(candHash) && pickedHashes.length > 0) {
        let minHam = 64;
        for (const h of pickedHashes) {
          const d = perceptualHashHamming(candHash, h);
          if (d < minHam) minHam = d;
        }
        hashDiversity = Math.min(1, minHam / 32);
      }
      const quality =
        typeof cand.imageQualityScore === "number" && Number.isFinite(cand.imageQualityScore)
          ? Math.max(0, Math.min(1, cand.imageQualityScore / 100))
          : 0.55;
      const ratingNorm =
        cand.rating > 0
          ? Math.max(
              0,
              Math.min(
                1,
                ((cand.rating * Math.max(1, cand.reviewCount) + 4.0 * 5) /
                  (Math.max(1, cand.reviewCount) + 5) -
                  2.5) /
                  2.5,
              ),
            )
          : 0.45;
      const personal = personalScores?.get(cand.id);
      const score =
        personal !== undefined
          ? personal * 0.65 +
            ratingNorm * 0.25 +
            (familyNovelty * 0.5 + hashDiversity * 0.3 + quality * 0.2) * 0.1
          : ratingNorm * 0.4 + familyNovelty * 0.28 + hashDiversity * 0.2 + quality * 0.12;
      if (score > bestScore + 1e-6) {
        bestScore = score;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    if (!picked) break;
    selected.push(picked);
    usedFamilies.add(dishFamilyKey(picked));
    const pHash = picked.imagePerceptualHash?.trim().toLowerCase();
    if (pHash && HEX_DHASH_RE.test(pHash)) pickedHashes.push(pHash);
  }
  return selected;
}

/**
 * Scores a single dish for this user's taste profile, V3 behavioural preferences, and rating.
 * Used to order the Featured Stall horizontal menu strip starting from the best-suited dish.
 */
export function computeDishPersonalScore(
  dish: DishDetail,
  venue: VenueSummary,
  profile?: UserProfile,
  preferenceState?: PreferenceStateV3,
): number {
  const hasTaste = Boolean(profile) && !isNeutralTasteVector(profile?.tasteVector);
  const hasV3 = Boolean(preferenceState && hasActivePreferenceSignals(preferenceState));
  const tasteSim =
    hasTaste && profile && tasteTrust(dish) === "verified"
      ? Math.max(0, Math.min(1, similarityScore(profile.tasteVector, dish.tasteVector)))
      : undefined;
  const v3Score =
    hasV3 && preferenceState
      ? Math.max(
          0,
          Math.min(
            1,
            scoreDishV3(preferenceState, toPreferenceDishInput(dish, venue), {
              coursePolicy: "foodFirst",
              enableDistanceTieBreak: false,
            }).finalScore / 100,
          ),
        )
      : undefined;
  const bayesianRating =
    dish.rating > 0
      ? Math.max(
          0,
          Math.min(
            1,
            ((dish.rating * Math.max(0, dish.reviewCount) + 4.0 * 6) /
              (Math.max(0, dish.reviewCount) + 6) -
              2.5) /
              2.5,
          ),
        )
      : 0.45;
  const mustOrderBoost = dish.mustOrder ? 0.08 : 0;

  if (v3Score !== undefined && tasteSim !== undefined) {
    return Math.min(1, v3Score * 0.45 + tasteSim * 0.35 + bayesianRating * 0.2 + mustOrderBoost);
  }
  if (v3Score !== undefined) {
    return Math.min(1, v3Score * 0.65 + bayesianRating * 0.35 + mustOrderBoost);
  }
  if (tasteSim !== undefined) {
    return Math.min(1, tasteSim * 0.6 + bayesianRating * 0.4 + mustOrderBoost);
  }
  return Math.min(1, bayesianRating + mustOrderBoost);
}

/** Returns true ONLY when verified operating-hours/schedule evidence proves the stall is closed. */
export function resolveFeaturedClosedStatus(venue: VenueSummary, now?: Date): boolean {
  const hasEvidence = Boolean(
    venue.operatingHours?.trim() || venue.openingSchedule || venue.closureNotice?.trim(),
  );
  if (!hasEvidence) return false;
  return resolveStallOpenInfo({ venue, now }).openState.status === "closed";
}

const KNOWN_MEGA_CHAINS = new Set([
  "mcdonald's",
  "kfc",
  "burger king",
  "subway",
  "starbucks",
  "the coffee bean & tea leaf",
  "the coffee bean and tea leaf",
  "toast box",
  "ya kun kaya toast",
  "old chang kee",
  "breadtalk",
  "krispy kreme",
  "jollibee",
  "pizzahut",
  "pizza hut",
  "domino's pizza",
  "koi the",
  "liho tea",
  "gong cha",
  "mr bean",
  "fun toast",
  "ajisen ramen",
  "4fingers",
  "pastamania",
  "swensen's",
  "genki sushi",
  "sushi tei",
  "sukiya",
  "mos burger",
  "texas chicken",
]);

function isLikelyMegaChain(name: string): boolean {
  const norm = name.trim().toLowerCase().replace(/\s+/g, " ");
  if (KNOWN_MEGA_CHAINS.has(norm)) return true;
  for (const chain of KNOWN_MEGA_CHAINS) {
    if (norm.startsWith(`${chain} `) || norm.startsWith(`${chain} (`)) return true;
  }
  return false;
}

/**
 * Normalizes multi-concept restaurant groups and prefixed outlet names so Featured
 * does not repeat the same brand under slight branch/code variations.
 */
export function canonicalFeaturedBrandKey(venueName: string): string {
  let norm = venueName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/@.*$/g, " ")
    .replace(/^(?:(?:gr|amg|tb|hcs)[-_]?\d+[a-z]*\s*\/?\s*)+/i, "")
    .replace(/\s+-\s+.*/g, "")
    .replace(/\b(?:pte\.?\s*ltd\.?|kedai\s+kopi|singapore)\b/g, " ")
    .replace(/\bsignatues\b/g, "signatures")
    .replace(/[^a-z0-9&'\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/^imperial treasure\b/.test(norm)) return "imperial treasure";
  if (/^tenderbest\b/.test(norm)) return "tenderbest";
  if (/^tenderfresh\b/.test(norm)) return "tenderfresh";
  if (/\bswee heng\b/.test(norm)) return "swee heng";
  if (/^putien\b/.test(norm)) return "putien";
  if (/^paradise\b/.test(norm)) return "paradise";
  if (/^ya kun\b/.test(norm)) return "ya kun";
  return norm || venueName.trim().toLowerCase().replace(/\s+/g, " ");
}

function primaryCuisineKey(item: StallSpotlightItem): string {
  const tag = item.venue.cuisineTags?.[0]?.trim().toLowerCase();
  if (tag) return tag;
  return item.kickerLabel.trim().toLowerCase();
}

export function bayesianStallRating(rating?: number, reviewCount = 0): number {
  const priorMean = 4.1;
  const priorWeight = 20;
  if (typeof rating !== "number" || !Number.isFinite(rating) || rating <= 0 || reviewCount <= 0) {
    return (priorMean - 3.0) / 2.0;
  }
  const shrunk = (rating * reviewCount + priorMean * priorWeight) / (reviewCount + priorWeight);
  return Math.max(0, Math.min(1, (shrunk - 3.0) / 2.0));
}

export function computeStallPersonalScore(
  item: StallSpotlightItem & { resolvedDistanceMeters?: number },
  profile?: UserProfile,
  preferenceState?: PreferenceStateV3,
  recentVenueSet?: ReadonlySet<string>,
  engagedVenueIds?: ReadonlySet<string>,
): number {
  const dishes = [item.heroDish, ...item.stripDishes];
  const hasTaste = Boolean(profile && !isNeutralTasteVector(profile.tasteVector));
  const hasV3 = Boolean(preferenceState && hasActivePreferenceSignals(preferenceState));

  let bestTaste = 0;
  let bestV3 = 0;
  const families = new Set<string>();
  let budgetFitCount = 0;
  let pricedCount = 0;
  const favSet = profile?.favouriteDishIds?.length ? new Set(profile.favouriteDishIds) : null;
  const revSet = profile?.reviewedDishIds?.length ? new Set(profile.reviewedDishIds) : null;
  let hasDishEngagement = Boolean(engagedVenueIds?.has(item.id));

  for (const dish of dishes) {
    families.add(dishFamilyKey(dish));
    if (favSet?.has(dish.id) || revSet?.has(dish.id)) {
      hasDishEngagement = true;
    }
    if (dish.price > 0) {
      pricedCount += 1;
      if (profile?.maxDishBudget && dish.price <= profile.maxDishBudget) {
        budgetFitCount += 1;
      }
    }
    if (hasTaste && profile && tasteTrust(dish) === "verified") {
      const sim = Math.max(0, Math.min(1, similarityScore(profile.tasteVector, dish.tasteVector)));
      if (sim > bestTaste) bestTaste = sim;
    }
    if (hasV3 && preferenceState) {
      const s = scoreDishV3(preferenceState, toPreferenceDishInput(dish, item.venue), {
        coursePolicy: "foodFirst",
        enableDistanceTieBreak: false,
      });
      const norm = Math.max(0, Math.min(1, s.finalScore / 100));
      if (norm > bestV3) bestV3 = norm;
    }
  }

  const tasteCompatibility =
    hasV3 && hasTaste
      ? bestV3 * 0.55 + bestTaste * 0.45
      : hasV3
        ? bestV3
        : hasTaste
          ? bestTaste
          : 0.5;
  const qualityNorm =
    typeof item.averageQualityScore === "number" ? item.averageQualityScore / 100 : 0.65;
  const distMeters = item.resolvedDistanceMeters ?? item.venue.distanceMeters;
  const distanceNorm =
    typeof distMeters === "number" && Number.isFinite(distMeters)
      ? Math.max(0, 1 - Math.min(distMeters, 5000) / 5000)
      : 0;
  const bayesianRating = bayesianStallRating(item.rating, item.reviewCount);
  const budgetFit = profile?.maxDishBudget && pricedCount > 0 ? budgetFitCount / pricedCount : 0.5;
  const menuVariety = Math.min(1, families.size / 6);
  const photoDepth = Math.min(1, item.photoDishCount / 10);
  const discoveryVariety = menuVariety * 0.6 + photoDepth * 0.4;
  const engagementScore = hasDishEngagement ? 1 : 0;

  const openAdjustment = item.isVerifiedClosed === true ? -0.18 : 0.04;
  // Bounded penalty so mega-chains with studio photos do not crowd out quality hawkers/independents.
  const chainPenalty = isLikelyMegaChain(item.venue.name) ? 0.08 : 0;
  const rotationPenalty = recentVenueSet?.has(item.id) ? 0.25 : 0;

  return (
    tasteCompatibility * 0.3 +
    qualityNorm * 0.2 +
    distanceNorm * 0.15 +
    bayesianRating * 0.1 +
    budgetFit * 0.1 +
    discoveryVariety * 0.1 +
    engagementScore * 0.05 +
    openAdjustment -
    chainPenalty -
    rotationPenalty
  );
}

/** Greedy diversification pass preventing consecutive identical primary cuisines or chain dominance. */
export function diversifyFeaturedStalls(
  scored: readonly { item: StallSpotlightItem; score: number }[],
  limit: number,
): StallSpotlightItem[] {
  const remaining = [...scored];
  const selected: StallSpotlightItem[] = [];
  const cuisineCounts = new Map<string, number>();
  let chainCount = 0;

  while (remaining.length > 0 && selected.length < limit) {
    const hasOpenRemaining = remaining.some((cand) => cand.item.isVerifiedClosed !== true);
    let bestIdx = -1;
    let bestAdj = Number.NEGATIVE_INFINITY;
    const prevCuisine =
      selected.length > 0 ? primaryCuisineKey(selected[selected.length - 1]!) : null;
    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i]!;
      if (hasOpenRemaining && cand.item.isVerifiedClosed === true) continue;
      const cuisine = primaryCuisineKey(cand.item);
      const consecutivePenalty = prevCuisine && cuisine === prevCuisine ? 0.12 : 0;
      const repeatCuisinePenalty = (cuisineCounts.get(cuisine) ?? 0) * 0.06;
      const chainCapPenalty =
        isLikelyMegaChain(cand.item.venue.name) &&
        chainCount >= Math.max(1, Math.floor(selected.length / 2))
          ? 0.09
          : 0;
      const adj = cand.score - consecutivePenalty - repeatCuisinePenalty - chainCapPenalty;
      if (bestIdx === -1 || adj > bestAdj + 1e-6) {
        bestAdj = adj;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx >= 0 ? bestIdx : 0, 1);
    if (!picked) break;
    selected.push(picked.item);
    const ck = primaryCuisineKey(picked.item);
    cuisineCounts.set(ck, (cuisineCounts.get(ck) ?? 0) + 1);
    if (isLikelyMegaChain(picked.item.venue.name)) chainCount += 1;
  }
  return selected;
}

/**
 * Selects the top stalls with the most verified genuine (non-AI) distinct dish photos so Home
 * can showcase an App Store Today-style hero paired with a horizontally scrollable 3-dish row.
 */
export function selectTopPhotoRichStalls(params: {
  venues: readonly VenueSummary[];
  dishesByVenueId:
    | ReadonlyMap<string, readonly DishDetail[]>
    | Record<string, readonly DishDetail[]>;
  dietaryPreferences?: readonly DietaryFlag[];
  limit?: number;
  maxDishesPerStall?: number;
  allowLegacyMockMedia?: boolean;
  omitDistance?: boolean;
  profile?: UserProfile;
  preferenceState?: PreferenceStateV3;
  recentlyShownVenueIds?: readonly string[];
  engagedVenueIds?: ReadonlySet<string>;
  userOrigin?: Coordinate;
  buildingCoordinatesById?: ReadonlyMap<string, Coordinate>;
  onlyOpen?: boolean;
  now?: Date;
}): StallSpotlightItem[] {
  const {
    venues,
    dishesByVenueId,
    dietaryPreferences = [],
    limit = STALL_SPOTLIGHT_COUNT,
    maxDishesPerStall = STALL_SPOTLIGHT_MAX_DISHES,
    allowLegacyMockMedia = false,
    omitDistance = false,
    profile,
    preferenceState,
    recentlyShownVenueIds,
    engagedVenueIds,
    userOrigin,
    buildingCoordinatesById,
    onlyOpen = true,
    now = new Date(),
  } = params;

  const permitted = (rights?: string) =>
    isGenuineFeaturedMedia(rights) || (allowLegacyMockMedia && !rights);
  const uniqueVenues = Array.from(new Map(venues.map((venue) => [venue.id, venue])).values());
  const byBrand = new Map<string, StallSpotlightItem & { resolvedDistanceMeters?: number }>();
  for (const venue of uniqueVenues) {
    if (onlyOpen && !isVenueOpenNow(venue, now)) continue;
    const rawDishes = readDishesForVenue(dishesByVenueId, venue.id);
    if (rawDishes.length < MIN_STRIP_DISHES + 1) continue;
    const logo = sanitizeCatalogImageUrl(venue.logoUrl);
    const seenUrls = new Set(logo ? [photoKey(logo)] : []);
    const eligibleDishes = rawDishes.filter(
      (dish) =>
        dish.venueId === venue.id &&
        permitted(dish.mediaRightsStatus) &&
        hasVerifiedDietaryEvidence(dish, dietaryPreferences, {
          strictProvenance: true,
          nowMs: now?.getTime(),
        }),
    );
    const photoDishes = orderVenuePhotoDishes(eligibleDishes, seenUrls);
    if (photoDishes.length < MIN_STRIP_DISHES + 1) continue;

    // Venue covers have no URL-specific quality assessment in the current contract.
    // Keep the cover out of the five-photo count, even for licensed venues.
    const heroDish = photoDishes.find((dish) => getFeaturedHeroUrl(dish) !== null);
    if (!heroDish) continue;
    const heroImageUrl = getFeaturedHeroUrl(heroDish);
    const stripCandidates = photoDishes.filter((dish) => dish !== heroDish);
    const personalScores = new Map<string, number>();
    for (const d of stripCandidates) {
      personalScores.set(d.id, computeDishPersonalScore(d, venue, profile, preferenceState));
    }
    const stripPool = orderStripForPerceptualDiversity(heroDish, stripCandidates, personalScores);
    const stripDishes = stripPool.slice(0, maxDishesPerStall);
    if (!heroImageUrl || stripDishes.length < MIN_STRIP_DISHES) continue;

    const buildingCoordinate =
      buildingCoordinatesById?.get(venue.buildingId) ??
      getBuildingById(venue.buildingId)?.coordinate;
    const resolvedDistanceMeters = resolveVenueDistanceMeters(
      userOrigin,
      venue,
      buildingCoordinate,
    );

    // Compare branches only after eligibility, so an ineligible outlet cannot hide a valid one.
    // Always keep the closest outlet of the same brand.
    const brandKey = spotlightBrandKey(venue);
    const existing = byBrand.get(brandKey);
    const existingDist = existing?.resolvedDistanceMeters ?? Number.POSITIVE_INFINITY;
    const nextDist = resolvedDistanceMeters ?? Number.POSITIVE_INFINITY;
    if (
      existing &&
      (existingDist < nextDist ||
        (existingDist === nextDist && existing.photoDishCount >= photoDishes.length))
    ) {
      continue;
    }

    const qualityValues = photoDishes
      .map((dish) => dish.imageQualityScore)
      .filter((score): score is number => typeof score === "number" && Number.isFinite(score));
    const averageQualityScore =
      qualityValues.length > 0
        ? qualityValues.reduce((sum, score) => sum + score, 0) / qualityValues.length
        : undefined;

    const { googleRating, googleReviewCount } = venue;
    const hasRating =
      typeof googleRating === "number" &&
      googleRating > 0 &&
      googleRating <= 5 &&
      typeof googleReviewCount === "number" &&
      Number.isSafeInteger(googleReviewCount) &&
      googleReviewCount > 0;
    const hasOpenEvidence = Boolean(
      venue.operatingHours?.trim() || venue.openingSchedule || venue.closureNotice?.trim(),
    );
    const openStatus = hasOpenEvidence
      ? resolveStallOpenInfo({ venue, now }).openState.status
      : "unknown";
    byBrand.set(brandKey, {
      id: venue.id,
      venue,
      heroImageUrl,
      heroDish,
      isVenueCover: false,
      stripDishes,
      photoDishCount: photoDishes.length,
      rating: hasRating ? googleRating : undefined,
      reviewCount: hasRating ? googleReviewCount : 0,
      locationLabel: buildLocationLabel(venue, omitDistance, resolvedDistanceMeters),
      resolvedDistanceMeters,
      kickerLabel:
        venue.cuisineTags?.[0]?.trim() || heroDish.foodTypeTag?.trim() || "Featured stall",
      averageQualityScore,
      isVerifiedClosed: openStatus === "closed",
      isVerifiedOpen: openStatus === "open",
    });
  }

  const candidates = Array.from(byBrand.values());
  const usePersonalRanking =
    Boolean(profile) ||
    Boolean(preferenceState && hasActivePreferenceSignals(preferenceState)) ||
    recentlyShownVenueIds !== undefined;

  if (usePersonalRanking) {
    const recentSet = new Set(recentlyShownVenueIds ?? []);
    const scored = candidates.map((item) => ({
      item,
      score: computeStallPersonalScore(item, profile, preferenceState, recentSet, engagedVenueIds),
    }));
    scored.sort((a, b) => {
      const diff = b.score - a.score;
      if (Math.abs(diff) > 1e-6) return diff;
      const photoDiff = b.item.photoDishCount - a.item.photoDishCount;
      if (photoDiff !== 0) return photoDiff;
      return (
        (a.item.venue.distanceMeters ?? Number.POSITIVE_INFINITY) -
        (b.item.venue.distanceMeters ?? Number.POSITIVE_INFINITY)
      );
    });
    return diversifyFeaturedStalls(scored, limit);
  }

  candidates.sort((a, b) => {
    const distDiff =
      (a.resolvedDistanceMeters ?? Number.POSITIVE_INFINITY) -
      (b.resolvedDistanceMeters ?? Number.POSITIVE_INFINITY);
    if (distDiff !== 0) return distDiff;
    const photoDiff = b.photoDishCount - a.photoDishCount;
    if (photoDiff !== 0) return photoDiff;
    const ratingDiff = (b.rating ?? 0) - (a.rating ?? 0);
    if (ratingDiff !== 0) return ratingDiff;
    return b.reviewCount - a.reviewCount;
  });

  return candidates.slice(0, limit);
}
