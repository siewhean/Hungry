import assert from "node:assert/strict";
import test from "node:test";

import { dishReason } from "./dishReason";

const SPICY_RICH = { sweet: 2, spicy: 8, sour: 3, salty: 5, rich: 7, aromatic: 4 };
const base: Parameters<typeof dishReason>[0] = {
  tasteVector: SPICY_RICH,
  trust: "verified",
  showTaste: true,
  hasPalate: false,
  palate: { headline: "Worth a first try", chips: [], matchPercent: null },
  source: "Checked taste profile.",
};
const likes = {
  avoided: false,
  matchPercent: 82,
  positiveReasons: ["Rich in spicy flavours you prefer"],
  penaltyReasons: [],
};

test("without a palate the card only says what the dish tastes like", () => {
  const reason = dishReason(base);
  assert.equal(reason?.kind, "typical");
  assert.equal(reason?.title, "What it tastes like");
  assert.equal(reason?.body, undefined, "no claim about the diner");
  assert.deepEqual(
    reason?.tastes.map((taste) => taste.label),
    ["Spicy", "Rich"],
  );
});

test("a palate with no taste in common makes no personal claim", () => {
  assert.equal(dishReason({ ...base, hasPalate: true })?.kind, "typical");
});

test("a shared taste is a reason; so are the diner's own likes", () => {
  const shared = dishReason({
    ...base,
    hasPalate: true,
    palate: { headline: "Spicy kick you love", chips: ["Spicy match"], matchPercent: 88 },
  });
  assert.deepEqual(
    [shared?.kind, shared?.body, shared?.matchPercent],
    ["personal", "Spicy kick you love", 88],
  );
  assert.equal(dishReason({ ...base, preference: likes })?.matchPercent, 82);
  assert.equal(
    dishReason({ ...base, trust: "estimated", preference: likes })?.matchPercent,
    undefined,
    "an estimated taste never shows a percentage",
  );
});

test("unknown taste says nothing, whatever the placeholder vector holds", () => {
  assert.equal(dishReason({ ...base, trust: "unknown", hasPalate: true }), null);
  assert.equal(dishReason({ ...base, trust: "unknown", showTaste: false }), null);
});

test("a dish the diner avoids keeps its warning even with unknown taste", () => {
  const reason = dishReason({
    ...base,
    trust: "unknown",
    preference: { ...likes, avoided: true, penaltyReasons: ["Contains peanuts (avoided)"] },
  });
  assert.equal(reason?.kind, "avoid");
  assert.equal(reason?.body, "Contains peanuts (avoided)");
  assert.deepEqual(reason?.tastes, []);
});
