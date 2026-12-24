import assert from "node:assert/strict";
import test from "node:test";

import { canonicalizeSearchTypo, expandSingaporeSearchQuery } from "./sgAliases";

test("canonicalizeSearchTypo normalises common Singapore dish typos and shorthands", () => {
  assert.equal(canonicalizeSearchTypo("laska"), "laksa");
  assert.equal(canonicalizeSearchTypo("CKT"), "char kway teow");
  assert.equal(canonicalizeSearchTypo("bcm"), "bak chor mee");
  assert.equal(canonicalizeSearchTypo("bkt"), "bak kut teh");
  assert.equal(canonicalizeSearchTypo("dosai"), "thosai");
});

test("expandSingaporeSearchQuery expands symmetrically in both directions", () => {
  const fromEconomy = expandSingaporeSearchQuery("economy rice");
  assert.ok(fromEconomy.includes("cai png"));
  assert.ok(fromEconomy.includes("mixed veg rice"));

  const fromCaiPng = expandSingaporeSearchQuery("cai png");
  assert.ok(fromCaiPng.includes("economy rice"));

  const fromHarMee = expandSingaporeSearchQuery("har mee");
  assert.ok(fromHarMee.includes("prawn mee"));
  assert.ok(fromHarMee.includes("hae mee"));
});
