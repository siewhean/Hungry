# Hungry shared agent handoff

Read the latest entry for your task before editing. Check the actual worktree with `pwd`, `git branch --show-current`, `git rev-parse --short HEAD` and `git status --short`. The entries below record local observations at the time of each handoff. A branch tip alone cannot reproduce uncommitted work.

## Where to resume

| Work | Branch and HEAD observed 15 Dec 2026 | Local checkout |
| --- | --- | --- |
| Current swipe deck, Discover and paired Oracle iPhone pilot | `codex/hungry-main-phone` · `3b9a6575b` | `~/.codex/worktrees/hungry-main-phone/Hungry-main` |
| Earlier phone pilots, private Oracle gateway source and audit ledger | `codex/hungry-product-parity` · `8c2284bf1` | `~/.codex/worktrees/hungry-product-parity/Hungry-main` |
| Shared handoff and separate staging checkout | `codex/unified-staging` · `29fa97f8d` | `~/Documents/GitHub/Hungry-main` |
| Workbook and database migration reference | `claude/project-thread-rsrdml` · `721786b8e` at inspection | `~/Documents/GitHub/Hungry` |

The user chose the current main swipe stack. Continue the paired pilot in the **phone worktree**. The earlier “Your pick” page is retired for this task. Keep staging work separate. The legacy checkout's branch at migration time was not verified. The table records its current location for reference.

## How to log work

Append a short entry when starting, after meaningful changes or verification, and before pausing, handing off or finishing. Use the same task ID for related entries. Keep earlier entries intact. For parallel work, record file ownership. The coordinating agent should include delegated work and independent QA. Update the branch-local backlog, verification and session log as appropriate. Never include credentials, tokens, wallet contents or private device identifiers.

### Entry format

- **YYYY-MM-DD HH:MM SGT · task ID · agent · started / progress / blocked / complete**
- **Branch and checkout** — branch, short HEAD, path or row above, and uncommitted state.
- **Changes** — scope, files, decisions and why.
- **Evidence** — commands, results, build, environment and artifact locations. Distinguish local, hosted and physical-device checks.
- **Remaining** — open risks, blockers and next action. Say explicitly when checks were skipped.

## Work history

### 2026-12-13 to 2026-12-14 · Oracle and earlier pilots · Codex · retrospective

- **Branches** — workbook checkout above for Oracle provisioning. `codex/hungry-product-parity` for the paired gateway and earlier iPhone builds through Pilot37.
- **Changes** — loaded HUNGRYDB, added private authenticated catalogue reads and hosted snapshot refresh. Kept Oracle credentials off the phone. Integrated nearby dishes, dietary evidence and full dish and stall details. Pilot35–37 covered location, detail toolbar clearance and meal prioritisation.
- **Evidence** — see `tasks/session-log.md` in the workbook checkout and `tasks/parity-recheck-20261213.md`, `tasks/verification.md` and `scripts/oracle-phone/` in the parity worktree.
- **Remaining** — prior scores apply to those builds. Use the current deck for UI work.

### 2026-12-14 to 2026-12-15 · MAIN-DECK-38 through MAIN-DISCOVER-45 · Codex · retrospective

- **Branch** — `codex/hungry-main-phone` based on the then-current remote main at `3b9a6575b`. Local changes remain uncommitted.
- **Changes** — brought Oracle reads to the existing swipe deck. Fixed the search and Home promise wrappers, widened nearby searches, preserved location and filtered by hours and dietary evidence. Kept promoted cards mounted, isolated tap arrows from dragging, previewed the next ranking, wrapped titles and restored eligible picks after exhaustion. Kept retry panels mounted.
- **Files** — `src/components/decide/`, `src/app/screens/discover/`, `src/lib/services/oraclePhone.ts`, `serviceProvider.ts` and `supabase/supabaseRepository.ts` under the same services directory. Design notes in `design/decide-main-39.md`.
- **Evidence** — phone worktree `tasks/verification.md` and `tasks/session-log.md`. Physical captures showed a left drag, the next card and Oracle dishes. Continuous swipe motion and right-swipe verification remain incomplete.

### 2026-12-15 · MAIN-55 · Codex · installed, audit ongoing

