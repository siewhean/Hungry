let epoch = 0;
let observing = false;
let identity: string | undefined;

export function captureAccountOperation(expectedUserId?: string): () => boolean {
  const { useSessionStore } =
    require("@/store/useSessionStore") as typeof import("@/store/useSessionStore");
  const observe = () => {
    const state = useSessionStore.getState();
    const next = JSON.stringify([
      state.isAuthenticated,
      state.authenticatedUserId ?? null,
      state.authDataSource ?? null,
    ]);
    if (identity !== undefined && identity !== next) epoch += 1;
    identity = next;
    return state;
  };
  if (!observing) {
    observing = true;
    useSessionStore.subscribe(observe);
  }
  const current = observe();
  const captured = epoch;
  const eligible =
    expectedUserId === undefined ||
    (current.isAuthenticated && current.authenticatedUserId === expectedUserId);
  return () => {
    observe();
    return eligible && captured === epoch;
  };
}
