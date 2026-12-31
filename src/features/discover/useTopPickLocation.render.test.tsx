import assert from "node:assert/strict";
import test, { afterEach, beforeEach, mock } from "node:test";
import { act } from "react";

import { useTopPickLocation } from "@/features/discover/useTopPickLocation";
import { LOCATION_REFRESH_MAX_AGE_MS, useLocationStore } from "@/store/useLocationStore";
import { cleanup, render, settle } from "@/test/render";

const NOON = Date.parse("2026-12-27T12:00:00+08:00");
const HERE = { latitude: 1.3376, longitude: 103.6973 };
const before = useLocationStore.getState();

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: NOON });
  useLocationStore.setState({
    permission: "granted",
    gpsBadgeState: "live",
    currentLocation: HERE,
    lastLocationFixAt: NOON,
    manualLocation: undefined,
    manualCoordinate: undefined,
    manualPlaceName: undefined,
    refreshLocation: async () => undefined,
  } as never);
});

afterEach(async () => {
  await cleanup();
  useLocationStore.setState(before);
  mock.timers.reset();
});

async function mount(focused = true) {
  let latest: ReturnType<typeof useTopPickLocation> | undefined;
  function Probe({ isOn }: { isOn: boolean }) {
    latest = useTopPickLocation(isOn);
    return null;
  }
  await render(<Probe isOn={focused} />);
  await settle();
  return () => latest!;
}

test("picks use a live GPS fix, and never while the page is not in front", async () => {
  assert.deepEqual((await mount())().gps, HERE);
  assert.equal((await mount(false))().gps, undefined);
});

test("an area picked by hand or an old fix is not where the diner is", async () => {
  const read = await mount();
  await act(async () => useLocationStore.setState({ manualLocation: "Tampines" }));
  assert.equal(read().gps, undefined);
  await act(async () =>
    useLocationStore.setState({
      manualLocation: undefined,
      lastLocationFixAt: NOON - LOCATION_REFRESH_MAX_AGE_MS,
    }),
  );
  assert.equal(read().gps, undefined);
});
