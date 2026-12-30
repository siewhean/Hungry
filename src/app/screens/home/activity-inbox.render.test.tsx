// Activity inbox header: Mark all read is the header's trailing action (Apple design pass).
// Run with `npm run test:render`.
import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { ActivityInboxScreen } from "@/app/screens/home/ActivityInboxScreen";
import { useActivityStore } from "@/store/useActivityStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useWeeklyRecapStore } from "@/store/useWeeklyRecapStore";
import { useProfileStore } from "@/store/useProfileStore";
import { cleanup, renderScreen } from "@/test/render";

afterEach(async () => {
  await cleanup();
  useActivityStore.setState({ activityUpdates: [], readActivityIds: [] });
});

test("Mark all read sits in the header while there are unread updates, and clears them", async () => {
  const viewerId = useProfileStore.getState().profile.id;
  useActivityStore.setState({ activityUpdates: [], readActivityIds: [] });
  useActivityStore.getState().addActivityUpdate({
    kind: "follow",
    postId: "",
    actorName: "Mei",
    actorId: "user-mei",
    recipientUserId: viewerId,
    text: "started following you",
    target: "",
    time: new Date().toISOString(),
  });

  const view = await renderScreen(ActivityInboxScreen as never, { name: "ActivityInbox" });
  const button = view.findByTestId("activity-mark-all-read");
  assert.ok(button, "header shows Read all");
  assert.match(button.textContent ?? "", /Read all/);

  await view.press(button);
  assert.equal(view.findByTestId("activity-mark-all-read"), null, "gone once all are read");
});

test("Activity opens the archived recap for the current account", async () => {
  const viewer = useProfileStore.getState().profile.id;
  const existingOwner = useSessionStore.getState().authenticatedUserId;
  const existingArchive = useWeeklyRecapStore.getState().archived;
  useSessionStore.setState({ authenticatedUserId: viewer });
  useWeeklyRecapStore.setState({ archived: { [viewer]: 2967 } });
  try {
    const view = await renderScreen(ActivityInboxScreen as never, { name: "ActivityInbox" });
    assert.equal(view.findByText("No updates yet"), null);
    await view.press(view.findByLabel("Your week in food"));
    assert.deepEqual(view.navigation.calls.at(-1)?.args, ["WeeklyRecap", { week: 2967 }]);
  } finally {
    await cleanup();
    useWeeklyRecapStore.setState({ archived: existingArchive });
    useSessionStore.setState({ authenticatedUserId: existingOwner });
  }
});

test("a stall submission update opens its own details, not a post that does not exist", async () => {
  useActivityStore.setState({ activityUpdates: [], readActivityIds: [] });
  useActivityStore.getState().addActivityUpdate({
    kind: "submission",
    postId: "submission-1",
    actorName: "Wei Ming",
    recipientUserId: useProfileStore.getState().profile.id,
    text: "submitted a stall to be reviewed",
    target: "Ah Hock Noodles",
    time: "now",
  });
  const view = await renderScreen(ActivityInboxScreen as never, { name: "ActivityInbox" });
  await view.press(view.findByLabel(/submitted a stall to be reviewed: Ah Hock Noodles/));
  assert.deepEqual(view.navigation.calls, []);
  assert.ok(view.findByLabel("Close update details"));
});

test("a top picks update opens that person's ranking of the food", async () => {
  useActivityStore.setState({ activityUpdates: [], readActivityIds: [] });
  useActivityStore.getState().addActivityUpdate({
    kind: "top_picks",
    postId: "",
    actorName: "Mei",
    actorId: "user-mei",
    foodType: "Laksa",
    recipientUserId: useProfileStore.getState().profile.id,
    text: "shared their top picks for laksa",
    target: "See what they picked",
    time: "now",
  });
  const view = await renderScreen(ActivityInboxScreen as never, { name: "ActivityInbox" });
  await view.press(view.findByLabel(/Mei shared their top picks for laksa: See what they picked/));
  assert.deepEqual(view.navigation.calls.at(-1)?.args, [
    "FoodRanking",
    { userId: "user-mei", userName: "Mei", foodType: "Laksa" },
  ]);
});
