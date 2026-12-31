import { DiscoverHomeScreen } from "./DiscoverHomeScreen";

/**
 * Every build shows the redesigned Home (`DiscoverHomeScreen`). Connectivity drops are
 * surfaced via the non-blocking top `ConnectivityToastHost` while existing content stays
 * mounted and usable instead of swapping out to a blocking offline page.
 */
export function DiscoverEntryScreen() {
  return <DiscoverHomeScreen />;
}
