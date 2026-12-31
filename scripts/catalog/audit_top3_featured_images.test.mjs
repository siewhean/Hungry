import assert from "node:assert/strict";
import test from "node:test";

import { aggregateImageAudit, classifyImageStatus } from "./audit_top3_featured_images.mjs";

test("classifyImageStatus classifies missing, AI, broken, R2, and official URLs accurately", () => {
  assert.equal(
    classifyImageStatus({ url: "", rightsStatus: "brand_official", approved: true }),
    "missing_url",
  );
  assert.equal(
    classifyImageStatus({
      url: "https://media.usehungry.com/catalog/dish-assets/pizza.jpg",
      rightsStatus: "ai_illustrative",
      approved: true,
      httpStatus: 200,
    }),
    "ai_illustrative",
  );
  assert.equal(
    classifyImageStatus({
      url: "https://burgerking.com.sg/long-chicken.png",
      rightsStatus: "brand_official",
      approved: true,
      httpStatus: 404,
    }),
    "broken_4xx_5xx",
  );
  assert.equal(
    classifyImageStatus({
      url: "https://cdn.example.r2.dev/dishes/chicken-rice.jpg",
      rightsStatus: "brand_official",
      approved: true,
      httpStatus: 200,
    }),
    "ok_r2",
  );
  assert.equal(
    classifyImageStatus({
      url: "https://wokhey.sg/egg-fried-rice.jpg",
      rightsStatus: "brand_official",
      approved: true,
      httpStatus: 200,
    }),
    "ok_official",
  );
});

test("aggregateImageAudit summarizes coverage by hub, cuisine, and top problem stalls", () => {
  const summary = aggregateImageAudit([
    {
      hub: "pioneer",
      venue_name: "Burger King",
      food_category: "Western",
      image_url: "https://bk.sg/404.png",
      media_rights_status: "brand_official",
      media_approved_for_display: true,
      http_status: 404,
    },
    {
      hub: "pioneer",
      venue_name: "Swensen's",
      food_category: "Western",
      image_url: "",
      media_rights_status: null,
      media_approved_for_display: false,
      http_status: null,
    },
    {
      hub: "orchard",
      venue_name: "WOK HEY",
      food_category: "Chinese",
      image_url: "https://wokhey.sg/rice.jpg",
      media_rights_status: "brand_official",
      media_approved_for_display: true,
      http_status: 200,
    },
  ]);

  assert.equal(summary.total, 3);
  assert.deepEqual(summary.byHub.pioneer, { total: 2, ok: 0, broken: 1, missing: 1, ai: 0 });
  assert.deepEqual(summary.byHub.orchard, { total: 1, ok: 1, broken: 0, missing: 0, ai: 0 });
  assert.equal(summary.topProblemStalls.length, 2);
});
