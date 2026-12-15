# Hungry product parity acceptance

The [13 December hosted phone pilot](parity-recheck-20261213.md) adds single-device evidence only. All frozen acceptance thresholds still apply.

Baseline `8c2284bf1`, audited mobile and web route inventory from 9 December 2026. The integration worktree uses `codex/hungry-product-parity`. The acceptance ledger also names cross-platform workflows. The auditor records versions and evidence before certifying a candidate.

- [Frozen route and workflow ledger](product-parity-acceptance.csv)
- [Prior product audit](</Users/Shared/hungry-full-audit-20261209/00-audit-and-plan.md>)
- [Baseline and implementation verification](verification.md#full-app-product-parity)

## Scoring and release

| Rating | Required evidence |
| --- | --- |
| 1 | Core journey blocked or materially misleading |
| 2 | Core workflow runs with a significant correctness or recovery failure |
| 3 | Normal path works with meaningful gaps |
| 4 | Required behavior works and representative evidence or a secondary gate remains open |
| 5 | Every required behavior, accessibility, data integrity, recovery and applicable competitor check passes on the pinned release candidate |

An area takes the lowest required score. Missing evidence is **Unverified**. Existing routes, access restrictions, and feature flags remain in the ledger. A fresh auditor owns the holdout, runs on physical iOS and Android plus deployed web, and records the build commit, flags, catalogue revision, migration ledger and redacted evidence. Release stays closed to external pilot traffic until every required workflow earns 5/5.

- Verify at least 200 stratified dish–outlet pairs independently. Require at least 95% agreement for each asserted exact-outlet, dine-in-price, and scheduled-opening field, with separate missing denominators. Require zero observed strict-constraint violations and unsupported dietary or availability claims.
- Run at least 30 trials per device, network and cache slice. Require p95 at most 2 seconds warm and 4 seconds on representative good mobile data from tap to actionable pick. Keep timeout and no-pick outcomes in the record.
- Judge at least 120 held-out Singapore ranking scenarios blind against a nearby/open baseline. Require a positive improvement with a 95% confidence interval above zero and review priority slices independently.
- Match tasks on locally accessible competitor versions, randomize order and record success, actions, time and correctness. Apply the frozen 5 percentage point success and 15% median-time margins where the workflows are comparable. Use internal or contracted participants on production-shaped staging before the external pilot.
- Rehearse migration and catalogue rollback, verify role isolation and rerun shared paths after fixes. Audit the same signed builds and backend intended for release.

## Current holds

Oracle Cloud is the active backend, as confirmed by the owner on December 10. The Oracle cutover checkout at `31e6404e` points mobile build profiles to `api.usehungry.com`. Read-only checks using the configured public app key returned HTTP 200 for Auth health and a bounded dishes read. The parity checkout still points its build profiles to the former managed hosts. Build acceptance must use the Oracle configuration and the exact parity revision under test.

The former managed staging API returned HTTP 402 and its schema drifted from the former managed production project. Both findings apply to the former managed projects. The parity checkout has 17 missing rehearsal receipts. The Oracle migration ledger and a schema-compatible, isolated rehearsal target still need verification before applying changes. Authenticated workflows, media, and the two new migration rehearsals remain open.

The Oracle-configured iOS simulator bundle launched and reached guest Home. Discover rendered Oracle data after the December 11 fix. One-tap recommendations remain open. Both RPCs initially returned HTTP 500 / `57014`. Later Oracle probes returned 10 area results and 50 nearby dishes, while Chicken Rice text search reproduced a PostgreSQL statement timeout. The simple catalogue read continued to work. Guest Search reached the sign-in gate. Signed-in behavior is still unverified.

The Jurong West candidate queue contains 250 held dish–outlet pairs across 25 outlets. None has dated exact-outlet menu and price verification required for the field pilot. Signed-device acceptance, paid sandbox acceptance, automatic OCR re-triggering, and independent human benchmarks remain open.
