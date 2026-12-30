import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  OPTIONAL_SLATE_PAUSE_MS,
  optionalSlates,
  resetOptionalSlatePause,
} from "@/features/recommendations/optionalSlates";
import type { RecommendationSlateRequest } from "@/lib/services/types";

const request = { surface: "home" } as RecommendationSlateRequest;
const slate = { surface: "home", generatedAt: "", items: [] } as never;
afterEach(resetOptionalSlatePause);

test("after a server timeout the optional taste rails stop asking for a while, then try again", async () => {
  let now = 1_000;
  let calls = 0;
  let failing = true;
  const source = optionalSlates(
    {
      getSlate: async () => {
        calls += 1;
        if (failing) throw Object.assign(new Error("statement timeout"), { code: "57014" });
        return slate;
      },
    },
    () => now,
  );
  await assert.rejects(source.getSlate(request), /statement timeout/);
  assert.deepEqual((await source.getSlate(request)).items, []);
  assert.equal(calls, 1);

  now += OPTIONAL_SLATE_PAUSE_MS;
  failing = false;
  await source.getSlate(request);
  await source.getSlate(request);
  assert.equal(calls, 3);
});

test("other errors do not pause the rails", async () => {
  let calls = 0;
  const source = optionalSlates({
    getSlate: async () => {
      calls += 1;
      throw Object.assign(new Error("refused"), { code: "rate_limited" });
    },
  });
  await assert.rejects(source.getSlate(request));
  await assert.rejects(source.getSlate(request));
  assert.equal(calls, 2);
});
