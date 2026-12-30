import assert from "node:assert/strict";
import test from "node:test";

import type { SingaporeArea } from "@/app/screens/onboarding/singaporeAreas";
import {
  buildAreaSearchResults,
  formatAddress,
  mapAreaSearchResult,
  matchAreas,
  nearestAreaName,
  placeSearchResult,
  placeTypeLabel,
  postalCodeAnchor,
} from "@/features/location/areaSearch";
import {
  lookupPostalCode,
  parseOneMapAddressResults,
  searchOneMapAddresses,
} from "@/lib/geo/oneMap";

const AREAS: SingaporeArea[] = [
  { id: "bedok", name: "Bedok", coordinate: { latitude: 1.324, longitude: 103.93 } },
  {
    id: "outram",
    name: "Outram",
    keywords: ["outram", "tanjong pagar"],
    coordinate: { latitude: 1.28, longitude: 103.84 },
  },
  { id: "bishan", name: "Bishan", coordinate: { latitude: 1.35, longitude: 103.848 } },
];

const areaFor = (coordinate: { latitude: number; longitude: number }) =>
  nearestAreaName(coordinate, AREAS);

test("areas match by prefix first, then by name or keyword, and need two characters", () => {
  assert.deepEqual(matchAreas("b", AREAS), []);
  assert.deepEqual(
    matchAreas("bi", AREAS).map((area) => area.id),
    ["bishan"],
  );
  assert.deepEqual(
    matchAreas("tanjong", AREAS).map((area) => area.id),
    ["outram"],
  );
});

test("malls and food centres come first and remember the place name", () => {
  const results = buildAreaSearchResults({
    query: "bedok",
    areas: AREAS,
    places: [
      {
        id: "b1",
        name: "Bedok Interchange Hawker Centre",
        buildingType: "hawker_centre",
        venueCount: 40,
        latitude: 1.325,
        longitude: 103.931,
      },
      { id: "no-pin", name: "Unpinned", venueCount: 2 },
    ],
    addresses: [],
    areaForCoordinate: areaFor,
  });
  assert.deepEqual(
    results.map((result) => result.kind),
    ["place", "area"],
  );
  assert.equal(results[0].placeName, "Bedok Interchange Hawker Centre");
  assert.equal(results[0].placeId, results[0].key.replace(/^place:/, ""), "the pick keeps its id");
  assert.equal(results[0].areaName, "Bedok");
  assert.match(results[0].subtitle, /Hawker centre · Bedok · 40 stalls/);
});

test("an address shows its area, once per area, never the street as the title", () => {
  const results = buildAreaSearchResults({
    query: "bishan st",
    areas: AREAS,
    places: [],
    addresses: [
      {
        postalCode: "570123",
        address: "123 BISHAN STREET 12 SINGAPORE 570123",
        coordinate: { latitude: 1.351, longitude: 103.849 },
      },
      {
        postalCode: "570124",
        address: "124 BISHAN STREET 12 SINGAPORE 570124",
        coordinate: { latitude: 1.352, longitude: 103.849 },
      },
    ],
    areaForCoordinate: areaFor,
  });
  assert.equal(results.length, 1);
  assert.equal(results[0].title, "Bishan");
  assert.equal(results[0].subtitle, "Area");
  assert.equal(results[0].placeName, undefined);
});

test("labels and addresses read naturally", () => {
  assert.equal(placeTypeLabel("food_court"), "Food court");
  assert.equal(placeTypeLabel(undefined), "Food place");
  assert.equal(formatAddress("1 KADAYANALLUR ST"), "1 Kadayanallur St");
  assert.equal(nearestAreaName({ latitude: 1.281, longitude: 103.841 }, AREAS), "Outram");
  assert.equal(nearestAreaName({ latitude: 1.3, longitude: 103.8 }, []), "Singapore");
});

test("OneMap address search parses Singapore results and skips short or failed lookups", async () => {
  const body = {
    results: [
      { ADDRESS: "1 MAXWELL ROAD", POSTAL: "069111", LATITUDE: "1.2803", LONGITUDE: "103.8447" },
      { ADDRESS: "SOMEWHERE ELSE", POSTAL: "000000", LATITUDE: "40.7", LONGITUDE: "-74" },
    ],
  };
  const parsed = parseOneMapAddressResults(body);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].address, "1 MAXWELL ROAD");
  assert.deepEqual(parseOneMapAddressResults(null), []);

  let calls = 0;
  const okFetch = (async () => {
    calls += 1;
    return { ok: true, json: async () => body } as Response;
  }) as typeof fetch;
  assert.deepEqual(await searchOneMapAddresses("ab", okFetch), []);
  assert.equal(calls, 0);
  assert.equal((await searchOneMapAddresses("maxwell", okFetch)).length, 1);
  const failedFetch = (async () => ({ ok: false }) as Response) as typeof fetch;
  assert.deepEqual(await searchOneMapAddresses("maxwell", failedFetch), []);
});

test("postal code lookup checks the code, reports an outage and parses a hit", async () => {
  await assert.rejects(() => lookupPostalCode("12"), /6-digit/);
  const down = (async () => ({ ok: false }) as Response) as typeof fetch;
  await assert.rejects(() => lookupPostalCode("069111", down), /unavailable/);
  const up = (async () =>
    ({
      ok: true,
      json: async () => ({
        results: [
          {
            ADDRESS: "1 KADAYANALLUR STREET",
            POSTAL: "069111",
            LATITUDE: "1.2803",
            LONGITUDE: "103.8447",
          },
        ],
      }),
    }) as Response) as typeof fetch;
  const hit = await lookupPostalCode("069111", up);
  assert.equal(hit?.postalCode, "069111");
});

