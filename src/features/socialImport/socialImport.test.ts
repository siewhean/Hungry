import assert from "node:assert/strict";
import test from "node:test";
import { resolveFeatureFlags } from "@/constants/featureFlags";
import {
  emptyLedger,
  expireDrafts,
  finishDraft,
  initialDraft,
  makeRoom,
  MAX_LOCAL_IMPORTS,
  projectImports,
} from "./draftLedger";
import { normalizeImportUrl, parseImportContent } from "./source";
import type { SocialImportRecord } from "./types";

test("incoming links are opt-in on staging and the inbox can stay readable when intake is off", () => {
  const enabled = { EXPO_PUBLIC_ENABLE_SHARE_IMPORTS: "1" };
  assert.equal(resolveFeatureFlags("production", undefined, enabled).socialImportEnabled, false);
  assert.equal(resolveFeatureFlags("staging", undefined, {}).socialImportEnabled, false);
  assert.equal(resolveFeatureFlags("staging", undefined, enabled).socialImportIntakeEnabled, true);
  const readOnly = resolveFeatureFlags("staging", undefined, {
    EXPO_PUBLIC_ENABLE_SHARE_IMPORT_INBOX: "1",
  });
  assert.equal(readOnly.socialImportEnabled, true);
  assert.equal(readOnly.socialImportIntakeEnabled, false);
});

test("normalizes common share formats locally and preserves unknown URL semantics", () => {
  assert.deepEqual(
    parseImportContent("Claypot rice https://www.instagram.com/reel/AbC/?igsh=tracking"),
    {
      sourceUrl: "https://www.instagram.com/reel/AbC/",
      note: "Claypot rice",
    },
  );
  assert.equal(
    normalizeImportUrl("https://youtu.be/SomeID?si=test"),
    "https://www.youtube.com/watch?v=SomeID",
  );
  assert.equal(
    normalizeImportUrl("https://www.youtube.com/shorts/SomeID"),
    "https://www.youtube.com/watch?v=SomeID",
  );
  assert.equal(
    normalizeImportUrl("https://vm.tiktok.com/Zabc/?_t=123"),
    "https://vm.tiktok.com/Zabc/",
  );
  assert.equal(
    normalizeImportUrl("https://Example.com/Post?q=a=b&q=%26#part/one"),
    "https://example.com/Post?q=a=b&q=%26#part/one",
  );
  assert.deepEqual(parseImportContent("Try the laksa"), { sourceUrl: null, note: "Try the laksa" });
});

test("declines insecure links and credentials before local/cloud storage", () => {
  for (const value of [
    "http://example.com/p",
    "https://name:password@example.com/p",
    "https://127.0.0.1/p",
    "https://example.local/p",
    "https://example.com:8000/p",
    "https://example.com/?%74oken=secret",
    "https://example.com/#access_token=secret",
    "https://example.com/?sig=secret",
  ]) {
    assert.throws(() => normalizeImportUrl(value), /public HTTPS/);
  }
});

const content = { sourceUrl: "https://example.com/post", note: "private note" };
const accepted: SocialImportRecord = {
  ...content,
  id: "cloud-id",
  localId: "prior-device-id",
  createdAt: "2026-11-27T00:00:00Z",
  revision: 1,
  venueId: "oil-rice",
  dishId: "claypot",
  venueName: "Rice Stall",
  dishName: "Claypot Rice",
  pending: false,
};

test("drafts and pop-up previews are scoped to their owner; unclaimed data yields only a count", () => {
  const first = initialDraft("first", "account-a", content, 1000, true);
  const second = initialDraft("second", null, content, 2000, true);
  const ledger = { ...emptyLedger, entries: [first, second] };
  const a = projectImports(ledger, "account-a", new Map());
  assert.deepEqual(
    a.promptRecords.map((record) => record.localId),
    ["first"],
  );
  assert.equal(a.promptRecords[0].pending, true);
  const b = projectImports(ledger, "account-b", new Map());
  assert.equal(b.unclaimedCount, 1);
  assert.deepEqual(b.records, []);
  assert.deepEqual(b.promptRecords, []);
  const later = projectImports(
    { ...ledger, entries: [first, { ...second, showPrompt: false }] },
    "account-b",
    new Map(),
  );
  assert.equal(later.unclaimedCount, 0);
  assert.equal(later.hasUnclaimed, true);
});

test("dismissed drafts stay dismissed through sync and a dedup response resolves the original route", () => {
  const draft = initialDraft("this-device-id", "account-a", content, 1000, false);
  const settled = finishDraft(draft, accepted);
  const ledger = { ...emptyLedger, entries: [settled] };
  assert.equal(settled.content, null);
  assert.equal(settled.ownsServerRecord, false);
  const view = projectImports(ledger, "account-a", new Map([[accepted.id, accepted]]));
  assert.deepEqual(view.promptRecords, []);
  assert.equal(view.resolveRecord(draft.id)?.dishName, "Claypot Rice");
});

test("multiple shares of the same accepted record produce one pop-up row", () => {
  const first = finishDraft(initialDraft("first", "account-a", content, 1000, true), accepted);
  const second = finishDraft(initialDraft("second", "account-a", content, 2000, true), accepted);
  const view = projectImports({ ...emptyLedger, entries: [first, second] }, "account-a", new Map());
  assert.equal(view.promptRecords.length, 1);
  assert.equal(view.resolveRecord("first")?.id, accepted.id);
  assert.equal(view.resolveRecord("second")?.id, accepted.id);
  assert.equal(
    expireDrafts({ ...emptyLedger, entries: [first, second] }, 8 * 24 * 60 * 60 * 1000).entries
      .length,
    0,
  );
});

test("native long captions keep a valid link and bound the private note", () => {
  const text = `https://www.instagram.com/reel/Valid/ ${"🍜".repeat(601)}`;
  const record = parseImportContent(text, undefined, true);
  assert.equal(record.sourceUrl, "https://www.instagram.com/reel/Valid/");
  assert.equal(record.note?.length, 1000);
  assert.throws(() => parseImportContent(text), /1,000 characters/);
});

test("a full ledger evicts completed receipts before leaving new shares in the native spool", () => {
  const completed = initialDraft("completed", "account-a", content, 1000, false);
  const retained = { ...finishDraft(completed, accepted), awaitingNativeAck: true };
  const pending = Array.from({ length: MAX_LOCAL_IMPORTS - 2 }, (_, i) =>
    initialDraft(`pending-${i}`, "account-a", content, 2000 + i, true),
  );
  const ledger = {
    ...emptyLedger,
    entries: [{ ...finishDraft(completed, accepted), id: "acknowledged" }, retained, ...pending],
  };
  const shrunk = makeRoom(ledger, 1);
  assert.equal(shrunk.entries.length, MAX_LOCAL_IMPORTS - 1);
  assert.ok(shrunk.entries.includes(retained));
  assert.ok(!shrunk.entries.some((entry) => entry.id === "acknowledged"));
});

test("unsupported native shares remain locally reviewable without keeping the rejected content", () => {
  const draft = {
    ...initialDraft("rejected", "account-a", content, 1000, true),
    content: null,
    unsupported: true,
  };
  const view = projectImports({ ...emptyLedger, entries: [draft] }, "account-a", new Map());
  assert.equal(view.promptRecords[0].unsupported, true);
  assert.equal(view.promptRecords[0].sourceUrl, null);
  assert.equal(view.promptRecords[0].note, null);
});
