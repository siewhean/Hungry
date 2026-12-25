import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyDishModifierDeltas,
  buildBatchTaggingPrompt,
  normalizeDishArchetype,
  validateAndSanitizeTasteTag,
} from "../../../supabase/functions/_shared/tasteTagging";

describe("tasteTagging canonical archetypes & sanity guardrails", () => {
  it("normalizes size/set noise and extracts flavor modifiers", () => {
    const result = normalizeDishArchetype(
      "Signature Mala Xiang Guo (Large) Set A",
      "Extra spicy dry pot",
      "Mains",
    );
    assert.equal(result.canonicalName, "mala xiang guo");
    assert.ok(result.modifiers.includes("mala"));
    assert.ok(result.modifiers.includes("extra_spicy"));
    assert.ok(result.modifiers.includes("dry"));
    assert.ok(result.archetypeKey.startsWith("mala xiang guo::mains"));
  });

  it("applies bounded modifier deltas without double counting spicy + mala", () => {
    const base = { sweet: 1, spicy: 5, sour: 1, salty: 6, rich: 6, aromatic: 7 };
    const modified = applyDishModifierDeltas(base, ["mala", "spicy", "cheese"]);
    // mala (+3 spicy, +1 salty, +1 rich, +1.5 aromatic) + cheese (+2 rich, +1 salty)
    assert.equal(modified.spicy, 8);
    assert.equal(modified.salty, 8);
    assert.equal(modified.rich, 9);
    assert.equal(modified.aromatic, 8.5);
  });

  it("clamps impossible dessert spicy/salty scores and clear soup spicy scores", () => {
    const dessert = validateAndSanitizeTasteTag(
      { name: "HERSHEY'S Sundae Pie", foodCategory: "Desserts" },
      { sweet: 8, spicy: 3, sour: 3, salty: 8, rich: 10, aromatic: 6 },
      0.85,
    );
    assert.equal(dessert.adjusted, true);
    assert.equal(dessert.scores.spicy, 0);
    assert.equal(dessert.scores.salty, 1.5);
    assert.ok(dessert.warnings.includes("dessert_spicy_clamped"));
    assert.ok(dessert.warnings.includes("dessert_salty_clamped"));

    const soup = validateAndSanitizeTasteTag(
      { name: "Buddha Jumps Over The Wall", foodCategory: "Soups" },
      { sweet: 4, spicy: 4, sour: 2, salty: 8, rich: 9, aromatic: 8 },
      0.85,
    );
    assert.equal(soup.adjusted, true);
    assert.equal(soup.scores.spicy, 1.0);
    assert.ok(soup.warnings.includes("clear_soup_spicy_clamped"));
  });

  it("allows legitimately spicy or salted-egg desserts without clamping", () => {
    const saltedEgg = validateAndSanitizeTasteTag(
      { name: "Salted Egg Lava Croissant", foodCategory: "Bakery & Desserts" },
      { sweet: 5, spicy: 0.5, sour: 0, salty: 5.5, rich: 9, aromatic: 7 },
      0.85,
    );
    assert.equal(saltedEgg.adjusted, false);
    assert.equal(saltedEgg.scores.salty, 5.5);
  });

  it("builds a concise batched prompt preserving archetype keys", () => {
    const prompt = buildBatchTaggingPrompt([
      {
        archetypeKey: "katong laksa::mains",
        canonicalName: "katong laksa",
        sampleVenue: "328 Katong Laksa",
        price: 6.5,
      },
    ]);
    assert.ok(prompt.includes('archetype_key="katong laksa::mains"'));
    assert.ok(prompt.includes("SGD 6.50"));
  });
});
