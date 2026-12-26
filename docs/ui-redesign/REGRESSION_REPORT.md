# AFTER HOURS — Regression & Verification Report (Phase 5)

> Honest status record of every check executed (and not executed) after completing the **Midnight Pixel** UI redesign.  
> Legend: `PASS` = executed and succeeded | `FAIL` = executed and failed | `NOT RUN` = tooling unavailable in sandbox | `BLOCKED` = prevented by constraint.

---

## 1. Automated Verification Summary

| Check | Command / Method | Status | Evidence |
| --- | --- | --- | --- |
| Full Acceptance Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **PASS** | `All 85 test suites passed.` (Note: 1 initial failure on source-contract spacing in `VotingPanel.tsx` was fixed and re-run to 85/85 PASS.) |
| TypeScript Type Check / Lint | `npm run lint` / `lint_applet` (`tsc --noEmit`) | **PASS** | Exited 0 with zero errors or warnings. |
| Production Build (Frontend + Backend) | `npm run build` & `compile_applet` | **PASS** | `dist/index.html` 1.58 kB, `dist/assets/index-Ck1UlJET.css` 47.72 kB (gzip 9.53 kB), `dist/assets/index-6QuTB9kj.js` 842.55 kB (gzip 243.00 kB), `server.js` 239.4 kb. Built in 1.01s + 18ms. |
| Audio Asset SHA-256 Integrity | `sha256sum -c /tmp/audio_baseline.sha256` | **PASS** | All 32 MP3 files (16 EN, 16 FIL) match pre-edit baseline byte-for-byte (`FAIL_COUNT: 0`). |
| Built Audio Parity (`dist/audio`) | `diff -rq public/audio dist/audio` | **PASS** | `DIST_AUDIO_EXACT_MATCH` (16 EN + 16 FIL MP3s). |
| Pixel-Art Asset Build Presence | `ls -lh dist/src/assets/images/pixel_*.jpg` | **PASS** | All 6 `pixel_*.jpg` files present in `dist/src/assets/images/`. |
| Client Security & Cleanliness Scan | `grep -rnIE 'speechSynthesis\|GEMINI_API_KEY\|SUPABASE_SERVICE_ROLE_KEY\|SUPABASE_SECRET_KEY' src/` | **PASS** | `CLEAN_NO_MATCHES`. |

---

## 2. Issue Caught & Fixed During Regression

- **Defect:** Initial post-edit `npm test` failed 1 assertion in `tests/stageUpdates.test.ts:529` (`VotingPanel must guard the live sealed counter with !voteStatus.tallySummary`).
  - **Root cause:** The guard existed in `src/components/voting/VotingPanel.tsx`, but JSX fragment wrappers pushed `!voteStatus.tallySummary` ~238 characters before `of {voteStatus.eligibleVotersCount} sealed`, just outside the test's 220-character preceding-slice window.
  - **Fix:** Tightened the JSX inside the existing `!voteStatus.tallySummary && (...)` guard in `src/components/voting/VotingPanel.tsx` with zero behavioral change.
  - **Re-test:** `npm test` passed **85/85**; `compile_applet` and `lint_applet` both passed.

---

## 3. Domain Regression Matrix

| Area | Status | Notes |
| --- | --- | --- |
| Gameplay Rules, Night 1 Truce, Confirm vs. Skip, `VICTORY_CHECK` | **PASS** | Covered by 85/85 automated test suite; `game/` and `server/` untouched. |
| Voting Reliability, Immutable Ballots, Plurality/Tie/All-Abstain | **PASS** | Covered by Voting Victory 1–8 & Stage 4 tests; `VotingPanel.tsx` source contract verified. |
| Imposter Intelligence & Friendly-Fire Protection | **PASS** | Covered by Imposter Intelligence & UI indicator tests; `Private Imposter Roster` and `Imposter Ally · <roleName>` preserved. |
| Bot CRUD, Scheduler, Isolation & QA Archive Exclusion | **PASS** | Covered by bot regression suites in `npm test`. |
| Reconnection, Pause/Resume, Crash Recovery & Display Mode Isolation | **PASS** | Covered by reconnection, crash recovery, pause/resume, and Display Mode suites. |
| Audio Engine, Localization (EN/FIL), Deduplication & Mixer | **PASS** | Covered by Stage 5 & partial narrator audio tests; `src/services/audio*.ts`, `src/services/narrationLocalization.ts`, and all 32 MP3 files untouched. |
| Security, Auth Guards, RLS/RPC & Secret Hygiene | **PASS** | Covered by deployment audit/auth/migration tests + zero secret references in `src/`. |
| Responsive CSS & Viewport Contracts (Static) | **PASS** | Verified by `Responsive viewport contract checks` suite in `npm test` and CSS preservation (`100dvh`, safe-area, `landscape`, `min-[380px]:grid-cols-2`, WebKit 3D card safety). |
| Headless Browser Emulation (320 / 360 / 390 / 412 / 768 / 1280, portrait + landscape) | **NOT RUN** | Neither `chromium`, `google-chrome`, nor `playwright` is installed in this sandbox (`which` returned only `/usr/local/bin/npx`). |
| Live Physical Device Checks (Android Chrome / iOS Safari) | **NOT RUN** | No physical mobile devices or device farm available in this workspace. |
| Live Supabase Production Verification | **BLOCKED** | Excluded by non-negotiable safety rules (no production data/schema/deploy changes). |
| Git Diff / Status Verification | **NOT RUN** | `.git/` directory is not present in this sandbox container. |

---

## 4. Protected Files Confirmation

The following protected paths were **not modified** during this redesign:
- `game/` (engine, roles, narration templates, state machine, victory checker, action resolver)
- `server/` and `server.ts` (game manager, bots, persistence, rate limiter)
- `shared/types.ts`
- `supabase/migrations/`
- `scripts/`
- `public/audio/` (all 32 EN/FIL MP3 files verified identical via SHA-256)
- `src/services/audio.ts`, `src/services/audioRegistry.ts`, `src/services/narrationLocalization.ts`, `src/services/gameApi.ts`, `src/services/realtime.ts`
- `vercel.json`, `railway.json`, `render.yaml`, `vite.config.ts`, `package.json`

No dependencies were installed. No git commits, pushes, merges, publishes, releases, or deployments were performed.

---

## 5. Manual Visual QA Checklist Recommended for User

Because headless browser emulation and physical phones are unavailable in this sandbox, please manually spot-check on Android Chrome and iOS Safari:
1. Home hero, Role Registry filters, and Archive modal (scroll, Escape/backdrop close).
2. Lobby at 320–390px portrait (readiness meter, `Copy`/`Invite`, `Start Match`, QA bot controls).
3. `ROLE_BRIEFING` card flip and inner scrolling on iOS Safari (portrait & landscape).
4. Night Action target selection (`Confirm Action`, `Update Target`, `Skip Tonight`, `<= 10s` warning).
5. Voting panel (`Untimed`, `Seal Final Vote`, `Abstain`, `Ballot Sealed`, execution tally).
6. Narrator Audio Deck popover (EN/FIL toggle, sliders, `Test Voice` / `Test SFX` at 320–390px width).
7. Shared Display mode on desktop/tablet (`1280px` / `768px`) confirming zero private info leakage.
8. Soft keyboard opening in Chat composer on iOS Safari/Android Chrome (no auto-zoom, reachable send button).
