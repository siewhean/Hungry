import assert from "node:assert/strict";
import test from "node:test";

import { createPushTokenOrder, type PushTokenBinding } from "./pushTokenOrder";

test("ordering state survives an unbind and store recreation, and skips superseded operations", async () => {
  let stored: PushTokenBinding | undefined;
  const storage = {
    read: async () => stored,
    write: async (binding: PushTokenBinding) => {
      stored = binding;
    },
    createInstallationId: () => "installation",
  };
  const reserve = createPushTokenOrder(storage);
  const register = reserve("device-token", () => true);
  const stale = reserve("old-token", () => false);
  const unbind = reserve(undefined, () => true);
  assert.equal((await register)?.generation, 1);
  assert.equal(await stale, undefined);
  assert.deepEqual(await unbind, {
    token: "device-token",
    installationId: "installation",
    generation: 2,
  });
  assert.equal((await createPushTokenOrder(storage)("device-token", () => true))?.generation, 3);
});
