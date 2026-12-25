import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getMediaCacheKey,
  getR2DeliveryUrl,
  resolveMediaAsset,
} from "../../lib/media/mediaResolver";

describe("HungryFoodImage & Media Resolver Contracts", () => {
  it("generates non-colliding, deterministic cache keys", () => {
    const keyThumb = getMediaCacheKey("asset-123", "thumb", 1);
    const keyDetail = getMediaCacheKey("asset-123", "detail", 1);
    const keyV2 = getMediaCacheKey("asset-123", "thumb", 2);

    assert.equal(keyThumb, "hungry:asset-123:thumb:v1");
    assert.equal(keyDetail, "hungry:asset-123:detail:v1");
    assert.equal(keyV2, "hungry:asset-123:thumb:v2");
    assert.notEqual(keyThumb, keyDetail);
  });

  it("correctly derives R2 delivery URLs from object keys", () => {
    const url = getR2DeliveryUrl("catalog/dish-assets/abc/v1/thumb.webp");
    assert.ok(url.endsWith("/catalog/dish-assets/abc/v1/thumb.webp"));
  });

  it("resolves MediaAsset variants properly", () => {
    const resolved = resolveMediaAsset(
      {
        id: "mock-uuid-1",
        objectKey: "catalog/dish-assets/mock-uuid-1/v1/detail.webp",
        thumbnailKey: "catalog/dish-assets/mock-uuid-1/v1/thumb.webp",
        version: 1,
        isAiGenerated: true,
      },
      "thumb",
    );

    assert.equal(resolved.assetId, "mock-uuid-1");
    assert.equal(resolved.variant, "thumb");
    assert.ok(resolved.url.endsWith("/thumb.webp"));
    assert.equal(resolved.isAiGenerated, true);
  });
});
