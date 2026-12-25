// Search shows dishes without waiting for their taste vectors, which come from a second request.
// The real catalogue service runs against a fake supabase-js client.
// Run with `npm run test:render src/app/screens/search/searchTasteVectors.render.test.tsx`.

import assert from "node:assert/strict";
import { act, createElement } from "react";
import test, { afterEach, before, beforeEach } from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();

type Imports = {
  catalog: typeof import("@/lib/services/catalog");
  SearchResultsScreen: typeof import("./SearchResultsScreen").SearchResultsScreen;
  provider: typeof import("@/lib/services/serviceProvider");
  resetSharedReads: typeof import("@/lib/services/supabase/shareInFlight").resetSharedReads;
  renderKit: typeof import("@/test/render");
  sessions: typeof import("@/test/render/sessions");
  typeahead: typeof import("@/features/search/useTypeaheadMatches");
  useFeedFeedbackStore: typeof import("@/store/useFeedFeedbackStore").useFeedFeedbackStore;
  useProfileStore: typeof import("@/store/useProfileStore").useProfileStore;
  useSessionStore: typeof import("@/store/useSessionStore").useSessionStore;
};
let m: Imports;

before(async () => {
  m = {
    catalog: await import("@/lib/services/catalog"),
    SearchResultsScreen: (await import("./SearchResultsScreen")).SearchResultsScreen,
    provider: await import("@/lib/services/serviceProvider"),
    resetSharedReads: (await import("@/lib/services/supabase/shareInFlight")).resetSharedReads,
    renderKit: await import("@/test/render"),
    sessions: await import("@/test/render/sessions"),
    typeahead: await import("@/features/search/useTypeaheadMatches"),
    useFeedFeedbackStore: (await import("@/store/useFeedFeedbackStore")).useFeedFeedbackStore,
    useProfileStore: (await import("@/store/useProfileStore")).useProfileStore,
    useSessionStore: (await import("@/store/useSessionStore")).useSessionStore,
  };
});

const SPICY = { sweet: 0, spicy: 10, sour: 5, salty: 5, rich: 5, aromatic: 5 };
const SWEET = { sweet: 10, spicy: 0, sour: 5, salty: 5, rich: 5, aromatic: 5 };
const VECTORS = "get_dish_taste_vectors_batch";
const NAMES = ["Alpha Laksa", "Bravo Laksa", "Charlie Laksa", "Delta Laksa", "Echo Laksa"];
/** Echo, last by relevance, is the one a spicy palate likes. */
const RANKED_BY_TASTE = [
  "Alpha Laksa",
  "Bravo Laksa",
  "Charlie Laksa",
  "Echo Laksa",
  "Delta Laksa",
];

const vectorRows = () => ({
  data: NAMES.map((_, index) => ({
    dish_id: `dish-${index}`,
    ...(index === 4 ? SPICY : SWEET),
    confidence: 0.9,
  })),
  error: null,
});

let answerVectors: (value: unknown) => void;

beforeEach(async () => {
  await m.sessions.enterScenario("user");
  m.provider.setSupabaseServiceProvider();
  m.provider.getCatalogRawService().clearCache();
  m.resetSharedReads();
  m.useSessionStore.setState({
    isAuthenticated: true,
    authDataSource: "supabase",
    authenticatedUserId: "11111111-1111-4111-8111-111111111111",
    hasSkippedTasteQuiz: false,
  } as never);
  fake.rpcCalls.length = 0;
  fake.rpc = {
    catalog_raw_dishes_page: () => ({
      data: {
        items: NAMES.map((name, index) => ({
          id: `dish-${index}`,
          venue_id: `venue-${index}`,
          name,
          venue_name: `Stall ${index}`,
          price: 5,
        })),
        next_cursor: null,
        release_id: "9b1c3c56-6b7e-4c1c-9b7a-2f1f0a2b3c4d",
        match_count: NAMES.length,
        totals: { venues: 3, dishes: 3 },
      },
      error: null,
    }),
    [VECTORS]: () =>
      new Promise((resolve) => {
        answerVectors = resolve as (value: unknown) => void;
      }) as never,
  };
});

afterEach(async () => {
  await m.renderKit.cleanup();
  await m.renderKit.settle();
  m.provider.setMockServiceProvider();
});

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

const NEUTRAL = { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 };
/** Without a palate the diner skipped the taste quiz and has taught the app nothing yet. */
function setPalate(tasteVector: typeof SPICY | undefined) {
  m.useProfileStore.setState((state) => ({
    profile: {
      ...state.profile,
      tasteVector: tasteVector ?? NEUTRAL,
      ...(tasteVector ? {} : { recommendationSignals: undefined }),
    },
    tasteInteractionEvents: [],
    tasteClusters: [],
  }));
  if (!tasteVector) m.useSessionStore.setState({ hasSkippedTasteQuiz: true });
}

