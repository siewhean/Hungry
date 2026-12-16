# Consumer page audit · 16 December 2026

Reviewed before changes against main 49edf97ce, including PRs #310, #313, #315 and #321. The December 9 plan puts explicit requirements and trustworthy supply first, followed by recommendation latency, feedback quality and a measured pilot. The December 14 pilot scores of 3.5/5 functionality, 3.5/5 visuals and 3/5 readiness concern a different build. PR #316 is open and excluded.

## Findings before this pass

| Area | Improvement since the December 9 report | Remaining failure and planned check |
| --- | --- | --- |
| Search and detail (3/5 baseline) | Search prefetch and attributed review media have landed | A zero-match query can drop typed constraints. Check results and personalized rails with combined requirements. |
| Quick Bites | Main uses a single feed read for See all | Saved dietary preferences are read but unused. Filter before collection ranking and stall grouping. Require evidence for every selected flag. |
| Saved and related workflows (3/5 baseline) | Saved can display a previous answer during a refresh | Retry sets an unchanged query. Verify a new read, partial matches and viewer isolation. |
| Reviews | Last-answer display and rating summaries have changed | A pending filter or incomplete page can look empty. Verify pending, failure and later-page states. |

The original plan is in /Users/Shared/hungry-full-audit-20261209/00-audit-and-plan.md. The frozen [acceptance criteria](https://github.com/siewhean/Hungry/blob/2beb27477/tasks/product-parity-acceptance.md) require independent release evidence. No new numeric score is inferred from source changes. Data verification (200 pairs), blind ranking (120 scenarios), device latency (30 trials per slice), accessibility and matched competitor tasks remain open.

## Results after local changes

| Page | Verified change | Still unverified |
| --- | --- | --- |
| Search | A no-match query keeps parsed diet and price until explicitly removed. Unsupported fallback and taste suggestions stay hidden. Stale results disappear on query changes. | Live search accuracy, suggestions and latency. The unused parsing experiment was retired to make requirements consistent. |
| Quick Bites | The grid and stall list use the same eligible dishes. The test narrows a single live-shaped feed from one matching dish to none when a second flag is added. | Source flag accuracy and ingredient evidence. A missing flag excludes the dish. |
| Saved | Retry issues fresh reads without editing the query. Partial results survive another source failing. Viewer changes invalidate prior results. | Physical network recovery and completeness beyond the 200 recent reviews searched. |
| Reviews | Pending requests and errors have distinct handling. Retry repeats the query. More pages can be requested before declaring no matches. | Server-side filtered pagination and large live histories. |
| Dish Reviews | The photo filter remains usable while later pages might contain photos. The empty message describes the loaded subset. | Device layout, assistive technology and live pagination. |

### Independent check

A separate reviewer checked the implementation and identified lost reviews on list failure. After the fix the reviewer reran 12 Saved hook tests successfully. The 28 previously affected contract and experiment tests passed in independent review. These counts overlap the suite totals.

The unit run passed 3,439 tests with two skipped. The focused render runs passed 171 Saved, Search and review cases plus 67 Discover cases. TypeScript and Prettier passed. ESLint reported 23 warnings and no errors. React emitted act warnings in the test harness. These are local results using shared dependencies. No app build, hosted deployment or physical-device checks were performed for this revision.

**Assessment** — Functional improvement demonstrated on all five pages. Retain the December 9 scores as historical references. Updated release ratings remain unverified. Next, test a signed build with delayed and interrupted requests, compare results to verified catalogue facts, and run the frozen accessibility and competitor tasks.

## Physical iPhone follow-up · 16 December

Device integration 9577bd7dc combines #316 and #323. The diagnostic builds used temporary navigation links into the real screens. The final installed Main59 excludes these links. It reuses the signed native shell with a newly compiled Hermes bundle. Screenshots are local under /Users/Shared/hungry-parity-verification/oracle-ios-20261210.

| Page | Observed on iPhone | Source boundary |
| --- | --- | --- |
| Quick Bites | 14 dishes. Both previously clipped names fit in h57bites59.png. | Paired HUNGRYDB nearby feed. Placeholder images and clipped stall chip remain. |
| Search | Over 100 laksa results. Halal and under S$5 remained selected at zero matches. | Raw catalog service. No proof of HUNGRYDB reads. |
| Saved | Empty saved list with Discover action. | Account data. No populated list verified. |
| Reviews | Empty review feed with previously visited places. | Account and review APIs. No populated feed verified. |
| Dish Reviews | h57dish58.png shows Earl Grey Milk Tea instead of an anonymous header. No written reviews. | Paired Oracle dish metadata, separate review service. |

A separate read-only Oracle query counted 159,612 menu items including 934 names containing laksa. This is an inventory check only. The paired endpoint offers nearby and detail reads. Full database-backed search needs a query API. Saved and written reviews require authenticated per-viewer records and access checks. No user data was migrated.

Independent QA graded evidence for title wrapping and dish identification 4/5 only. Verify Dynamic Type, VoiceOver, longer titles, populated histories and recovery before reassessment. No overall score increase is certified.
