import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import {
  buildDividersByNextKey,
  CuratedCuisineEndlessRail,
} from "@/components/discover/home/CuratedCuisineEndlessRail";
import { RailRingDividerCard } from "@/components/discover/home/RailRingDividerCard";
import { ACT3_CURATED_CUISINE_RAILS } from "@/features/discover/homeFeedInterleaver";
import type { CatalogPageRequest, CatalogRawDishCard } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { cleanup, render, settle } from "@/test/render";

const service = getCatalogRawService();
const original = service.listDishes;

afterEach(async () => {
  await cleanup();
  service.listDishes = original;
});

const HERE = { latitude: 1.3376, longitude: 103.6973 };
const LAYOUT = { contentGap: 12, screenWidth: 390 };
const def = ACT3_CURATED_CUISINE_RAILS[0]!;

const rail = (coordinate: typeof HERE | null) => (
  <CuratedCuisineEndlessRail
    def={def}
    coordinate={coordinate}
    radiusMeters={3000}
    dietaryFlags={["halal"]}
    resetKey="here"
    canSeeAll
    isVisible
    layout={LAYOUT}
    getCardLabel={(bite) => bite.dishName}
    onOpenBite={() => undefined}
    onPrefetchBite={() => undefined}
    onPrefetchCollection={() => undefined}
    onSeeAll={() => undefined}
  />
);

test("a cuisine row reads its own food near the diner and keeps their dietary needs", async () => {
  const requests: CatalogPageRequest[] = [];
  service.listDishes = async (request) => {
    requests.push(request);
    return {
      items: [
        {
          id: "d1",
          venueId: "v1",
          buildingId: "b1",
          name: "Fish Ball Noodles",
          venueName: "Stall One",
          cuisineTags: [],
          dietaryFlags: ["halal"],
          sectionTags: [],
          verificationStatus: "verified",
          menuRightsStatus: "operator_owned",
          mediaRightsStatus: "brand_official",
        } satisfies CatalogRawDishCard,
      ],
      releaseId: "r1",
      totals: { venues: 0, dishes: 0 },
    };
  };
  const view = await render(rail(HERE));
  await settle();
  assert.match(view.text(), new RegExp(def.title));
  assert.match(view.text(), /Fish Ball Noodles/);
  assert.deepEqual(requests[0]?.dietaryFlags, ["halal"]);
  assert.deepEqual(requests[0]?.foodKeywords, [...def.keywords]);
});

test("a cuisine row with nowhere to search, or nothing found, takes no space", async () => {
  service.listDishes = async () => ({
    items: [],
    releaseId: "r1",
    totals: { venues: 0, dishes: 0 },
  });
  const nowhere = await render(rail(null));
  await settle();
  assert.equal(nowhere.text(), "");
});

test("a divider sits before the first dish of the wider ring and says so out loud", async () => {
  const dividers = buildDividersByNextKey([
    { kind: "item", key: "a", data: 1 },
    { kind: "divider", key: "ring-6000", label: "Further out · 3–6 km", dividerKind: "ring" },
    { kind: "item", key: "b", data: 2 },
  ]);
  assert.deepEqual([...dividers.keys()], ["b"]);
  const view = await render(<RailRingDividerCard label={dividers.get("b")!.label} />);
  assert.ok(view.findByLabel("Further out · 3–6 km"));
});
