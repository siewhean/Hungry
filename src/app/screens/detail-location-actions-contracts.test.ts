import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

test("detail screens show full food-centre location, weekly hours, and maps action", () => {
  const stallDetail = read("src/app/screens/detail/StallDetailScreen.tsx");
  const locationHelpers = read("src/features/detail/stallLocation.ts");
  const safeLinking = read("src/lib/security/safeLinking.ts");

  assert.match(stallDetail, /resolveStallOpenInfo\(\{\s*venue,/);
  assert.match(stallDetail, /week=\{hoursRows\}/);
  // Maps opens the stall's listing by name + building + postcode, never bare coordinates.
  assert.match(stallDetail, /openTrustedMapsUrl\(\s*buildStallMapsUrl\(/);
  assert.doesNotMatch(stallDetail, /buildMapsSearchUrl\(stallAddress, stallPin\)/);

  // One listed range is never repeated as "Monday: ... Sunday: ...".
  assert.doesNotMatch(locationHelpers, /WEEKDAYS\.map/);
  assert.match(locationHelpers, /Singapore \$\{building\.postalCode\}/);
  assert.match(safeLinking, /ALLOWED_MAPS_HOSTS/);
  assert.match(safeLinking, /openTrustedMapsUrl/);
});

test("detail save buttons use compact standardized labels that stay inside the buttons", () => {
  const saveActions = read("src/features/checklistPortfolio/DetailSaveActions.tsx");
  const button = read("src/components/ui/Button.tsx");

  // The two-button save card had no callers and was removed; the sheet keeps its labels short.
  assert.doesNotMatch(saveActions, /label="Add to Checklist"/);
  assert.match(saveActions, /label="Create and add"/);
  assert.match(button, /flexShrink: 1/);
  assert.match(button, /textAlign: "center"/);
});