- **Branch** — `codex/hungry-main-phone` at `3b9a6575b` plus local edits. Main55 is a re-signed iPhone pilot using the existing native shell. No merge or release is implied.
- **Changes** — isolated retry progress in `EmptyState.tsx` and reused the scoped reader in `useLiveDiscoverFeed.ts`. Paused the animated prompt during failure. Enforced positive counter/menu prices checked within 90 days for capped paired Decide requests. Reset Undo, previews and matches when account, location, diet or budget changes.
- **Feed recovery** — the phone had 11 matching dishes but the last 100 events no longer identified earlier skips. Preserved skip provenance in `foodHistory.ts` and `useProfileStore.ts`, respected known Home hides during replay and honoured the 100-stall full request. Older dismissals without provenance can appear under “Earlier picks nearby” when matching options run out.
- **Verification** — typecheck, 109 render tests, 56 unit tests and diff checks passed. Main55 showed 88 Pioneer stalls, dish cards with Dietary needs active and the S$10.90 bento on Decide. Bundle SHA-256 `888ec1c138bee075fee96f9081906ebf9bde18fceaa873e64cfb0e0c66ccc819`.
- **Artifacts** — `/Users/Shared/hungry-parity-verification/oracle-ios-20261210/` contains `main55-home.png`, `main55-deck.png`, `reg55.log`, `unit55.log`, `ts55.log` and `retry50.json`. Main50 used a scripted local failure and the real retry handler. It recorded 186 UI frames, a maximum interval of 17.27 ms and a separate 190 ms JavaScript pause. Main55 excludes diagnostics.
- **Independent review** — 5/5 for the explicit-hide regression and separately for the budget and dietary reset fix. No independent app-wide 5/5. Ingredient-level verification and approved dish photo coverage remain incomplete.
- **Next** — investigate the JavaScript pause, test a physical tap through recovery and check continuous swipe motion. Recheck both screens with aged history before scoring again. See `RETRY-PERF` in the phone backlog. Verify free disk space, signing and dependencies first. The temporary dependency symlink was removed after testing.

### 2026-12-15 17:27 SGT · AGENT-LOG-01 · Codex · started

- **Branches** — shared staging checkout and two app worktrees listed above. Documentation only.
- **Changes** — consolidated the prior branch history and set a shared logging convention. Existing worktree session logs remain the detailed evidence.
- **Next** — verify the shared pointers and record closeout.

### 2026-12-15 17:28 SGT · AGENT-LOG-01 · Codex · complete

- **Branches** — local documentation changes on `codex/unified-staging`, `codex/hungry-main-phone` and `codex/hungry-product-parity` at the HEADs listed above. No commits or pushes.
- **Changes** — created this shared log in the staging checkout. Added standing instructions to AGENTS.md and CLAUDE.md and appended the session log in each app worktree. Updated the staging backlog and verification notes. Left the legacy data checkout unchanged.
- **Evidence** — independent QA confirmed all four paths, branch names and HEADs, and all six pointers to this file. Documentation diff checks passed. No application code changed.
- **Next** — append the next work block here. The open app issue remains RETRY-PERF in the phone worktree.

## 2026-12-15 17:31 SGT — GitHub publication
- Publishing codex/hungry-main-phone, codex/hungry-product-parity and codex/unified-staging separately. Staged changes passed Gitleaks. Excluded local settings, environment backup, device report, generated assets and unrelated legacy checkout.
- GitHub confirmed codex/hungry-main-phone at 1d5729f55 (Main55) and codex/hungry-product-parity at 2beb27477 (gateway, audit and parity work).
- codex/unified-staging includes Discover network changes, tests, database and media utilities and this log. Verify its remote HEAD after publication. No merge or deployment. RETRY-PERF remains open.
- Staging lint found missing WeeklyPicksRail, useWeeklyPicksStore and startupPerfTrace modules. Kept WeeklyPicksRail.render.test.tsx, startupPerfEntry.ts and HungryPerfTrace.mm local for reconciliation with their originating branches.

## 2026-12-15 17:36 SGT — Codex PR review
- hungry-main-phone worktree, codex/hungry-main-phone at 1d5729f55, main at 3b9a6575b. Checking active Discover and Decide only. Parity is 57 commits behind, staging includes 829 changed files. Keep mixed branches separate.

### 2026-12-15 17:38 SGT · MAIN-PR-56 · Codex
- Phone worktree, codex/hungry-main-phone at 1d5729f55 on origin/main 3b9a6575b. Verified DiscoverEntryScreen → DiscoverHomeScreen and RootNavigator → DecideForMeResultScreen. Staging 56348c8b8 and parity 2beb27477 stay separate.
- Independent review found that details could outlive pairing. Updated oraclePhone and its test locally to reject expiry during fetch and cap detail reuse. Updated agent logging rules. Typecheck, 25 unit and 109 render tests passed. No device run for this change. Next check lint and PR diff.

