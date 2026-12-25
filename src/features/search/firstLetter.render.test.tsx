// useFirstLetterMatches rendered on its own: one or two letters are answered by the first-letter
// read after a short pause, an answer already on the phone shows at once, typing on keeps the
// rows that still fit, a read for text typed past is called off, and an old server shows nothing.
// Run with `node scripts/test-render.mjs src/features/search/firstLetter.render.test.tsx`.

import assert from "node:assert/strict";
import { act, createElement } from "react";
import test, { afterEach } from "node:test";

import { FIRST_LETTER_DEBOUNCE_MS } from "@/features/search/firstLetter";
import {
  useFirstLetterMatches,
  type FirstLetterMatches,
} from "@/features/search/useFirstLetterMatches";
import type {
  CatalogFirstLetterAnswer,
  CatalogFirstLetterRequest,
  CatalogRawDishCard,
  CatalogRawVenueCard,
} from "@/lib/services/catalog";
import { RequestAbortedError } from "@/lib/services/requestAborted";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { useSessionStore } from "@/store/useSessionStore";
import { cleanup, render } from "@/test/render";

type Service = ReturnType<typeof getCatalogRawService>;
let restore: (() => void) | undefined;

afterEach(async () => {
  await cleanup();
  restore?.();
  restore = undefined;
});

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

function stubCatalog(overrides: Partial<Service>) {
  const service = getCatalogRawService();
  const originals = Object.fromEntries(
    Object.keys(overrides).map((key) => [key, service[key as keyof Service]]),
  );
  Object.assign(service, overrides);
  restore = () => Object.assign(service, originals);
}

const dish = (name: string, extra: Partial<CatalogRawDishCard> = {}) =>
  ({
    id: name,
    venueId: `stall-${name}`,
    name,
    venueName: "Ah Seng",
    ...extra,
  }) as CatalogRawDishCard;
const stall = (name: string) => ({ id: name, name }) as CatalogRawVenueCard;

function answerFor(prefix: string): CatalogFirstLetterAnswer {
  return {
    releaseId: "release-1",
    prefix,
    basis: "popular",
    dishes: [dish("Chendol"), dish("Chicken Rice"), dish("Carrot Cake"), dish("Char Siew Rice")],
    stalls: [stall("Chang Ji"), stall("Coffee Hub")],
  };
}

function Probe({
  query,
  enabled = true,
  onChange = () => undefined,
}: {
  query: string;
  enabled?: boolean;
  onChange?: (matches: FirstLetterMatches) => void;
}) {
  const matches = useFirstLetterMatches(query, enabled);
  onChange(matches);
  return createElement(
    "span",
    null,
    `${matches.status}:${matches.dishes.map((item) => item.name).join(",")}:${matches.stalls.length}`,
  );
}

test("one letter is read after a short pause; meals come first", async () => {
  const asked: CatalogFirstLetterRequest[] = [];
  stubCatalog({
    listFirstLetter: async (request) => {
      asked.push(request);
      return answerFor(request.prefix);
    },
    peekFirstLetter: () => null,
  });
  const view = await render(createElement(Probe, { query: "C" }));
  assert.match(view.text(), /^loading/);
  await wait(FIRST_LETTER_DEBOUNCE_MS - 100);
  assert.equal(asked.length, 0, "still inside the pause");
  await wait(200);
  assert.equal(asked.length, 1);
  assert.equal(asked[0]?.prefix, "c");
  assert.equal(
    view.text(),
    "ready:Chicken Rice,Carrot Cake,Char Siew Rice,Chendol:2",
    "the dessert goes after the meals",
  );
});

test("three letters, no letters, or a disabled hook ask for nothing", async () => {
  let calls = 0;
  stubCatalog({
    listFirstLetter: async (request) => {
      calls += 1;
      return answerFor(request.prefix);
    },
    peekFirstLetter: () => null,
  });
  const view = await render(createElement(Probe, { query: "chi" }));
  await wait(400);
  assert.match(view.text(), /^idle/);
  await view.rerender(createElement(Probe, { query: "" }));
  await wait(400);
  await view.rerender(createElement(Probe, { query: "c", enabled: false }));
  await wait(400);
  assert.match(view.text(), /^idle/);
  assert.equal(calls, 0);
});

