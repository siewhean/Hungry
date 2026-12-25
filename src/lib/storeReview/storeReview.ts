import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { reportError } from "@/lib/monitoring/reportError";
import { safeAsyncStorage } from "@/store/persistStorage";

const KEY = "hungry-store-review-v1";
const QUALIFYING_DISHES = 3;

type NativeStoreReview = {
  isAvailableAsync: () => Promise<boolean>;
  requestReview: () => Promise<void>;
};

type ReviewProgress = { requested: true } | { byOwner: Record<string, string[]> };

type ReviewDependencies = {
  read: () => Promise<string | null>;
  write: (value: string) => Promise<void>;
  loadNativeReview: () => NativeStoreReview | null;
  canPresent: () => boolean;
  onError: (error: unknown) => void;
};

function parseProgress(raw: string | null): ReviewProgress {
  if (!raw) return { byOwner: {} };
  const saved = JSON.parse(raw) as Partial<{
    requested: boolean;
    byOwner: Record<string, string[]>;
  }>;
  if (saved?.requested === true) return { requested: true };
  return { byOwner: saved?.byOwner ?? {} };
}

export function createStoreReviewRecorder(deps: ReviewDependencies) {
  let pending = Promise.resolve();
  let requested = false;
  return (
    ownerId: string,
    dishId: string,
    isCurrentOwner: () => boolean | Promise<boolean>,
  ): Promise<void> => {
    pending = pending
      .then(async () => {
        if (requested || !(await isCurrentOwner())) return;
        const progress = parseProgress(await deps.read());
        if ("requested" in progress) {
          requested = true;
          return;
        }

        const current = progress.byOwner[ownerId] ?? [];
        if (!current.includes(dishId) && current.length < QUALIFYING_DISHES) {
          current.push(dishId);
          progress.byOwner[ownerId] = current;
          await deps.write(JSON.stringify(progress));
        }
        if (current.length < QUALIFYING_DISHES || !deps.canPresent()) return;

        const native = deps.loadNativeReview();
        if (!native || !(await native.isAvailableAsync()) || !(await isCurrentOwner())) return;

        // Persist the attempt first because the OS may suppress presentation, and a retry
        // after relaunch must not cause a second request.
        await deps.write(JSON.stringify({ requested: true }));
        requested = true;
        if (deps.canPresent() && (await isCurrentOwner())) await native.requestReview();
      })
      .catch(deps.onError);
    return pending;
  };
}

function isNativeAppActive() {
  try {
    const { AppState, Platform } = require("react-native") as typeof import("react-native");
    return (
      (Platform.OS === "ios" || Platform.OS === "android") && AppState.currentState === "active"
    );
  } catch {
    return false;
  }
}

function loadNativeReview(): NativeStoreReview | null {
  try {
    // An updated JS bundle may run on a native build that predates this module.
    const { requireOptionalNativeModule } = require("expo-modules-core") as {
      requireOptionalNativeModule: (name: string) => unknown;
    };
    return requireOptionalNativeModule("ExpoStoreReview")
      ? (require("expo-store-review") as NativeStoreReview)
      : null;
  } catch {
    return null;
  }
}

const record = createStoreReviewRecorder({
  read: () => Promise.resolve(safeAsyncStorage.getItem(KEY)),
  write: async (value) => {
    await safeAsyncStorage.setItem(KEY, value);
  },
  loadNativeReview,
  canPresent: isNativeAppActive,
  onError: (error) => reportError(error, { area: "store_review_prompt" }),
});

export function recordStoreReviewDish(
  ownerId: string,
  dishId: string,
  isCurrentOwner: () => boolean | Promise<boolean>,
): void {
  if (FEATURE_FLAGS.appEnv !== "production" || !ownerId || !dishId) return;
  void record(ownerId, dishId, isCurrentOwner);
}
