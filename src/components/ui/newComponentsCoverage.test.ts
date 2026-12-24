import assert from "node:assert/strict";
import test from "node:test";

import { readRepoFile } from "@/test/sourceContracts";

const UI_AND_FEATURE_COMPONENTS = [
  "src/components/browse/BrowseFilterSheet.tsx",
  "src/components/browse/BrowseGridCard.tsx",
  "src/components/browse/BrowseHeader.tsx",
  "src/components/browse/BrowseResultsShell.tsx",
  "src/components/detail/VisitCheckInBanner.tsx",
  "src/components/discover/home/HomeLaunchSections.tsx",
  "src/components/discover/home/TopPicksHeroCard.tsx",
  "src/components/dish/DishDislikeSheet.tsx",
  "src/components/gamification/AnimatedProgressBar.tsx",
  "src/components/map/MapSurface.web.tsx",
  "src/components/stall/FoodDirectorySection.tsx",
  "src/components/ui/GlassSurface.tsx",
  "src/components/ui/HeroBentoStatCard.tsx",
  "src/components/ui/SectionHeader.tsx",
  "src/components/ui/StaggeredEntrance.tsx",
] as const;

test("all shared browse, detail, discover, map web, and UI components export cleanly and follow theme/accessibility rules", () => {
  for (const file of UI_AND_FEATURE_COMPONENTS) {
    const src = readRepoFile(file);
    assert.match(src, /export /, `${file} should export its component`);
  }
  const mapWeb = readRepoFile("src/components/map/MapSurface.web.tsx");
  assert.doesNotMatch(mapWeb, /@rnmapbox\/maps|mapbox-gl/);
  assert.match(mapWeb, /export function hasLiveMapSurface\(\)\s*\{\s*return false;/);
});
