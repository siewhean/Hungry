import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  multiInterestTasteMatch,
  updateTasteClusters,
  type TasteCluster,
} from "../multiInterestTaste";
import type { TasteVector } from "@/types/domain";

const MALA: TasteVector = { sweet: 1, spicy: 9, sour: 1, salty: 8.5, rich: 8.5, aromatic: 9 };
const FISH_SOUP: TasteVector = {
  sweet: 1,
  spicy: 0.5,
  sour: 1,
  salty: 5.5,
  rich: 2,
  aromatic: 4.5,
};
const CHENDOL: TasteVector = { sweet: 9, spicy: 0, sour: 0, salty: 0.5, rich: 7, aromatic: 7 };
const BASE_NEUTRALISH: TasteVector = {
  sweet: 3,
  spicy: 4,
  sour: 2,
  salty: 5,
  rich: 5,
  aromatic: 6,
};

describe("multiInterestTaste", () => {
  it("keeps opposing cravings sharp across distinct clusters up to K=4", () => {
    let clusters: TasteCluster[] = [];
    clusters = updateTasteClusters(clusters, MALA, 1, "dinner", "2026-12-18T10:00:00.000Z");
    clusters = updateTasteClusters(clusters, FISH_SOUP, 1, "lunch", "2026-12-18T10:05:00.000Z");
    clusters = updateTasteClusters(clusters, CHENDOL, 1, "lunch", "2026-12-18T10:10:00.000Z");

    assert.equal(clusters.length, 3);

    const malaFit = multiInterestTasteMatch({
      baseVector: BASE_NEUTRALISH,
      clusters,
      mealSlot: "dinner",
      dishVector: MALA,
      nowMs: Date.parse("2026-12-18T12:00:00.000Z"),
    });
    const fishSoupFit = multiInterestTasteMatch({
      baseVector: BASE_NEUTRALISH,
      clusters,
      mealSlot: "lunch",
      dishVector: FISH_SOUP,
      nowMs: Date.parse("2026-12-18T12:00:00.000Z"),
    });
    const chendolFit = multiInterestTasteMatch({
      baseVector: BASE_NEUTRALISH,
      clusters,
      mealSlot: "lunch",
      dishVector: CHENDOL,
      nowMs: Date.parse("2026-12-18T12:00:00.000Z"),
    });

    assert.ok(malaFit >= 85, `expected Mala >= 85, got ${malaFit}`);
    assert.ok(fishSoupFit >= 85, `expected Fish Soup >= 85, got ${fishSoupFit}`);
    assert.ok(chendolFit >= 85, `expected Chendol >= 85, got ${chendolFit}`);
  });

  it("merges nearby signals into existing cluster and bounds max clusters to 4", () => {
    let clusters: TasteCluster[] = [];
    clusters = updateTasteClusters(clusters, MALA, 1, "dinner", "2026-12-18T10:00:00.000Z");
    clusters = updateTasteClusters(
      clusters,
      { ...MALA, spicy: 8.5, salty: 8 },
      1,
      "dinner",
      "2026-12-18T10:05:00.000Z",
    );
    assert.equal(clusters.length, 1);
    assert.equal(clusters[0].sampleCount, 2);

    clusters = updateTasteClusters(clusters, FISH_SOUP, 1, "lunch", "2026-12-18T10:06:00.000Z");
    clusters = updateTasteClusters(clusters, CHENDOL, 1, "lunch", "2026-12-18T10:07:00.000Z");
    clusters = updateTasteClusters(
      clusters,
      { sweet: 2, spicy: 6, sour: 8, salty: 6, rich: 4, aromatic: 8 },
      1,
      "dinner",
      "2026-12-18T10:08:00.000Z",
    );
    clusters = updateTasteClusters(
      clusters,
      { sweet: 0.5, spicy: 0, sour: 0.5, salty: 7, rich: 8.5, aromatic: 6 },
      1,
      "lunch",
      "2026-12-18T10:09:00.000Z",
    );
    assert.equal(clusters.length, 4);
  });

  it("penalizes fiery dishes when user base avoids spice and has no spicy cluster", () => {
    const mildUser: TasteVector = {
      sweet: 3,
      spicy: 0.5,
      sour: 2,
      salty: 5.5,
      rich: 5,
      aromatic: 6,
    };
    const clusters = updateTasteClusters([], FISH_SOUP, 1, "lunch", "2026-12-18T10:00:00.000Z");
    const spicyFit = multiInterestTasteMatch({
      baseVector: mildUser,
      clusters,
      dishVector: MALA,
    });
    const mildFit = multiInterestTasteMatch({
      baseVector: mildUser,
      clusters,
      dishVector: FISH_SOUP,
    });
    assert.ok(mildFit > spicyFit + 25);
  });
});
