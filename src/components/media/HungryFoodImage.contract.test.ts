import assert from "node:assert/strict";
import test from "node:test";

import { getMediaCacheKey } from "@/lib/media/mediaResolver";
import { readRepoFile } from "@/test/sourceContracts";

test("HungryFoodImage passes semantic labels and variant-specific immutable keys to AccessibleImage", () => {
  const key = getMediaCacheKey("dish-photo", "thumb", 1);
  assert.notEqual(key, getMediaCacheKey("dish-photo", "thumb", 2));
  assert.notEqual(key, getMediaCacheKey("other-photo", "thumb", 1));
  const source = readRepoFile("src/components/media/HungryFoodImage.tsx");
  assert.match(source, /<AccessibleImage[\s\S]*cacheKey[\s\S]*accessibilityLabel=\{accessibilityLabel\}/);
});
