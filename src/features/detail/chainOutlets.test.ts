import assert from "node:assert/strict";
import test from "node:test";

import {
  extractChainBrandName,
  filterOtherChainOutlets,
  type ChainOutletCard,
} from "./chainOutlets";

test("extractChainBrandName strips branch qualifiers and corporate suffixes", () => {
  assert.equal(extractChainBrandName("Tori-Q (Jurong Point)", "Jurong Point"), "Tori-Q");
  assert.equal(extractChainBrandName("Ya Kun Kaya Toast - Westgate"), "Ya Kun Kaya Toast");
  assert.equal(extractChainBrandName("Toast Box @ Jem"), "Toast Box");
  assert.equal(extractChainBrandName("KFC Jurong Point", "Jurong Point"), "KFC");
  assert.equal(extractChainBrandName("Old Chang Kee Pte. Ltd."), "Old Chang Kee");
});

test("extractChainBrandName rejects generic single-word stall names", () => {
  assert.equal(extractChainBrandName("Cafe"), "");
  assert.equal(extractChainBrandName("Bakery (Westgate)"), "");
  assert.equal(extractChainBrandName("Kitchen - Tampines"), "");
  assert.equal(extractChainBrandName("A"), "");
});

test("filterOtherChainOutlets matches exact brand, excludes self, deduplicates, and sorts nearest-first", () => {
  const candidates: ChainOutletCard[] = [
    {
      id: "v-self",
      name: "Tori-Q (Jurong Point)",
      buildingName: "Jurong Point",
      distanceMeters: 50,
    },
    { id: "v-far", name: "Tori-Q (Nex)", buildingName: "Nex", distanceMeters: 12000 },
    {
      id: "v-near",
      name: "Tori-Q - Westgate",
      buildingName: "Westgate",
      unitNumber: "#B2-14",
      distanceMeters: 1800,
    },
    { id: "v-near", name: "Tori-Q - Westgate", buildingName: "Westgate", distanceMeters: 1800 },
    { id: "v-other", name: "Tori-Q Express (Jem)", buildingName: "Jem", distanceMeters: 1500 },
  ];

  const outlets = filterOtherChainOutlets(
    { id: "v-self", name: "Tori-Q (Jurong Point)", buildingName: "Jurong Point" },
    candidates,
  );

  assert.deepEqual(
    outlets.map((item) => item.id),
    ["v-near", "v-far"],
  );
});