test("an answer the catalogue holds shows at once, with no pause and no request", async () => {
  let calls = 0;
  stubCatalog({
    listFirstLetter: async (request) => {
      calls += 1;
      return answerFor(request.prefix);
    },
    peekFirstLetter: (request) => (request.prefix === "c" ? answerFor("c") : null),
  });
  const view = await render(createElement(Probe, { query: "c" }));
  assert.match(view.text(), /^ready:Chicken Rice/);
  await wait(400);
  assert.equal(calls, 0);
});

test("typing on from one letter keeps the rows that still fit, marked, until the answer lands", async () => {
  stubCatalog({
    listFirstLetter: async (request) =>
      request.prefix === "ch"
        ? { ...answerFor("ch"), dishes: [dish("Chilli Crab")], stalls: [] }
        : answerFor(request.prefix),
    peekFirstLetter: () => null,
  });
  const view = await render(createElement(Probe, { query: "c" }));
  await wait(300);
  await view.rerender(createElement(Probe, { query: "ch" }));
  assert.equal(view.text(), "refining:Chicken Rice,Char Siew Rice,Chendol:1");
  await wait(300);
  assert.equal(view.text(), "ready:Chilli Crab:0");
});

test("a read for text typed past is called off and never reported", async () => {
  const errors: unknown[] = [];
  const original = console.error;
  const globals = globalThis as { __DEV__?: boolean };
  const previousDev = globals.__DEV__;
  globals.__DEV__ = true;
  console.error = (...args: unknown[]) => {
    if (args[0] === "[reportError]") errors.push(args[1]);
  };
  const signals: AbortSignal[] = [];
  try {
    stubCatalog({
      listFirstLetter: async (request, options) => {
        if (options?.signal) signals.push(options.signal);
        if (request.prefix === "k") {
          return new Promise<never>((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () => reject(new RequestAbortedError()));
          });
        }
        return answerFor(request.prefix);
      },
      peekFirstLetter: () => null,
    });
    const view = await render(createElement(Probe, { query: "k" }));
    await wait(300);
    assert.equal(signals.length, 1);
    await view.rerender(createElement(Probe, { query: "c" }));
    assert.equal(signals[0]?.aborted, true, "the old read is called off at once");
    await wait(300);
    assert.match(view.text(), /^ready:Chicken Rice/);
    assert.deepEqual(errors, []);
  } finally {
    console.error = original;
    globals.__DEV__ = previousDev;
  }
});

test("a server without the read shows nothing and is not asked again this visit", async () => {
  let calls = 0;
  stubCatalog({
    listFirstLetter: async () => {
      calls += 1;
      return null;
    },
    peekFirstLetter: () => null,
  });
  const view = await render(createElement(Probe, { query: "c" }));
  await wait(300);
  assert.equal(view.text(), "unavailable::0");
  await view.rerender(createElement(Probe, { query: "k" }));
  assert.equal(view.text(), "unavailable::0", "no loading row either");
  await wait(300);
  assert.equal(calls, 1);
});

test("a failed read shows no rows and is reported once", async () => {
  const errors: unknown[] = [];
  const original = console.error;
  const globals = globalThis as { __DEV__?: boolean };
  const previousDev = globals.__DEV__;
  globals.__DEV__ = true;
  console.error = (...args: unknown[]) => {
    if (args[0] === "[reportError]") errors.push(args[1]);
  };
  try {
    stubCatalog({
      listFirstLetter: async () => {
        throw new Error("down");
      },
      peekFirstLetter: () => null,
    });
    const view = await render(createElement(Probe, { query: "c" }));
    await wait(300);
    assert.equal(view.text(), "error::0");
    assert.deepEqual(
      errors.map((error) => (error as Error).message),
      ["down"],
    );
  } finally {
    console.error = original;
    globals.__DEV__ = previousDev;
  }
});

test("guests send no palate and no diet: they get what is popular", async () => {
  const asked: CatalogFirstLetterRequest[] = [];
  const previous = useSessionStore.getState().isAuthenticated;
  useSessionStore.setState({ isAuthenticated: false });
  try {
    stubCatalog({
      listFirstLetter: async (request) => {
        asked.push(request);
        return answerFor(request.prefix);
      },
      peekFirstLetter: () => null,
    });
    await render(createElement(Probe, { query: "c" }));
    await wait(300);
    assert.equal(asked[0]?.tasteVector, undefined);
    assert.deepEqual(asked[0]?.dietaryFlags, []);
  } finally {
    useSessionStore.setState({ isAuthenticated: previous });
  }
});
