// The first-letter read (catalog_first_letter_search, 20261218100000): what it sends, that an
// answer is kept a minute and shared, that it can be called off, and that a server without the
// function makes it answer null (no rows) once and then stop asking.

import assert from "node:assert/strict";
import test, { before, beforeEach, mock } from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();

let catalog: typeof import("./index");
let service: typeof import("./index").catalogRawService;
let RequestAbortedError: typeof import("@/lib/services/requestAborted").RequestAbortedError;

before(async () => {
  const client = await import("@/lib/services/supabase/client");
  client.setConfiguredDataSource("supabase");
  catalog = await import("./index");
  service = catalog.catalogRawService;
  RequestAbortedError = (await import("@/lib/services/requestAborted")).RequestAbortedError;
  // supabase-js builders take a signal with .abortSignal(); the fake's do not, so add it.
  for (const supabase of [client.getSupabaseClient(), client.getGuestSupabaseClient()]) {
    const target = supabase as unknown as {
      rpc: (name: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
    const rpc = target.rpc;
    if ((rpc as { wrapped?: true }).wrapped) continue;
    target.rpc = Object.assign(
      (name: string, args?: Record<string, unknown>) =>
        Object.assign(rpc(name, args), {
          abortSignal() {
            return this;
          },
        }),
      { wrapped: true as const },
    );
  }
});

beforeEach(async () => {
  fake.rpcCalls.length = 0;
  fake.rpc = {};
  service.clearCache();
  (await import("@/lib/services/supabase/shareInFlight")).resetSharedReads();
});

const RELEASE = "9b1c3c56-6b7e-4c1c-9b7a-2f1f0a2b3c4d";
const answer = (basis: "taste" | "popular" = "popular") => ({
  data: {
    release_id: RELEASE,
    prefix: "k",
    basis,
    dishes: [
      {
        id: "dish-kaya",
        venue_id: "venue-1",
        name: "Kway Teow Soup",
        venue_name: "Ah Seng",
        food_category: "Noodles",
        image_url: "https://example.com/kway.jpg",
        distance_meters: 420,
      },
    ],
    stalls: [{ id: "venue-2", name: "Kopi Corner", building_name: "Jurong West" }],
  },
  error: null,
});
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("sends the letters, the palate and the diet as the server expects, and maps the cards", async () => {
  fake.rpc.catalog_first_letter_search = () => answer("taste");
  const reply = await service.listFirstLetter({
    prefix: " K ",
    tasteVector: [3, 12, 4.04, 6, 7, -1],
    dietaryFlags: ["vegetarian", "halal", "halal"],
    coordinate: { latitude: 1.34, longitude: 103.7 },
  });
  const [call] = fake.callsTo("catalog_first_letter_search");
  assert.deepEqual(call?.args, {
    p_prefix: "k",
    p_user_vector: [3, 10, 4, 6, 7, 0],
    p_dietary_flags: ["halal", "vegetarian"],
    p_lat: 1.34,
    p_lng: 103.7,
    p_dish_limit: catalog.CATALOG_FIRST_LETTER_DISH_LIMIT,
    p_stall_limit: catalog.CATALOG_FIRST_LETTER_STALL_LIMIT,
  });
  assert.equal(reply?.basis, "taste");
  assert.equal(reply?.releaseId, RELEASE);
  assert.equal(reply?.dishes[0]?.name, "Kway Teow Soup");
  assert.equal(reply?.dishes[0]?.venueName, "Ah Seng");
  assert.equal(reply?.dishes[0]?.distanceMeters, 420);
  assert.equal(
    reply?.dishes[0]?.imageUrl,
    "https://example.com/kway.jpg",
    "server-filtered photo kept",
  );
  assert.equal(reply?.stalls[0]?.name, "Kopi Corner");
});

test("no palate is sent without six usable numbers, and the read is popular", async () => {
  fake.rpc.catalog_first_letter_search = () => answer();
  await service.listFirstLetter({ prefix: "k", tasteVector: [1, 2, 3] });
  assert.equal(fake.callsTo("catalog_first_letter_search")[0]?.args?.p_user_vector, null);
});

test("an answer is kept a minute, can be peeked without a request, and overlapping reads share one", async () => {
  fake.rpc.catalog_first_letter_search = () => answer();
  assert.equal(service.peekFirstLetter({ prefix: "k" }), null);
  const [first, second] = await Promise.all([
    service.listFirstLetter({ prefix: "k" }),
    service.listFirstLetter({ prefix: "K" }),
  ]);
  assert.equal(fake.callsTo("catalog_first_letter_search").length, 1);
  assert.equal(first, second);
  assert.equal(service.peekFirstLetter({ prefix: "k" }), first);
  await service.listFirstLetter({ prefix: "k" });
  assert.equal(fake.callsTo("catalog_first_letter_search").length, 1, "answered from the phone");

  mock.timers.enable({ apis: ["Date"], now: Date.now() + 61_000 });
  try {
    assert.equal(service.peekFirstLetter({ prefix: "k" }), null, "a minute later it is gone");
    await service.listFirstLetter({ prefix: "k" });
    assert.equal(fake.callsTo("catalog_first_letter_search").length, 2);
  } finally {
    mock.timers.reset();
  }
});

test("a read called off rejects and caches nothing", async () => {
  let open!: (value: ReturnType<typeof answer>) => void;
  fake.rpc.catalog_first_letter_search = () =>
    new Promise((resolve) => {
      open = resolve;
    });
  const controller = new AbortController();
  const read = service.listFirstLetter({ prefix: "c" }, { signal: controller.signal });
  await settle();
  controller.abort();
  await assert.rejects(read, RequestAbortedError);
  open(answer());
  await settle();
  assert.equal(service.peekFirstLetter({ prefix: "c" }), null);
});

test("a server without the function answers null once, then nothing is sent again", async () => {
  fake.rpc.catalog_first_letter_search = () => ({
    data: null,
    error: {
      code: "PGRST202",
      message:
        "Could not find the function public.catalog_first_letter_search(p_dietary_flags, p_dish_limit, p_lat, p_lng, p_prefix, p_stall_limit, p_user_vector) in the schema cache",
    },
  });
  assert.equal(await service.listFirstLetter({ prefix: "k" }), null);
  assert.equal(await service.listFirstLetter({ prefix: "a" }), null);
  assert.equal(fake.callsTo("catalog_first_letter_search").length, 1);
  service.clearCache();
  fake.rpc.catalog_first_letter_search = () => answer();
  assert.ok(await service.listFirstLetter({ prefix: "k" }), "asks again after a cache reset");
});

test("other failures are thrown, so the caller can report them", async () => {
  fake.rpc.catalog_first_letter_search = () => ({
    data: null,
    error: { message: "canceling statement due to statement timeout", code: "57014" },
  });
  await assert.rejects(service.listFirstLetter({ prefix: "k" }));
});

test("missing-function errors are told apart from other failures", () => {
  assert.equal(catalog.isMissingCatalogRpcError({ code: "PGRST202", message: "x" }), true);
  assert.equal(
    catalog.isMissingCatalogRpcError({
      code: "42883",
      message: "function public.catalog_first_letter_search(text) does not exist",
    }),
    true,
  );
  assert.equal(catalog.isMissingCatalogRpcError({ code: "57014", message: "timeout" }), false);
  assert.equal(catalog.isMissingCatalogRpcError(new Error("network down")), false);
});

test("nothing is asked for empty text", async () => {
  fake.rpc.catalog_first_letter_search = () => answer();
  assert.equal(await service.listFirstLetter({ prefix: "  " }), null);
  assert.equal(fake.callsTo("catalog_first_letter_search").length, 0);
});
