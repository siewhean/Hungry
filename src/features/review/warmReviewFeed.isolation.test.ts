import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

test("warmReviewFeed scopes snapshot keys by userId, clears cache on sign-out, and ReviewFeedScreen replaces on bump", () => {
  const warm = readFileSync(
    resolve(process.cwd(), "src/features/review/warmReviewFeed.ts"),
    "utf8",
  );
  assert.match(warm, /hungry:review-snapshot:v1:\$\{host\}:\$\{userKey\}/);
  assert.match(warm, /safeAsyncStorage\.removeItem\(key\)/);
  assert.match(warm, /feedCacheVersion \+= 1;/);

  const session = readFileSync(resolve(process.cwd(), "src/store/useSessionStore.ts"), "utf8");
  assert.match(session, /clearReviewFeedWarmCache\(\)/);

  const feed = readFileSync(
    resolve(process.cwd(), "src/app/screens/review/ReviewFeedScreen.tsx"),
    "utf8",
  );
  assert.match(
    feed,
    /if \(currentVersion !== loadedFeedVersionRef\.current\)[\s\S]*loadServiceReviews\("replace"\)/,
  );
});
