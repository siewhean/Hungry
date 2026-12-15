# Hungry implementation review · 13 December 2026

## 14 December · Pilot37

Independent review scored functionality 3.5/5, visuals 3.5/5 and release readiness 3/5. The paired instant flow now looks for a main before a side or drink when there is no explicit quiz choice. Course inference uses menu names and categories when the course field is missing. A saved radius and dietary limits still apply. The first on-device result was Greendot Jurong Point’s mushroom rendang bento for S$10.90. It took 5124 ms from screen mount to action layout. A later attempt prompted for location. Do not count a location prompt as a successful pick.

The private gateway now reloads snapshots in the background. Six consecutive successful generations were observed. The hosted menu review covers 51 exact beef preference matches, of which 23 appeared in a sample 500-row Pioneer response. Beef preference evidence comes from merchant menus, not an ingredient or allergy guarantee. No approved photos were available. Do not expand to unverified catalogue labels. Repeat on a confirmed current location and profile, separate network and render durations, and benchmark against the frozen rubric.

## 14 December · Pilot36

Independent QA scored functionality 4/5, visuals 3.5/5 and release readiness 3/5. The detail scroll area now ends above the floating actions. The fifth star is below the captured viewport and still needs a hands-on check. The Wi-Fi run confirms the four destinations with the same dietary requirement. Direct-link timing does not establish tap latency. All 336 focused tests passed and TypeScript exited cleanly.

## 14 December · Pilot35
The iPhone 14 showed a useful distinction between Discover's broader area and the default 1 km pick. Pilot34 had no match at that distance and hid radius expansion. Pilot35 checks the next distance for an empty first dietary search on the paired feed, up to 4 km. The first selected radius, building, budget and dietary constraints remain binding when specified. On LTE the 2 km result showed Pioneer Mall French Fries for S$3.30 at 1.3 km. The menu showed one matching item. This verifies an individual journey via deep links. The sample does not prove that a side dish makes a good meal or that timing targets hold across users.

## 14 December · Pilot34

The independent Pilot33 device screenshot review scored functionality 4/5, visuals 3/5 and release readiness 3/5. Pilot34 reduces the photo placeholder height, removes dish title truncation and reserves scroll viewport space for the stall toolbar. The 30-second cache now tolerates location jitter within 225 m of the original rounded point and checks exact distance on each use. Installed on iPhone 14. The first launch was blocked by the device lock. Device timing and accessibility checks are outstanding.

## Hosted phone pilot · 22:08 SGT

The temporary Mac jobs are retired. A restricted HUNGRYDB reader and the existing publication database now serve the paired iPhone via the [hosted API](../scripts/oracle-phone/deploy.md). Pilot27 rendered the canonical dish and stall pages. After unlock, Pilot31 rendered all four routes. Independent review rated function 4/5, visuals 3/5 and release 2/5. Pilot33 then aligned the dietary wording and applied the saved filter to the menu and related dishes. The menu opened with three matching items. Direct links tested each route separately.

The independent Pilot24 source review flagged stale cached results and an overbroad incomplete-search rule. Both were corrected. In the follow-up audit, unverified negative ingredient labels were still entering Discover through legacy enrichment. That path is now disabled for the paired feed. See [exact reviewed items](../scripts/oracle-phone/approved.sql) and [verification](verification.md). The menu-based classification is limited to the beef preference. No other dietary coverage has been demonstrated.

The 30-request API p95 was 1.825 seconds. The app's candidate code found five open matches in a sample Pioneer replay. Direct tap-to-result timing, physical device repeatability and independent field confirmation remain open. A single manual food preference list cannot support a general release.

## Private phone pilot · evening update

Pilot23 · A separate reviewer scored the captured journey 4/5 functional and 3/5 visual. The explanation now agrees and the action bar is opaque. The search hint clips, photos are missing and the header moves after loading. Direct button interaction, timing, repeated loads and result actions remain unverified. No release score upgrade.

