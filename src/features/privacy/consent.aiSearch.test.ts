import assert from "node:assert/strict";
import test from "node:test";

import { useConsentStore } from "@/store/useConsentStore";
import { useSessionStore } from "@/store/useSessionStore";
import {
  answerAnalyticsConsent,
  ensureAiSearchConsent,
  setAiSearchConsent,
  syncConsentsWithAccount,
} from "./consent";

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

test("answerAnalyticsConsent, setAiSearchConsent, and syncConsentsWithAccount update consent state", async () => {
  const prevAuth = useSessionStore.getState().isAuthenticated;
  useSessionStore.setState({ isAuthenticated: false });

  await answerAnalyticsConsent(false);
  assert.equal(useConsentStore.getState().analyticsAsked, true);

  await setAiSearchConsent(true);
  assert.equal(useConsentStore.getState().aiSearchAllowed, true);

  await syncConsentsWithAccount();
  assert.equal(useConsentStore.getState().accountChecked, true);

  useSessionStore.setState({ isAuthenticated: prevAuth });
});
