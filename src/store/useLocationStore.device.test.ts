import assert from "node:assert/strict";
import test from "node:test";

import { useLocationStore } from "./useLocationStore";

// Stands in for the phone's own location service.
const phone = {
  asked: "granted",
  current: "granted",
  position: async () => ({ coords: { latitude: 1.3521, longitude: 103.9448 } }),
  reads: 0,
};
const modulePath = require.resolve("expo-location");
const FIX = { latitude: 1.3521, longitude: 103.9448 };
const MALL = { latitude: 1.3329, longitude: 103.7436 };
const store = () => useLocationStore.getState();

test.beforeEach(() => {
  phone.asked = "granted";
  phone.current = "granted";
  phone.position = async () => ({ coords: FIX });
  phone.reads = 0;
  require.cache[modulePath] = {
    id: modulePath,
    filename: modulePath,
    loaded: true,
    exports: {
      Accuracy: { Balanced: 3 },
      requestForegroundPermissionsAsync: async () => ({ status: phone.asked }),
      getForegroundPermissionsAsync: async () => ({ status: phone.current }),
      getCurrentPositionAsync: () => {
        phone.reads += 1;
        return phone.position();
      },
    },
  } as unknown as NodeJS.Module;
  store().resetLocationState();
});

test.after(() => {
  delete require.cache[modulePath];
});

test("saying yes to location moves the app to the diner and drops an area picked by hand", async () => {
  store().setManualSelection("Jurong East", MALL, "Westgate", "building-westgate");
  assert.equal(await store().grantLocation(), true);
  assert.equal(store().permission, "granted");
  assert.deepEqual(store().currentLocation, FIX);
  assert.equal(store().manualCoordinate, undefined);
  assert.equal(store().manualPlaceId, undefined);
  assert.ok(store().lastLocationFixAt);
});

test("saying no keeps the area the diner typed", async () => {
  phone.asked = "denied";
  assert.equal(await store().grantLocation({ manualLocation: " Bedok " }), false);
  assert.equal(store().permission, "denied");
  assert.equal(store().manualLocation, "Bedok");
  assert.equal(store().gpsBadgeState, "manual");
});

test("a phone that allows location but finds no position keeps the yes for a later try", async () => {
  phone.position = async () => {
    throw new Error("Location fix timed out");
  };
  assert.equal(await store().grantLocation(), false);
  assert.equal(store().permission, "granted");
  assert.equal(store().lastLocationFixAt, undefined);
});

test("two screens asking for a refresh share one read of the phone's position", async () => {
  useLocationStore.setState({ permission: "granted", lastLocationFixAt: 0 });
  const [first, second] = await Promise.all([store().refreshLocation(), store().refreshLocation()]);
  assert.deepEqual([first, second], [true, true]);
  assert.equal(phone.reads, 1);
  assert.deepEqual(store().currentLocation, FIX);
});

test("a refresh that comes back after the diner picked an area leaves the pick alone", async () => {
  useLocationStore.setState({ permission: "granted", lastLocationFixAt: 0 });
  phone.position = async () => {
    store().setManualSelection("Jurong East", MALL);
    return { coords: FIX };
  };
  assert.equal(await store().refreshLocation(), false);
  assert.deepEqual(store().currentLocation, MALL);
});

test("location switched off in the phone's settings is noticed at the next refresh", async () => {
  useLocationStore.setState({ permission: "granted", lastLocationFixAt: 0 });
  phone.current = "denied";
  assert.equal(await store().refreshLocation(), false);
  assert.equal(store().permission, "denied");
});

test("location switched on in the phone's settings clears the old pick when asked to", async () => {
  store().setManualSelection("Jurong East", MALL, "Westgate", "building-westgate");
  await store().syncLocationPermission({ clearManualOnGrant: true });
  assert.equal(store().permission, "granted");
  assert.deepEqual(store().currentLocation, FIX);
  assert.equal(store().manualPlaceName, undefined);
  assert.equal(store().manualPlaceId, undefined, "Home must not open on the old mall");
});

test("coming back to the app follows the phone's answer without losing a pick", async () => {
  store().setManualSelection("Jurong East", MALL);
  await store().syncLocationPermission();
  assert.equal(store().permission, "granted");
  assert.deepEqual(store().manualCoordinate, MALL);

  phone.current = "denied";
  await store().syncLocationPermission();
  assert.equal(store().permission, "denied");

  phone.current = "undetermined";
  await store().syncLocationPermission();
  assert.equal(store().permission, "unknown");
});
