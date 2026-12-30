// The story viewer can always be left: Close on a story, on an empty tray and after a failed load,
// which also offers Try again.
// Run with `node scripts/test-render.mjs src/app/screens/home/StoryViewerScreen.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { StoryViewerScreen } from "@/app/screens/home/StoryViewerScreen";
import { getHungryService } from "@/lib/services/serviceProvider";
import { useStoryStore } from "@/store/useStoryStore";
import { cleanup, render } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import { createElement } from "react";

const { social } = getHungryService();
const { getStories } = social;

beforeEach(async () => {
  await enterScenario("user");
  useStoryStore.setState({ stories: [], error: null, isLoading: false });
});
afterEach(async () => {
  await cleanup();
  getHungryService().social.getStories = getStories;
});

const openViewer = () =>
  render(createElement(StoryViewerScreen), {
    route: { name: "StoryViewer", params: { initialStoryId: "story-1" } },
  });

test("a story has a Close button", async () => {
  const view = await openViewer();
  await view.press(view.findByLabel("Close story"));
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(view.navigation.calls.at(-1)?.method, "goBack");
});

test("no stories says so and can be closed", async () => {
  getHungryService().social.getStories = async () => [];
  const view = await openViewer();
  assert.ok(view.findByText("No stories right now"));
  assert.equal(view.findByText("Try again"), null);
  await view.press(view.findByText("Close"));
  assert.equal(view.navigation.calls.at(-1)?.method, "goBack");
});

test("a failed load says so, and Try again shows the story", async () => {
  getHungryService().social.getStories = async () => {
    throw new Error("offline");
  };
  const view = await openViewer();
  assert.ok(view.findByText("Couldn't load stories"));
  getHungryService().social.getStories = getStories;
  await view.press(view.findByText("Try again"));
  assert.ok(view.findByLabel("Close story"));
});
