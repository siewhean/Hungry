import assert from "node:assert/strict";
import test from "node:test";

import { useConsentStore } from "@/store/useConsentStore";
import { ensureAiSearchConsent } from "./consent";

test("ensureAiSearchConsent resolves true when allowed and shares a single pending prompt otherwise", async () => {
  useConsentStore.setState({ aiSearchAllowed: true });
  assert.equal(await ensureAiSearchConsent(), true);

  useConsentStore.setState({ aiSearchAllowed: false });
  const first = ensureAiSearchConsent();
  const second = ensureAiSearchConsent();
  assert.equal(first, second);

  useConsentStore.getState().aiSearchNotice?.answer(false);
  useConsentStore.getState().closeAiSearchNotice();
  assert.equal(await first, false);
});
