// useRememberedState: first frame comes from the remembered answer, and only `remember` writes.
// Run with `node scripts/test-render.mjs src/features/profile/useRememberedState.render.test.tsx`.

import assert from "node:assert/strict";
import { act, createElement, useEffect } from "react";
import test, { afterEach, beforeEach } from "node:test";
import { Text } from "react-native";

import { cleanup, render } from "@/test/render";
import { clearCachedReads, peekCachedRead, rememberCachedRead } from "@/store/useReadCacheStore";
import { useRememberedState } from "./useRememberedState";

beforeEach(() => clearCachedReads());
afterEach(async () => {
  await cleanup();
});

let handle: ReturnType<typeof useRememberedState<number[]>> | undefined;
function Probe({ k }: { k: string | null }) {
  const current = useRememberedState<number[]>(k);
  useEffect(() => {
    handle = current;
  });
  return createElement(Text, { testID: "value" }, JSON.stringify(current[0]));
}

test("starts from the remembered answer on the first render", async () => {
  rememberCachedRead("u:list", [1, 2, 3]);
  const screen = await render(createElement(Probe, { k: "u:list" }));
  assert.equal(screen.findByTestId("value")?.textContent, "[1,2,3]");
});

test("starts empty with no remembered answer, and setValue does not write to the phone", async () => {
  await render(createElement(Probe, { k: "u:none" }));
  assert.equal(handle?.[0], null);
  await act(async () => handle?.[1]([9]));
  assert.deepEqual(handle?.[0], [9]);
  assert.equal(peekCachedRead("u:none"), undefined);
  await act(async () => handle?.[2]([9]));
  assert.deepEqual(peekCachedRead("u:none")?.value, [9]);
});

test("a null key remembers nothing", async () => {
  await render(createElement(Probe, { k: null }));
  await act(async () => handle?.[2]([1]));
  assert.equal(handle?.[0], null);
});
