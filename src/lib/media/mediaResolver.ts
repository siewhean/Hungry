import type { ImageVariant } from "@/types/media";

export function getMediaCacheKey(assetId: string, variant: ImageVariant, version: number): string {
  return `hungry:${assetId}:${variant}:v${version}`;
}
