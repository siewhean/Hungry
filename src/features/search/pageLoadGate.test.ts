import assert from "node:assert/strict";
import test from "node:test";

import { createPageLoadGate } from "@/features/search/pageLoadGate";

test("a second call for the page already being read does not start another read", () => {
  const gate = createPageLoadGate();
  assert.equal(gate.tryStart(1, "page-2"), true);
  // The scroll handler and end-reached both fire for one scroll.
  assert.equal(gate.tryStart(1, "page-2"), false);
  assert.equal(gate.tryStart(1, "page-3"), false, "one next-page read at a time");
  gate.finish(1, "page-2", true);
  assert.equal(gate.tryStart(1, "page-3"), true);
});

test("a page that arrived is never read again, a failed one may be retried", () => {
  const gate = createPageLoadGate();
  assert.equal(gate.tryStart(1, "page-2"), true);
  gate.finish(1, "page-2", true);
  // A stale handler from the render before the new cursor landed still holds the old cursor.
  assert.equal(gate.tryStart(1, "page-2"), false);

  assert.equal(gate.tryStart(1, "page-3"), true);
  gate.finish(1, "page-3", false);
  assert.equal(gate.tryStart(1, "page-3"), true, "Retry after a failed page");
});

test("a new search forgets the old one's pages and in-flight read", () => {
  const gate = createPageLoadGate();
  assert.equal(gate.tryStart(1, "page-2"), true);
  // The query changed while page 2 of the old search was loading.
  assert.equal(gate.tryStart(2, "page-2"), true);
  // The old read ending does not free the new one.
  gate.finish(1, "page-2", true);
  assert.equal(gate.tryStart(2, "page-3"), false);
  gate.finish(2, "page-2", true);

  gate.reset();
  assert.equal(gate.tryStart(2, "page-2"), true, "a fresh first page starts over");
});