test("a tapped map area uses the app's area name when one covers it", () => {
  const tapped = { latitude: 1.3237, longitude: 103.928 };
  const bedok = mapAreaSearchResult("Bedok", tapped, AREAS);
  assert.equal(bedok.areaName, "Bedok");
  assert.deepEqual(bedok.coordinate, AREAS[0].coordinate);
  // No app area for it: the planning area itself, at the tap.
  const changi = mapAreaSearchResult("Changi", { latitude: 1.36, longitude: 103.99 }, AREAS);
  assert.equal(changi.areaName, "Changi");
  assert.deepEqual(changi.coordinate, { latitude: 1.36, longitude: 103.99 });
});

test("a map dot becomes a place result, and needs a position", () => {
  const place = {
    id: "b1",
    name: "Bedok Interchange",
    venueCount: 40,
    buildingType: "hawker_centre",
  };
  assert.equal(placeSearchResult(place, areaFor), null);
  const result = placeSearchResult({ ...place, latitude: 1.325, longitude: 103.93 }, areaFor);
  assert.equal(result?.kind, "place");
  assert.equal(result?.placeName, "Bedok Interchange");
  assert.equal(result?.areaName, "Bedok");
});

test("a typed postal code finds its address, and plain text or an unknown code finds none", () => {
  const address = {
    postalCode: "069184",
    address: "1 KADAYANALLUR STREET MAXWELL FOOD CENTRE SINGAPORE 069184",
    coordinate: { latitude: 1.2804, longitude: 103.8448 },
  };
  assert.equal(postalCodeAnchor("069184", [address]), address);
  assert.equal(postalCodeAnchor(" 069184 ", [address]), address);
  assert.equal(postalCodeAnchor("069185", [address]), null);
  assert.equal(postalCodeAnchor("maxwell", [address]), null);
});

test("a building OneMap finds by name is offered as a place, once", () => {
  const coordinate = { latitude: 1.324, longitude: 103.93 };
  const results = buildAreaSearchResults({
    query: "gek poh",
    areas: AREAS,
    places: [],
    addresses: [
      {
        postalCode: "640762",
        address: "762 JURONG WEST STREET 75 GEK POH SHOPPING CENTRE SINGAPORE 640762",
        building: "GEK POH SHOPPING CENTRE",
        coordinate,
      },
      {
        postalCode: "640762",
        address: "762 JURONG WEST STREET 75 SINGAPORE 640762",
        building: "GEK POH SHOPPING CENTRE",
        coordinate,
      },
    ],
    areaForCoordinate: areaFor,
  });
  const places = results.filter((result) => result.kind === "place");
  assert.equal(places.length, 1);
  assert.equal(places[0].title, "Gek Poh Shopping Centre");
  assert.equal(places[0].placeName, "Gek Poh Shopping Centre");
  assert.equal(places[0].subtitle, "Place · Bedok");
});

test("MRT stations and landmarks resolve offline searches like Kent Ridge and NUS without duplicating areas", () => {
  const queenstownAreas: SingaporeArea[] = [
    ...AREAS,
    {
      id: "queenstown",
      name: "Queenstown",
      keywords: ["kent ridge", "nus"],
      coordinate: { latitude: 1.2942, longitude: 103.7861 },
    },
  ];
  const mrtStations = {
    bedok: [1.32407, 103.9294] as const,
    "bedok north": [1.3344, 103.91856] as const,
    "kent ridge": [1.2936, 103.78451] as const,
  };
  const landmarks = [
    {
      id: "landmark:nus-kent-ridge",
      name: "NUS (Kent Ridge)",
      subtitlePrefix: "Campus",
      keywords: ["nus", "kent ridge"],
      coordinate: { latitude: 1.2966, longitude: 103.7764 },
    },
  ];
  const areaForQ = (coordinate: { latitude: number; longitude: number }) =>
    nearestAreaName(coordinate, queenstownAreas);

  const kentRidge = buildAreaSearchResults({
    query: "Kent Ridge",
    areas: queenstownAreas,
    places: [],
    addresses: [],
    areaForCoordinate: areaForQ,
    landmarks,
    mrtStations,
  });
  assert.equal(kentRidge[0]?.title, "Kent Ridge");
  assert.equal(kentRidge[0]?.kind, "place");
  assert.equal(kentRidge[0]?.areaName, "Queenstown");
  assert.deepEqual(kentRidge[0]?.coordinate, { latitude: 1.2936, longitude: 103.78451 });
  assert.equal(kentRidge[0]?.subtitle, "MRT station · Queenstown");
  assert.ok(kentRidge.some((item) => item.title === "NUS (Kent Ridge)"));
  assert.ok(kentRidge.some((item) => item.title === "Queenstown" && item.kind === "area"));

  const nus = buildAreaSearchResults({
    query: "nus",
    areas: queenstownAreas,
    places: [],
    addresses: [],
    areaForCoordinate: areaForQ,
    landmarks,
    mrtStations,
  });
  assert.equal(nus[0]?.title, "NUS (Kent Ridge)");

  // Exact area match "Bedok" suppresses duplicate "Bedok" MRT while keeping "Bedok North".
  const bedok = buildAreaSearchResults({
    query: "bedok",
    areas: queenstownAreas,
    places: [],
    addresses: [],
    areaForCoordinate: areaForQ,
    landmarks,
    mrtStations,
  });
  assert.equal(bedok.filter((item) => item.title === "Bedok").length, 1);
  assert.ok(bedok.some((item) => item.title === "Bedok North"));
});
