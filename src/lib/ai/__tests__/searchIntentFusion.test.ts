import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  resolveSearchQueryToIntent,
  scoreSessionIntentBoost,
  type SessionIntentSignal,
} from "../searchIntentVector";

describe("searchIntentVector", () => {
  it("resolves common Singapore queries into calibrated taste + family signals", () => {
    const laksa = resolveSearchQueryToIntent("katong laksa");
    assert.ok(laksa);
    assert.equal(laksa.foodFamily, "laksa");
    assert.ok(laksa.tasteVector.rich >= 8);
    assert.ok(laksa.tasteVector.aromatic >= 8);
  });

  it("boosts matching dishes on Home and decays over 24h", () => {
    const now = Date.parse("2026-12-18T12:00:00.000Z");
    const freshIntent: SessionIntentSignal = {
      id: "si-1",
      query: "laksa",
      foodFamily: "laksa",
      cuisineTag: "peranakan",
      tasteVector: { sweet: 2.5, spicy: 6, sour: 1, salty: 6.5, rich: 8.5, aromatic: 9 },
      weight: 1.0,
      source: "search_query",
      createdAt: "2026-12-18T11:30:00.000Z",
    };

    const match = scoreSessionIntentBoost(
      {
        name: "328 Katong Laksa",
        foodFamily: "laksa",
        cuisineTags: ["peranakan"],
        tasteVector: { sweet: 2.5, spicy: 6, sour: 1, salty: 6.5, rich: 8.5, aromatic: 9 },
        tasteConfidence: 0.9,
      },
      [freshIntent],
      now,
    );
    assert.ok(match.boost >= 10, `expected strong boost >= 10, got ${match.boost}`);
    assert.equal(match.matchedQuery, "laksa");

    const aged = scoreSessionIntentBoost(
      {
        name: "328 Katong Laksa",
        foodFamily: "laksa",
        cuisineTags: ["peranakan"],
      },
      [{ ...freshIntent, createdAt: "2026-12-17T11:30:00.000Z" }],
      now,
    );
    assert.ok(aged.boost < match.boost * 0.6, "expected 24h half-life decay");
  });
});
