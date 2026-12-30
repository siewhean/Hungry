import { NEUTRAL_TASTE_VECTOR } from "@/constants/taste";
import type { CatalogRawDishCard } from "@/lib/services/catalog";
import { sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";
import type { Bite } from "@/lib/services/types";
import type { DietaryFlag } from "@/types/domain";

/** A catalogue dish as a Home rail card, so a rail can keep going past the feed's own dishes. */
export function catalogDishToBite(card: CatalogRawDishCard): Bite {
  const photoUrl = sanitizeCatalogImageUrl(card.imageUrl) ?? "";
  const createdAt = card.updatedAt ?? new Date(0).toISOString();
  return {
    id: `bite-${card.id}`,
    authorId: `venue-${card.venueId}`,
    authorName: card.venueName,
    authorAvatar: photoUrl || undefined,
    dishId: card.id,
    dishName: card.name,
    venueId: card.venueId,
    venueName: card.venueName,
    unitNumber: "",
    buildingId: card.buildingId,
    buildingName: card.buildingName ?? card.venueName,
    photoUrl,
    mediaUrls: photoUrl ? [photoUrl] : [],
    imageSourceType: photoUrl ? "dish" : "local_fallback",
    caption: card.description ?? card.name,
    tasteStamp: card.tasteVector ?? NEUTRAL_TASTE_VECTOR,
    ...(card.tasteConfidence === undefined ? {} : { tasteConfidence: card.tasteConfidence }),
    ...(card.tasteSource ? { tasteSource: card.tasteSource } : {}),
    cravingCount: card.reviewCount ?? 0,
    savedCount: 0,
    ...(card.distanceMeters === undefined ? {} : { distanceMeters: card.distanceMeters }),
    rating: card.rating ?? 0,
    price: card.price ?? 0,
    ...(card.priceBasis ? { priceBasis: card.priceBasis } : {}),
    ...(card.cuisineTags.length ? { cuisineTags: card.cuisineTags } : {}),
    ...(card.sectionTags.length ? { sectionTags: card.sectionTags } : {}),
    ...(card.buildingType ? { buildingType: card.buildingType } : {}),
    ...(card.foodType ? { foodTypeTag: card.foodType } : {}),
    ...(card.foodCategory ? { foodCategory: card.foodCategory } : {}),
    dietaryFlags: card.dietaryFlags as DietaryFlag[],
    expiresAt: createdAt,
    createdAt,
  };
}
