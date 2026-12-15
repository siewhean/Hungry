import assert from "node:assert/strict";
import { test } from "node:test";

import { editedProfileFields, profileFields, readProfileHours } from "../src/lib/merchantPortal/profileForm";

test("contact edits never turn missing or legacy catalogue fields into writes", () => {
  const outlet = {
    name: "Fixture hawker stall",
    description: "",
    businessType: "",
    operatingHours: "Wednesday to Sunday, 12 noon–6 pm",
  };
  const original = profileFields(outlet);
  assert.equal(original.description, "");
  assert.equal(readProfileHours(original.operatingHours), null);
  assert.deepEqual(editedProfileFields(original, { ...original, phone: "0000 0000" }), {
    phone: "0000 0000",
  });
  assert.deepEqual(editedProfileFields(original, original), {});
});

test("opening hours distinguish closed days from days without a schedule", () => {
  assert.deepEqual(readProfileHours(), {});
  assert.deepEqual(readProfileHours('{"Mon":{"open":true,"from":"11:00","to":"17:00"},"Tue":{"open":false}}'), {
    Mon: { open: true, from: "11:00", to: "17:00" },
    Tue: { open: false, from: "", to: "" },
  });
  assert.equal(readProfileHours('{"Mon":{"open":true,"from":["11:00"],"to":"17:00"}}'), null);
  assert.equal(readProfileHours('{"Mon":{"open":true,"from":"11:00","to":""}}'), null);
  assert.equal(readProfileHours('{"Mon":{"open":true,"from":"11:00","to":"11:00"}}'), null);
});
