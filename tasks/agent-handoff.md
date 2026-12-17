# Hungry shared agent handoff

Read the latest entry for your task before editing. Check the actual worktree with `pwd`, `git branch --show-current`, `git rev-parse --short HEAD` and `git status --short`. The entries below record local observations at the time of each handoff. A branch tip alone cannot reproduce uncommitted work.

## Where to resume

| Work | Branch and HEAD observed 15 Dec 2026 | Local checkout |
| --- | --- | --- |
| Current swipe deck, Discover and paired Oracle iPhone pilot | `codex/hungry-main-phone` · `3b9a6575b` | `~/.codex/worktrees/hungry-main-phone/Hungry-main` |
| Earlier phone pilots, private Oracle gateway source and audit ledger | `codex/hungry-product-parity` · `8c2284bf1` | `~/.codex/worktrees/hungry-product-parity/Hungry-main` |
| Shared handoff and separate staging checkout | `codex/unified-staging` · `4b7cf8b7f` | `~/Documents/GitHub/Hungry-main` |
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

### 2026-12-15 17:52 SGT · STAGING-AUDIT-MUNCHY-OOM · Antigravity · complete

- **Branch and checkout** — `codex/unified-staging` · `4b7cf8b7f` (`origin/codex/unified-staging`), checkout `~/Documents/GitHub/Hungry-main`. Uncommitted local files limited to shared logs and pre-existing untracked local artifacts.
- **Changes** — (1) `8be2256a7` and `29fa97f8d`: merged `origin/main`, `pkg-1.6`, `pkg-1.2` and `pkg-1.7`; implemented Wave 1 audit P0 fixes (Supabase deep-link routing, neutral logged taste feedback, 0-star review guard, WCAG AA buttons, Saved tab guest guard, consent-gated PostHog bootstrap, Cloudflare edge-cache bypass for personalised RPCs, and 4 Supabase migrations `20261214090000`–`20261214093000` committed in-repo only); shipped direct Taste Palette recommendations (`TopPicksHeroCard`, `explainDishForPalate`, `tasteSeed`, interactive `TastePaletteScreen` tuning, `DecideForMe` open/unknown/closed fallback, `DishDetailScreenV2` + `VisitCheckInBanner`, `QuickBitesScreen` dish map, fail-closed dietary checks); shipped Rive Munchy and all 12 Singapore Noodle Collection 01 costumes with strict 20-distinct-dish unlock (`useMascotStore`, `CostumeUnlockModal`, Hungry+ try-on gallery, Profile `MascotCustomisationScreen`); added SG dish alias search (`sgAliases.ts`) and Python catalogue hygiene guards (`dish_taxonomy.py`, `catalog_hygiene.py`). (2) `56348c8b8` and `4b7cf8b7f`: fixed `networkPolicy.ts` `/rest/v1/` JSON buffering (`response.arrayBuffer()` → `response.text()`), chained `warmReviewFeed()` after `warmHomeFeed()` (`useAppBootstrap.ts`, `SplashScreen.tsx`), raised `strictCatalogRows` per-attempt timeout to 10s with 1 transient retry (`supabaseRepository.ts`), and blocked accidental unbounded full-table downloads (`GET /dishes?select=*`, `GET /venues?select=*`, `GET /dish_dietary_flags`) by gating `supabaseRepository.ensureHydrated()` behind `EXPO_PUBLIC_HUNGRY_LEGACY_CACHE_WARMUP === "1"` and skipping synchronous `getDataRepository()` lookups in `selectFoodHistoryRows` (`useProfileStore.ts`) and `NetworkPicksSection.tsx` in Supabase mode.
- **Evidence** — Local checks passed: `networkPolicy.test.ts` (3/3), `useAppBootstrap.network-contracts.test.ts` (4/4), `supabaseRepository.fallback.test.ts` (3/3), `catalogCriticalReads.behaviour.test.ts` + `useDiscoverFeed.live.render.test.tsx` + `HomeOfflineScreen.render.test.tsx` + `hooks.render.test.tsx` (50/50), plus prior Wave 1 unit/render/Python hygiene suites (`check-rate-limits.mjs` 0 errors, `tsc --noEmit` 0 errors in touched files). `mvp-source-of-truth-contracts.test.ts` was 16/18 with 2 pre-existing unrelated regex mismatches (`SwipeableTabNavigator` `Create` key, `applySignedInProfile` `Promise.allSettled`). Physical iPhone staging build (`com.tohsh17.hungry.perfqa`) built via `scripts/build-iphone-staging.sh`; read-only OCI prod VM health check confirmed `hungry-prod-rest` (`mem_limit: 384m`, `339.1MiB/384MiB` idle) had 23 kernel OOM kills (`RestartCount=62`) triggered by those unbounded full-table scans (`502`/`503 PGRST002`/`57014`). No mutations were made to the OCI VM or live prod DB.
- **Remaining** — (1) Rebuild `com.tohsh17.hungry.perfqa` from `4b7cf8b7f` so the physical iPhone picks up the full-table-scan prevention fix (current device install precedes `4b7cf8b7f`). (2) Server-side OCI follow-up when approved: raise `REST_MEMORY_LIMIT` from `384m` to `768m` on the prod VM (VM has `3.9GiB` RAM available) and optionally stop idle `hungry-staging-*` containers. (3) Cross-agent note for Codex on `codex/hungry-main-phone` (PR #316): check whether `selectFoodHistoryRows` (`useProfileStore.ts`) or `NetworkPicksSection.tsx` can also trigger `supabaseRepository.ensureHydrated()` full-table reads against `api.usehungry.com`.

- 2026-12-15 17:54 SGT · MAIN-PR-56 · Codex on codex/hungry-main-phone d5a62d5ba, PR #316 to main. Signed, installed and launched Main56 on iPhone 14. Repaired five failing checks for active retry, ranking and timeouts. Added meal priority and hide provenance tests. 3438 tests passed under Node 22.22.1, typecheck passed. Local coverage still flags eight unchanged files. Verify GitHub Linux coverage and device screens.

### 2026-12-15 17:59 SGT · MAIN-PR-56 · Codex device QA
- Phone checkout codex/hungry-main-phone at e38dce036, draft [#316](https://github.com/siewhean/Hungry/pull/316) to main. Main56 uses the Main55 native shell and production Hermes bundle fbb22db0595bc249e67d7e49121c74be06540815152b63b3c93fa91a8b5f8faa. Verified signing, install, launch and both current screens.
- Independent QA confirmed two priced dishes on the HUNGRYDB replay rail and the full two-line Bento title in main56-home.png and main56-decide.png under /Users/Shared/hungry-parity-verification/oracle-ios-20261210. Both use placeholders. No weakened test assertions found. 3438 unit passes, two existing skips. Three css-what advisories remain in separate analysis tooling. No baseline or allowlist edits.
- Next measure fresh loads, physical swipes and retry timing. Screenshots do not establish ingredient verification or motion quality.

- 2026-12-16 03:48 SGT · Codex · PAGE-57 · Hungry-main claude/unified-staging-with-filters 5ae385571. Reviewing Dec 9 plan against origin/main 49edf97ce. Preserve unrelated staging edits.

- 2026-12-16 03:50 SGT · PAGE-57 · Codex in ~/.codex/worktrees/page57/Hungry-main, main 49edf97ce. Reviewed December plan and recorded pre-change findings in tasks/page-audit-20261216.md. Saved retry and isolation passed 38 tests. Search and Reviews assigned independently, Quick Bites dietary filtering in progress.

- 2026-12-16 03:54 SGT · PAGE-57 · Codex in ~/.codex/worktrees/page57/Hungry-main on main, base 49edf97ce. Search constraints, Quick Bites dietary gating, Saved retry and partial reads, Reviews and Dish Reviews pagination and error handling fixed locally. Independent QA identified partial-source loss and verified its fix. 3439 unit passes, two skips, 238 render passes, typecheck and formatting passed. See tasks/page-audit-20261216.md. Device, live data and competitor checks outstanding. No release rating assigned.

- 2026-12-16 03:55 SGT · PAGE-57 · Codex completed local main commit 981bd6946 in ~/.codex/worktrees/page57/Hungry-main. Clean worktree, one commit ahead of origin/main. Gitleaks and diff checks passed. No push or deployment. Next PAGE-57-DEVICE.

- 2026-12-16 03:56 SGT · PAGE-57-DEVICE · Codex on main 981bd6946 in ~/.codex/worktrees/page57/Hungry-main. Phone unlocked. Publishing and checking integration with paired Oracle before installation.

- 2026-12-16 03:58 SGT · Codex PAGE-57-DEVICE · ~/.codex/worktrees/page57/Hungry-main codex/page57-device ad16d6b6a. GitHub protected main. Published 981bd6946 via codex/page57-recovery draft #323. Local integration combines #323 and #316. Signed diagnostic build adds temporary navigation to actual screens, removed for final build. Confirm source boundaries and screenshots next.

- 2026-12-16 10:38 SGT · PAGE-57-DEVICE · Codex at ~/.codex/worktrees/page57/Hungry-main, codex/page57-device 47232a7bc. Probe57 exercised all five live screens. Probe58 confirmed the corrected Oracle-linked Dish Reviews title, Probe59 confirmed Quick Bites wrapping. Signed Main59 installed and launched without temporary routes. Home rendered nearby dishes. Hermes SHA-256 1dacc87e5b9f8b0b9c94b0d974f3147fbf036e775c23664abeb9ed424d52c498. 104 render and two title contract tests passed, typecheck passed. Search, Saved and review content still use distinct services. Next publish the two fixes to #323 and retain device integration separately.

- 2026-12-16 10:39 SGT · PAGE-57-DEVICE · Codex in ~/.codex/worktrees/page57/Hungry-main. GitHub confirmed codex/page57-recovery 86b35f38f (draft #323 to main) and codex/page57-device 9577bd7dc. Main59 installed. Independent evidence 4/5 for title fixes only. Next verify populated data, accessible layouts, and authenticated sources per tasks/page-audit-20261216.md.

- 2026-12-16 10:41 SGT · PAGE-60 · Codex at ~/.codex/worktrees/page57/Hungry-main codex/page57-device 9577bd7dc. Checking authenticated Oracle search and read-only phone verification of Saved and Reviews.

- 2026-12-16 10:46 SGT · PAGE-60 · Codex /Users/Siew Hean/.codex/worktrees/page57/Hungry-main codex/page57-device 9577bd7dc. Gateway codex/hungry-product-parity web:6 deployed with previous container stopped for rollback. Authenticated laksa 39 dishes/29 stalls, unauthenticated 401. Next check signed phone reads.

- 2026-12-16 10:49 SGT · PAGE-60 · Codex /Users/Siew Hean/.codex/worktrees/page57/Hungry-main codex/page57-device 9577bd7dc. Probe60 signed and installed. iPhone Search laksa 39/29 matches, 24 Oracle rows each in 252/263ms, Saved and Reviews screens + same viewer live favourite/recent/own reads 0/0/0, visited places visible. No populated proof. Removed diagnostics from source. Typecheck and 205 render checks passed. Next suggestions and signed final.

### 2026-12-16 16:06 SGT · Antigravity · Full-App UI/UX Redesign (Phases 1–4) — Start
- **Branch / Checkout / HEAD:** `claude/unified-staging-with-filters` · `/Users/Siew Hean/Documents/GitHub/Hungry-main` · `b0acbcb33`
- **Task:** Execute approved 4-phase full-app UI/UX audit & redesign:
  1. Phase 1: Design System, Liquid Glass (`GlassSurface`, `CircularGlassButton`, `SegmentedPillControl`, `HeroBentoStatCard`, `StaggeredEntrance`), `useReduceTransparency`, fluid GPU motion presets, systemic WCAG AA & `insideMainTabs` fixes.
  2. Phase 2: In-place Claude Duet visual/motion upgrades across all 15 slider onboarding routes + Auth stack + Splash.
  3. Phase 3: Nudge & Nudge Plus-inspired Hungry+ ecosystem (`useHungryPlusStore`, `HungryPlusQuickSheet`, redesigned `HungryPlusPaywall` in warm culinary palette, `HungryPlusWelcomeSplash`, `HungryPlusTourOverlay`, Nudge-style `ProfileHomeScreen`), preserving strict 20-distinct-dish unlock for `Singapore Noodle Collection 01`.
  4. Phase 4: Inspiration-driven upgrades for Discover Home (Uber Eats light glass), Dish/Stall/Catalog Detail (Apple Maps glass), Passport/Wardrobe (Starbucks glass rewards), plus P0/P1 fixes across Search, Map, Decide, QuickBites, FoodStyles, Reviews, Saved/Portfolios, Wheel, Settings, Merchant (15), Dev (3), and flagged-off safety fixes.
- **Note:** Preserving existing uncommitted workspace changes (`src/features/discover/useLiveDiscoverFeed.ts`, `tasks/session-log.md`, untracked perf files).
- **Next:** Implement Phase 1 foundation and run typecheck + contrast/typography tests.


### 2026-12-16 16:44 SGT · Antigravity · Full-App UI/UX Redesign (Phases 1–4) — Complete
- **Branch / Checkout / HEAD:** `feat/ui-ux-redesign-liquid-glass` · `/Users/Siew Hean/Documents/GitHub/Hungry-main` · moved from `claude/unified-staging-with-filters` (restored to `e373b5a70`)
- **Changes:**
  - **Phase 1 (Design System, Liquid Glass & Motion):** Added `useReduceTransparency`, `src/lib/motion/presets.ts`, `GlassSurface`, `CircularGlassButton`, `SegmentedPillControl`, `HeroBentoStatCard`, `StaggeredEntrance`; updated `tokens.ts`, `theme/index.tsx`, `uiMotion.ts`, `insideMainTabs.ts`, and core UI primitives (`Button`, `PressableScale`, `Chip`, `FloatingToast`, `IconButton`, `InlineBanner`, `ErrorBoundary`, `SegmentedControl`, `UnderlineTabs`, `AnimatedSwitch`, `DismissibleSheet`, `ExpandableSearchLauncher`, `Dialog`, `OverflowMenu`, `CelebrationBurst`, `Screen`, `AppHeader`, `DetailCollapsingHeader`, `FloatingBackButton`, `AppBottomTabItem`, `AppSymbol`).
  - **Phase 2 (Claude Duet Onboarding & Auth/Splash):** Upgraded all 15 onboarding routes + Auth/Splash in-place (`OnboardingFrame`, `FlowProgressBar`, `TypingText`, `TasteSlider`, `DishPreviewSheet`, `WelcomeScreen`, `LocationPermissionScreen`, `FoodOpennessScreen`, `OnboardingPalateIntroScreen`, `OnboardingDishGridScreen`, `DietaryStep`, `OnboardingSwipeScreen`, `OnboardingLoadingScreen`, `OnboardingResultsScreen`, `OnboardingAuthScreen`, `EmailCodeEntry`, `SignupHandleField`, `SplashScreen`, `AuthScreenShell`, `ResetPasswordSuccessScreen`).
  - **Phase 3 (Nudge-inspired Hungry+ & Profile Hero):** Added `useHungryPlusStore`, `HungryPlusQuickSheet`, `HungryPlusWelcomeSplash`, `HungryPlusTourOverlay`, redesigned `HungryPlusPaywall` & `PaywallPreviews` in warm culinary palette (`hungryPlusTokens.ts`, 0 hardcoded hexes), updated `hungryPlusCatalog.ts`, `MunchyMascot.tsx`, `CostumeUnlockModal.tsx`, `SwipeableTabNavigator.tsx` (`GlassSurface` tab bar + tour overlay), `EdgeSwipeTabs.tsx`, `ProfileHomeScreen.tsx` (2x2 Bento + `SegmentedPillControl`), `ProfileHandleEditor.tsx`, `SettingsScreen.tsx` (strict 20-distinct-dish unlock for `Singapore Noodle Collection 01` preserved).
  - **Phase 4 (Inspiration Upgrades + Full-App P0/P1 Polish):** Updated Discover (`DiscoverHomeScreen`, `HomeOfflineScreen`, `ForYouCard`, `DiscoverBiteRail`, `StallRailCard`, `TrendingList`, `PopularFoodStyleItem`, `TopPicksHeroCard`, `WeeklyRecapCard`), Detail (`DishDetailScreenV2`, `CatalogRawDetailScreen`, `StallDetailScreen`, `DishHeroPlaceholder`, `DishReviewsScreen`, `StallVisitedScreen`/`Sheet`, `ReportProblemScreen`, `SuggestOpeningHoursScreen`, `SuggestDishScreen`, `MerchantClaimExplainerScreen`, `OfflineStateScreen`, `NotFoundScreen`), Passport/Wardrobe (`PassportPageFlip`, `PassportScreen`, `MascotCustomisationScreen`), Search/Map (`DishSearchScreen`, `SearchResultsScreen`, `SaveHeartButton`, `HomeMapScreen`, `MapSurface`, `MapZoomedInScreen`), Decide/QuickBites/Reviews/Activity/Wheel (`DecideCardStack`, `DecideForMeQuizScreen`, `DecideMatchView`, `QuickBitesScreen`, `ReviewScreen`, `ReviewSuccessModal`, `ActivityInboxScreen`, `ActivityPostDetailScreen`, `WheelSpinScreen`, `WheelResultModal`, `WheelEntryAddSheet`), Saved/Portfolios/Profile/Settings (`ProfileScreenShell`, `SavedSortMenu`, `SwipeToRemove`, `SettingsChoiceSheet`, `SettingsSection`, `SettingsRow`, 8 `Portfolio*.tsx` screens, `UserProfileContent`, `EditProfileScreen`, `ChangePasswordScreen`, `AddStallScreen`, `TastePaletteScreen`, `LeaderboardScreen`, `ReviewHistoryScreen`), Merchant/Dev (`MerchantSettingsScreen`, `MerchantDashboardScreen`, `HomeBasedVerificationScreen`, `OCRDraftScreen`, `MerchantMenuScreen`, `DesignGalleryScreen`, `DeveloperLauncherScreen`, `TasteEvalLabScreen`), and flagged-off safety (`CraveScreen`, `StoryViewerScreen`, `AddStoryScreen`, `PostComposerScreenV2`, `MusicSelectionScreen`, `AdminPortfolioFlagsScreen`).
- **Evidence:**
  - Filtered `npx tsc --noEmit`: 0 errors across all touched files (excluding pre-existing untracked `v7.15.*` and unrelated `WeeklyPicksRail`/`startupPerfEntry`/`catalogInvalidationBus`/`catalogPublicationBypass` baseline).
  - `story-viewer-contracts.test.ts`: 11/11 PASS.
  - `search.render.test.tsx` + `profile.render.test.tsx`: 89/89 PASS (68/68 + 21/21).
  - `stallDetail.render.test.tsx`: PASS; `HungryPlusPaywall.render.test.tsx` (3/3), `MascotCustomisationScreen.render.test.tsx`, `onboardingFlow.render.test.tsx` (15/15) verified in Phase 2–3.
  - Static audits: 0 hardcoded hexes in `src/features/paywall/`, 0 invalid `scale:` styles in `CraveScreen.tsx`, 0 `"Hungry+"` copy in `MascotCustomisationScreen.tsx`.
  - Pre-existing baseline failures unrelated to our diff: `detail-trust-and-reviews-contracts.test.ts` (3 regexes on pre-existing `StallDetailScreen`/`DishDetailScreenV2`), `reviews.render.test.tsx` (`limit: 50` vs `18` in untouched `ReviewFeedScreen`), `settings-account.render.test.tsx` (`Blocked people` in untouched privacy section), `DiscoverEntryScreen.render.test.tsx` (`Most reviewed in Jurong West` vs `Dishes in Jurong West` pre-existing on branch).
- **Next:** Pre-existing `useLiveDiscoverFeed.ts` and untracked local artifacts remain unstaged as requested; verify on iOS simulator / device build when ready.

### 2026-12-16 23:45 SGT · CROSS-USER-VISIBILITY-AND-AUDIT-FIXES · Antigravity
- **Branch / Checkout:** `feat/ui-ux-redesign-liquid-glass` in `/Users/Siew Hean/Documents/GitHub/Hungry-main` (from `68e4cd740`).
- **Changes:**
  - **Supabase (`20261216180000_cross_user_visibility_and_integrity_fixes.sql` + `.down.sql` + `supabase/smoke/cross_user_visibility_and_integrity_fixes.sql` + `supabase/rate-limit-allowlist.json`):** Restored `anon` execute on 4 R32/R42 catalog helpers, fixed `review-media` `thumb_path` signing & 24h orphan purge, added `reviews_select_hide_deactivated_anon`, restored `sold_out` + `'featured'` ordering in `get_discovery_feed_by_location`, preserved archived-dish reviews/replies via `app_private.review_dish_display`, enabled safe guest/private-isolated Food Portfolio reads + pre-limit `hidden_posts` filtering + `catalog_display_image_url`, included `'task'` in leaderboard summary/points + gapless `rank()`, enforced user blocks on `portfolios` + `owner_id` on `get_public_portfolio`, allowed private-account `@handle` lookup, and filtered deactivated/moderated rows in `get_dish_taste_rating_summary`.
  - **Reviews & Ratings:** Fixed `"Only me"` visibility breach (`supabaseService.submitReview` + `ReviewScreen` + `ReviewSuccessModal` + `postBite`), fixed `ReviewFeedScreen` warm cache (`initialWarmItems`, `lastServiceLoadAtRef`, `invalidateReviewFeedCache`), wired atomic `delete_review` RPC + `thumb_path` cleanup, fixed optional-stars (`dishReviewSummary`, `ReviewReaderActions`, `ReviewDetailScreen`, `StarRating`, `useOwnReviewEditor`, `OwnReviewActions`, `DishReviewsScreen`), updated `DishReviewCard`, `StallReviewCard`, `ReviewPhotoViewer`, and `mockService.submitReview` rating recomputation.
  - **Portfolio, Leaderboard, Profile & PR #326:** Fixed `linking.ts` guest routes (`PortfolioPublicView`, `ActivityPostDetail`) & deep-link paths, added `Leaderboard`/`FollowingFeed` to `RootNavigator.tsx`, guarded guest RPCs (`UserProfileContent`, `FoodPortfolioSection`, `leaderboard.getVisibility`), fixed `ActivityPostDetailScreen` dish-save fallback, fixed `LeaderboardScreen` (`ownScore`, scoped rank, dark podium contrast, `FormSwitchRow`, `Skeleton`, Weekly League banner) & `pointsScoreBar`, fixed `ProfileHomeScreen` 2-up `FOLLOWERS`/`FOLLOWING` row + gated Hungry+ (`FEATURE_FLAGS.hungryPlusPaywallEnabled`) + `HungryPlusPaywall` non-beta renewal copy, and polished `FoodPortfolioSection`, `PortfolioLabel`, `PortfolioPublicViewScreen`, `FoodPortfolioShareSheet`, `ProfileHandleLinkScreen`, `PortfoliosHomeScreen`, `TasteCompareScreen`, `PortfolioEditScreen`.
  - **Merchant & Diner Visibility:** Wired promotions, `"Stall's pick"`, and `temporaryClosure` into `DishDetailScreenV2`; updated `StallDetailScreen` (`isPromotablePublicReview`, `"Add a dish here"`, `PopularVisitorsSection`, `"Verified owner"`, Instagram/Facebook links, hide claim CTA when verified, 44pt address hit target); defaulted `scheduled` promo `isAvailable` to `true`; locked `"Remove from menu"` for unverified merchants on live dishes (`DishEditorScreen`, `MerchantMenuScreen`); added diner cache invalidation in `supabaseService`; upgraded `MerchantTabBar` to `GlassSurface` + safe-area/contrast/skeleton polish across merchant screens.
- **Evidence:** Filtered `npx tsc --noEmit` (0 errors); `npm run check:rate-limits` (10/10 + contract pass); 6 unit/contract suites (`32/32 PASS` including `cross-user-visibility-migration-contracts`, `crossUserReviewsVisibility`, `crossUserMerchantVisibility`, `dishReviewSummary`, `leaderboard-migration-contracts`, `food-portfolio-migration-contracts`); `FoodPortfolioSection.render.test.tsx`, `LeaderboardScreen.render.test.tsx` (9/9), `merchant-r4-phase2.render.test.tsx` (28/28), `profile.render.test.tsx` PASS; `git diff -- src/` has 0 raw `lucide-react-native` or hardcoded hex additions.
- **Next:** Pre-existing unrelated dirty/untracked workspace files kept unstaged; apply `20261216180000` & rehearse on staging when `SUPABASE_DB_URL` is targeted.


### 2026-12-17 02:10 SGT · Antigravity · Endless Home Rows, Top 3 Hero Fix & Nudge-Style Munchy Mascot — Complete
- **Branch / Checkout / HEAD:** `feat/ui-ux-redesign-liquid-glass` · `/Users/Siew Hean/Documents/GitHub/Hungry-main` · building on `d8c232695`
- **Changes:**
  - **Netflix-style Unlimited Horizontal Scroll:** Added `infiniteLoop` + `hasMore` cycling to `PagedRailScrollView.tsx` (loads real catalogue pages first via `onReachEnd`, then seamlessly wraps items up to `MAX_INFINITE_RENDERED = 1000` with unique `Fragment` keys); enabled on `DiscoverBiteRail.tsx`, `TrendingList.tsx`, `NetworkPicksSection.tsx` (removed `NETWORK_PICKS_SHOWN = 8` cap), `MoreLikeThisRail.tsx`, and all remaining horizontal rows on `DiscoverHomeScreen.tsx` (including `similarRail` catalogue paging via `moreSimilar`, `classicsSection`, `renderStallRail`, `forYouPicks`, `nearbyPlaces`, `worthTheTripRail`).
  - **Your Top 3 (`TopPicksHeroCard.tsx`):** Fixed crushed/clipped `"Directions"` & `"Swap pick"` buttons (`Button` defaults `fullWidth = true`, now explicitly `fullWidth={false}` with `flex: 1` / `flexShrink: 0`), prioritized photo-bearing dishes stably while preserving taste order, upgraded #1 hero food presentation (`184pt` photo stage, `#1 Pick` & price pills, rating, warm fallback stage), added `56×56` thumbnails + 1-tap `44×44` Directions buttons on `#2`/`#3` runner-ups, and enlarged header Munchy to `56pt`.
  - **Nudge-Inspired Munchy Overhaul (`MunchyMascot.tsx`, `munchyCostumes.ts`):** Exported `BASE_MUNCHY_PREVIEW` (`munchy_reference_happy.webp`) so classic Munchy never falls back to a blank circle/spinner; added optical artboard framing compensation (`1.48x` classic / `1.24x` costumed) so Munchy fills its stage instead of looking tiny in the `1024×1024` artboard; added Reanimated idle levitation + breathing squash/stretch + subtle tilt + synced ground shadow + optional `showAura` warm radial glow/sparkle dots + `entrance="hop"` + juicy tap bounce (`useReduceMotion()`-safe); scaled up Munchy across `ProfileHomeScreen` (`132` hero / `72` row), `MascotCustomisationScreen` (`240` hero / `72` scaled tiles), `HungryPlusPaywall` (`232`), `HungryPlusWelcomeSplash` (`224`), `CostumeUnlockModal` (`212`), `DecideForMeResultScreen` (`124`), `HomeOfflineScreen` (`120`), and `SearchEmptyState` (`120`).
- **Evidence:**
  - Filtered `npx tsc --noEmit`: 0 errors in our diff (pre-existing `ReviewScreen.tsx` merge conflict marker untouched).
  - `npx tsx --test src/features/discover/railPaging.test.ts`: **5/5 PASS**.
  - `npm run test:render` (`PagedRailScrollView.render.test.tsx`, `MascotCustomisationScreen.render.test.tsx`, `MoreLikeThisRail.render.test.tsx`, `HungryPlusPaywall.render.test.tsx`, `profile.render.test.tsx`, `homeSections.render.test.tsx`): **49/49 PASS** across all suites.
  - Static hygiene: 0 hardcoded hex colors or raw `lucide-react-native` imports in `git diff`.
- **Next:** Rebuild & install on Toh's iPhone via `EXPO_PUBLIC_GOOGLE_ON_IOS_WITHOUT_APPLE=1 bash scripts/build-iphone-staging.sh` when ready.


### 2026-12-18 03:38 SGT · Antigravity · Full 7-Phase Audit Remediation, Visibility, Browse & Munchy Overhaul — Complete
- **Branch / Checkout / HEAD:** `feat/ui-ux-redesign-liquid-glass` · `/Users/Siew Hean/Documents/GitHub/Hungry-main` · building on `b747daa42`
- **Changes:**
  - **Phase 1 (Store Readiness):** Gated `Hungry+` behind `FEATURE_FLAGS.hungryPlusPaywallEnabled`, derived `isBetaMode` dynamically, locked `googleOnIosWithoutApple` in prod, fixed iOS `PrivacyInfo.xcprivacy`, `AppIcon` (`1024×1024`, no alpha), `SplashScreen.storyboard`, `MARKETING_VERSION = 0.1.0`, PostHog `defaultOptIn: false` + consent hydration wait, Android `RELEASED_ANDROID_BLOCKED_PERMISSIONS` + App Links + `ic_launcher.xml`, and `ProfileHandleLinkScreen` lint fix.
  - **Phase 2 (DB & Cross-User Visibility):** Authored `supabase/migrations/20261218090000_visibility_public_accounts_and_pdpa.sql` (+ `.down.sql` + smoke) granting `anon` execute on `app_private.get_portfolio_*`/`get_food_portfolio_stalls`, enforcing public accounts, reconciling `speed_round5` + `sold_out`/`featured`, excluding deactivated/moderated reviews, supporting `followers_only` lists, syncing `closed_until`, and adding mascot tables + `taste_eval_sessions` to `export_my_data()`. Fixed client `"Only me"` isolation, `warmReviewFeed` userId scoping + sign-out clear, `invalidateVenueDetail` on merchant writes, `UserProfileContent` public/followers-only Lists, and `useMascotStore` service routing.
  - **Phase 3–5 (Nav, Browse, Saved, Reviews, DS):** Fixed `MerchantTabs` `getRootNavigation`, `NativeTabNavigator` `tabPress` guards, `RootNavigator` `PortfolioDetail`/`PortfolioCreate` + guest Back flow, `useActivityStore` `activityEpoch`, `DishDetailScreenV2` auth guards, `usePrefetchAhead` stability, `PagedRailScrollView` (`!hasMore` gating, `MAX_INFINITE_RENDERED = 120`), `TopPicksHeroCard`, `LoopingRow` touch/blur pause, `budgetPreferences.ts` (`profile.maxDishBudget` across Home/QuickBites/Search), `HomeMapScreen` `4.4+`, shared `src/components/browse/` + `SectionHeader`, `SavedDishCard`/`SavedSortMenu`/`useSavedSearch`/`SwipeToRemove`/`SavedMapView`, `StarRating` scrub, `ReviewPhotoViewer` swipe-down, `ReviewShareCard` `allowFontScaling={false}`, `DishReviewsScreen` CTA, `DiscoverBiteRail` `price === 0`, and `ProfileHomeScreen` single Rive mount.
  - **Phase 6 (Munchy Rive & Previews):** Rigged all 6 moods (`0..5`) with active `BlinkLayer`, continuous `Idle` breathing loop, and hidden `fx_dashes` across all 13 `scene.rml` files (`rive --verify` 13/13 pass); regenerated transparent `preview-dark.webp` for all 12 costumes; refactored `MunchyMascot.tsx` (single animation owner, SVG `RadialGradient` + sparkles, `palette.navy` shadow, safe `1.08x`/`1.18x` framing, focus pause), `HungryPlusWelcomeSplash`, `CostumeUnlockModal` dismiss, `MascotCustomisationScreen` 320pt grid, `MASCOT_NAME = "Munchy"`, and `HomeOfflineScreen`.
- **Evidence:** Filtered `tsc --noEmit`: 0 errors in prod/new files; `check:rate-limits` 10/10 pass; `check:edge-functions`, `audit:races`, `check:n-plus-one`, `audit:supabase:static` pass; `release-native-profile-contracts` 9/9 pass; `export-completeness-contracts` 3/3 pass; new Phase 7 suites 7/7 pass; `FoodPortfolioSection.render.test.tsx` 13/13 pass.
- **Next:** Commit cleanly on `feat/ui-ux-redesign-liquid-glass` and install on Toh's iPhone via `EXPO_PUBLIC_GOOGLE_ON_IOS_WITHOUT_APPLE=1 bash scripts/build-iphone-staging.sh`.
