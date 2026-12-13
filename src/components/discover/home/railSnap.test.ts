import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { railSnapProps } from "./homeLayout";

test("a rail snaps one card plus its gap at a time, starting at the page margin", () => {
  assert.deepEqual(railSnapProps(200, 12), {
    decelerationRate: "fast",
    snapToAlignment: "start",
    snapToInterval: 212,
  });
});

test("every row of equal cards on Home settles on a whole card", () => {
  const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
  assert.equal(
    (read("src/app/screens/discover/DiscoverHomeScreen.tsx").match(/railSnapProps\(/g) ?? [])
      .length,
    2,
    "stall rails and the malls rail",
  );
  for (const file of [
    "src/components/discover/home/DiscoverBiteRail.tsx",
    "src/components/discover/home/NetworkPicksSection.tsx",
    "src/components/discover/TrendingList.tsx",
  ]) {
    assert.match(read(file), /railSnapProps\(/, file);
  }
});
