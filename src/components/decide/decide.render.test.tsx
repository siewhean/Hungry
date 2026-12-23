// The Decide for me deck pieces: DecideCard, DecideCardStack and DecideMatchView.
// Run with `node scripts/test-render.mjs src/components/decide/decide.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { act } from "react";

import { DecideCard, decideCardLabel, type DecideCardModel } from "@/components/decide/DecideCard";
import { DecideDeckBack } from "@/components/decide/DecideDeckBack";
import { DecideCardStack } from "@/components/decide/DecideCardStack";
import {
  DecideMatchView,
  decideDirectionsLabel,
  type DecideMatchRow,
} from "@/components/decide/DecideMatchView";
import { dishes } from "@/lib/services/mock/data";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, render } from "@/test/render";
import type { DishDetail } from "@/types/domain";

const base = dishes[0]!;
const dish = (id: string, name: string, overrides: Partial<DishDetail> = {}): DishDetail => ({
  ...base,
  id,
  name,
  venueId: `venue-${id}`,
  imageUrl: "",
  ...overrides,
});

const card = (id: string, name: string, overrides: Partial<DishDetail> = {}): DecideCardModel => ({
  dish: dish(id, name, overrides),
  reason: "Popular near you",
  tags: { price: "S$5.00", walk: "6 min walk", third: "Open till 10pm" },
  stallName: `${name} Stall`,
});

beforeEach(() => useUIStore.setState({ reducedMotionEnabled: true }));
afterEach(async () => {
  await cleanup();
  useUIStore.setState({ reducedMotionEnabled: false });
});

test("DecideCard shows the reason, name and three tags; no photo draws the text card", async () => {
  const model = card("a", "Chicken Rice");
  const view = await render(<DecideCard card={model} width={340} height={520} />);
  assert.match(view.text(), /Popular near you/);
  assert.match(view.text(), /Chicken Rice/);
  for (const tag of ["S$5.00", "6 min walk", "Open till 10pm"]) assert.ok(view.findByText(tag));
  assert.ok(view.findByTestId("decide-no-photo"));
  assert.ok(view.findByLabel("Chicken Rice Stall stall logo unavailable"));
  assert.equal(
    decideCardLabel(model),
    "Chicken Rice at Chicken Rice Stall. Popular near you. S$5.00. 6 min walk. Open till 10pm",
  );
});

test("DecideCard with a photo shows the photo and names the stall", async () => {
  const view = await render(
    <DecideCard
      card={card("a", "Laksa", { imageUrl: "https://example.com/laksa.jpg" })}
      width={340}
      height={520}
    />,
  );
  assert.equal(view.findByTestId("decide-no-photo"), null);
  assert.ok(view.findByText("Laksa Stall"));
});

test("a photo that fails to load turns into the text card, not white words on nothing", async () => {
  const view = await render(
    <DecideCard
      card={card("a", "Laksa", { imageUrl: "https://example.com/broken.jpg" })}
      width={340}
      height={520}
    />,
  );
  const image = view.container.querySelector<HTMLElement & { __triggerError?: () => void }>(
    '[data-stub="expo-image.Image"]',
  );
  await act(async () => image?.__triggerError?.());
  assert.ok(view.findByTestId("decide-no-photo"));
  assert.match(view.text(), /Laksa Stall/);
});

test("DecideDeckBack is a picture only: hidden from screen readers and naming no dish", async () => {
  const view = await render(<DecideDeckBack height={200} />);
  assert.equal(view.findByTestId("decide-deck-back")?.getAttribute("aria-hidden"), "true");
  assert.equal(view.text(), "");
});

test("DecideCardStack draws the top card and two peeking behind, and the buttons swipe", async () => {
  const swipes: string[] = [];
  let undos = 0;
  const cards = [
    card("a", "Chicken Rice"),
    card("b", "Laksa"),
    card("c", "Fish Soup"),
    card("d", "Mee Pok"),
  ];
  const view = await render(
    <DecideCardStack
      cards={cards}
      cardWidth={340}
      cardHeight={520}
      canUndo={false}
      hint="Swipe right on what you would eat"
      onSwipe={(direction) => swipes.push(direction)}
      onUndo={() => (undos += 1)}
    />,
  );
  assert.ok(view.findByLabel(/^Chicken Rice at Chicken Rice Stall/), "the top card is labelled");
  assert.match(view.text(), /Laksa/, "the second card peeks out");
  assert.match(view.text(), /Fish Soup/, "the third card peeks out");
  assert.doesNotMatch(view.text(), /Mee Pok/, "only three are drawn");
  assert.match(view.text(), /Swipe right on what you would eat/);

  await view.press(view.findByLabel("Not today"));
  await view.press(view.findByLabel("I'd eat this"));
  assert.deepEqual(swipes, ["left", "right"]);
  await view.press(view.findByLabel("Undo"));
  assert.equal(undos, 0, "Undo is off until something was swiped");
});

test("DecideCardStack Undo calls back when there is something to undo", async () => {
  let undos = 0;
  const view = await render(
    <DecideCardStack
      cards={[card("a", "Chicken Rice")]}
      cardWidth={300}
      cardHeight={460}
      canUndo
      hint="Every swipe tunes the next cards"
      onSwipe={() => undefined}
      onUndo={() => (undos += 1)}
    />,
  );
  await view.press(view.findByLabel("Undo"));
  assert.equal(undos, 1);
});

test("DecideMatchView lists the stalls, selects a row and points the actions at it", async () => {
  const rows: DecideMatchRow[] = [
    {
      dish: dish("a", "Chicken Rice"),
      stallName: "Tian Tian",
      place: "Maxwell · #01-10",
      walkMinutes: 6,
      openTag: "Open till 8pm",
      price: "S$5.00",
    },
    { dish: dish("b", "Chicken Rice"), stallName: "Ah Tai", walkMinutes: 3, price: "S$6.00" },
  ];
  const calls: string[] = [];
  const view = await render(
    <DecideMatchView
      dish={rows[0].dish}
      rows={rows}
      selectedId="b"
      isSaved={false}
      onSelect={(id) => calls.push(`select:${id}`)}
      onClose={() => calls.push("close")}
      onSave={() => calls.push("save")}
      onShare={() => calls.push("share")}
      onDirections={() => calls.push("directions")}
      onSeeMenu={() => calls.push("menu")}
      onOpenDish={() => calls.push("dish")}
    />,
  );
  assert.match(view.text(), /IT'S A MATCH/);
  assert.match(view.text(), /2 nearby/);
  const tianTian = view.findByLabel(
    "Tian Tian, Maxwell · #01-10, 6 min walk · Open till 8pm, S$5.00",
  );
  assert.ok(tianTian);
  await view.press(tianTian);
  await view.press(view.findByText("Directions · 3 min walk"));
  await view.press(view.findByText("See Ah Tai's menu"));
  await view.press(view.findByText("Keep swiping"));
  await view.press(view.findByLabel("Close"));
  await view.press(view.findByLabel("Save Chicken Rice"));
  await view.press(view.findByLabel("Share Chicken Rice"));
  await view.press(view.findByLabel("See Chicken Rice and its reviews"));
  assert.deepEqual(calls, [
    "select:a",
    "directions",
    "menu",
    "close",
    "close",
    "save",
    "share",
    "dish",
  ]);
  assert.equal(decideDirectionsLabel(undefined), "Directions");
});
