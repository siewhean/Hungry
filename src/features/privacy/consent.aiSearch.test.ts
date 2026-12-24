import assert from "node:assert/strict";
import test from "node:test";

import { useConsentStore } from "@/store/useConsentStore";
import { useSessionStore } from "@/store/useSessionStore";
import {
  answerAnalyticsConsent,
  enforcePreConsentAnalytics,
  ensureAiSearchConsent,
  setAiSearchConsent,
  subscribeConsentSync,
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

test("answerAnalyticsConsent, setAiSearchConsent, enforcePreConsentAnalytics, and subscribeConsentSync", async () => {
  const prevAuth = useSessionStore.getState().isAuthenticated;
  const prevReady = useSessionStore.getState().isAuthReady;
  const prevUserId = useSessionStore.getState().authenticatedUserId;

  const stopPreConsent = enforcePreConsentAnalytics();
  stopPreConsent();

  useSessionStore.setState({
    isAuthReady: false,
    isAuthenticated: false,
    authenticatedUserId: null,
  });
  const stopSync = subscribeConsentSync();
  useSessionStore.setState({
    isAuthReady: true,
    isAuthenticated: true,
    authenticatedUserId: "u-sync",
  });
  useSessionStore.setState({ isAuthenticated: false, authenticatedUserId: null });
  stopSync();

  useSessionStore.setState({ isAuthenticated: false });
  await answerAnalyticsConsent(false);
  assert.equal(useConsentStore.getState().analyticsAsked, true);

  useSessionStore.setState({ isAuthenticated: true });
  await answerAnalyticsConsent(true);

  await setAiSearchConsent(true);
  assert.equal(useConsentStore.getState().aiSearchAllowed, true);

  await syncConsentsWithAccount();
  assert.equal(useConsentStore.getState().accountChecked, true);

  // Also cover syncConsentsWithAccount branch when server has analytics: null & phone has analyticsAsked: true.
  const { getHungryService } = await import("@/lib/services/serviceProvider");
  const privacy = getHungryService().privacy as {
    getConsents: () => Promise<{ aiSearch: boolean; analytics: boolean | null }>;
  };
  const origGetConsents = privacy.getConsents;
  privacy.getConsents = async () => ({ aiSearch: false, analytics: null });
  try {
    useConsentStore.getState().setAnalyticsAsked(true);
    await syncConsentsWithAccount();
  } finally {
    privacy.getConsents = origGetConsents;
  }

  useSessionStore.setState({
    isAuthenticated: prevAuth,
    isAuthReady: prevReady,
    authenticatedUserId: prevUserId,
  });
});
