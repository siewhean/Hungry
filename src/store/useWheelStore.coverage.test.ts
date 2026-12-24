import assert from "node:assert/strict";
import test from "node:test";

import { useWheelStore } from "./useWheelStore";

test("useWheelStore covers party lifecycle, entries, spin, joinParty error, and cleanup", async () => {
  useWheelStore.getState().reset();
  const created = await useWheelStore
    .getState()
    .createParty("classic", "manual", undefined, ["halal"]);
  assert.equal(typeof created.code, "string");
  assert.equal(useWheelStore.getState().party?.code, created.code);
  assert.equal(useWheelStore.getState().members.length, 1);

  useWheelStore.getState().addEntry("v1", "b1", "Laksa", "https://example.com/1.jpg", "manual");
  useWheelStore.getState().addEntry("v2", "b1", "Satay", "https://example.com/2.jpg", "prefill");
  assert.equal(useWheelStore.getState().entries.length, 2);

  const firstId = useWheelStore.getState().entries[0].id;
  useWheelStore.getState().removeEntry(firstId);
  assert.equal(useWheelStore.getState().entries.length, 1);

  useWheelStore.getState().addEntry("v3", "b1", "Kway Teow", "https://example.com/3.jpg");
  useWheelStore.getState().triggerSpin();
  assert.equal(useWheelStore.getState().party?.status, "spinning");

  const winnerId = useWheelStore.getState().entries[0].id;
  useWheelStore.getState().completeSpin(winnerId);
  assert.equal(useWheelStore.getState().party?.status, "resolved");

  useWheelStore.getState().resetSpin();
  assert.equal(useWheelStore.getState().party?.status, "lobby");

  useWheelStore.getState().leaveParty();
  assert.equal(useWheelStore.getState().party, null);

  await useWheelStore.getState().joinParty("BAD-CODE", "Guest");
  assert.ok(useWheelStore.getState().connectionError);

  await useWheelStore.getState().createParty("elimination", "countdown", undefined, []);
  useWheelStore.getState().closeParty();
  assert.equal(useWheelStore.getState().party, null);
});
