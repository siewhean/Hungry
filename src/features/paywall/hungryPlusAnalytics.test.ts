import assert from "node:assert/strict";
import test from "node:test";

import { createPaywallAnalytics } from "./hungryPlusAnalytics";

test("createPaywallAnalytics forwards all paywall events to the client", () => {
  const events: { event: string; props?: Record<string, string | number | boolean> }[] = [];
  const analytics = createPaywallAnalytics({
    capture: (event, props) => {
      events.push({ event, props });
    },
  });

  analytics.trackViewed({ source: "profile", costumeSlug: "laksa-hat" });
  analytics.trackViewed({ source: "home" });
  analytics.trackSectionScrolled("benefits", "profile");
  analytics.trackMascotTapped("laksa-hat");
  analytics.trackPlanSelected("yearly", "S$39.90");
  analytics.trackPurchaseStarted("yearly", "profile");
  analytics.trackPurchaseSucceeded("yearly", "profile");
  analytics.trackPurchaseFailed("yearly", "user_cancelled", true);
  analytics.trackRestored(true);
  analytics.trackDismissed("profile");

  assert.equal(events.length, 10);
  assert.deepEqual(events[0], {
    event: "paywall_viewed",
    props: { source: "profile", costume_slug: "laksa-hat" },
  });
  assert.deepEqual(events[1], {
    event: "paywall_viewed",
    props: { source: "home", costume_slug: "base" },
  });
  assert.deepEqual(events[7], {
    event: "paywall_purchase_failed",
    props: { plan_id: "yearly", reason: "user_cancelled", user_cancelled: true },
  });
  assert.deepEqual(events[8], {
    event: "paywall_restored",
    props: { has_active_entitlement: true },
  });
});

test("createPaywallAnalytics is a safe no-op when client is omitted", () => {
  const analytics = createPaywallAnalytics(null);
  analytics.trackViewed({ source: "home" });
  analytics.trackDismissed("home");
});
