export type NavLike = {
  getState?: () =>
    | {
        routeNames?: string[];
        index?: number;
        routes?: { name?: string }[];
      }
    | undefined;
  getParent?: () => NavLike | undefined;
};

const VISIBLE_MERCHANT_TABS = new Set(["Dashboard", "Menu", "Analytics", "Profile"]);

/** True when a navigator at or above `navigation` is the diner or visible merchant tab bar. */
export function isInsideMainTabs(navigation: NavLike | undefined): boolean {
  let current = navigation;
  while (current) {
    const state = current.getState?.();
    const names = state?.routeNames ?? [];
    const diner = names.includes("Discover") && names.includes("Profile");
    const merchant = names.includes("Dashboard") && names.includes("Menu");
    if (diner) return true;
    if (merchant) {
      const activeRoute =
        Array.isArray(state?.routes) && typeof state?.index === "number"
          ? state.routes[state.index]?.name
          : undefined;
      if (activeRoute && !VISIBLE_MERCHANT_TABS.has(activeRoute)) {
        return false;
      }
      return true;
    }
    current = current.getParent?.();
  }
  return false;
}
