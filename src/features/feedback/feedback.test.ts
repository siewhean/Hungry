import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import { getHungryService } from "@/lib/services/serviceProvider";

import {
  clearTrackedAnalyticsEvents,
  getTrackedAnalyticsEvents,
  setAnalyticsEnabled,
} from "@/lib/analytics";
import {
  GLOBAL_PROMPT_GAP_MS,
  PROMPT_COOLDOWN_MS,
  useFeedbackStore,
} from "@/store/useFeedbackStore";

import {
  FEEDBACK_MAX_LENGTH,
  dismissFeedbackPrompt,
  recordFeedbackPromptShown,
  sendFeedback,
  shouldShowFeedbackPrompt,
  submitFeedbackThumb,
  submitFeedbackThumbReason,
} from "./feedback";

beforeEach(() => {
  useFeedbackStore.setState({ settled: {}, lastShownAt: 0 });
  setAnalyticsEnabled(true);
  clearTrackedAnalyticsEvents();
});

const names = () => getTrackedAnalyticsEvents().map((event) => event.event);

test("a question is not asked again for a month after it is answered, nor two within a day", () => {
  const store = useFeedbackStore.getState();
  const t0 = 10_000_000_000_000;
  assert.equal(store.canAsk("decide_pick", t0), true);
  store.markShown(t0);
  assert.equal(store.canAsk("search_results", t0 + 1000), false, "one question a day");
  assert.equal(store.canAsk("search_results", t0 + GLOBAL_PROMPT_GAP_MS), true);
  store.markSettled("decide_pick", t0);
  assert.equal(store.canAsk("decide_pick", t0 + PROMPT_COOLDOWN_MS - 1), false);
  assert.equal(store.canAsk("decide_pick", t0 + PROMPT_COOLDOWN_MS), true);
});

test("no question is offered while usage analytics is off", () => {
  assert.equal(shouldShowFeedbackPrompt("decide_pick"), true);
  setAnalyticsEnabled(false);
  assert.equal(shouldShowFeedbackPrompt("decide_pick"), false);
});

test("a thumbs down counts at once; the reason is a separate, optional event", () => {
  recordFeedbackPromptShown("search_results");
  submitFeedbackThumb("search_results", "down");
  submitFeedbackThumbReason("search_results", "too_far");
  dismissFeedbackPrompt("decide_pick");
  const events = getTrackedAnalyticsEvents();
  assert.deepEqual(
    events.map((event) => [event.event, event.properties]),
    [
      ["feedback_prompt_shown", { prompt_id: "search_results" }],
      ["feedback_thumb_submitted", { prompt_id: "search_results", rating: "down" }],
      ["feedback_thumb_reason", { prompt_id: "search_results", reason: "too_far" }],
      ["feedback_prompt_dismissed", { prompt_id: "decide_pick" }],
    ],
  );
  assert.equal(useFeedbackStore.getState().canAsk("search_results"), false);
});

test("written feedback is trimmed, capped and sent to the first-party service", async (t) => {
  const submit = t.mock.method(getHungryService().feedback, "submit", async () => "sent");
  setAnalyticsEnabled(false);
  const result = await sendFeedback(
    "request-id",
    "idea",
    `  ${"a".repeat(FEEDBACK_MAX_LENGTH + 50)}  `,
  );
  assert.deepEqual(result, { status: "sent" });
  assert.deepEqual(submit.mock.calls[0]?.arguments, [
    {
      requestId: "request-id",
      category: "idea",
      message: "a".repeat(FEEDBACK_MAX_LENGTH),
    },
  ]);
  assert.deepEqual(names(), []);
});

test("empty feedback sends nothing", async (t) => {
  const submit = t.mock.method(getHungryService().feedback, "submit");
  assert.deepEqual(await sendFeedback("request-id", "bug", "   "), { status: "empty" });
  assert.equal(submit.mock.callCount(), 0);
  assert.deepEqual(names(), []);
});

test("a rejected save does not claim success or send a feedback analytics event", async (t) => {
  t.mock.method(getHungryService().feedback, "submit", async () => {
    throw new Error("network unavailable");
  });
  await assert.rejects(sendFeedback("request-id", "bug", "A problem"), /network unavailable/);
  assert.deepEqual(names(), []);
});
