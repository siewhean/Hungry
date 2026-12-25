export const READ_TIMEOUT_MS = 8_000;
export const UPLOAD_TIMEOUT_MS = 15_000;

export class RequestTimeoutError extends Error {
  constructor() {
    super("The connection timed out.");
    this.name = "RequestTimeoutError";
  }
}

export async function withNetworkTimeout<T>(
  request: (signal: AbortSignal) => Promise<T> | PromiseLike<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(() => request(controller.signal)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new RequestTimeoutError());
          controller.abort();
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function isRetryableNetworkError(error: unknown): boolean {
  if (error instanceof RequestTimeoutError) return true;
  const failure = error as { status?: number; code?: string; message?: string } | null;
  return (
    error instanceof TypeError ||
    (typeof failure?.status === "number" && failure.status >= 500) ||
    failure?.code === "57014" ||
    /network request failed|failed to fetch|connection timed out|load failed/i.test(
      failure?.message ?? "",
    )
  );
}

/**
 * Whether a read is worth sending again at once. A dropped connection or a gateway hiccup is.
 * A read that ran out of time is not: the database is still working on (or has just cancelled)
 * the same query, so sending it again only doubles the load and the wait. Before 2026-12-16 a
 * slow search was sent three times, which the server logged as cancelled requests (499).
 */
export function isRetryableReadFailure(error: unknown): boolean {
  if (error instanceof RequestTimeoutError) return false;
  const failure = error as { status?: number; code?: string; message?: string } | null;
  if (failure?.code === "57014") return false;
  if (typeof failure?.status === "number") return [502, 503, 504].includes(failure.status);
  return isRetryableNetworkError(error);
}

/** One extra try after a dropped connection; slow reads are never repeated. */
const READ_ATTEMPTS = 2;

export async function readWithNetworkPolicy<T>(
  request: (signal: AbortSignal) => Promise<T> | PromiseLike<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await withNetworkTimeout(request, READ_TIMEOUT_MS);
    } catch (error) {
      if (attempt >= READ_ATTEMPTS - 1 || !isRetryableReadFailure(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** attempt + Math.random() * 100));
    }
  }
}

// PostgREST RPC calls use POST. Only the audited read allowlist can be retried.
const IDEMPOTENT_CATALOG_RPCS = new Set([
  "catalog_raw_dishes_page",
  "catalog_raw_venues_page",
  "catalog_raw_dish_detail",
  "catalog_raw_venue_detail",
  "catalog_raw_map_view",
  "get_discovery_feed_by_location",
  "get_dish_detail",
  "get_stall_header",
  "get_stall_menu_page",
  "get_venue_detail",
  "get_launch_zone_places",
  "get_onboarding_zone_dishes",
  "get_review_feed_page",
  "search_dishes",
]);

function getUrlPathname(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
}

export function createPolicyFetch(fetcher: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const request = typeof input === "object" && "method" in input ? input : undefined;
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const path = getUrlPathname(url);
    const callerSignal = init?.signal ?? request?.signal;
    // Some service callers already manage their own cancellation or policy.
    if (callerSignal) return fetcher(input, init);
    const isRead =
      method === "GET" ||
      method === "HEAD" ||
      (method === "POST" && IDEMPOTENT_CATALOG_RPCS.has(path.split("/rest/v1/rpc/")[1]));
    const isUpload =
      (method === "POST" || method === "PUT") &&
      path.startsWith("/storage/v1/object/") &&
      !path.startsWith("/storage/v1/object/sign/");
    if (isUpload)
      return withNetworkTimeout((signal) => fetcher(input, { ...init, signal }), UPLOAD_TIMEOUT_MS);
    if (!isRead) return fetcher(input, init);
    let lastServerFailure: Response | undefined;
    try {
      return await readWithNetworkPolicy(async (signal) => {
        let response = await fetcher(input, { ...init, signal });
        // PostgREST results are bounded by the server's page limits. Consume the
        // body inside the deadline even on browsers that resolve fetch at headers.
        // Leave storage reads streaming so large files are not buffered here.
        if (
          path.startsWith("/rest/v1/") &&
          method !== "HEAD" &&
          response.status !== 204 &&
          response.status !== 205 &&
          response.status !== 304
        ) {
          response = new Response(await response.text(), {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
          });
        }
        if (response.status >= 500) {
          lastServerFailure = response;
          throw { status: response.status };
        }
        return response;
      });
    } catch (error) {
      if (lastServerFailure) return lastServerFailure;
      throw error;
    }
  };
}
