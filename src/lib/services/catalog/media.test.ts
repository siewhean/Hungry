import assert from "node:assert/strict";
import test from "node:test";

import {
  SERVER_FILTERED_CARD_IMAGE_RPCS,
  isHungryAiDishAssetUrl,
  isHungryR2ImageUrl,
  preferThumbnailVariantUrl,
  resolveThumbnailImageUrl,
  sanitizeCatalogCardImageUrl,
  sanitizeCatalogImageUrl,
  sanitizeCatalogMediaUrl,
  sanitizeOfflineCatalogImageUrl,
} from "./media";

test("catalog image mapping rejects blocked, malformed, and withheld media", () => {
  assert.equal(sanitizeCatalogImageUrl("https://images.unsplash.com/photo-1"), undefined);
  assert.equal(sanitizeCatalogImageUrl("javascript:alert(1)"), undefined);
  assert.equal(
    sanitizeCatalogMediaUrl("https://cdn.example.com/dish.jpg", "approved", false),
    undefined,
  );
  assert.equal(
    sanitizeCatalogMediaUrl("https://cdn.example.com/dish.jpg", "restricted", true),
    undefined,
  );
  assert.equal(
    sanitizeCatalogMediaUrl("https://cdn.example.com/dish.jpg", "unverified", true),
    undefined,
  );
  assert.equal(
    sanitizeCatalogMediaUrl("https://cdn.example.com/dish.jpg", undefined, true),
    undefined,
  );
  assert.equal(
    sanitizeCatalogMediaUrl("https://cdn.example.com/dish.jpg", "approved", undefined),
    undefined,
  );
  assert.equal(
    sanitizeCatalogMediaUrl(
      "https://food.grab.com/static/images/social-hero-SG.jpg",
      "permitted_api",
      true,
    ),
    undefined,
  );
});

test("catalog image mapping retains a valid allowed image", () => {
  assert.equal(
    sanitizeCatalogMediaUrl("https://cdn.example.com/dish.jpg", "approved", true),
    "https://cdn.example.com/dish.jpg",
  );
  assert.equal(
    sanitizeCatalogMediaUrl("https://cdn.example.com/merchant.jpg", "merchant_owned", true),
    "https://cdn.example.com/merchant.jpg",
  );
  assert.equal(
    sanitizeCatalogImageUrl("http://cdn.example.com/stall.jpg"),
    "http://cdn.example.com/stall.jpg",
  );
});

test("card images: only the server-filtered RPCs are trusted without a display flag", () => {
  const url = "https://cdn.example.com/dish.jpg";
  for (const rpc of SERVER_FILTERED_CARD_IMAGE_RPCS) {
    assert.equal(sanitizeCatalogCardImageUrl(url, rpc, { rightsStatus: "unverified" }), url, rpc);
    assert.equal(
      sanitizeCatalogCardImageUrl(url, rpc, { approvedForDisplay: false }),
      undefined,
      `${rpc}: an explicit false still hides`,
    );
    assert.equal(
      sanitizeCatalogCardImageUrl(url, rpc, { rightsStatus: "rejected" }),
      undefined,
      `${rpc}: a withheld rights status still hides`,
    );
  }
  // Any other source (a new RPC, the gallery table, a fallback) keeps the strict rule.
  assert.equal(sanitizeCatalogCardImageUrl(url, "catalog_raw_map_view", {}), undefined);
  assert.equal(
    sanitizeCatalogCardImageUrl(url, "catalog_raw_map_view", {
      rightsStatus: "merchant_owned",
      approvedForDisplay: true,
    }),
    url,
  );
});

