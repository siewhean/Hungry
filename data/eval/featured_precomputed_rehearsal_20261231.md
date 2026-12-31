# Featured Precomputed Eligibility Rehearsal · 31 December 2026

## Summary

- **Database:** Local disposable PostgreSQL 18 + PostGIS cluster (TCP disabled, `mktemp -d`, rolled back). No hosted staging or production database was touched.
- **Migration:** `supabase/migrations/20261231190000_featured_eligibility_precomputed.sql`
- **Rollback + Re-apply + Smoke:** `REHEARSAL_OK` (all checks passed, zero drift).

## 3,000-Venue Synthetic Benchmark (Warm Medians, excluding run 0)

| Scenario | Flags | Before (`20261231171500`) | After (`20261231190000`) |
|---|---:|---:|---:|
| Dense (10 venues × 8 dishes) | 0 | 12.42 ms | **12.94 ms** |
| Dense (10 venues × 8 dishes) | 1 | 14.15 ms | **14.76 ms** |
| Dense (10 venues × 8 dishes) | 2 | 52.43 ms | **56.16 ms** |
| All rejected (4 digests) | 0 | 936.28 ms | **0.425 ms** |
| All rejected (4 digests) | 1 | 1,094.07 ms | **0.303 ms** |
| All rejected (4 digests) | 2 | 1,739.51 ms | **0.740 ms** |

`EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)` on 3,000-venue 2-flag all-rejected: `Execution Time: 0.750 ms` (`shared hit=2840`).

## SHA-256

- up · `9dea40a45202bd523a10ce274b8a9c21a4e2ddea4b266023327583e6bde4a499`
- down · `e320d0f67b575f2f8ea11606d62ac682e7ed752e9a537c9f241c3d87405cc3a1`
- smoke · `714a7631925d728310f09e99b8b7707e6c731b20c613b19063d0012045c048cf`
- test · `7741ff37ca0a665115c2670dc3fb0295fc595e96341620a96881dba7704a4e62`
