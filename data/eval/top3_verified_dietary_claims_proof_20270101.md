# Top 3 Verified Dietary Claims Proof (Read-Only Live) · 2027-01-01

- **Migration:** [`supabase/migrations/20270101014000_top_picks_verified_dietary_claims.sql`](file:///Users/Siew%20Hean/Documents/GitHub/Hungry-worktrees/home-5of5-unified/supabase/migrations/20270101014000_top_picks_verified_dietary_claims.sql)
- **Database:** `hungry-prod-db` (`BEGIN READ ONLY; ... ROLLBACK;`, zero live DB writes)
- **Query:** `ARRAY['halal','beef_free']`, `lunch`, `1000 m`, `per_stall = 3`, `limit = 36`

## 1. Before vs. After Verified-Claim Coverage (Top 36 Rows)

| Hub | Before Total | Before Both Claims Verified | After Total | After Both Claims Verified |
|---|---:|---:|---:|---:|
| `pioneer` | 36 | 21 | 36 | **23** |
| `jurong_point` | 36 | 27 | 36 | **36** |
| `tampines` | 36 | 22 | 36 | **36** |
| `orchard` | 36 | 22 | 36 | **36** |
| `ang_mo_kio` | 36 | 0 | 36 | **0** |

> `ang_mo_kio` remains at `0` verified claims because all `132` legacy `{halal,beef_free}` standalone-meal candidates within 1 km of AMK Hub currently lack rows in `public.dish_dietary_claims` (flagged in [`catalogue_remediation_queue_20261231.md`](file:///Users/Siew%20Hean/Documents/GitHub/Hungry-worktrees/home-5of5-unified/data/eval/catalogue_remediation_queue_20261231.md)).

## 2. Live Read-Only `EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)`

- **Pioneer (`1.3376, 103.6973`):** `Execution Time: 60.896 ms` (`shared hit=5877 read=12`, 36 rows)
- **Orchard (`1.3005, 103.8390`):** `Execution Time: 101.635 ms` (`shared hit=18306 read=12`, 36 rows)
