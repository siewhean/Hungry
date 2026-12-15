import assert from "node:assert/strict";
import Module from "node:module";
import test from "node:test";
import { installFakeSupabase } from "@/test/supabase/appClient";
import { dishes } from "@/lib/services/mock/data";
import { createRootLinking } from "@/app/navigation/linking";

const { fake } = installFakeSupabase();

test("paired links and full detail pages share a single approved selection", async (t) => {
  const { setServiceProvider, getServiceProvider } = await import("../serviceProvider");
  const provider = getServiceProvider();
  const previous = process.env.EXPO_PUBLIC_ORACLE_PHONE;
  const modules = Module as unknown as { _load: (name: string, ...args: unknown[]) => unknown };
  const original = modules._load;
  const fetchBefore = globalThis.fetch;
  t.after(() => {
    modules._load = original;
    globalThis.fetch = fetchBefore;
    if (previous === undefined) delete process.env.EXPO_PUBLIC_ORACLE_PHONE;
    else process.env.EXPO_PUBLIC_ORACLE_PHONE = previous;
    setServiceProvider(provider);
  });
  setServiceProvider({ ...provider, mode: "supabase" });
  const link = createRootLinking("exp://127.0.0.1:8081/--/");
  const name = (path: string) => link.getStateFromPath(path)?.routes.at(-1)?.name;
  const fixture = dishes[0];
  const dishId = "dsh-" + fixture.id;
  const venueId = "ven-" + fixture.venueId;
  delete process.env.EXPO_PUBLIC_ORACLE_PHONE;
  assert.equal(name("dish/" + dishId), "CatalogRawDetail");
  process.env.EXPO_PUBLIC_ORACLE_PHONE = "1";
  assert.equal(name("dish/" + dishId), "DishDetail");
  assert.equal(name("venue/" + venueId), "StallDetail");
  assert.equal(name("catalog/venue/" + venueId), "CatalogRawDetail");
  modules._load = function (name, ...args) {
    if (name === "expo-file-system") return { Paths: { cache: "" }, File: class {} };
    if (name === "expo-secure-store")
      return {
        getItemAsync: async () =>
          JSON.stringify({
            url: "https://api.usehungry.com/hungry-phone",
            expires: Date.now() / 1000 + 120,
            token: "a".repeat(48),
          }),
      };
    return original.call(this, name, ...args);
  };
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++;
    assert.equal(
      url,
      "https://api.usehungry.com/hungry-phone/v1/" + (calls === 3 ? "nearby" : "detail"),
    );
    if (calls === 1) assert.deepEqual(JSON.parse(String(init?.body)), { dishId });
    return Response.json({
      source: "HUNGRYDB",
      asOf: Date.now() / 1000,
      items: [
        {
          dish_id: dishId,
          venue_id: venueId,
          building_id: fixture.buildingId,
          name: fixture.name,
          venue_name: fixture.venueName,
          price: fixture.price,
          dietary_flags: calls === 3 ? ["beef_free"] : fixture.dietaryFlags,
          taste_vector: fixture.tasteVector,
          lat: 1.33,
          lng: 103.7,
        },
      ],
    });
  };
  const { supabaseService } = await import("./supabaseService");
  const { withPhoneDetails } = await import("./supabaseRepository");
  const service = withPhoneDetails({
    ...supabaseService.discovery,
    getDishDisplayFacts: async () => ({ savedCount: 3, tasteVerified: true }),
  });
  const dish = await service.getDishDetail?.(dishId);
  assert.equal(dish?.tasteConfidence, 0.3);
  assert.equal(dish?.price, fixture.price);
  const facts = await service.getDishDisplayFacts?.(dishId);
  assert.equal(facts?.tasteVerified, false);
  assert.equal(facts?.savedCount, 3);
  assert.equal((await service.getStallHeader?.(venueId))?.name, fixture.venueName);
  assert.equal((await service.getStallLegacyMenuPage?.(venueId))?.isSelection, true);
  assert.equal((await service.listStallMenuPage?.(venueId))?.dishes[0].id, dishId);
  assert.equal(calls, 1);
  await assert.rejects(service.getStallHeader!("ven-mismatch"), /Mismatched venue/);
  const { listDiscoveryFeedByLocationViaRpc, enrichDiscoveryFeedViaRpc } =
    await import("./supabaseRepository");
  const feed = await listDiscoveryFeedByLocationViaRpc({ lat: 1.33, lng: 103.7 });
  assert.equal(feed.needsEnrichment, false);
  assert.deepEqual((await enrichDiscoveryFeedViaRpc(feed)).results[0].dish.dietaryFlags, [
    "beef_free",
  ]);
  assert.equal(fake.rpcCalls.length, 0);
});