### 2026-12-15 17:39 SGT · MAIN-PR-56 · Codex · review
- [Draft PR #316](https://github.com/siewhean/Hungry/pull/316) targets main from codex/hungry-main-phone in the phone worktree. GitHub reported 443cbeca3 mergeable. No merge or deployment. This entry follows the code commit.
- Gitleaks and diff checks passed. Changed-source ESLint reported 26 warnings, zero errors. Review React hook warnings and measure RETRY-PERF on the paired device. Keep the earlier pilot and unrelated staging changes separate.

### 2026-12-15 17:42 SGT · MAIN-PR-56 · Codex follow-up
- Phone checkout codex/hungry-main-phone c570180af, PR #316 to main. Checking stale gesture completion on the routed Decide stack. CI blocked on css-what from Cheerio tooling outside the screen scope. No advisory exemptions.
- MAIN-PR-56 follow-up on codex/hungry-main-phone. Reproduced a duplicate left swipe in the render harness. Bound pan updates and completion to the card that received the start. Typecheck, Prettier and 109 render cases passed. Deck lint has five warnings and no errors. Physical swipe confirmation and PR checks remain open.

- 2026-12-15 17:44 SGT · MAIN-PR-56 · Codex, phone checkout codex/hungry-main-phone at dd57df466, draft #316 to main. Independent review confirmed pairing and swipe guards. Added interrupted pan coverage after review. All seven deck tests and Prettier passed. Device verification and CI still pending.

- 2026-12-15 17:49 SGT · MAIN-PR-56 · Codex, phone checkout codex/hungry-main-phone d5a62d5ba. Investigating PR #316 quality and security failures and physical phone readiness.

- 2026-12-15 17:54 SGT · MAIN-PR-56 · Codex on codex/hungry-main-phone d5a62d5ba, PR #316 to main. Signed, installed and launched Main56 on iPhone 14. Repaired five failing checks for active retry, ranking and timeouts. Added meal priority and hide provenance tests. 3438 tests passed under Node 22.22.1, typecheck passed. Local coverage still flags eight unchanged files. Verify GitHub Linux coverage and device screens.

### 2026-12-15 17:59 SGT · MAIN-PR-56 · Codex device QA
- Phone checkout codex/hungry-main-phone at e38dce036, draft [#316](https://github.com/siewhean/Hungry/pull/316) to main. Main56 uses the Main55 native shell and production Hermes bundle fbb22db0595bc249e67d7e49121c74be06540815152b63b3c93fa91a8b5f8faa. Verified signing, install, launch and both current screens.
- Independent QA confirmed two priced dishes on the HUNGRYDB replay rail and the full two-line Bento title in main56-home.png and main56-decide.png under /Users/Shared/hungry-parity-verification/oracle-ios-20261210. Both use placeholders. No weakened test assertions found. 3438 unit passes, two existing skips. Three css-what advisories remain in separate analysis tooling. No baseline or allowlist edits.
- Next measure fresh loads, physical swipes and retry timing. Screenshots do not establish ingredient verification or motion quality.

- 2026-12-16 03:58 SGT · Codex PAGE-57-DEVICE · ~/.codex/worktrees/page57/Hungry-main codex/page57-device ad16d6b6a. GitHub protected main. Published 981bd6946 via codex/page57-recovery draft #323. Local integration combines #323 and #316. Signed diagnostic build adds temporary navigation to actual screens, removed for final build. Confirm source boundaries and screenshots next.

- 2026-12-16 10:38 SGT · PAGE-57-DEVICE · Codex at ~/.codex/worktrees/page57/Hungry-main, codex/page57-device 47232a7bc. Probe57 exercised all five live screens. Probe58 confirmed the corrected Oracle-linked Dish Reviews title, Probe59 confirmed Quick Bites wrapping. Signed Main59 installed and launched without temporary routes. Home rendered nearby dishes. Hermes SHA-256 1dacc87e5b9f8b0b9c94b0d974f3147fbf036e775c23664abeb9ed424d52c498. 104 render and two title contract tests passed, typecheck passed. Search, Saved and review content still use distinct services. Next publish the two fixes to #323 and retain device integration separately.
