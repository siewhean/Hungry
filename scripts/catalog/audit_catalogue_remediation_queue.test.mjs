import assert from "node:assert/strict";
import test from "node:test";

import {
  aggregateDietaryQueue,
  aggregateImageRemediation,
} from "./audit_catalogue_remediation_queue.mjs";

test("aggregateDietaryQueue counts verified overlap and groups missing claims by brand", () => {
  const result = aggregateDietaryQueue([
    {
      hub: "pioneer",
      venue_name: "KFC",
      dish_name: "Zinger Meal",
      has_verified_halal_claim: true,
      has_verified_beef_free_claim: false,
    },
    {
      hub: "pioneer",
      venue_name: "KFC",
      dish_name: "Curry Bowl",
      has_verified_halal_claim: false,
      has_verified_beef_free_claim: false,
    },
    {
      hub: "tampines",
      venue_name: "Verified Stall",
      dish_name: "Chicken Rice",
      has_verified_halal_claim: true,
      has_verified_beef_free_claim: true,
    },
    {
      hub: "tampines",
      venue_name: "Subway",
      dish_name: "Chicken Slice",
      has_verified_halal_claim: false,
      has_verified_beef_free_claim: true,
    },
  ]);

  assert.equal(result.total_candidates, 4);
  assert.deepEqual(result.by_hub.pioneer, {
    legacy_flag_candidates: 2,
    both_claims_verified: 0,
    missing_halal_claim: 0,
    missing_beef_free_claim: 1,
    missing_both_claims: 1,
  });
  assert.deepEqual(result.by_hub.tampines, {
    legacy_flag_candidates: 2,
    both_claims_verified: 1,
    missing_halal_claim: 1,
    missing_beef_free_claim: 0,
    missing_both_claims: 0,
  });
  assert.equal(result.top_brands_missing_claims[0].venue_name, "KFC");
  assert.equal(result.top_brands_missing_claims[0].missing_dishes, 2);
  assert.equal(result.top_brands_missing_claims[1].venue_name, "Subway");
});

test("aggregateImageRemediation excludes OK rows and groups named dish issues", () => {
  const result = aggregateImageRemediation({
    hub_sample_summary: {
      total: 10,
      byStatus: { ok_official: 6, missing_url: 3, ai_illustrative: 1 },
      topProblemStalls: [{ venue_name: "Stall A", issues: 3 }],
    },
    named_dishes: [
      { venue_name: "Burger King", dish_name: "Long Chicken", classified_status: "ok_official" },
      { venue_name: "Swensen's", dish_name: "Carbonara", classified_status: "missing_url" },
      { venue_name: "Swensen's", dish_name: "Carbonara", classified_status: "missing_url" },
      { venue_name: "Pezzo", dish_name: "Cheesy Cheese", classified_status: "ai_illustrative" },
    ],
  });

  assert.equal(result.hub_sample_total, 10);
  assert.equal(result.named_dish_issues_count, 3);
  assert.equal(result.named_dish_issues_by_stall[0].venue_name, "Swensen's");
  assert.equal(result.named_dish_issues_by_stall[0].count, 2);
  assert.deepEqual(result.named_dish_issues_by_stall[0].sample_dishes, ["Carbonara"]);
});
