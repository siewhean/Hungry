import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { getSpinWinnerIndex, MAX_WHEEL_ENTRIES, useWheelStore } from "./useWheelStore";

const repoRoot = process.cwd();
const read = (relativePath: string) => readFileSync(path.join(repoRoot, relativePath), "utf8");

async function startSoloWheel(spinMode: "classic" | "elimination", count: number) {
  useWheelStore.getState().reset();
  await useWheelStore.getState().createParty(spinMode, "manual");
  for (let i = 0; i < count; i += 1) {
    useWheelStore.getState().addEntry(`venue-${i}`, "building-1", `Venue ${i}`, "");
  }
}

function landedEntryId(): string {
  const { party, entries } = useWheelStore.getState();
  const active = entries.filter((e) => !e.isEliminated);
  const index = getSpinWinnerIndex(party!.spinSeed!, active.length);
  return active[index].id;
}

test("spin seed maps to a whole-number slice for n in {2, 3, 7}", async () => {
  for (const n of [2, 3, 7]) {
    for (const seed of [0, 1, 6, 7, 123456789, 2 ** 31 - 1]) {
      const index = getSpinWinnerIndex(seed, n);
      assert.ok(Number.isInteger(index), `index for seed ${seed}, n ${n} must be an integer`);
      assert.ok(index >= 0 && index < n);
    }
    await startSoloWheel("classic", n);
    useWheelStore.getState().triggerSpin();
    const { party, entries } = useWheelStore.getState();
    assert.equal(party?.status, "spinning");
    assert.ok(Number.isInteger(party?.spinSeed));
    assert.ok(entries[getSpinWinnerIndex(party!.spinSeed!, n)], "winner entry must exist");
  }
  useWheelStore.getState().reset();
});

test("classic solo spin resolves on the client and spin again starts clean", async () => {
  await startSoloWheel("classic", 3);
  useWheelStore.getState().triggerSpin();
  const winner = landedEntryId();
  useWheelStore.getState().completeSpin(winner);

  let party = useWheelStore.getState().party!;
  assert.equal(party.status, "resolved");
  assert.equal(party.winnerEntryId, winner);
  assert.equal(party.spinSeed, undefined);

  useWheelStore.getState().resetSpin();
  party = useWheelStore.getState().party!;
  assert.equal(party.status, "lobby");
  assert.equal(party.winnerEntryId, undefined);
  assert.equal(party.spinSeed, undefined);
  useWheelStore.getState().reset();
});

test("elimination solo spin drops the landed entry until one remains", async () => {
  await startSoloWheel("elimination", 3);

  useWheelStore.getState().triggerSpin();
  const first = landedEntryId();
  useWheelStore.getState().completeSpin(first);
  let state = useWheelStore.getState();
  assert.equal(state.party?.status, "lobby");
  assert.equal(state.party?.currentRound, 2);
  assert.equal(state.party?.spinSeed, undefined, "stale seed must not replay on the next spin");
  assert.equal(state.entries.find((e) => e.id === first)?.isEliminated, true);

  useWheelStore.getState().triggerSpin();
  const second = landedEntryId();
  useWheelStore.getState().completeSpin(second);
  state = useWheelStore.getState();
  const survivor = state.entries.find((e) => !e.isEliminated);
  assert.equal(state.party?.status, "resolved");
  assert.equal(state.party?.winnerEntryId, survivor?.id);
  useWheelStore.getState().reset();
});

test("the wheel settles its own spin, and Not this one starts the next from the sheet", () => {
  const wheel = read("src/components/wheel/SpinningWheel.tsx");
  const resultModal = read("src/app/screens/wheel/WheelResultModal.tsx");
  assert.match(wheel, /getSpinWinnerIndex\(party\.spinSeed, spinEntries\.length\)/);
  assert.match(wheel, /completeSpin\(winnerEntry\.id\)/);
  assert.match(
    resultModal,
    /removeEntry\(winnerEntryId\);[\s\S]*resetSpin\(\);\s*triggerSpin\(\);[\s\S]*navigation\.goBack\(\)/,
  );
});

test("the store itself refuses a repeated stall and a thirteenth option, and says which", async () => {
  await startSoloWheel("classic", MAX_WHEEL_ENTRIES - 1);
  const { addEntry } = useWheelStore.getState();
  assert.equal(addEntry("venue-0", "building-1", "Venue 0", ""), "duplicate");
  assert.equal(addEntry("venue-last", "building-1", "Last one", ""), "added");
  assert.equal(addEntry("venue-extra", "building-1", "One too many", ""), "full");
  assert.equal(useWheelStore.getState().entries.length, MAX_WHEEL_ENTRIES);
  useWheelStore.getState().reset();
  assert.equal(addEntry("venue-0", "building-1", "Venue 0", ""), "unavailable", "no wheel");
});

test("a spinning wheel takes no changes until it has landed", async () => {
  await startSoloWheel("classic", 3);
  const wheel = useWheelStore.getState();
  wheel.triggerSpin();
  const winner = landedEntryId();
  assert.equal(wheel.addEntry("venue-late", "building-1", "Late", ""), "unavailable");
  wheel.removeEntry(winner);
  assert.equal(useWheelStore.getState().entries.length, 3);
  wheel.completeSpin(winner);
  assert.equal(useWheelStore.getState().party?.winnerEntryId, winner);
  assert.equal(wheel.addEntry("venue-late", "building-1", "Late", ""), "added");
  wheel.reset();
});

test("a stall taken off right after it was added stays off when its own echo arrives", async () => {
  await startSoloWheel("classic", 1);
  useWheelStore.getState().removeEntry(useWheelStore.getState().entries[0].id);
  // The channel sends every event back after a moment.
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.deepEqual(useWheelStore.getState().entries, []);
  useWheelStore.getState().reset();
});
