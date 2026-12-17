// useMoreLikeThis on the dish page: when the "Other <dish> stalls" rail lands, its dishes are
// dropped from "More like this" on the phone, without sending the same lookup again.
// Run with `node scripts/test-render.mjs src/features/recommendations/moreLikeThis.render.test.tsx`.
import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach } from "node:test";

import { useMoreLikeThis } from "@/features/recommendations/moreLikeThis";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { RecommendationSlateRequest } from "@/lib/services/types";
import { cleanup, render, settle } from "@/test/render";
import type { DishDetail, TasteVector } from "@/types/domain";

afterEach(cleanup);

const SPICY: TasteVector = { sweet: 5, spicy: 9, sour: 5, salty: 5, rich: 7, aromatic: 5 };
const POINT = { latitude: 1.3, longitude: 103.8 };
const dish = (id: string, venueId: string, name: string) =>
  ({ id, venueId, name, tasteVector: SPICY, tasteConfidence: 0.3 }) as unknown as DishDetail;
const LAKSA = dish("laksa", "v1", "Curry Laksa");
const ROWS = [dish("a", "v3", "Mee Siam"), dish("b", "v4", "Mee Rebus"), dish("c", "v5", "Nasi")];

function Probe({ exclude }: { exclude: readonly string[] }) {
  const picks = useMoreLikeThis(LAKSA, POINT, { dietaryFlags: [], excludeDishIds: exclude });
  return createElement("div", null, `picks:${picks.map((pick) => pick.id).join(",")}`);
}

test("the similar rail landing drops its dishes on the phone, with no second lookup", async () => {
  const recommendations = getHungryService().recommendations;
  const original = recommendations.getSlate;
  const requests: RecommendationSlateRequest[] = [];
  recommendations.getSlate = async (request: RecommendationSlateRequest) => {
    requests.push(request);
    return {
      surface: request.surface,
      generatedAt: new Date().toISOString(),
      items: ROWS.map((row) => ({
        dish: row,
        matchScore: 0.8,
        matchPercent: 80,
        matchReason: "",
        isSerendipitous: false,
      })),
    };
  };
  try {
    const view = await render(createElement(Probe, { exclude: [] }));
    await settle();
    assert.ok(view.findByText("picks:a,b,c"));
    await view.rerender(createElement(Probe, { exclude: ["b"] }));
    await settle();
    assert.ok(view.findByText("picks:a,c"));
    assert.equal(requests.length, 1, "the lookup went out once");
  } finally {
    recommendations.getSlate = original;
  }
});