Pilot22 rendered Discover and a pick on iPhone 14. Independent screenshot review scored functionality 3/5, visual quality 3/5, evidence 2/5 and release readiness 1/5. These are pilot observations only. The same dish received inconsistent taste explanations, text showed through the action bar and approved images were missing.

Keep external rollout closed. Repeat cold launches and direct taps across networks (30 trials per device/network), check the field sample of 200 outlets and run 120 blinded scenarios. Record failures and visible timing separately from API latency. The 211 acceptance criteria still require individual evidence.

## Earlier review

Two independent reviewers received the original audit and working tree without the requested score or developer conversation. They reviewed source and earlier evidence. Their provisional judgments precede the follow-up fixes below. They did not test the device. The [frozen rubric](product-parity-acceptance.md) governs release acceptance.

| Area | Dec 9 | Independent assessment | Implemented and remaining |
| --- | --- | --- | --- |
| Home | 3 | 3 source | One-tap entry exists. Physical Pioneer launch failed repeatedly. The observed failed Home path scores 1 on the rubric. |
| Recommendations | 2 | 2 last live, 3 source | Eligibility checks before ranking and neutral rerolls. Live one-tap success and blinded lift remain unproven. |
| Catalogue | 2 | 2 | 250 candidates held. No independent field acceptance. Dietary flags and detail status still differ. |
| Database | 2 | 2 | OCR and vote migrations exist locally. Oracle rehearsal and effective affinity correction need evidence. |
| Search and details | 3 | 2 | Prior Chicken Rice timeout. Verify result latency and constraints on device. |
| Posts and reviews | 3 | Posts 2, review discovery 3, review UI 4 | Private logging and opt-in covered. Review sorting still applies only to loaded pages. Check edits and deletions against live affinity. |
| Entry, accessibility and paid | 2 | Unverified | Full first-run, assistive technology and purchase recovery checks outstanding. |
| Saved and social | 3 | Unverified | Saved search changes exist. Verify cross-account isolation and offline recovery. |
| Web and merchant | 2 | Unverified | Merchant profile and recovery changes exist. Verify deployed links, role enforcement and recovery. |

All numbers are out of five. The 147 mobile entries, 55 web entries and 9 workflows in the original ledger still lack full signed-candidate acceptance. This review samples findings and does not certify all 211 entries.

## Follow-up changes

- Guard post completion and composer reset against account changes. A second review caught an upload race. The service now verifies authorship and uses the original owner’s client for uploads, publishing and cleanup. Run publish regressions and test switching accounts on a device.
- Verify capped Quick Bites prices in batches against the same 90-day menu or counter rule as Decide. Verify real coverage and empty-state behavior.
- Share one temporary failure retry between Splash and Home. On transient GPS failure, use a nearby named area when available and omit centre-based distances. Preserve account and location checks. Do not retry access denials or rate limits.

## Next acceptance sequence

1. Stabilize Oracle reads and measure 30 trials per network, device and cache slice. Include cold start, transient failure, empty data and a working retry control. Recheck search and one-tap separately.
2. Validate eligibility and affinity after edits, deletions and account changes. Rehearse migrations and rollback on an Oracle-compatible isolated target.
3. Independently verify 200 or more stratified outlet pairs and 120 or more blinded ranking scenarios. Apply the frozen accuracy, relevance and latency criteria.
4. Repeat the signed-candidate journeys and matched competitor tasks with independent reviewers. Keep release on hold until every required gate passes.

## Device evidence

On December 13 the iPhone 14 launched Hungry 0.1.0 (3). GPS reads hit both the eight-second client deadline and, in a longer diagnostic run, a database statement timeout. The same-device trace recorded 13.07 seconds to HTTP 500 (57014) and 12.49 seconds to HTTP 502 for the named retry. An independent Mac probe returned ten Pioneer rows. The direct API check alone cannot establish a working Home screen.

The area-recovery candidate passed 30 unit tests and 81 render tests plus TypeScript. React act warnings remain in the render log. The tests include a successful recovery case that suppresses area-centre distances and an empty recovery case that preserves the error. The named-area fallback can differ from the original GPS radius and should be tested around area boundaries. No database migration was applied.
