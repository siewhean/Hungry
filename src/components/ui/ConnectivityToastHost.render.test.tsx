import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { act } from "react";

import { ConnectivityToastHost } from "@/components/ui/ConnectivityToastHost";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, render } from "@/test/render";

afterEach(() => {
  useUIStore.setState({ isOffline: false });
  cleanup();
});

test("ConnectivityToastHost shows offline toast while disconnected and Back online toast on recovery", async () => {
  useUIStore.setState({ isOffline: true });
  const view = await render(<ConnectivityToastHost />);
  assert.ok(view.findByTestId("connectivity-offline-toast"));
  assert.match(view.text(), /No internet connection/);

  await act(async () => {
    useUIStore.setState({ isOffline: false });
  });
  assert.ok(view.findByTestId("connectivity-online-toast"));
  assert.match(view.text(), /Back online/);
});
