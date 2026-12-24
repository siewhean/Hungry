import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_SESSION_INTENT_BOOST,
  resolveSearchQueryToIntent,
  scoreSessionIntentBoost,
  SESSION_INTENT_HALF_LIFE_MS,
  SESSION_INTENT_MAX_AGE_MS,
  type SessionIntentSignal,
} from "./searchIntentVector";

test("resolveSearchQueryToIntent matches Singapore food taxonomy and handles empty/unknown queries", () => {
  assert.equal(resolveSearchQueryToIntent(undefined), undefined);
  assert.equal(resolveSearchQueryToIntent("   "), undefined);
  assert.equal(resolveSearchQueryToIntent("unmatched-xyz-dish"), undefined);

  const laksa = resolveSearchQueryToIntent("  Katong Laksa ");
  assert.equal(laksa?.foodFamily, "laksa");
  assert.equal(laksa?.cuisineTag, "peranakan");
});

test("scoreSessionIntentBoost scores query, foodFamily, cuisine, tasteVector, and respects decay/expiry", () => {
  const now = 1_700_000_000_000;
  const iso = (offsetMs: number) => new Date(now - offsetMs).toISOString();

  assert.equal(scoreSessionIntentBoost({ name: "Laksa" }, [], now).boost, 0);

  const intents: SessionIntentSignal[] = [
    {
      id: "bad-date",
      query: "laksa",
      weight: 1,
      source: "search_query",
      createdAt: "not-a-date",
    },
    {
      id: "expired",
      query: "laksa",
      weight: 1,
      source: "search_query",
      createdAt: iso(SESSION_INTENT_MAX_AGE_MS + 10_000),
    },
    {
      id: "cuisine-match",
      cuisineTag: "peranakan",
      weight: 1,
      source: "search_click",
      createdAt: iso(SESSION_INTENT_HALF_LIFE_MS),
    },
    {
      id: "family-match",
      foodFamily: "laksa",
      weight: 1,
      source: "search_suggestion",
      createdAt: iso(1_000),
    },
    {
      id: "query-match",
      query: "laksa",
      foodFamily: "laksa",
      tasteVector: { sweet: 2.5, spicy: 6, sour: 1, salty: 6.5, rich: 8.5, aromatic: 9 },
      weight: 1.5,
      source: "search_query",
      createdAt: iso(0),
    },
  ];

  const exact = scoreSessionIntentBoost(
    {
      name: "Katong Laksa",
      foodFamily: "laksa",
      cuisineTags: ["peranakan"],
      tasteVector: { sweet: 2.5, spicy: 6, sour: 1, salty: 6.5, rich: 8.5, aromatic: 9 },
      tasteConfidence: 0.9,
    },
    intents,
    now,
  );
  assert.equal(exact.boost, MAX_SESSION_INTENT_BOOST);
  assert.equal(exact.matchedQuery, "laksa");
  assert.equal(exact.matchedFamily, "laksa");

  const vectorOnly = scoreSessionIntentBoost(
    {
      name: "Curry Noodles",
      tasteVector: { sweet: 2.5, spicy: 6, sour: 1, salty: 6.5, rich: 8.5, aromatic: 9 },
      tasteConfidence: 0.8,
    },
    [intents[4]],
    now,
  );
  assert.ok(vectorOnly.boost > 0);
});