async function openResults(params: Record<string, unknown> = {}) {
  const view = await m.renderKit.render(createElement(m.SearchResultsScreen), {
    route: { params: { browseMode: "dishes", initialQuery: "laksa", ...params } },
  });
  await wait(400);
  return view;
}

const shownOrder = (text: string) =>
  NAMES.filter((name) => text.includes(name)).sort((a, b) => text.indexOf(a) - text.indexOf(b));

test("results show before their taste vectors, and nothing moves when the vectors land", async () => {
  setPalate(undefined);
  const view = await openResults();
  assert.deepEqual(
    shownOrder(view.text()),
    NAMES,
    "shown while the vectors are still on their way",
  );
  assert.equal(fake.callsTo(VECTORS).length, 1);

  await act(async () => answerVectors(vectorRows()));
  await view.settle();
  assert.deepEqual(shownOrder(view.text()), NAMES);

  // A tap still teaches the taste profile with the dish's own vector.
  await view.press(view.findByLabel(/^Echo Laksa,/));
  const intent = m.useFeedFeedbackStore
    .getState()
    .sessionIntents.find(({ source }) => source === "search_click");
  assert.deepEqual(intent?.tasteVector, SPICY);
});

test("results stay up when the taste vectors cannot be read", async () => {
  setPalate(undefined);
  const view = await openResults();
  await act(async () => answerVectors({ data: null, error: { message: "network failed" } }));
  await view.settle();
  assert.deepEqual(shownOrder(view.text()), NAMES);
  assert.doesNotMatch(view.text(), /Could not|try again/i);
});

test("Best match for a diner with a palate still waits, so its order never changes on screen", async () => {
  setPalate(SPICY);
  const view = await openResults();
  assert.deepEqual(shownOrder(view.text()), [], "not shown in an order that is about to change");
  await act(async () => answerVectors(vectorRows()));
  await view.settle();
  assert.deepEqual(shownOrder(view.text()), RANKED_BY_TASTE);
  assert.equal(fake.callsTo(VECTORS).length, 1);
});

test("a palate does not hold up an order it plays no part in", async () => {
  setPalate(SPICY);
  const view = await openResults({ initialSort: "price" });
  assert.deepEqual(shownOrder(view.text()), NAMES);
});

test("suggestions show before the vectors, and opening the results sends nothing again", async () => {
  setPalate(SPICY);
  let matches: { status: string; dishes: { name: string }[] } | undefined;
  function Probe({ enabled }: { enabled: boolean }) {
    matches = m.typeahead.useTypeaheadMatches("laksa", enabled);
    return null;
  }
  const typing = await m.renderKit.render(createElement(Probe, { enabled: true }));
  await wait(m.typeahead.TYPEAHEAD_DEBOUNCE_MS + 100);
  assert.equal(matches?.status, "ready");
  assert.deepEqual(
    matches?.dishes.map(({ name }) => name),
    NAMES.slice(0, m.typeahead.TYPEAHEAD_DISH_LIMIT),
  );
  assert.equal(fake.callsTo(VECTORS).length, 1, "warmed for the results page");

  await typing.unmount();
  const view = await openResults();
  await act(async () => answerVectors(vectorRows()));
  await view.settle();
  assert.deepEqual(shownOrder(view.text()), RANKED_BY_TASTE);
  assert.equal(fake.callsTo("catalog_raw_dishes_page").length, 1);
  assert.equal(fake.callsTo(VECTORS).length, 1);
});

test("a caller that ranks by taste gets the vectors with the page; one page asks once", async () => {
  const service = m.provider.getCatalogRawService();
  const early = await service.listDishes({ query: "laksa" }, { tasteVectors: "later" });
  assert.equal(early.items[0]!.tasteVector, undefined);
  let finished = 0;
  const reads = [1, 2].map(async () => {
    const page = await service.listDishes({ query: "laksa" });
    finished += 1;
    return page;
  });
  await wait(20);
  assert.equal(finished, 0, "still waiting for them");
  answerVectors(vectorRows());
  const [ranked, again] = await Promise.all(reads);
  assert.deepEqual(ranked!.items[4]!.tasteVector, SPICY);
  assert.equal(again, ranked);
  assert.equal(await m.catalog.withDishTasteVectors(early), ranked);
  assert.equal(fake.callsTo("catalog_raw_dishes_page").length, 1);
  assert.equal(fake.callsTo(VECTORS).length, 1);
});
