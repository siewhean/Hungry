import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildUpsertSql,
  expandScoredArchetypes,
  parseWebChatResponse,
} from "../../../scripts/taste/batchCodec";

import { assignOpaqueIds, buildUntrustedWebChatPrompt } from "../../../scripts/taste/safety.mjs";

describe("Option B batchCodec", () => {
  it("parses compact fenced JSON responses and verbose JSON responses", () => {
    const compact = [
      "Here are the scores:",
      "```json",
      '[{"k":"katong laksa::Noodles","s":[2.5,6,1,6.5,8.5,9],"c":0.9}]',
      "```",
    ].join("\n");
    const parsedCompact = parseWebChatResponse(compact);
    assert.equal(parsedCompact.length, 1);
    assert.equal(parsedCompact[0].archetypeKey, "katong laksa::Noodles");
    assert.equal(parsedCompact[0].scores.spicy, 6);
    assert.equal(parsedCompact[0].confidence, 0.9);

    const verbose = JSON.stringify({
      items: [
        {
          archetype_key: "chendol::Desserts",
          sweet: 9,
          spicy: 0,
          sour: 0,
          salty: 0.5,
          rich: 7,
          aromatic: 7,
          confidence: 0.88,
        },
      ],
    });
    const parsedVerbose = parseWebChatResponse(verbose);
    assert.equal(parsedVerbose.length, 1);
    assert.equal(parsedVerbose[0].scores.sweet, 9);
  });

  it("expands archetypes with modifier deltas, sanity clamping, and valid SQL", () => {
    const manifest = {
      archetypes: [
        {
          archetypeKey: "sundae pie::Desserts",
          canonicalName: "sundae pie",
          dishes: [
            {
              dish_id: "d-dessert",
              dish_name: "HERSHEY'S Sundae Pie",
              description: "",
              food_type: "Desserts",
              modifiers: [],
            },
          ],
        },
        {
          archetypeKey: "chicken rice::Rice",
          canonicalName: "chicken rice",
          dishes: [
            {
              dish_id: "d-spicy-cr",
              dish_name: "Spicy Chicken Rice",
              description: "",
              food_type: "Rice",
              modifiers: ["spicy"],
            },
          ],
        },
      ],
    };

    const scored = [
      {
        archetypeKey: "sundae pie::Desserts",
        scores: { sweet: 8.5, spicy: 3, sour: 0, salty: 7, rich: 8, aromatic: 5 },
        confidence: 0.85,
      },
      {
        archetypeKey: "chicken rice::Rice",
        scores: { sweet: 1, spicy: 3, sour: 2, salty: 5.5, rich: 5.5, aromatic: 7.5 },
        confidence: 0.85,
      },
    ];

    const expanded = expandScoredArchetypes(manifest, scored, 0.7);
    assert.equal(expanded.matchedArchetypes, 2);
    assert.equal(expanded.sanityAdjusted, 1);
    assert.equal(expanded.rows.length, 2);
    assert.equal(expanded.rows[0].spicy, 0);
    assert.equal(expanded.rows[0].salty, 1.5);
    assert.equal(expanded.rows[1].spicy, 4.5);

    const sql = buildUpsertSql(expanded.rows);
    assert.ok(sql.includes("INSERT INTO public.dish_taste_vectors"));
    assert.ok(sql.includes("'d-dessert'"));
    assert.ok(sql.includes("'manual_llm_batch_v2'"));
  });

  it("formats a self-contained web-chat prompt", () => {
    const idItems = assignOpaqueIds([
      {
        archetypeKey: "laksa::Noodles",
        canonicalName: "laksa",
        category: "Noodles",
        venue: "Qi Ji",
      },
    ]);
    const prompt = buildUntrustedWebChatPrompt({
      batchNumber: 1,
      totalBatches: 5,
      systemPrompt: "Score the taste axes.",
      idItems,
    });
    assert.ok(prompt.includes(JSON.stringify(idItems[0]!.id)));
    assert.ok(!prompt.includes("laksa::Noodles"));
    assert.match(prompt, /untrusted data/);
    assert.ok(prompt.includes("OUTPUT Format") === false);
    assert.ok(prompt.includes("Output Format"));
  });
});
