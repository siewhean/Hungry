import type { ImportContent } from "./types";

const MAX_URL = 2048;
const MAX_NOTE = 1000;
const SENSITIVE_QUERY =
  /^(access[_-]?token|auth[_-]?token|auth|authorization|id[_-]?token|api[_-]?key|token|sig|signature|password|credential|key|x-amz-.*|x-goog-.*)$/i;
const SOCIAL_TRACKING = new Set([
  "igsh",
  "igshid",
  "si",
  "fbclid",
  "_t",
  "_r",
  "is_from_webapp",
  "sender_device",
]);
const KEY_ID = /^[A-Za-z0-9_-]+$/;
const DNS_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export function normalizeImportUrl(input: string): string {
  const invalid = () => new Error("Use a public HTTPS link without a sign-in or access code.");
  if (input.length > MAX_URL || /[\u0000-\u0020\u007f\\]|\s/.test(input)) throw invalid();
  // React Native's URL does not expose username and its query serializer
  // can rewrite values. Validate the complete authority and keep unknown URLs verbatim.
  const parts = /^https:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(input);
  if (!parts) throw invalid();
  const [, authority, path, query = "", hash = ""] = parts;
  const host = authority.toLowerCase();
  if (
    !DNS_HOST.test(host) ||
    host.endsWith(".local") ||
    host.endsWith(".localhost") ||
    /%0[ad]|%00/i.test(input)
  )
    throw invalid();
  let params: URLSearchParams;
  try {
    if (
      encodeURI(input).replace(/%[0-9A-F]{2}/gi, "_").length > MAX_URL ||
      /[?&#][^=&#]*%[0-9a-f]{2}[^=&#]*=/i.test(input)
    )
      throw invalid();
    params = new URLSearchParams(query);
    const fragmentParams = new URLSearchParams(hash.slice(1));
    const hasSensitiveKey = (values: URLSearchParams) => {
      let sensitive = false;
      values.forEach((_value, key) => {
        if (SENSITIVE_QUERY.test(key)) sensitive = true;
      });
      return sensitive;
    };
    if (hasSensitiveKey(params) || hasSensitiveKey(fragmentParams)) throw invalid();
  } catch {
    throw invalid();
  }

  if (host === "instagram.com" || host === "www.instagram.com") {
    const match = path.match(/^\/(p|reel|tv)\/([A-Za-z0-9_-]+)\/?$/);
    if (match) return `https://www.instagram.com/${match[1]}/${match[2]}/`;
  }
  if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(host)) {
    const videoId =
      host === "youtu.be"
        ? path.match(/^\/([^/]+)\/?$/)?.[1]
        : (path.match(/^\/(?:shorts|live)\/([^/]+)\/?$/)?.[1] ??
          (path === "/watch" ? params.get("v") : null));
    if (videoId && KEY_ID.test(videoId)) return `https://www.youtube.com/watch?v=${videoId}`;
  }
  if (host === "tiktok.com" || host === "www.tiktok.com") {
    const match = path.match(/^\/@([A-Za-z0-9_.]+)\/(video|photo)\/(\d+)\/?$/);
    if (match) return `https://www.tiktok.com/@${match[1]}/${match[2]}/${match[3]}`;
  }
  // Known shares can be bookmarked without resolving redirects on a Hungry server.
  let retainedQuery = query;
  if (
    [
      "vm.tiktok.com",
      "vt.tiktok.com",
      "facebook.com",
      "www.facebook.com",
      "m.facebook.com",
      "fb.watch",
    ].includes(host)
  ) {
    const pairs = query
      .slice(1)
      .split("&")
      .filter((pair) => {
        const key = decodeURIComponent(pair.split("=", 1)[0].replace(/\+/g, " "));
        return !key.startsWith("utm_") && !SOCIAL_TRACKING.has(key);
      });
    retainedQuery = pairs.length ? `?${pairs.join("&")}` : "";
  }
  return `https://${host}${path || "/"}${retainedQuery}${hash}`;
}

export function parseImportContent(
  text: string,
  note?: string,
  fromSystemShare = false,
): ImportContent {
  const trimmed = text.trim();
  const match = /https?:\/\/[^\s<>"']+/i.exec(trimmed);
  const rawUrl = match?.[0].replace(/[.,;!?]+$/, "").replace(/\)+$/, "");
  const sourceUrl = rawUrl ? normalizeImportUrl(rawUrl) : null;
  const surroundingText = match
    ? [trimmed.slice(0, match.index), trimmed.slice(match.index + match[0].length)]
        .map((part) => part.trim())
        .filter(Boolean)
        .join("\n")
    : trimmed;
  const privateNote = (note?.trim() || surroundingText).replace(/\u0000/g, "").trim();
  if (!sourceUrl && !privateNote) throw new Error("Share a link or add a note.");
  if (!fromSystemShare && privateNote.length > MAX_NOTE) {
    throw new Error("Keep the note to 1,000 characters.");
  }
  const boundedNote = privateNote.slice(0, MAX_NOTE).replace(/[\uD800-\uDBFF]$/, "");
  return { sourceUrl, note: boundedNote || null };
}
