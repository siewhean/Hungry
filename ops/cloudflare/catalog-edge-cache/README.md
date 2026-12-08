# Catalog edge cache (Cloudflare Worker)

The API runs on the Phoenix VM, about 1 s round trip from Singapore (measured 2026-12-08), while
the database answers a search in 5-120 ms. This Worker keeps the three search reads
(`catalog_suggest`, `catalog_raw_dishes_page`, `catalog_raw_venues_page`) in Cloudflare's
Singapore cache for 60 s, so the same search from any diner answers from Singapore. The first
search for new text still goes to Phoenix.

Safe to share between diners: these reads give every caller the same answer, and the app's public
anon key can call them anyway. Only 200 answers to POSTs carrying the app's anon key are kept;
everything else goes to the VM unchanged. If the Worker fails, the request goes to the VM as usual.
Responses carry `x-hungry-edge-cache: HIT | MISS | BYPASS`.

## Deploy (sh, on the Mac, from a fresh clone of main)

```bash
export PATH="$HOME/.nvm/versions/node/v24.18.0/bin:$PATH"
cd ops/cloudflare/catalog-edge-cache
KEY="$(grep '^EXPO_PUBLIC_SUPABASE_ANON_KEY=' ../../../.env.production | cut -d= -f2-)"
npx --yes wrangler@4 login
npx --yes wrangler@4 deploy --var "ANON_KEY:$KEY"
```

Check (the second call should say HIT):

```bash
for i in 1 2; do curl -s -o /dev/null -D - -X POST https://api.usehungry.com/rest/v1/rpc/catalog_suggest \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  --data '{"p_prefix":"ch","p_limit":8}' | grep -i -E '^(x-hungry-edge-cache|cf-cache-status)'; done
```

Logs: `npx wrangler@4 tail hungry-catalog-edge-cache`. Undo: `npx wrangler@4 delete hungry-catalog-edge-cache`
(requests then go straight to the VM again). Workers Free allows 100,000 requests a day.

Abuse: cache hits skip the VM's per-IP caps (they cost the VM nothing). If needed, add a
Cloudflare rate-limiting rule on `/rest/v1/rpc/catalog_` (one rule is free).
