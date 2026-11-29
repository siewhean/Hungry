import assert from "node:assert/strict";
import test from "node:test";

import { SINGAPORE_MRT_STATIONS } from "@/lib/geo/singaporeMrtStations.generated";

import { applySingaporeSearchScope, parseSingaporeSearchScope } from "./singaporeSearchScope";

test("canonical Singapore areas use their own coordinates and radius", () => {
  const area = parseSingaporeSearchScope("Boon Lay");
  assert.equal(area.terms, "");
  assert.equal(area.location?.name, "Boon Lay");
  assert.equal(area.location?.radiusMeters, 2500);
  assert.equal(parseSingaporeSearchScope("laksa near Pioneer").terms, "laksa");
  assert.equal(
    parseSingaporeSearchScope("fried rice in Jurong West").location?.name,
    "Jurong West",
  );
});

test("MRT searches use the official station anchor, including stations outside the area list", () => {
  const mrt = parseSingaporeSearchScope("laksa near Pioneer MRT Station #1–07a");
  assert.equal(mrt.terms, "laksa");
  assert.equal(mrt.unitNumber, "#01-07A");
  assert.equal(mrt.location?.name, "Pioneer MRT");
  assert.equal(mrt.location?.radiusMeters, 1200);
  assert.deepEqual(
    [mrt.location?.coordinate.latitude, mrt.location?.coordinate.longitude],
    [...SINGAPORE_MRT_STATIONS.pioneer],
  );
  assert.equal(parseSingaporeSearchScope("Bedok North MRT").location?.name, "Bedok North MRT");
  assert.equal(parseSingaporeSearchScope("Sentosa MRT").location, undefined);
});

test("unrecognized place text and price text keep their text semantics", () => {
  assert.equal(parseSingaporeSearchScope("laksa near Moon").terms, "laksa near Moon");
  assert.equal(parseSingaporeSearchScope("Nasi Lemak 01-07").unitNumber, undefined);
  assert.equal(parseSingaporeSearchScope("near constructor").location, undefined);
});

test("nationwide recovery keeps exact unit matching and removes only geographic scope", () => {
  const scope = parseSingaporeSearchScope("laksa near Pioneer MRT #01-07");
  const local = applySingaporeSearchScope({ query: scope.terms }, scope, false);
  assert.equal(local.query, "laksa #01-07");
  assert.equal(local.radiusMeters, 1200);
  assert.deepEqual(local.coordinate, scope.location?.coordinate);

  const nationwide = applySingaporeSearchScope({ query: scope.terms }, scope, true);
  assert.equal(nationwide.query, local.query);
  assert.equal(nationwide.radiusMeters, undefined);
  assert.equal(nationwide.coordinate, undefined);
});
