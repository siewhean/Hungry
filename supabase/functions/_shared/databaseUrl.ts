// @ts-nocheck
// The address a function uses for its own database calls (RPCs and table reads with the service
// role). On the self-hosted stack SUPABASE_INTERNAL_URL is http://kong:8000, so those calls stay
// inside Docker instead of leaving the VM, going through Cloudflare and coming back. On Dec 13 a
// short Cloudflare 502 on that round trip failed report-digest and process-account-deletions.
// Hosted Supabase sets no SUPABASE_INTERNAL_URL, so it falls back to SUPABASE_URL.
//
// Use it only for database calls. Anything that becomes a link someone else opens (emailed links,
// public or signed storage URLs, URLs sent to outside APIs) must keep using SUPABASE_URL.
export function databaseApiUrl(): string {
  return Deno.env.get("SUPABASE_INTERNAL_URL") || Deno.env.get("SUPABASE_URL") || "";
}
