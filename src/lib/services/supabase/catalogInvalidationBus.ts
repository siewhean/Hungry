import type { AppStateStatus } from "react-native";

import {
  clearCachedDiscoverFeed,
  observeDiscoverPublicationVersion,
  resetDiscoverPublicationVersionsForTests,
  restoreDiscoverPublicationVersion,
} from "@/features/discover/feedCache";
import { catalogProjectHost } from "@/lib/services/supabase/catalogReads";
import { useUIStore } from "@/store/useUIStore";
import { catalogRawService } from "@/lib/services/catalog";
import {
  getAppEnvironment,
  getConfiguredDataSource,
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/services/supabase/client";

export type CatalogInvalidationReason =
  | "publication_version_bump"
  | "manual_revocation"
  | "foreground_resume"
  | "realtime_meta_change"
  | "offline_reconnect";

export type CatalogInvalidationEvent = {
  reason: CatalogInvalidationReason;
  serverVersion?: number;
  dishIds?: readonly string[];
  venueIds?: readonly string[];
};

export type CatalogInvalidationListener = (event: CatalogInvalidationEvent) => void;
export type CatalogCacheInvalidator = (input?: { dishIds?: string[]; venueIds?: string[] }) => void;

type VersionRpcClient = {
  rpc: (fn: string) =>
    | Promise<{ data: unknown; error: { message?: string } | null }>
    | {
        data: unknown;
        error: { message?: string } | null;
      };
  channel?: (name: string) => {
    on: (
      event: string,
      filter: Record<string, string>,
      cb: (change: { new?: unknown }) => void,
    ) => unknown;
    subscribe: (cb?: (status?: string) => void) => unknown;
    unsubscribe?: () => unknown;
  };
  removeChannel?: (ch: unknown) => unknown;
};

const listeners = new Set<CatalogInvalidationListener>();
const cacheInvalidators = new Set<CatalogCacheInvalidator>();
const versionSyncs = new Map<VersionRpcClient, Promise<boolean>>();
let lastSyncAt = 0;

const MIN_FOREGROUND_SYNC_INTERVAL_MS = 10_000;

export function registerCatalogCacheInvalidator(invalidator: CatalogCacheInvalidator): () => void {
  cacheInvalidators.add(invalidator);
  return () => {
    cacheInvalidators.delete(invalidator);
  };
}

export function subscribeToCatalogInvalidation(listener: CatalogInvalidationListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishCatalogInvalidation(event: CatalogInvalidationEvent): void {
  void clearCachedDiscoverFeed();
  catalogRawService.clearCache();
  const payload =
    event.dishIds?.length || event.venueIds?.length
      ? {
          dishIds: event.dishIds ? [...event.dishIds] : undefined,
          venueIds: event.venueIds ? [...event.venueIds] : undefined,
        }
      : undefined;
  for (const invalidate of cacheInvalidators) {
    try {
      invalidate(payload);
    } catch {
      // Cache eviction must never abort downstream subscribers.
    }
  }
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // UI listener failures remain isolated.
    }
  }
}

function extractPublicationVersion(data: unknown): number | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return null;
  const raw = (row as Record<string, unknown>).publication_version;
  const parsed = typeof raw === "number" ? raw : Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function syncCatalogPublicationVersion(
  clientOverride?: VersionRpcClient | null,
  reason: CatalogInvalidationReason = "publication_version_bump",
  realtimeRow?: unknown,
): Promise<boolean> {
  const client = (clientOverride ?? getSupabaseClient()) as VersionRpcClient | null;
  if (!client || typeof client.rpc !== "function") return Promise.resolve(false);
  const project = `${getAppEnvironment()}:${catalogProjectHost() ?? "local"}`;
  const pushedVersion = extractPublicationVersion(realtimeRow);
  if (pushedVersion !== null) {
    return restoreDiscoverPublicationVersion(project).then(() => {
      const previous = observeDiscoverPublicationVersion(project, pushedVersion);
      if (previous !== undefined && pushedVersion <= previous) return false;
      publishCatalogInvalidation({ reason, serverVersion: pushedVersion });
      return true;
    });
  }
  const currentSync = versionSyncs.get(client);
  if (currentSync) {
    return reason === "realtime_meta_change"
      ? currentSync.then(() => syncCatalogPublicationVersion(client))
      : currentSync;
  }

  const attempt = (async () => {
    try {
      const [, res] = await Promise.all([
        restoreDiscoverPublicationVersion(project),
        client.rpc("get_catalog_publication_version"),
      ]);
      if (res.error) return false;
      const version = extractPublicationVersion(res.data);
      if (version === null) return false;
      const previous = observeDiscoverPublicationVersion(project, version);
      if (previous === undefined || version <= previous) return false;
      publishCatalogInvalidation({ reason, serverVersion: version });
      return true;
    } catch {
      // Offline or transient failures retain data within its existing offline freshness period.
      return false;
    }
  })();
  versionSyncs.set(client, attempt);
  void attempt.then(() => versionSyncs.delete(client));
  return attempt;
}

export function startCatalogPublicationSync(): () => void {
  if (getConfiguredDataSource() !== "supabase" || !isSupabaseConfigured()) {
    return () => {};
  }
  const client = getSupabaseClient() as VersionRpcClient | null;
  if (!client) return () => {};

  void syncCatalogPublicationVersion(client, "publication_version_bump");
  const unsubscribeConnectivity = useUIStore.subscribe((state, previous) => {
    if (previous.isOffline && !state.isOffline) {
      void syncCatalogPublicationVersion(client, "offline_reconnect");
    }
  });

  let appStateSubscription: { remove: () => void } | null = null;
  try {
    const { AppState } = require("react-native") as typeof import("react-native");
    appStateSubscription = AppState.addEventListener("change", (nextState: AppStateStatus) => {
      if (nextState !== "active") return;
      const now = Date.now();
      if (now - lastSyncAt < MIN_FOREGROUND_SYNC_INTERVAL_MS) return;
      lastSyncAt = now;
      void syncCatalogPublicationVersion(client, "foreground_resume");
    });
  } catch {
    appStateSubscription = null;
  }

  let realtimeChannel: unknown = null;
  if (typeof client.channel === "function") {
    try {
      let hadChannelInterruption = false;
      const ch = client.channel("catalog_publication_meta_sync");
      ch.on(
        "postgres_changes",
        { event: "*", schema: "public", table: "catalog_publication_meta" },
        (change) => {
          void syncCatalogPublicationVersion(client, "realtime_meta_change", change.new);
        },
      );
      ch.subscribe((status?: string) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          hadChannelInterruption = true;
        } else if (status === "SUBSCRIBED" && hadChannelInterruption) {
          hadChannelInterruption = false;
          void syncCatalogPublicationVersion(client, "offline_reconnect");
        }
      });
      realtimeChannel = ch;
    } catch {
      realtimeChannel = null;
    }
  }

  return () => {
    appStateSubscription?.remove();
    unsubscribeConnectivity();
    if (realtimeChannel && typeof client.removeChannel === "function") {
      try {
        client.removeChannel(realtimeChannel);
      } catch {
        // Ignore teardown errors on shut-down sockets.
      }
    }
  };
}

export function resetCatalogInvalidationBusForTests(): void {
  resetDiscoverPublicationVersionsForTests();
  versionSyncs.clear();
  lastSyncAt = 0;
}
