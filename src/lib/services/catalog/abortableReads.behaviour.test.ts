// Typeahead reads can be called off. A read called off stops on the wire, is never cached or
// answered from a saved copy, and never takes the results page's shared read down with it.

import assert from "node:assert/strict";
import test, { before, beforeEach, mock } from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();

let service: typeof import("./index").catalogRawService;
let RequestAbortedError: typeof import("@/lib/services/requestAborted").RequestAbortedError;
/** The signal handed to each rpc that went out with one (undefined when it had none). */
let wireSignals: (AbortSignal | undefined)[] = [];

before(async () => {
  const client = await import("@/lib/services/supabase/client");
  client.setConfiguredDataSource("supabase");
  const catalog = await import("./index");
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
      (name: string, args?: Record<string, unknown>) => {
        const result = rpc(name, args);
        wireSignals.push(undefined);
        const index = wireSignals.length - 1;
        return Object.assign(result, {
          abortSignal(signal: AbortSignal) {
            wireSignals[index] = signal;
            return result;
          },
        });
      },
      { wrapped: true as const },
    );
  }
});

beforeEach(async () => {
  fake.rpcCalls.length = 0;
  fake.rpc = {};
  wireSignals = [];
  service.clearCache();
  (await import("@/lib/services/supabase/shareInFlight")).resetSharedReads();
});

const RELEASE = "9b1c3c56-6b7e-4c1c-9b7a-2f1f0a2b3c4d";
const dishPage = (name: string) => ({
  data: {
    items: [{ id: `dish-${name}`, venue_id: "venue-1", name }],
    next_cursor: null,
    release_id: RELEASE,
    match_count: 1,
    totals: { venues: 1, dishes: 1 },
  },
  error: null,
});

function gate<T>() {
  let open!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

/** Let the session check and the share settle so the rpc has gone out. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

const LAKSA = { query: "laksa" };

test("a typeahead read called off rejects at once, stops on the wire and caches nothing", async () => {
  const answer = gate<ReturnType<typeof dishPage>>();
  fake.rpc.catalog_raw_dishes_page = () => answer.promise;
  const controller = new AbortController();
  const read = service.listDishes(LAKSA, { signal: controller.signal });
  await settle();
  assert.equal(fake.callsTo("catalog_raw_dishes_page").length, 1);
  assert.ok(wireSignals[0], "the request went out with a signal");
  assert.equal(wireSignals[0]?.aborted, false);

  controller.abort();
  await assert.rejects(read, RequestAbortedError);
  assert.equal(wireSignals[0]?.aborted, true, "the request is cancelled on the wire");
  answer.open(dishPage("late"));

  // Neither the cache nor the in-flight share kept the cancelled read: the next one asks again.
  fake.rpc.catalog_raw_dishes_page = () => dishPage("fresh");
  const again = await service.listDishes(LAKSA);
  assert.equal(again.items[0]?.name, "fresh");
  assert.equal(fake.callsTo("catalog_raw_dishes_page").length, 2);
});

test("a read whose signal already fired sends nothing", async () => {
  fake.rpc.catalog_raw_dishes_page = () => dishPage("never");
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    service.listDishes(LAKSA, { signal: controller.signal }),
    RequestAbortedError,
  );
  await settle();
  assert.equal(fake.callsTo("catalog_raw_dishes_page").length, 0);
});

test("the results page that joined a typeahead read keeps its answer when the typeahead calls off", async () => {
  const answer = gate<ReturnType<typeof dishPage>>();
  fake.rpc.catalog_raw_dishes_page = () => answer.promise;
  const controller = new AbortController();
  const typeahead = service.listDishes(LAKSA, { signal: controller.signal });
  await settle();
  const resultsPage = service.listDishes(LAKSA);
  await settle();
  assert.equal(fake.callsTo("catalog_raw_dishes_page").length, 1, "the results page joined");

  controller.abort();
  await assert.rejects(typeahead, RequestAbortedError);
  assert.equal(wireSignals[0]?.aborted, false, "the shared request keeps going");

  answer.open(dishPage("laksa"));
  assert.equal((await resultsPage).items[0]?.name, "laksa");
  // And its answer is in the cache for the next read.
  assert.equal((await service.listDishes(LAKSA)).items[0]?.name, "laksa");
  assert.equal(fake.callsTo("catalog_raw_dishes_page").length, 1);
});

test("a typeahead read joining the results page's read never cancels it", async () => {
  const answer = gate<ReturnType<typeof dishPage>>();
  fake.rpc.catalog_raw_dishes_page = () => answer.promise;
  const resultsPage = service.listDishes(LAKSA);
  await settle();
  const controller = new AbortController();
  const typeahead = service.listDishes(LAKSA, { signal: controller.signal });
  controller.abort();
  await assert.rejects(typeahead, RequestAbortedError);
  answer.open(dishPage("laksa"));
  assert.equal((await resultsPage).items[0]?.name, "laksa");
  assert.equal(wireSignals[0], undefined, "a read nobody can call off goes out as before");
  assert.equal(fake.callsTo("catalog_raw_dishes_page").length, 1);
});

test("two typeahead reads share one request, cancelled only once both call off", async () => {
  const answer = gate<ReturnType<typeof dishPage>>();
  fake.rpc.catalog_raw_dishes_page = () => answer.promise;
  const first = new AbortController();
  const second = new AbortController();
  const one = service.listDishes(LAKSA, { signal: first.signal });
  await settle();
  const two = service.listDishes(LAKSA, { signal: second.signal });
  await settle();
  assert.equal(fake.callsTo("catalog_raw_dishes_page").length, 1);

  first.abort();
  await assert.rejects(one, RequestAbortedError);
  assert.equal(wireSignals[0]?.aborted, false, "the second caller still waits on it");
  second.abort();
  await assert.rejects(two, RequestAbortedError);
  assert.equal(wireSignals[0]?.aborted, true);
});

test("a cancelled read is never answered from the saved copy of an earlier read", async () => {
  fake.rpc.catalog_raw_dishes_page = () => dishPage("earlier");
  await service.listDishes(LAKSA);
  // Past the 60 s cache: only the saved copy is left.
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 120_000 });
  try {
    fake.rpc.catalog_raw_dishes_page = () => new Promise(() => undefined);
    const controller = new AbortController();
    const read = service.listDishes(LAKSA, { signal: controller.signal });
    await settle();
    controller.abort();
    await assert.rejects(read, RequestAbortedError);
  } finally {
    mock.timers.reset();
  }
});

test("a read that can be called off still retries a gateway hiccup once, never a timeout", async () => {
  let calls = 0;
  const gatewayFailure = { error: { message: "Bad gateway", code: "" }, status: 502 };
  fake.rpc.catalog_raw_dishes_page = () => {
    calls += 1;
    return calls === 1 ? gatewayFailure : dishPage("second try");
  };
  const page = await service.listDishes(LAKSA, { signal: new AbortController().signal });
  assert.equal(page.items[0]?.name, "second try");
  assert.equal(calls, 2);

  service.clearCache();
  calls = 0;
  fake.rpc.catalog_raw_dishes_page = () => {
    calls += 1;
    return { error: { message: "canceling statement due to statement timeout", code: "57014" } };
  };
  await assert.rejects(
    service.listDishes({ query: "mee" }, { signal: new AbortController().signal }),
  );
  assert.equal(calls, 1);
});
