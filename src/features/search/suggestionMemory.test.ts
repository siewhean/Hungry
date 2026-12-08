import assert from "node:assert/strict";
import test from "node:test";

import {
  SUGGESTION_MEMORY_MAX_AGE_MS,
  pruneAnswers,
  recallSuggestions,
  rememberAnswer,
  suggestionMatches,
  type RememberedAnswer,
} from "./suggestionMemory";
import type { CatalogSuggestion } from "@/lib/services/catalog";

const NOW = 1_800_000_000_000;
const food = (label: string): CatalogSuggestion => ({ kind: "food_type", label });
const stall = (label: string, venueId?: string): CatalogSuggestion => ({
  kind: "stall",
  label,
  venueId,
});

test("labels match the way catalog_suggest matches: the label or one of its words starts with the text", () => {
  assert.equal(suggestionMatches("Chicken Rice", "chick"), true);
  assert.equal(suggestionMatches("Hainanese Chicken Rice", "chick"), true);
  assert.equal(suggestionMatches("Hainanese Chicken Rice", "chicken r"), true);
  assert.equal(suggestionMatches("Mala Xiang Guo", "ang"), false, "not inside a word");
  assert.equal(suggestionMatches("Laksa", "  LAK "), true, "case and spaces do not matter");
  assert.equal(suggestionMatches("Laksa", ""), false);
});

test("an answer under the limit whose labels all match is complete; a cut-off or 'did you mean' one is not", () => {
  assert.equal(
    rememberAnswer("ch", [food("Chicken Rice"), stall("Char Kway Teow")], NOW).complete,
    true,
  );
  const eight = Array.from({ length: 8 }, (_, i) => food(`Chicken ${i}`));
  assert.equal(rememberAnswer("ch", eight, NOW).complete, false, "8 is the limit: more may exist");
  assert.equal(rememberAnswer("laska", [food("Laksa")], NOW).complete, false, "a spelling offer");
});

test("typing on narrows a complete answer on the phone, in the server's order, with no request needed", () => {
  const answers: Record<string, RememberedAnswer> = {
    ch: rememberAnswer(
      "ch",
      [food("Chicken Rice"), food("Char Kway Teow"), stall("Hainanese Chicken House", "v1")],
      NOW,
    ),
  };
  const recalled = recallSuggestions(answers, "chick", NOW + 1000);
  assert.deepEqual(
    recalled?.items.map((item) => item.label),
    ["Chicken Rice", "Hainanese Chicken House"],
  );
  assert.equal(recalled?.complete, true);
  // Labels that start with the text move ahead of word matches, like the server orders them.
  const reordered = recallSuggestions(
    {
      ch: rememberAnswer("ch", [stall("Hainanese Chicken House", "v1"), food("Chicken Rice")], NOW),
    },
    "chick",
    NOW,
  );
  assert.deepEqual(
    reordered?.items.map((item) => item.label),
    ["Chicken Rice", "Hainanese Chicken House"],
  );
});

test("an answer cut off at the limit still shows at once, but the server is asked too", () => {
  const eight = [food("Chicken Rice"), ...Array.from({ length: 7 }, (_, i) => food(`Char ${i}`))];
  const recalled = recallSuggestions({ ch: rememberAnswer("ch", eight, NOW) }, "chi", NOW);
  assert.deepEqual(
    recalled?.items.map((item) => item.label),
    ["Chicken Rice"],
  );
  assert.equal(recalled?.complete, false);
});

test("nothing left after narrowing means the server's spelling help is needed: not complete", () => {
  const recalled = recallSuggestions(
    { ch: rememberAnswer("ch", [food("Chicken Rice")], NOW) },
    "chx",
    NOW,
  );
  assert.deepEqual(recalled, { items: [], complete: false });
});

test("the exact answer wins, old answers are ignored, and popular food types help a first visit", () => {
  const answers: Record<string, RememberedAnswer> = {
    "": rememberAnswer("", [food("Chicken Rice"), food("Laksa")], NOW),
    lak: rememberAnswer("lak", [food("Laksa"), stall("Laksa King", "v9")], NOW),
    mee: {
      items: [food("Mee Pok")],
      complete: true,
      savedAt: NOW - SUGGESTION_MEMORY_MAX_AGE_MS - 1,
    },
  };
  assert.deepEqual(recallSuggestions(answers, "lak", NOW)?.items.length, 2);
  assert.equal(
    recallSuggestions(answers, "mee", NOW),
    undefined,
    "a 12-hour-old answer is not used",
  );
  assert.deepEqual(recallSuggestions(answers, "ch", NOW), {
    items: [food("Chicken Rice")],
    complete: false,
  });
  assert.equal(recallSuggestions(answers, "l", NOW), undefined, "under two characters");
});

test("pruning drops old answers and keeps the newest", () => {
  const answers: Record<string, RememberedAnswer> = {
    a1: { items: [], complete: true, savedAt: NOW - 3 },
    a2: { items: [], complete: true, savedAt: NOW - 2 },
    a3: { items: [], complete: true, savedAt: NOW - 1 },
    old: { items: [], complete: true, savedAt: NOW - SUGGESTION_MEMORY_MAX_AGE_MS - 1 },
  };
  assert.deepEqual(Object.keys(pruneAnswers(answers, NOW, 2)).sort(), ["a2", "a3"]);
});
