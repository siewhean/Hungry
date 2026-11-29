import assert from "node:assert/strict";
import test from "node:test";

import { repairCatalogueText } from "./catalogText";

test("repairs the broken catalogue name shown on Home", () => {
  assert.equal(repairCatalogueText("JalapeÃ±o Bombers (4 pcs)"), "Jalapeño Bombers (4 pcs)");
  assert.equal(
    repairCatalogueText("CrÃ¨me brÃ»lÃ©e â€“ Chefâ€™s pick"),
    "Crème brûlée – Chef’s pick",
  );
});

test("preserves legitimate multilingual text and leaves malformed bytes alone", () => {
  const name = "Crème brûlée · 海鲜 · தோசை · Jalapeño";
  assert.equal(repairCatalogueText(name), name);
  assert.equal(repairCatalogueText("Soup ó…"), "Soup ó…");
  assert.equal(repairCatalogueText(undefined), undefined);
});
