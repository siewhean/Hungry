import assert from "node:assert/strict";
import test from "node:test";

import { suggestUsualArea } from "./usualArea";

const unknown = { permission: "unknown", manualCoordinate: undefined } as const;
const bishan = { latitude: 1.351, longitude: 103.8485 };

test("the area picked on the location step is suggested, whatever the case", () => {
  const area = suggestUsualArea({
    ...unknown,
    currentLocation: bishan,
    manualCoordinate: { latitude: 1.3536, longitude: 103.9445 },
    manualLocation: "tampines",
  });
  assert.equal(area?.id, "tampines");
});

test("a real position in Singapore suggests the area it is in", () => {
  const area = suggestUsualArea({ ...unknown, permission: "granted", currentLocation: bishan });
  assert.equal(area?.id, "bishan");
});

test("nothing is suggested without permission, or outside Singapore", () => {
  assert.equal(
    suggestUsualArea({ ...unknown, permission: "denied", currentLocation: bishan }),
    undefined,
  );
  assert.equal(
    suggestUsualArea({
      ...unknown,
      permission: "granted",
      currentLocation: { latitude: 51.5, longitude: -0.12 },
    }),
    undefined,
  );
});
