import assert from "node:assert/strict";
import test from "node:test";

import { cleanDishDescription, stripDeliveryPriceNote } from "./dishDescription";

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

test("cleanDishDescription strips HTML tags/entities and bare numeric price strings", () => {
  assert.equal(cleanDishDescription("<p><p>"), undefined);
  assert.equal(cleanDishDescription("<p>  </p><br/>"), undefined);
  assert.equal(
    cleanDishDescription("<p>Freshly brewed soy milk &amp; black sesame</p>"),
    "Freshly brewed soy milk & black sesame",
  );
  assert.equal(
    cleanDishDescription("<p>Crispy&#39;s&nbsp;classic &quot;set&quot;</p>"),
    'Crispy\'s classic "set"',
  );
  assert.equal(
    cleanDishDescription("&lt;p&gt;Kopi &amp;amp; toast&lt;/p&gt;")?.includes("<p>"),
    false,
  );
  assert.equal(cleanDishDescription("&lt;b class=x&gt;Iced&lt;/b&gt; tea"), "Iced tea");
  assert.equal(cleanDishDescription("Under &lt; 500 kcal"), "Under < 500 kcal");
  assert.equal(cleanDishDescription("14.00"), undefined);
  assert.equal(cleanDishDescription("4.90"), undefined);
  assert.equal(cleanDishDescription("2.90"), undefined);
  assert.equal(cleanDishDescription("S$14.00"), undefined);
  assert.equal(cleanDishDescription("$4.90 - $5.90"), undefined);
  assert.equal(cleanDishDescription("<p>10.40</p>"), undefined);
  assert.equal(cleanDishDescription("6 pieces with chilli"), "6 pieces with chilli");
});