test("offline catalog images: delivery-app photos are dropped, first-party photos stay", () => {
  for (const url of [
    "https://food-cms.grab.com/compressed_webp/items/abc.webp",
    "https://huawei-food-cms.grab.com/items/abc.jpg",
    "https://food.grab.com/sg/en/restaurant/x",
    "https://images.deliveroo.com/x.jpg",
    "https://images.foodpanda.sg/x.jpg",
  ]) {
    assert.equal(sanitizeOfflineCatalogImageUrl(url), undefined, url);
  }
  assert.equal(
    sanitizeOfflineCatalogImageUrl("https://www.yakun.com/menu/kaya-toast.jpg"),
    "https://www.yakun.com/menu/kaya-toast.jpg",
  );
  assert.equal(sanitizeOfflineCatalogImageUrl("https://images.unsplash.com/photo-1"), undefined);
});

test("PKG-1.6: 480w thumbnail resolution prefers explicit thumb, rewrites unsigned 1600w, and leaves signed URLs intact", () => {
  assert.equal(
    preferThumbnailVariantUrl("https://cdn.hungry.sg/field-kit/jw-01/hero.1600w.jpg"),
    "https://cdn.hungry.sg/field-kit/jw-01/hero.480w.jpg",
  );
  // Signed URLs bind ?token= to the exact path and must not be mutated.
  const signed1600 =
    "https://frluxwpqqyomiqmjzavd.supabase.co/storage/v1/object/sign/review-photos/u1/r1/0.1600w.jpg?token=sig123";
  assert.equal(preferThumbnailVariantUrl(signed1600), signed1600);

  // Explicit signed 480w thumbnail wins over full-size signed photo.
  const signedThumb =
    "https://frluxwpqqyomiqmjzavd.supabase.co/storage/v1/object/sign/review-photos/u1/r1/0.thumb.jpg?token=thumb456";
  assert.equal(resolveThumbnailImageUrl(signed1600, signedThumb), signedThumb);

  // Falls back to rewritten 480w when explicit thumb is absent on field-kit objects.
  assert.equal(
    resolveThumbnailImageUrl("https://cdn.hungry.sg/field-kit/jw-01/dish-a.1600w.jpg"),
    "https://cdn.hungry.sg/field-kit/jw-01/dish-a.480w.jpg",
  );

  // Non-field-kit .1600w.jpg objects (such as merchant uploads without a guaranteed .480w sibling)
  // keep their original URL unless an explicit thumbnail URL is supplied.
  assert.equal(
    resolveThumbnailImageUrl("https://cdn.hungry.sg/merchant/stall-9/hero.1600w.jpg"),
    "https://cdn.hungry.sg/merchant/stall-9/hero.1600w.jpg",
  );

  // Blocked hosts never slip through either parameter.
  assert.equal(
    resolveThumbnailImageUrl(
      "https://images.unsplash.com/photo-1.1600w.jpg",
      "https://images.unsplash.com/photo-1.480w.jpg",
    ),
    undefined,
  );
});

test("ai_illustrative is allowed only on Hungry R2 hosts and brand_official stays allowed", () => {
  const r2Detail = "https://media.usehungry.com/catalog/dish-assets/abc/v1/detail.webp";
  assert.equal(isHungryR2ImageUrl(r2Detail), true);
  assert.equal(isHungryAiDishAssetUrl(r2Detail), true);
  assert.equal(sanitizeCatalogMediaUrl(r2Detail, "ai_illustrative", true), r2Detail);
  assert.equal(sanitizeCatalogMediaUrl(r2Detail, "ai_illustrative", false), undefined);
  assert.equal(
    sanitizeCatalogMediaUrl("https://food.grab.com/items/abc.jpg", "ai_illustrative", true),
    undefined,
  );
  assert.equal(
    sanitizeCatalogMediaUrl("https://www.mcdonalds.com.sg/menu/burger.jpg", "brand_official", true),
    "https://www.mcdonalds.com.sg/menu/burger.jpg",
  );
  assert.equal(
    preferThumbnailVariantUrl(r2Detail),
    "https://media.usehungry.com/catalog/dish-assets/abc/v1/thumb.webp",
  );
});
