import assert from "node:assert/strict";
import test from "node:test";

import { stripDeliveryPriceNote } from "./dishDescription";

test("stripDeliveryPriceNote removes standalone and trailing '(was delivery XX)' notes", () => {
  assert.equal(stripDeliveryPriceNote("(was delivery S$3.70)"), undefined);
  assert.equal(
    stripDeliveryPriceNote("(16oz, No Customization of Drink) (was delivery S$7.50)"),
    "(16oz, No Customization of Drink)",
  );
  assert.equal(stripDeliveryPriceNote("Per serving (was delivery S$9.00)  "), "Per serving");
  assert.equal(
    stripDeliveryPriceNote("Rich laksa broth with prawns"),
    "Rich laksa broth with prawns",
  );
  assert.equal(stripDeliveryPriceNote(null), undefined);
  assert.equal(stripDeliveryPriceNote(undefined), undefined);
});
