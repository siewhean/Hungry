/**
 * Cloudflare Worker: keeps the public catalog search reads in Cloudflare's Singapore cache for
 * a minute, so a repeated search answers from Singapore (~50 ms) instead of travelling to the
 * Phoenix VM and back (~1 s, measured 2026-12-08).
 *
 * What it caches: POST /rest/v1/rpc/{catalog_suggest, catalog_raw_dishes_page, catalog_raw_venues_page}
 * with a JSON body, sent with the app's public anon apikey. These three reads return the same
 * answer for every caller (the anon role can call them too), so one cached copy is safe to share.
 * Everything else, and any answer that is not a 200, goes straight to the VM untouched.
 *
 * Cache key: the RPC name plus a SHA-256 of the body with its keys sorted, so the same search in a
 * different key order shares one copy. A new catalog release shows within CACHE_SECONDS.
 * Cache hits skip the VM's per-IP request caps; they cost the VM nothing, and Cloudflare's
 * own rate limiting covers abuse at the edge (README).
 *
 * If anything here throws, the request is passed to the VM unchanged, so the Worker can only
 * make a read faster, never break it. Failures are logged (Workers Logs, `wrangler tail`).
 */

export const CACHED_RPCS = new Set([
  "catalog_suggest",
  "catalog_raw_dishes_page",
  "catalog_raw_venues_page",
]);
export const CACHE_SECONDS = 60;
/** Bodies and answers past these sizes are not cached (a search body is ~200 bytes). */
export const MAX_BODY_BYTES = 4_096;
export const MAX_ANSWER_BYTES = 512 * 1024;
export const CACHE_STATUS_HEADER = "x-hungry-edge-cache";

export interface Env {
  /** The app's public anon key (EXPO_PUBLIC_SUPABASE_ANON_KEY); passed with `wrangler deploy --var`. */
  ANON_KEY?: string;
}

export interface EdgeCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

export interface Deps {
  cache: EdgeCache;
  fetchOrigin: (request: Request) => Promise<Response>;
  waitUntil: (work: Promise<unknown>) => void;
  log: (message: string, error?: unknown) => void;
}

const RPC_PATH = /^\/rest\/v1\/rpc\/([a-z_]+)$/;

/** The RPC this request may be cached under, or null when it must go straight to the VM. */
export function cacheableRpc(request: Request, env: Env): string | null {
  if (request.method !== "POST") return null;
  const url = new URL(request.url);
  if (url.search) return null;
  const match = RPC_PATH.exec(url.pathname);
  if (!match || !CACHED_RPCS.has(match[1])) return null;
  if (!env.ANON_KEY || request.headers.get("apikey") !== env.ANON_KEY) return null;
  if (!/^Bearer \S+$/.test(request.headers.get("authorization") ?? "")) return null;
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return null;
  // Another schema or a non-default answer shape would need its own copy; send those through.
  // supabase-js sends Content-Profile: public on every rpc call.
  if (request.headers.has("accept-profile")) return null;
  const profile = request.headers.get("content-profile");
  if (profile !== null && profile !== "public") return null;
  const accept = request.headers.get("accept");
  if (accept && accept !== "*/*" && !accept.startsWith("application/json")) return null;
  if (request.headers.has("prefer")) return null;
  return match[1];
}

/** JSON with object keys sorted at every level, so key order never splits the cache. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .filter((key) => record[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Returns true when the RPC body carries per-user personalization parameters that must never share a cache entry. */
export function hasPersonalizedBody(parsed: unknown): boolean {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  const record = parsed as Record<string, unknown>;
  if (record.p_user_vector !== undefined && record.p_user_vector !== null) return true;
  if (Array.isArray(record.p_exclude_dish_ids) && record.p_exclude_dish_ids.length > 0) {
    return true;
  }
  return false;
}

/** The GET request the cached copy is stored under (the Cache API only stores GETs). */
export async function cacheKeyFor(
  origin: string,
  rpc: string,
  parsedBody: unknown,
): Promise<Request> {
  const canonical = canonicalJson(parsedBody);
  return new Request(`${origin}/__hungry-edge-cache/${rpc}/${await sha256Hex(canonical)}`, {
    method: "GET",
  });
}

function withStatus(response: Response, status: "HIT" | "MISS" | "BYPASS"): Response {
  const copy = new Response(response.body, response);
  copy.headers.set(CACHE_STATUS_HEADER, status);
  return copy;
}

export async function handle(request: Request, env: Env, deps: Deps): Promise<Response> {
  let rpc: string | null = null;
  try {
    rpc = cacheableRpc(request, env);
  } catch (error) {
    deps.log("catalog-edge-cache: request check failed", error);
  }
  if (!rpc) return deps.fetchOrigin(request);

  let key: Request;
  let body: string;
  try {
    body = await request.clone().text();
    if (body.length === 0 || body.length > MAX_BODY_BYTES) {
      return withStatus(await deps.fetchOrigin(request), "BYPASS");
    }
    const parsedBody: unknown = JSON.parse(body);
    if (hasPersonalizedBody(parsedBody)) {
      return withStatus(await deps.fetchOrigin(request), "BYPASS");
    }
    key = await cacheKeyFor(new URL(request.url).origin, rpc, parsedBody);
    const hit = await deps.cache.match(key);
    if (hit) return withStatus(hit, "HIT");
  } catch (error) {
    // A body that is not JSON, or a cache that is unavailable: the VM answers as usual.
    deps.log(`catalog-edge-cache: lookup failed for ${rpc}`, error);
    return deps.fetchOrigin(request);
  }

  const answer = await deps.fetchOrigin(request);
  const size = Number(answer.headers.get("content-length") ?? "0");
  if (answer.status !== 200 || size > MAX_ANSWER_BYTES) return withStatus(answer, "BYPASS");

  try {
    const text = await answer.clone().text();
    if (text.length <= MAX_ANSWER_BYTES) {
      const stored = new Response(text, {
        status: 200,
        headers: {
          "content-type": answer.headers.get("content-type") ?? "application/json; charset=utf-8",
          "cache-control": `public, max-age=${CACHE_SECONDS}`,
        },
      });
      deps.waitUntil(
        deps.cache
          .put(key, stored)
          .catch((error: unknown) =>
            deps.log(`catalog-edge-cache: store failed for ${rpc}`, error),
          ),
      );
    }
  } catch (error) {
    deps.log(`catalog-edge-cache: could not read the answer for ${rpc}`, error);
  }
  return withStatus(answer, "MISS");
}

interface WorkerContext {
  waitUntil(work: Promise<unknown>): void;
}

export default {
  async fetch(request: Request, env: Env, ctx: WorkerContext): Promise<Response> {
    const { caches } = globalThis as unknown as { caches: { default: EdgeCache } };
    return handle(request, env, {
      cache: caches.default,
      // A Worker's fetch to its own hostname goes to the origin (the tunnel), not back here.
      fetchOrigin: (forward) => fetch(forward),
      waitUntil: (work) => ctx.waitUntil(work),
      log: (message, error) =>
        console.error(message, error instanceof Error ? error.message : error),
    });
  },
};
