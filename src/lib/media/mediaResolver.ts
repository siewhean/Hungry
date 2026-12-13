/**
 * Media Resolver for Hungry Image Architecture
 * Resolves MediaAsset or legacy URLs into CDN delivery URLs with caching keys.
 */

import { MediaAsset, MediaResolvedUrl, ImageVariant } from "@/types/media";

const R2_PUBLIC_DOMAIN =
  process.env.EXPO_PUBLIC_R2_MEDIA_DOMAIN || "https://pub-c6bb7333dc094d33ac1c8769124ca867.r2.dev";

/**
 * Derives a full CDN URL for a given R2 object key.
 */
export function getR2DeliveryUrl(objectKey: string): string {
  const cleanKey = objectKey.startsWith("/") ? objectKey.slice(1) : objectKey;
  return `${R2_PUBLIC_DOMAIN}/${cleanKey}`;
}

/**
 * Resolves an asset into an immutable CDN URL and cacheKey for expo-image.
 */
export function resolveMediaAsset(
  asset: Partial<MediaAsset>,
  variant: ImageVariant = "thumb",
): MediaResolvedUrl {
  const version = asset.version || 1;
  const assetId = asset.id || "unknown";

  let key = asset.objectKey || "";
  if (variant === "thumb" && asset.thumbnailKey) {
    key = asset.thumbnailKey;
  }

  const url = key.startsWith("http://") || key.startsWith("https://") ? key : getR2DeliveryUrl(key);

  return {
    assetId,
    version,
    variant,
    url,
    thumbhash: asset.thumbhash || null,
    isAiGenerated: !!asset.isAiGenerated,
    moderationStatus: asset.moderationStatus || "approved",
    rightsStatus: asset.rightsStatus || "ai_illustrative",
  };
}

/**
 * Generates an immutable, non-colliding cacheKey for expo-image.
 */
export function getMediaCacheKey(assetId: string, variant: ImageVariant, version: number): string {
  return `hungry:${assetId}:${variant}:v${version}`;
}
