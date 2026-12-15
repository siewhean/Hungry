import assert from "node:assert/strict";
import Module from "node:module";
import test from "node:test";
import { dishes } from "./mock/data";
import { phoneDetail, phoneDishes } from "./oraclePhone";

test("phone enrolment pins the host, persists only in device storage and rejects stale snapshots", async (t) => {
  const url = "https://api.usehungry.com/hungry-phone";
  const config = { url, expires: Date.now() / 1000 + 120, token: "a".repeat(48) };
  let incoming: string | null = JSON.stringify({ ...config, url: url + ".invalid" });
  let stored: string | null = null;
  let requests = 0;
  let stale = false;
  let age = 0;
  let expireInFlight = false;
  const modules = Module as unknown as { _load: (name: string, ...args: unknown[]) => unknown };
  const original = modules._load;
  const fetchBefore = globalThis.fetch;
  t.after(() => {
    modules._load = original;
    globalThis.fetch = fetchBefore;
  });
  modules._load = function (name, ...args) {
    if (name === "expo-file-system")
      return {
        Paths: { cache: "" },
        File: class {
          get exists() {
            return incoming !== null;
          }
          async text() {
            return incoming;
          }
          delete() {
            incoming = null;
          }
        },
      };
    if (name === "expo-secure-store")
      return {
        WHEN_UNLOCKED_THIS_DEVICE_ONLY: "device",
        getItemAsync: async () => stored,
        setItemAsync: async (_: string, value: string, options: { keychainAccessible: string }) => {
          assert.equal(options.keychainAccessible, "device");
          stored = value;
        },
      };
    return original.call(this, name, ...args);
  };
  globalThis.fetch = async (path, init) => {
    requests++;
    const detail = "dishId" in JSON.parse(String(init?.body));
    assert.equal(path, url + (detail ? "/v1/detail" : "/v1/nearby"));
    if (expireInFlight) t.mock.method(Date, "now", () => config.expires * 1000);
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer " + config.token);
    const dish = dishes[0];
    return Response.json({
      source: "HUNGRYDB",
      items: [
        {
          dish_id: dish.id,
          venue_id: dish.venueId,
          venue_name: dish.venueName,
          building_id: dish.buildingId,
          name: dish.name,
          price: dish.price,
          dietary_flags: dish.dietaryFlags,
          lat: 1.33,
          lng: 103.7,
        },
      ],
      asOf: Date.now() / 1000 - (stale ? 700 : age),
    });
  };
  const read = (lat = 1.33) => phoneDishes(lat, 103.7, 1000);
  await assert.rejects(read(), /pairing/);
  assert.equal(requests, 0);
  incoming = JSON.stringify(config);
  const [home, , jitter] = await Promise.all([read(), read(), read(1.3311)]);
  assert.equal(home[0].distance_meters, 0);
  assert.equal(jitter[0].distance_meters, 122);
  assert.deepEqual(await phoneDishes(1.3311, 103.7, 100), []);
  assert.equal((await phoneDishes(1.3311, 103.7, 500)).length, 1);
  assert.equal(requests, 1);
  assert.equal(incoming, null);
  assert.equal(stored, JSON.stringify(config));
  stale = true;
  await assert.rejects(read(1.34), /Invalid phone catalogue/);
  stale = false;
  await read(1.34);
  assert.equal(requests, 3);
  age = 599;
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  await read(1.35);
  t.mock.method(Date, "now", () => now + 2000);
  await assert.rejects(read(1.35), /Expired phone catalogue/);
  assert.equal(requests, 4);
  age = 0;
  await read(1.33);
  await read(1.332);
  assert.equal(requests, 5, "reuse within one cell");
  await read(1.333);
  assert.equal(requests, 6, "jitter must not move the anchor");
  t.mock.method(Date, "now", () => now + 33000);
  await read(1.333);
  assert.equal(requests, 7, "the 30 second TTL still applies");
  t.mock.method(Date, "now", () => now + 110000);
  await read(1.333);
  t.mock.method(Date, "now", () => now + 121000);
  await assert.rejects(read(1.333), /pairing expired/);
  assert.equal(requests, 8);

  const flag = process.env.EXPO_PUBLIC_ORACLE_PHONE;
  t.after(() => {
    if (flag === undefined) delete process.env.EXPO_PUBLIC_ORACLE_PHONE;
    else process.env.EXPO_PUBLIC_ORACLE_PHONE = flag;
  });
  process.env.EXPO_PUBLIC_ORACLE_PHONE = "1";
  t.mock.method(Date, "now", () => config.expires * 1000 - 1000);
  const input = { dishId: dishes[0].id };
  const [detail] = await phoneDetail(input);
  assert.equal(detail.snapshotExpiresAt, config.expires * 1000);
  expireInFlight = true;
  await assert.rejects(phoneDetail(input), /pairing expired/);
});
