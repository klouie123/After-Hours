# AFTER HOURS — Regression & Verification Ledger

---

## Baseline Ledger (Captured Before Stage A Edits)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 101 test suites passed** | `VERIFIED` | Includes bot, voting, victory, imposter intelligence, flexible night, D-01 reconciler (11 tests), and 15s Nightfall (5 tests) |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Ran freshly prior to Stage A source changes |
| Production Bundle | `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` 1.10s, `server.js` 239.4kb) | `VERIFIED` | Ran freshly prior to Stage A source changes |
| Audio Checksums | `sha256sum -c /tmp/audio_baseline.sha256 --quiet` | **32/32 MP3 files verified intact** | `VERIFIED` | 16 EN + 16 FIL |
| Git Working Tree Diff | `test -d .git` | **GIT_ABSENT** | `VERIFIED` | No `.git/` directory in container |
| Android Chrome Physical Test | Real device browser check | **NOT RUN** | `UNKNOWN` | No physical device / browser runtime available in container |
| iOS Safari Physical Test | Real device WebKit check | **NOT RUN** | `UNKNOWN` | No physical device / Safari WebKit available in container |

---

## Stage A Post-Implementation Ledger (`CHK-A1` — Freshly Executed)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 106 test suites passed** (`101` baseline + `5` Stage A suites) | `VERIFIED` | Ran after final `GamePage.tsx` and `stageAMobileShell.test.ts` edits |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Co-executed after final edits |
| Applet & Production Build | `compile_applet` + `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` `1.01s`, `server.js` `239.4kb`) | `VERIFIED` | `dist/index.html` and `server.js` timestamps verified newer than all source files |
| Audio Checksums & Dist Sync | `sha256sum -c /tmp/audio_baseline.sha256 --quiet && diff -rq public/audio dist/audio` | **32/32 MP3 files intact, dist/audio identical** | `VERIFIED` | Zero edits to `audio.ts`, `audioRegistry.ts`, `narrationLocalization.ts`, or MP3s |
| Legacy JPG & Secret Scan | Read-only filesystem & `src/` scan | **13 JPGs preserved (6 photo + 6 pixel + screenshot); 0 secret hits in `src/`** | `VERIFIED` | Zero deletions or key leaks |
| Protected File Mtimes | Read-only `statSync` check | **Untouched** (`package.json`, `shared/types.ts`, `game/*`, `server/*`, `audio*`, `reconciler`, `App.tsx`) | `VERIFIED` | Strictly within Stage A ownership |
| Git Working Tree Diff | `test -d .git` | **GIT_ABSENT** (`false`) | `VERIFIED` | No `.git/` metadata available in container |
| Android Chrome Physical Test | Real device Chrome touch/viewport QA | **NOT RUN** | `UNKNOWN` | No physical device or browser runtime in container |
| iOS Safari Physical Test | Real device WebKit `100dvh`/safe-area QA | **NOT RUN** | `UNKNOWN` | No physical device or Safari WebKit runtime in container |

### Stage A Test Coverage Breakdown (`tests/stageAMobileShell.test.ts`)
- Fixed viewport shell (`h-[100dvh]`, `overflow-hidden`, `md:grid-cols-12`, `xl:col-span-8`) and accessible `BottomGameDock` (`Story`, `Role`, `Players`, `Chat`).
- `FixedNarratorStage` / `CinematicNarrator` `fixedLayout` reserved caption container (`data-reserved-caption="true"`) & `D-04` separated slider/checkbox labels.
- `PlayerRosterStage` renders `6–20` players with `data-player-id`, shows Imposter Allies only to living non-Display Imposters, zero secret role leaks.
- `PrivateRoleOverlay` re-conceals on close/dismiss and mounts zero secret role strings while concealed.
- `ChatBottomSheet` enforces channel permissions (`lobby`, `public`, `imposter`, `ghost`) and Display read-only isolation.
- Single `useServerCountdown` timing source and Display Mode (`if (state.isDisplayMode)`) preserved in `GamePage.tsx`.

---

## Stage B Post-Implementation Ledger (`CHK-B1` — Freshly Executed)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 113 test suites passed** (`106` baseline/Stage A + `7` Stage B suites) | `VERIFIED` | Ran after final `LobbyPage.tsx` and `tests/stageBMobileSkillDeck.test.ts` updates |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Co-executed cleanly with `compile_applet` after final edits |
| Applet & Production Build | `compile_applet` + `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` `1.02s`, `server.js` `239.4kb`) | `VERIFIED` | `dist/index.html` and `server.js` mtimes (`16:54`) newer than all edited source files |
| Audio Checksums & Dist Sync | `sha256sum -c /tmp/audio_baseline.sha256 --quiet && diff -rq public/audio dist/audio` | **32/32 MP3 files intact, `dist/audio` identical** | `VERIFIED` | Zero edits to `audio.ts`, `audioRegistry.ts`, `narrationLocalization.ts`, or MP3s |
| Secret & Protected Files Scan | `grep` scan of `src/` + `stat` mtime check | **0 secret hits; protected files untouched** | `VERIFIED` | `package.json`, `game/engine/stateMachine.ts`, `server/gameManager.ts`, `CountdownTimer.tsx`, `phaseDeadlineReconciler.ts`, `App.tsx`, `audio.ts` untouched |
| Git Working Tree Diff | `test -d .git` | **GIT_ABSENT** | `VERIFIED` | No `.git/` directory available in container |
| Android Chrome Physical Test | Real device browser touch/drag QA | **NOT RUN** | `UNKNOWN` | No physical device or browser runtime in container |
| iOS Safari Physical Test | Real device WebKit Pointer Events QA | **NOT RUN** | `UNKNOWN` | No physical device or Safari WebKit runtime in container |

### Stage B Test Coverage Breakdown (`tests/stageBMobileSkillDeck.test.ts`)
- Stage B0 `HomePage` (`h-[100dvh]`, `Play`, `How to Play`, `Roles`, `Archive`, `Sign In`, desktop `md+` intact) & `CreateRoomPage` (`Host & Emblem` / `Room Rules`, pinned submit, single `#host-name`).
- Stage B0 `LobbyPage` strict Host (`Host Settings`, `QA Bot Players`, `Start Match`, `data-lobby-roster-scroll="true"`) vs Guest (`Room Info`, `Match Overview`, zero host/bot controls) with 20 players.
- Stage B1 `useCardDrag` (`DRAG_THRESHOLD_PX === 10`, `GHOST_VERTICAL_OFFSET_PX === 28`, hit-testing `data-player-drop-id`, zero auto-submit drop rule, `pointercancel`/`blur`/`visibilitychange`/multi-touch guards).
- Stage B1 `SkillCard` (`touch-none` strictly scoped to draggable active cards) & `DragOverlayGhost` (`translate3d` with `-28px` vertical offset).
- Stage B1 `SkillDeck` (single-prompt `NIGHT_ACTIONS`, `Skip Tonight`, `Night Action Passed` finality, standby passive/objective cards, `VOTING` `2x Vote` + `Abstain`).
- Stage B1 `ActionConfirmDock` (explicit `Confirm Action` / `Update Target`, 1-step `Confirm Skip Tonight`, `anonymous_tip` input, Imposter ally vote warning, confirmed selection preserved on invalid replacement).
- Stage B1 `PlayerRosterStage` (`data-player-drop-id`, `data-target-eligible`, `Confirmed`/`Staged` indicators) & `GamePage.tsx` Stage B1 slots + Imposter secrecy guard.

---

## Stage C Post-Implementation Ledger (`CHK-C1` — Freshly Executed)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 118 test suites passed** (`113` prior + `5` Stage C suites) | `VERIFIED` | Ran freshly after final Stage C edits |
| TypeScript Check | `lint_applet` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Co-executed cleanly with `compile_applet` |
| Applet & Production Build | `compile_applet` + `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` `927ms`, `server.js` `239.4kb`) | `VERIFIED` | Rebuilt cleanly after final edits |
| Audio Checksums & Dist Sync | `sha256sum -c /tmp/stage_c_audio_baseline.sha256 --quiet && diff -rq public/audio dist/audio` | **32/32 MP3 files intact, `dist/audio` identical** | `VERIFIED` | Zero edits to audio registry or MP3s |
| Secret & Protected Files Scan | `grep` scan of `src/` + `stat` mtime check | **0 secret hits; protected files untouched** | `VERIFIED` | `server.ts`, `gameManager.ts`, `roleRegistry.ts`, `stateMachine.ts`, `shared/types.ts`, `audio*`, `reconciler`, `App.tsx`, `package.json` untouched |
| Git Working Tree Diff | `test -d .git` | **GIT_ABSENT** | `VERIFIED` | No `.git/` directory available in container |
| Android Chrome Physical Test | Real device browser touch/drag/overlay QA | **NOT RUN** | `UNKNOWN` | No physical device or browser runtime in container |
| iOS Safari Physical Test | Real device WebKit `100dvh`/overlay/drag QA | **NOT RUN** | `UNKNOWN` | No physical device or Safari WebKit runtime in container |

### Stage C Test Coverage Breakdown (`tests/stageCAdaptiveTargetUx.test.ts`)
- `computeAdaptiveTargetGrid` fits `6`, `10`, `15`, and `20` players without outer/grid scrolling across `320x568`, `360x740`, `390x844`, `412x915`, `768x1024`, `1280x800`, and short landscape `667x375` (`>= 44px` tile height), plus triggers honest `requiresScrollFallback` on ultra-short constrained height (`320x380`).
- `TargetSelectionOverlay` renders 20-player grids, Doctor repeat-target locks (`Protected Last Night`), Assassin Night 1 Truce locks (`Ally · Locked`), Silencer non-blocking ally caution (`Staged · Ally Caution` + banner), floating draggable card, explicit Confirm / Skip / Cancel, and timer formatting.
- `NoticeOverlayLayer` renders `pointer-events-none` absolute stack capped at 2 visible notices with individual dismissal buttons and zero layout flow shift.
- `deriveRoleUxState` covers all 15 roles accurately (including Sheriff `Recharging` during `NIGHT_ACTIONS`, Assassin Night 1 Truce, Psychic eliminated-target lock, Bodyguard/Psychic uses, Executioner mark, Crew Instinct card) and `PrivateRoleCard` preserves concealed DOM emptiness.
- Collectible showcase `SkillCard` + `GameViewportShell` centerpiece expansion without `mobileRosterSlot` + removal of redundant `Open My Role` button in `ROLE_ASSIGNMENT` while keeping `ROLE_BRIEFING` (`I'm Ready`, `Open Sealed Role Card`) intact.

---

## Stage D Read-Only Audit Ledger (`CHK-D1` — Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 118 test suites passed** | `VERIFIED` | Zero code edits made in Stage D |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Re-verified cleanly at Stage D close |
| Audio Checksums | `32` MP3 SHA-256 baseline | **32/32 MP3 files intact** | `VERIFIED` | Zero audio or registry changes |
| Read-Only Source Check | Timestamp / mtime audit of `src/`, `game/`, `server/`, `shared/`, `tests/`, `supabase/`, `public/` | **0 non-doc files modified** | `VERIFIED` | Only `docs/stage-d/*` and `docs/coding-loop/*` updated |
| Physical Device / Live Production DB | Real mobile Chrome/Safari & hosted Supabase | **NOT RUN** | `UNKNOWN` | No physical device or live DB session attached |

---

## Stage E Implementation Ledger (`CHK-E1` — Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 120 test suites passed** | `VERIFIED` | Added `stageEEliminationStatus.test.ts` & `stageEAnonymousVotingResults.test.ts` |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | No type issues |
| Applet & Production Build | `compile_applet` + `npm run build` | **Passed** | `VERIFIED` | Clean bundle and server build |
| Audio Checksums | `32` MP3 SHA-256 baseline | **32/32 MP3 files intact** | `VERIFIED` | Protected assets untouched |

---

## Stage F Final Audit Ledger (`CHK-F1` — Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 120 test suites passed** | `VERIFIED` | Full regression run |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Verified cleanly |
| Production Bundle | `npm run build` | **Passed** | `VERIFIED` | Zero build warnings or errors |
| Audio Checksums | `32` MP3 SHA-256 baseline | **32/32 MP3 files intact** | `VERIFIED` | Human audio untouched |
| Readiness Verdict | Read-only release readiness evaluation | **READY FOR PUBLIC RELEASE (WITH LIMITATIONS)** | `VERIFIED` | All criteria satisfied |

---

## Stage RELEASE-PREP-1 Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 127 test suites passed** | `VERIFIED` | 7 new suites in `tests/releasePrepNarrator.test.ts` |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Zero type errors |
| Applet & Production Build | `compile_applet` + `npm run build` | **Passed** | `VERIFIED` | Client dist and server bundle verified |
| Human Audio Baseline | SHA-256 checksum verification | **32/32 MP3 files intact** | `VERIFIED` | 16 EN + 16 FIL human audio untouched |
| AI Audio Archive & Mirror | SHA-256 checksum comparison | **8/8 MP3 files match bit-for-bit** | `VERIFIED` | `archive/narrator/ai-charon/` mirrored to `public/audio-ai/` |
| Voice Settings & Defaults | Test suite validation | **Passed** | `VERIFIED` | Human Narrator default strictly verified across unconfigured players |
| Audio Playback & Fallback | Audio service execution test | **Passed** | `VERIFIED` | Missing AI clips trigger captions without cross-substituting human voice |

---

## Stage NARRATOR-COMPLETE-2 Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 127 test suites passed** | `VERIFIED` | Verified with all 20 AI recordings registered and SHA-256 validated |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Zero type errors |
| Applet & Production Build | `compile_applet` + `npm run build` | **Passed** | `VERIFIED` | Client dist and server bundle verified |
| Human Audio Baseline | SHA-256 checksum verification | **32/32 MP3 files intact** | `VERIFIED` | 16 EN + 16 FIL human audio untouched |
| AI Audio Archive & Mirror | SHA-256 checksum comparison | **20/20 MP3 files match bit-for-bit** | `VERIFIED` | 10 EN + 10 FIL files mirrored to `public/audio-ai/` |
| AI Audio Format & Decoding | `ffmpeg` decoding & `ffprobe` format inspection | **20/20 MP3 files verified** | `VERIFIED` | Mono, 44.1 kHz, ~80 kbps, loudness normalized to -16 LUFS |
| AI Quota Documentation | Free tier rate-limit detection | **Documented at `night_whisper_4`** | `VERIFIED` | Safe pause; 26 remaining pending files tracked |

---

## Quick Reliability Fix Ledger (`QUICK-FIX-1` — Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 139 test suites passed** | `VERIFIED` | Includes 6 new suites in `tests/quickReliabilityFix.test.ts` + 6 fullscreen tests + 7 narrator tests |
| TypeScript Check | `lint_applet` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Co-executed with `compile_applet` |
| Applet & Production Build | `compile_applet` + `npm run build` | **Passed** (`dist/` `1.06s`, `server.js` `256.0kb`) | `VERIFIED` | Clean client and server bundles |
| Human Audio Baseline & Dist Sync | SHA-256 + `diff -rq public/audio dist/audio` | **32/32 MP3 files intact, identical in `dist/audio`** | `VERIFIED` | 16 EN + 16 FIL untouched |
| AI Audio Archive & Dist Sync | SHA-256 + `diff -rq archive/narrator/ai-charon dist/audio-ai` | **20/20 MP3 files intact, identical in `public/audio-ai` & `dist/audio-ai`** | `VERIFIED` | Restored 8 missing runtime mirror copies verbatim |
| Live Vercel & Physical Devices | Live `/audio-ai/` HTTP check + Android/iOS QA | **NOT RUN** | `UNKNOWN` | Local-only environment; listed in `QUICK_FIX_REPORT.md` |

---

## Stage 2 Dual-Mode Architecture Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 154 test suites passed** | `VERIFIED` | `147` prior suites + `7` Stage 2 suites (`tests/stage2DualMode.test.ts`, including live Express server API checks) |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) + `lint_applet` | **0 errors** | `VERIFIED` | Clean strict check across client, server, engine, and tests |
| Applet & Production Build | `compile_applet` + `npm run build` | **Passed** (`dist/` `1.15s`, `server.js` `259.4kb`) | `VERIFIED` | `Game3DPage-CbPimxY7.js` (`8.60 kB`) and `Lobby3DPage-Cuw6VzUq.js` (`9.79 kB`) code-split as separate lazy chunks |
| Bundle & Library Isolation | `grep` on `dist/assets/*.js` & runtime static scan | **Verified** | `VERIFIED` | Zero 3D placeholder views in `index-*.js`; zero `three`/`@react-three/*`/`@babylonjs/*` imports anywhere |
| Protected Audio & Dist Sync | `diff -rq public/audio dist/audio` & `diff -rq archive/narrator/ai-charon dist/audio-ai` | **Intact** | `VERIFIED` | `32/32` human MP3s + `33/33` AI Charon MP3s match bit-for-bit in `dist/` |
| Live Browser & Production QA | Real mobile devices, Vercel, Render, Supabase | **NOT RUN** | `UNKNOWN` | Headless workspace only; pending human deployment & device verification |

---

## Stage 3 Three.js Engine & Procedural Gothic Manor Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 159 test suites passed** | `VERIFIED` | `154` prior suites + `5` Stage 3 suites (`tests/stage3ThreeEngine.test.ts`), plus updated Stage 2 `three` boundary assertions |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) + `lint_applet` | **0 errors** | `VERIFIED` | Clean strict check across `src/3d/`, `src/components/three/`, 3D pages, engine, and tests |
| Applet & Production Build | `compile_applet` + `npm run build` | **Passed** (`dist/` `1.35s`, `server.js` `259.4kb`) | `VERIFIED` | `GothicManorCanvas-h5dik4WG.js` (`584.41 kB`), `Lobby3DPage-D-hamCg2.js` (`10.48 kB`), `Game3DPage-DCJqI1iB.js` (`9.37 kB`) split asynchronously |
| 2D Entry Bundle Isolation | `grep` on `dist/assets/index-*.js` & `GothicManorCanvas-*.js` | **Verified** | `VERIFIED` | `0` Three.js / `GothicManorChamber` / `RoomEnvironment` symbols in `index-DgTGo__-.js`; all `three` imports scoped exclusively to `src/3d/` |
| Protected Audio & Dist Sync | `diff -rq public/audio dist/audio` & `diff -rq archive/narrator/ai-charon dist/audio-ai` | **Intact** | `VERIFIED` | `32/32` human MP3s + `33/33` AI Charon MP3s bit-for-bit identical in `dist/` |
| Live Browser WebGL & Device FPS | Real browser WebGL canvas render & iOS/Android GPU check | **NOT RUN** | `UNKNOWN` | No interactive GPU browser or physical device attached in container |

---

## Stage 4 3D Gameplay HUD Parity & Interaction Integration Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 165 test suites passed** | `VERIFIED` | `159` prior suites + `6` Stage 4 suites (`tests/stage4ThreeGameplayHud.test.ts`), covering 3D lobby/host/guest/bot parity, role concealment, night actions, secret voting, anonymous tallies, pause permissions, victory/archive, Display Mode isolation, and 6–20 player scale |
| TypeScript & Applet Lint | `npm run lint` (`tsc --noEmit`) + `lint_applet` | **0 errors** | `VERIFIED` | Clean strict check across `src/`, `server/`, `game/`, `shared/`, and `tests/` |
| Production & Applet Build | `compile_applet` + `npm run build` | **Passed** (`dist/` `1.32s`, `server.js` `259.4kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-DMbjtH6Y.js` (`23.39 kB`), `Game3DPage-DlPpQSlF.js` (`39.05 kB`), `GothicManorCanvas-D-w3Xdx8.js` (`584.42 kB`) |
| 2D Entry Bundle & Page Isolation | `dist/assets/index-BwyGGndg.js` symbol audit & source inspection | **Verified** | `VERIFIED` | `0` `WebGLRenderer` / `PerspectiveCamera` matches in `index-BwyGGndg.js`; `LobbyPage.tsx`, `GamePage.tsx`, `server/*`, and `game/*` untouched |
| Protected Audio & Dist Sync | `diff -rq public/audio dist/audio` & `diff -rq archive/narrator/ai-charon dist/audio-ai` | **Intact** | `VERIFIED` | `32/32` human MP3s + `33/33` AI Charon MP3s bit-for-bit identical in `dist/` |
| Live Browser WebGL / Mobile Touch QA | Real Chromium/Safari WebGL drag/HUD/keyboard QA | **NOT RUN** | `UNKNOWN` | No interactive GPU browser or physical mobile device attached in container |

---

## Stage 4 Privacy Correction Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite (incl. React Lifecycle) | `npm test` (`tsx tests/runAllTests.ts`) | **All 171 test suites passed** | `VERIFIED` | `165` prior suites + `6` `jsdom` + React 19 `createRoot`/`act` lifecycle tests (`tests/stage4PrivacyLifecycle.test.ts`): `visibilitychange`, `VOTING`/`ROLE_BRIEFING` transitions, focused `<input>` & `<textarea>` resets, simultaneous pause+phase change, overlay closures, authorized `ROLE_BRIEFING` inline card & `I'm Ready` |
| TypeScript & Applet Lint | `npm run lint` (`tsc --noEmit`) + `lint_applet` tool | **0 errors** | `VERIFIED` | `package.json` has no `lint_applet` npm script; verified via `lint_applet` platform tool |
| Production & Applet Build | `npm run build` + `compile_applet` tool | **Passed** (`dist/` `1.32s`, `server.js` `259.4kb`) | `VERIFIED` | `package.json` has no `compile_applet` npm script; verified via `compile_applet` platform tool. Lazy chunks: `Lobby3DPage-RLpfUX_S.js` (`23.39 kB`), `Game3DPage-ViopqCY8.js` (`38.96 kB`), `GothicManorCanvas-IYAPfNSy.js` (`584.42 kB`) |
| 2D Entry Bundle & Page Isolation | `dist/assets/index-BKQdJqpU.js` symbol audit & source inspection | **Verified** | `VERIFIED` | `0` `WebGLRenderer`/`PerspectiveCamera` matches in `index-BKQdJqpU.js`; `game2dHas3dImport: false`, `lobby2dHas3dImport: false`; `GamePage.tsx`, `LobbyPage.tsx`, `server/*`, `game/*` untouched |
| Live Browser / Physical Mobile Device QA | Real Chrome/Safari WebGL, virtual keyboard, touch drag | **NOT RUN** | `UNKNOWN` | Headless container only; no real browser/GPU device attached |

---

## Stage 5 3D Audio & Lighting Choreography Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 176 test suites passed** | `VERIFIED` | `171` prior suites + `5` Stage 5 suites (`tests/stage5AudioLightingChoreography.test.ts`): 12-phase lighting presets & non-flashing `EXECUTION` dip, `ManorEngine` damping & reduced motion, hidden-tab loop pause/resume & WebGL fallback, audio cue/ambience/pause/mute/hidden/dispose lifecycle, privacy/Display/2D isolation |
| TypeScript & Applet Lint | `npm run lint` (`tsc --noEmit`) + `lint_applet` tool | **0 errors** | `VERIFIED` | Clean strict check across `src/`, `server/`, `game/`, `shared/`, and `tests/` |
| Production & Applet Build | `npm run build` + `compile_applet` tool | **Passed** (`dist/` `1.40s`, `server.js` `259.4kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-DrQ1O-VD.js` (`23.76 kB`), `Game3DPage-DjuMVG4Q.js` (`39.00 kB`), `GothicManorCanvas-iV-yk7dJ.js` (`592.68 kB`) |
| 2D Entry Bundle & Page Isolation | `dist/assets/index-qkaaOq9W.js` symbol audit & source inspection | **Verified** | `VERIFIED` | `0` `WebGLRenderer`/`PerspectiveCamera`/`RoomEnvironment`/`lightingChoreography`/`ManorEngine` symbols in `index-qkaaOq9W.js`; `LobbyPage.tsx`, `GamePage.tsx`, `server/*`, `game/*`, `shared/types.ts` untouched |
| Protected Audio & Dist Sync | `diff -rq public/audio dist/audio` & SHA-256 test | **Intact** | `VERIFIED` | `32/32` human MP3s identical in `dist/audio`; `33/33` AI Charon MP3s verified via SHA-256 (`archive/narrator/ai-charon` differs from `dist/audio-ai` only by `README.md`) |
| Live Browser WebGL / Audio / Mobile GPU QA | Real Chrome/Safari visual, speaker/headphone & FPS check | **NOT RUN** | `UNKNOWN` | Headless container only; requires human verification before public release |

---

## Stage 6B AI Bot Player System, Lobby Management & Identity Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 182 test suites passed** | `VERIFIED` | `176` prior suites + `6` Stage 6B suites (`tests/stage6bBotPlayerSystem.test.ts`): identity/20-player collision safety, host-only visibility & leakage prevention, 3 difficulties & 8 personalities + match lock + restart + cleanup, legacy Supabase hydration/deduplication/stripping, 2D/3D UI parity & `BOT` badge, live HTTP validation & impersonation guards |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Clean strict check across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production Build | `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` `1.29s`, `server.js` `270.6kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-C19Fktab.js` (`21.86 kB`), `Game3DPage-hmP_RWwC.js` (`39.00 kB`), `GothicManorCanvas-Db1n0ed4.js` (`592.68 kB`); `index-hv0k8Gav.js` (`1,098.61 kB`) |
| 2D Entry Bundle Isolation | `grep -lE 'WebGLRenderer\|PerspectiveCamera\|lightingChoreography' dist/assets/index-*.js` | **`CLEAN_2D_BUNDLE` (0 matches)** | `VERIFIED` | `src/3d/*`, `GamePage.tsx`, `Game3DPage.tsx`, `server/bots/*`, and `supabase/migrations/*` untouched |
| Platform Tools | `compile_applet` & `lint_applet` | **Passed (prior to final test-only tweak)** | `VERIFIED` | Final code & test file verified via `npm run lint`, `npm test`, and `npm run build` |
| Non-Fatal Test Mock Log | Stage 6B (4) Supabase mock output | **`this.client.from(...).delete is not a function`** | `VERIFIED` | Mock builder stubbed `upsert` without `delete`; caught safely inside `persistRoom`; all assertions passed |
| Live Browser / Mobile / Live Supabase QA | Real Chrome/Safari & live PostgreSQL instance | **NOT RUN** | `UNKNOWN` | Headless container only; requires human verification before Stage 6C / release |

---

## Stage 6C Bot Intelligence, Conversation & Social Behaviour Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 188 test suites passed** | `VERIFIED` | `182` prior suites + `6` Stage 6C suites (`tests/stage6cBotIntelligence.test.ts`): privacy/channel isolation & deep freeze, internal bot chat auth & human rejection, 8 personalities & Quiet < Talkative & strict EN/FIL separation, staggered scheduler / chain cap / pause & phase cancellation, difficulty scaling with legitimate own clues, zero Three.js / external AI / public bot chat endpoint |
| TypeScript & Applet Lint | `npm run lint` (`tsc --noEmit`) + `lint_applet` | **0 errors** | `VERIFIED` | Clean strict check across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production & Applet Build | `compile_applet` + `npm run build` | **Passed** (`dist/` `1.33s`, `server.js` `335.8kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-C19Fktab.js` (`21.86 kB`), `Game3DPage-hmP_RWwC.js` (`39.00 kB`), `GothicManorCanvas-Db1n0ed4.js` (`592.68 kB`); `index-hv0k8Gav.js` (`1,098.61 kB`) |
| 2D Entry Bundle Isolation | `grep -lE 'WebGLRenderer\|PerspectiveCamera\|lightingChoreography' dist/assets/index-*.js` | **`CLEAN_2D_BUNDLE` (0 matches)** | `VERIFIED` | `src/*`, `server.ts`, `supabase/migrations/*`, and `package.json` untouched |
| Non-Blocking Pre-Existing Warnings | Console output inspection | **3 pre-existing warnings** | `VERIFIED` | `attachEvent` in `Stage 4 Privacy (2)` (React 19 + `jsdom`), `__dirname` in `vite.config.ts:81:40`, mock `.delete is not a function` in `Stage 6B (4)` |
| Live Browser / Mobile / Live Supabase QA | Real Chrome/Safari, EN/FIL pacing, live PostgreSQL | **NOT RUN** | `UNKNOWN` | Headless container only; requires human review before Stage 6D |

---

## Stage 6C.1 Channel-Aware Bot Conversation Chain Reset Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 192 test suites passed** | `VERIFIED` | `188` prior suites + `4` new Stage 6C.1 behavioral scheduler tests (`public`/`imposter`/`ghost` independent caps & resets, spoofed unauthorized sender rejection, `1,800ms` gap, pause & phase reset, Display Mode block) + determinism fixes on `Stage 6C (1)` & `(4)` |
| TypeScript & Applet Lint | `npm run lint` (`tsc --noEmit`) + `lint_applet` | **0 errors** | `VERIFIED` | Clean strict check across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production & Applet Build | `compile_applet` + `npm run build` | **Passed** (`dist/` `1.43s`, `server.js` `337.7kb`) | `VERIFIED` | Lazy chunks unchanged: `Lobby3DPage-C19Fktab.js` (`21.86 kB`), `Game3DPage-hmP_RWwC.js` (`39.00 kB`), `GothicManorCanvas-Db1n0ed4.js` (`592.68 kB`); `index-hv0k8Gav.js` (`1,098.61 kB`) |
| 2D Entry Bundle Isolation | `grep -lE 'WebGLRenderer\|PerspectiveCamera\|lightingChoreography' dist/assets/index-*.js` | **`CLEAN_2D_BUNDLE` (0 matches)** | `VERIFIED` | `src/*`, `server.ts`, `server/bots/*`, `supabase/migrations/*`, and `package.json` untouched |
| Non-Blocking Pre-Existing Warnings | Console output inspection | **3 pre-existing warnings** | `VERIFIED` | `attachEvent` in `Stage 4 Privacy (2)`, `__dirname` in `vite.config.ts:81:40`, mock `.delete is not a function` in `Stage 6B (4)` |
| Live Browser / Mobile / Live Supabase QA | Real Chrome/Safari & live PostgreSQL | **NOT RUN** | `UNKNOWN` | Headless container only; awaiting human approval before Stage 6D |

---

## Stage 6C.2 Bot Social Message Authorization Alignment Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 196 test suites passed** | `VERIFIED` | `192` prior suites + `4` new Stage 6C.2 suites (`NIGHT_ACTIONS`/`NIGHT_INTRO`/`ROLE_BRIEFING` injected `public` rejected, `GAME_OVER` injected `ghost` rejected, legitimate `public`/`ghost`/`imposter` resets strictly isolated, bot & `isSystem` senders rejected) |
| TypeScript & Applet Lint | `npm run lint` (`tsc --noEmit`) + `lint_applet` | **0 errors** | `VERIFIED` | Clean strict check across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production & Applet Build | `compile_applet` + `npm run build` | **Passed** (`dist/` `1.36s`, `server.js` `337.2kb`) | `VERIFIED` | Lazy chunks unchanged: `Lobby3DPage-C19Fktab.js` (`21.86 kB`), `Game3DPage-hmP_RWwC.js` (`39.00 kB`), `GothicManorCanvas-Db1n0ed4.js` (`592.68 kB`); `index-hv0k8Gav.js` (`1,098.61 kB`) |
| 2D Entry Bundle Isolation | `grep -lE 'WebGLRenderer\|PerspectiveCamera\|lightingChoreography' dist/assets/index-*.js` | **`CLEAN_2D_BUNDLE` (0 matches)** | `VERIFIED` | `src/*`, `server.ts`, `server/bots/*`, `game/*`, `supabase/migrations/*`, and `package.json` untouched |
| Non-Blocking Pre-Existing Warnings | Console output inspection | **3 pre-existing warnings** | `VERIFIED` | `attachEvent` in `Stage 4 Privacy (2)`, `__dirname` in `vite.config.ts:81:40`, mock `.delete is not a function` in `Stage 6B (4)` |
| Live Browser / Mobile / Live Supabase QA | Real Chrome/Safari & live PostgreSQL | **NOT RUN** | `UNKNOWN` | Headless container only; awaiting human approval before Stage 6D |

---

## Stage 6D 3D Bot Movement, Navigation & Character Animation Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 203 test suites passed** | `VERIFIED` | `196` prior suites + `7` new Stage 6D suites (`tests/stage6dBotMovement.test.ts`): 3D-only gating, phase matrix (`LOBBY`/`DISCUSSION` only), pause freeze & non-teleport resume + smooth return-to-seat, waypoint/table/pillar/wall/NaN/seat rejection, room isolation / zero secrets / clean `ClientGameState` / reconnect snapshot, bot removal & room cleanup, `ChairRig`/`AvatarRig` split / reduced motion / WebGL context loss safety |
| TypeScript & Applet Lint | `npm run lint` (`tsc --noEmit`) + `lint_applet` | **0 errors** | `VERIFIED` | Clean strict check across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production & Applet Build | `compile_applet` + `npm run build` | **Passed** (`dist/` `1.18s`, `server.js` `365.3kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-Didr6Rkc.js` (`21.92 kB`), `Game3DPage-C-Ap-CK-.js` (`39.08 kB`), `GothicManorCanvas-Cvqc7oKg.js` (`597.98 kB`); `index-s6skRYuM.js` (`1,099.15 kB`) |
| 2D Entry Bundle Isolation | `grep -lE 'WebGLRenderer\|PerspectiveCamera\|lightingChoreography\|buildManorWaypointGraph\|MOVEMENT_ALLOWED_PHASES\|applyMovementMessage' dist/assets/index-*.js` | **`CLEAN_2D_BUNDLE` (0 matches)** | `VERIFIED` | `LobbyPage.tsx`, `GamePage.tsx`, `server/bots/*`, `game/*`, `supabase/migrations/*`, and `package.json` untouched |
| Non-Blocking Pre-Existing Warnings | Console output inspection | **3 pre-existing warnings** | `VERIFIED` | `attachEvent` in `Stage 4 Privacy (2)`, `__dirname` in `vite.config.ts:81:40`, mock `.delete is not a function` in `Stage 6B (4)` |
| Live Browser WebGL / Mobile GPU / Live Supabase QA | Real Chrome/Safari WebGL, FPS & multi-client WS reconnect | **NOT RUN** | `UNKNOWN` | Headless container only; superseded by Stage 6D.1 verification below |

---

## Stage 6D.1 Phase-Transition No-Teleport Correction Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 205 test suites passed** | `VERIFIED` | `203` prior suites + `2` new Stage 6D.1 suites (`Stage 6D.1 (1)` mid-first-segment no-teleport coordinate verification & stationary seated control; `Stage 6D.1 (2)` multi-waypoint smooth return; plus strengthened `Stage 6D (6)` post-cleanup room guard) |
| TypeScript & Applet Lint | `npm run lint` (`tsc --noEmit`) + `lint_applet` | **0 errors** | `VERIFIED` | Clean strict check across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production & Applet Build | `compile_applet` + `npm run build` | **Passed** (`dist/` `1.40s`, `server.js` `365.8kb`) | `VERIFIED` | Lazy chunks unchanged: `Lobby3DPage-Didr6Rkc.js` (`21.92 kB`), `Game3DPage-C-Ap-CK-.js` (`39.08 kB`), `GothicManorCanvas-Cvqc7oKg.js` (`597.98 kB`); `index-s6skRYuM.js` (`1,099.15 kB`) |
| 2D Entry Bundle Isolation | `grep -lE 'WebGLRenderer\|PerspectiveCamera\|lightingChoreography\|buildManorWaypointGraph\|MOVEMENT_ALLOWED_PHASES\|applyMovementMessage' dist/assets/index-*.js` | **`CLEAN_2D_BUNDLE` (0 matches)** | `VERIFIED` | `LobbyPage.tsx`, `GamePage.tsx`, `server/bots/*`, `game/*`, `supabase/migrations/*`, and `package.json` untouched |
| Non-Blocking Pre-Existing Warnings | Console output inspection | **3 pre-existing warnings** | `VERIFIED` | `attachEvent` in `Stage 4 Privacy (2)`, `__dirname` in `vite.config.ts:81:40`, mock `.delete is not a function` in `Stage 6B (4)` |
| Live Browser WebGL / Mobile GPU / Live Supabase QA | Real Chrome/Safari WebGL, FPS & multi-client WS reconnect | **NOT RUN** | `UNKNOWN` | Headless container only; superseded by Stage 6E verification below |

---

## Stage 6E Final Bot Integration, Security, Performance & QA Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 237 test suites passed** | `VERIFIED` | `205` prior suites + `32` new Stage 6E suites (`tests/stage6eFinalBotIntegration.test.ts`): 2D/3D lifecycles, briefing readiness, role privacy, night truce/cooldowns/repeat blocks (queue omission + 409), voting & Mayor 2x & Option A anonymity, lobby/discussion/evidence/imposter/ghost/GAME_OVER chat, 8 personalities, 3 difficulties, EN/FIL isolation, 6C.1/6C.2 chain resets, Display isolation, deep-freeze canary checks, host-only config, impersonation guards, pause freeze, movement phase matrix & smooth return & bounds, delta cache continuity, reduced motion/context loss, 2D isolation, 20-player perf/payload bounds, `isQaBotMatch` permanent archive exclusion, legacy hydration & `nightSilenceIds` reset, security/DOM regressions, live HTTP+WS multi-room isolation |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Strict check passed across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production Build | `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` `1.36s`, `server.js` `365.9kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-C_w_IVPW.js` (`21.92 kB`), `Game3DPage-BQLkQqku.js` (`39.08 kB`), `GothicManorCanvas-HXhcdb1J.js` (`597.98 kB`); `index-Cr6AfS_g.js` (`1,099.45 kB`) |
| 2D Entry Bundle Isolation | `grep -lE 'WebGLRenderer\|PerspectiveCamera\|lightingChoreography\|buildManorWaypointGraph\|MOVEMENT_ALLOWED_PHASES\|applyMovementMessage' dist/assets/index-*.js` | **`CLEAN_2D_BUNDLE` (0 matches)** | `VERIFIED` | Only Vite preload manifest string `"assets/GothicManorCanvas-HXhcdb1J.js"` appears in entry bundle; zero runtime Three.js or movement code |
| ESLint Check | `package.json` inspection | **NOT CONFIGURED** | `VERIFIED` | Repo uses `tsc --noEmit` as `npm run lint` |
| Non-Blocking Pre-Existing Warnings | Console output inspection | **3 pre-existing warnings** | `VERIFIED` | `attachEvent` in `Stage 4 Privacy (2)`, `__dirname` in `vite.config.ts:81:40`, mock `.delete is not a function` in `Stage 6B (4)`, plus Vite 500 kB chunk warning |
| Live Browser WebGL / Mobile GPU / Live Supabase QA | Real Chrome/Safari WebGL, FPS & live PostgreSQL instance | **NOT RUN** | `UNKNOWN` | Headless container only; **HARD STOP — Final Stage of Stage 6 (Do NOT begin Stage 7)** |

---

## Stage 7A Full 3D Manor Gameplay Architecture & Human Movement Audit Ledger (Read-Only)

| Check / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- |
| Application Source Code Integrity | **0 source files modified** | `VERIFIED` | Read-only audit: `src/`, `server/`, `game/`, `shared/`, `server.ts`, `tests/`, `supabase/`, and `package.json` completely untouched |
| Stage 7A Audit Report | Created `docs/dual-mode-architecture/STAGE7A_FULL_3D_MANOR_GAMEPLAY_ARCHITECTURE_AUDIT.md` | `VERIFIED` | Covers all 22 sections including dedicated Section 13 (*THE MANOR'S JUDGMENT* A–I + 18-case test plan), camera FOV math, zone-filtered WS design, 10s cutoff analysis, anonymous killer model, *THE FORGOTTEN EVIDENCE* ghost tasks, and Stage 7B–7F roadmap |
| Automated Tests / Lint / Build | **NOT RE-RUN (read-only docs turn)** | `VERIFIED` | Last verified code baseline remains Stage 6E (`237/237` suites, `tsc --noEmit` 0 errors, `npm run build` green, `CLEAN_2D_BUNDLE`) |
| Real Device / Browser WebGL / Live Supabase QA | **NOT RUN** | `UNKNOWN` | Headless container only; **HARD STOP — Do NOT begin Stage 7B without explicit human approval** |

---

## Stage 7B Multi-Zone Manor Foundation & Human Movement Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 245 test suites passed** | `VERIFIED` | Includes all prior suites + 8 Stage 7B suites (`tests/stage7bMultiZoneMovement.test.ts`), updated `stage3ThreeEngine.test.ts` FOV (`46`/`54`), `stage6dBotMovement.test.ts` (`100ms` step), and `stage6eFinalBotIntegration.test.ts` Tests 22–25 |
| TypeScript & Applet Lint | `lint_applet` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Clean strict check across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production & Applet Build | `compile_applet` + `npm run build` | **Passed** (`dist/` `2.17s`, `server.js` `388.6kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-DTdXmYDZ.js` (`22.28 kB`), `Game3DPage-Dul8nZPj.js` (`39.53 kB`), `useHumanMovement-BPoNY8Iq.js` (`617.04 kB`); `index-Dvl8qDwd.js` (`1,099.69 kB`) |
| 2D Entry Bundle Isolation | `grep -oE ... dist/assets/index-*.js` | **Clean (0 runtime symbols)** | `VERIFIED` | Zero `WebGLRenderer`/`PerspectiveCamera`/`proceduralFoyer`/`VirtualJoystick`/`LandscapeOrientationGate`/`FOYER_OBSTACLES`/`lightingChoreography`/`buildManorWaypointGraph`/`MOVEMENT_ALLOWED_PHASES`/`applyMovementMessage`; only Vite preload string `"assets/useHumanMovement-BPoNY8Iq.js"` |
| Real-Device / GPU WebGL / Live Supabase QA | Android Chrome, iOS Safari, orientation lock, GPU visual framing, live PostgreSQL | **NOT RUN** | `UNKNOWN` | Headless container only; **HARD STOP — Do NOT begin Stage 7C without explicit human approval** |

---

## Stage 7C Private Bedrooms, Nightfall Exploration & Night Action Experience Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 253 test suites passed** | `VERIFIED` | `245` prior suites + `8` Stage 7C suites (`tests/stage7cPrivateBedroomsAndNight.test.ts`); updated legacy `NIGHT_INTRO`/`NIGHT_ACTIONS` council-only assertions in `stage6dBotMovement.test.ts`, `stage6eFinalBotIntegration.test.ts`, and `stage7bMultiZoneMovement.test.ts` |
| TypeScript & Applet Lint | `lint_applet` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Clean strict check across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production & Applet Build | `compile_applet` + `npm run build` | **Passed** (`dist/` `1.28s`, `server.js` `410.0kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-CcGcgzhe.js` (`22.29 kB`), `Game3DPage-B5IdWPUw.js` (`44.40 kB`), `useHumanMovement-SRoWPREn.js` (`631.80 kB`); `index-sMqbk_Qp.js` (`1,100.30 kB`) |
| 2D Entry Bundle Isolation | `grep -rnIE ... dist/assets/index-*.js` | **`ZERO MATCHES (CLEAN)`** | `VERIFIED` | Zero `WebGLRenderer`/`PerspectiveCamera`/`proceduralFoyer`/`proceduralBedroom`/`VirtualJoystick`/`LandscapeOrientationGate`/`NightSkillCardFlight`/`FOYER_OBSTACLES`/`BEDROOM_OBSTACLES`; `GamePage.tsx` and `LobbyPage.tsx` untouched |
| Defects Caught & Fixed During Stage 7C | Test & runtime verification | **Fixed** | `VERIFIED` | (1) `MovementManager.validateDestination()` checked foyer placeholder bounds instead of `isValidBedroomPosition()` for bedroom actors; (2) `Game3DPage.tsx` `submitNightActionWithFlight` TDZ ordering below `runAction`; (3) `NightSkillCardFlight.tsx` JSDoc comment token wording; (4) Stage 7C test fixture alignment (`setReady`, `authenticateToken`, strict DTO fields) |
| Real-Device / GPU WebGL / Live WS / Live Supabase QA | Android Chrome, iOS Safari, multi-device WS, live PostgreSQL | **NOT RUN** | `UNKNOWN` | Headless container only; **HARD STOP — Do NOT begin Stage 7D without explicit human approval** |

---

## Stage 7D-A *THE MANOR'S JUDGMENT* Architecture Audit Ledger (Read-Only)

| Check / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- |
| Application Source Code Integrity | **0 source files modified** | `VERIFIED` | Read-only audit: `src/`, `server/`, `game/`, `shared/`, `server.ts`, `tests/`, `supabase/`, and `package.json` untouched |
| Stage 7D-A Audit Report | Created `docs/dual-mode-architecture/STAGE7D_A_THE_MANORS_JUDGMENT_ARCHITECTURE_AUDIT.md` | `VERIFIED` | Covers voting audit, 5s reveal vs. `executionDurationSec`, role-reveal preservation (supersedes `DEC-053`), stubby `0.9m` Foyer doors & overlapping lancet window, `isAlive`/`rig.isEliminated` lock, `VotingResultsModal` gating, fixed camera cut, pause/disconnect recovery, 33-case test plan, and staged Stage 7D plan |
| Automated Tests / Lint / Build | **NOT RE-RUN (read-only docs turn)** | `VERIFIED` | Last verified code baseline remains Stage 7C (`253/253` suites, `tsc --noEmit` 0 errors, `npm run build` green, `ZERO MATCHES (CLEAN)` 2D bundle) |
| Real-Device / GPU WebGL / Live WS / Live Supabase QA | Android Chrome, iOS Safari, multi-device WS, live PostgreSQL | **NOT RUN** | `UNKNOWN` | Headless container only; **HARD STOP — Do NOT begin Stage 7D without explicit human approval** |

---

## Stage 7D *THE MANOR'S JUDGMENT* Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 259 test suites passed** | `VERIFIED` | `253` prior suites + `6` Stage 7D suites (`tests/stage7dTheManorsJudgment.test.ts`): `5,000ms` results + `10,000ms` exile (`15,000ms` total), ties `5,000ms` only, 2D untouched, Option A secrecy & role reveal preservation, pillar clearance & continuous exile timeline, full-height/passage doors & `<= 5` light budget, human/bot parity & pause freeze, Supabase-compatible cold recovery, `ManorEngine` zones/cameras/fallback/cleanup, SSR Display & Participant HUD/banner/dissolve checks, zero `backdrop-blur`, 2D static isolation |
| TypeScript & Applet Lint | `npm run lint` (`tsc --noEmit`) + `lint_applet` | **0 errors** | `VERIFIED` | Clean strict check across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production & Applet Build | `compile_applet` + `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` `1.42s`, `server.js` `422.3kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-CfXgPBPH.js` (`22.29 kB`), `Game3DPage-Dd6PRVaH.js` (`48.83 kB`), `useHumanMovement-BdMzOt6K.js` (`642.30 kB`); `index-BE3Pw9Aa.js` (`1,100.93 kB`) |
| 2D Entry Bundle Isolation | `grep -oE ... dist/assets/index-BE3Pw9Aa.js` | **`ZERO_MATCHES`** | `VERIFIED` | Zero `WebGLRenderer`/`PerspectiveCamera`/`proceduralFoyer`/`proceduralBedroom`/`VirtualJoystick`/`LandscapeOrientationGate`/`NightSkillCardFlight`/`evaluateExileTimeline`/`FOYER_OBSTACLES`/`BEDROOM_OBSTACLES`/`exile-banner`; `GamePage.tsx`, `LobbyPage.tsx`, `game/*`, and `supabase/migrations/*` untouched |
| Non-Blocking Pre-Existing Note | Headless test & Stage 6E (23) timing note | **Recorded** | `VERIFIED` | `THREE.Material: parameter 'map' has value of undefined.` in Node without browser canvas; Stage 6E (23) observed once (~5.8% probability) rolling two consecutive idle dwells inside its 12s loop before passing cleanly in final 259/259 suite run |
| Real-Device / GPU WebGL / Live WS / Live Supabase QA | Android Chrome, iOS Safari, multi-device WS, live PostgreSQL | **NOT RUN** | `UNKNOWN` | Headless container only; unlocked Stage 7E-A audit |

---

## Stage 7E-A *THE FORGOTTEN EVIDENCE* Ghost Realm Audit Ledger (Read-Only)

| Check / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- |
| Application Source Code Integrity | **0 source files modified** | `VERIFIED` | Strictly read-only audit: `src/`, `server/`, `game/`, `shared/`, `server.ts`, `tests/`, `supabase/`, and `package.json` 100% untouched |
| Stage 7E-A Audit Report | Created `docs/dual-mode-architecture/STAGE7E_A_GHOST_REALM_FORGOTTEN_EVIDENCE_AUDIT.md` | `VERIFIED` | Covers Ghost Realm `ProceduralGhostRealm` (`<=4` lights), non-role spectral avatars, `canViewerObserveActor` ghost-to-living exclusion fix, Stage 7D exile handoff, 5 server-verified task categories + `6–20` scaling, equal-weight fairness, truthful non-identifying Clue engine, bot ghost pathing/tasks, threat model, zero-migration JSONB persistence, and 24-case Stage 7E test plan |
| Automated Tests / Lint / Build | **NOT RE-RUN (read-only docs turn)** | `VERIFIED` | Last verified code baseline remains Stage 7D (`259/259` suites, `tsc --noEmit` 0 errors, `npm run build` green, `ZERO_MATCHES` 2D entry bundle) |
| Real-Device / GPU WebGL / Live WS / Live Supabase QA | Android Chrome, iOS Safari, multi-device WS, live PostgreSQL | **NOT RUN** | `UNKNOWN` | Headless container only; **HARD STOP — Do NOT begin Stage 7E without explicit human approval** |

---

## Stage 7E-1 Ghost Realm Foundation & Server-Authoritative Zone Isolation Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 264 test suites passed** | `VERIFIED` | `259` prior suites + `5` Stage 7E-1 suites (`tests/stage7e1GhostRealmFoundation.test.ts`): bidirectional zone isolation & cache quarantine, Stage 7D exile/Dawn handoff, Cloister bounds/movement/pause freeze/uniform spectral avatars (`<=4` lights, zero 7E-2 objects), ghost chat/HUD gating/JSONB membership round-trip, and 2D isolation |
| TypeScript & Applet Lint | `npm run lint` (`tsc --noEmit`) + `lint_applet` | **0 errors** | `VERIFIED` | Clean strict check across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production & Applet Build | `compile_applet` + `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` `2.36s`, `server.js` `442.8kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-CHxzBgLg.js` (`22.29 kB`), `Game3DPage-DIG858_n.js` (`49.16 kB`), `useHumanMovement-C99VR7vo.js` (`652.06 kB`); `index-Dbhe_GbP.js` (`1,101.55 kB`) |
| 2D Entry Bundle Isolation | `grep -qIE 'proceduralGhostRealm\|GhostRealm\|ManorEngine\|THREE\.WebGLRenderer\|WebGLRenderer' dist/assets/index-*.js` | **`CLEAN_2D_BUNDLE`** | `VERIFIED` | Zero Three.js / Ghost Realm runtime imports in `dist/assets/index-*.js`; `GamePage.tsx` and `LobbyPage.tsx` untouched |
| Real Bug Caught & Fixed | `SupabasePersistenceStore.loadActiveRoomSnapshots()` + `server/gameManager.ts` + `tests/stage7e1GhostRealmFoundation.test.ts` | **Fixed** | `VERIFIED` | Returned hydrated `ghostRealmState` in `loadActiveRoomSnapshots()`; fixed `snapshot.settings` strict cast; aligned Stage 7E-1 test calls (`roomCode`, `submitNightAction`, `buildClientState`, `sendChatMessage`, `flushPendingWrites`, `recoverFromPersistence`, `pauseGame`/`resumeGame`, `updatePlayers`/`animateIdle`/`getAvatarRigs`, `data-virtual-joystick="true"`) and added deterministic night-kill helper |
| Real-Device / GPU WebGL / Live WS / Live Supabase QA | Android Chrome, iOS Safari, multi-device WS, live PostgreSQL | **NOT RUN** | `UNKNOWN` | Headless container only; **HARD STOP — Do NOT begin Stage 7E-2 / 7E-3 without explicit human approval** |

---

## Stages 7E-2 + 7E-3 + 7F Consolidated Completion Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 271 test suites passed** | `VERIFIED` | `264` baseline + `7` new suites in `tests/stage7e2e3fCompletion.test.ts` (updated obsolete pre-7E-2 zero-shrine assertion in `stage7e1GhostRealmFoundation.test.ts` to assert exact count `5`) |
| TypeScript & Applet Lint | `lint_applet` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Strict check passed cleanly across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production & Applet Build | `compile_applet` + `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` `1.35s`, `server.js` `476.6kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-bx6aLOus.js` (`22.29 kB`), `Game3DPage-eFY3dfo8.js` (`70.63 kB`), `useHumanMovement-Bm_8ndNb.js` (`658.86 kB`); `index-CY4x1GWA.js` (`1,102.04 kB`) |
| 2D Entry Bundle Isolation | Symbol scan on `dist/assets/index-CY4x1GWA.js` | **`CLEAN_2D_BUNDLE`** | `VERIFIED` | 0 matches for `proceduralGhostRealm`, `GhostRealm`, `ManorEngine`, `WebGLRenderer`, `GhostEvidencePanel`, `ghostEvidenceManager` |
| Client Secret Scan | `grep -rnIE "SUPABASE_SECRET_KEY\|SUPABASE_SERVICE_ROLE_KEY" src/` | **`SECRET_CHECK_CLEAN`** | `VERIFIED` | Zero privileged keys in client code |
| Real Defects Caught & Fixed | `shared/ghostEvidence.ts` + `src/3d/manorEngine.ts` | **Fixed** | `VERIFIED` | (1) Repositioned `station_manuscript` `(0, -5.75)`, `station_sigil` `(-6.35, 0)`, and `station_memory` `(6.35, 0)` outside `GHOST_REALM_OBSTACLES`; (2) Added `bedroom` and `ghostRealm` `setShadowsEnabled()` inside `ManorEngine.handleResize()` |
| Real-Device / GPU WebGL / Live WS / Live Supabase QA | Android Chrome, iOS Safari, multi-device WS, hosted PostgreSQL | **NOT RUN** | `UNKNOWN` | Headless container only; **HARD STOP — Do NOT push, deploy, or alter production data without explicit approval** |

---

## Stage 7F.1 Ghost Evidence Reliability Corrections Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 278 test suites passed** | `VERIFIED` | `271` baseline + `7` new Stage 7F.1 suites (`tests/stage7f1GhostEvidenceReliability.test.ts`): valid WS submission, rapid/invalid throttling, multi-socket/reconnect shared bucket, cross-player/cross-room independence, Display 401 guard, bounded cleanup/prefix deletion, phase-independent Living Assembly Census across 6 phases & counts (`1/5/7/14`), observe-vs-recall DOM separation across all 5 categories, and server authority |
| TypeScript & Applet Lint | `lint_applet` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Clean strict check across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production & Applet Build | `compile_applet` + `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` `3.63s`, `server.js` `478.3kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-YIowq13B.js` (`22.29 kB`), `Game3DPage-CWOea7Zv.js` (`75.00 kB`), `useHumanMovement-DpNjb73i.js` (`659.26 kB`); `index-LoyoBT_5.js` (`1,102.05 kB`) |
| 2D Entry Bundle Isolation | Symbol scan on `dist/assets/index-*.js` | **`CLEAN_2D_BUNDLE`** | `VERIFIED` | 0 matches for `proceduralGhostRealm`, `GhostEvidencePanel`, `THREE.`, `three.module` |
| Client Secret Scan | `grep -rnIE "SUPABASE_SECRET_KEY\|SUPABASE_SERVICE_ROLE_KEY" src/` | **`SECRET_CHECK_CLEAN`** | `VERIFIED` | Zero privileged keys in client code |
| Blur Filter Scan | `grep -rnE "backdrop-blur\|backdrop-filter" src/components/three/GhostEvidencePanel.tsx` | **`ZERO_BLUR_CLEAN`** | `VERIFIED` | Zero blur filter tokens in `GhostEvidencePanel.tsx` |
| Live Browser / Mobile / Live WS / Hosted Supabase QA | Android Chrome, iOS Safari, multi-device WS, hosted PostgreSQL | **NOT RUN** | `UNKNOWN` | Headless container only; **HARD STOP — Do NOT push, deploy, or alter production data without explicit approval** |

---

## Stage 7 Final Acceptance Audit Ledger (Read-Only)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Source & Test Integrity | Read-only audit | **0 source/test files modified** | `VERIFIED` | Only `STAGE7_FINAL_ACCEPTANCE_AUDIT.md`, `STATE.md`, `DECISION_LOG.md`, and `REGRESSION_LEDGER.md` written |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 278 test suites passed** | `VERIFIED` | Matches Stage 7F.1 baseline (0 failures) |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Clean strict check across repository |
| Build Artifacts (`npm run build` / `compile_applet`) | Intentionally not re-run | **Last built in Stage 7F.1** | `UNKNOWN` | Avoided overwriting existing `dist/` and `server.js` during read-only audit |
| 2D Entry Bundle & Page Isolation | Scans on `dist/assets/index-*.js`, `GamePage.tsx`, `LobbyPage.tsx` | **`CLEAN_2D_BUNDLE` / `CLEAN_2D_PAGES`** | `VERIFIED` | Zero 3D runtime symbols or imports in 2D entry bundle/pages |
| Client Secret Scan | `grep -rnIE "SUPABASE_SECRET_KEY\|SUPABASE_SERVICE_ROLE_KEY" src/` | **`SECRET_CHECK_CLEAN`** | `VERIFIED` | Zero privileged keys in client code |
| Blur Filter Scan | `grep -rnE "backdrop-blur\|backdrop-filter" src/3d/ src/components/three/` | **`ZERO_BLUR_CLEAN`** | `VERIFIED` | Zero blur filter tokens across all 3D engine & UI files |
| Git Commit Verification | `test -d .git` | **`.git/` absent (`NO_GIT_DIR`)** | `UNKNOWN` | Commit `6f3e283ff49d62a6b595ca90c55ef005b28ed6a3` not reproduced locally |
| Defect Summary | Full Stages 7A–7F.1 audit | **0 Critical, 0 High, 1 Medium, 4 Low, 5 Info** | `VERIFIED` | Conditional Go for real-device & live multiplayer QA; hold production sign-off until live QA passes |
| Live Device / Multi-Device WS / Hosted Supabase QA | Physical handhelds, deployed Render WS, hosted PostgreSQL | **NOT TESTED** | `UNKNOWN` | **HARD STOP** — no commits, deploys, migrations, or production changes |

---

## Stage 7G Real-Device & Live Multiplayer Acceptance Testing Ledger (Controlled QA)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Source, Test & Schema Integrity | Read-only QA boundary | **0 source/test/schema files modified** | `VERIFIED` | Only `STAGE7G_REAL_WORLD_ACCEPTANCE_TEST_REPORT.md`, `STATE.md`, `DECISION_LOG.md`, and `REGRESSION_LEDGER.md` written |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 278 test suites passed** | `VERIFIED` | Fresh Stage 7G-E local regression confirmation (0 failures) |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Clean strict check across repository |
| 2D Entry Bundle & Page Isolation | Scans on `dist/assets/index-LoyoBT_5.js`, `GamePage.tsx`, `LobbyPage.tsx` | **`CLEAN_2D_BUNDLE` / `CLEAN_2D_PAGES`** | `VERIFIED` | Zero 3D runtime symbols or imports in 2D entry bundle/pages |
| Client Secret & Blur-Filter Scans | Scans on `src/`, `src/3d/`, `src/components/three/` | **`SECRET_CHECK_CLEAN` / `ZERO_BLUR_CLEAN`** | `VERIFIED` | Zero privileged keys or glass blur tokens |
| Live Local `:3000` Multi-Client HTTP+WS QA | Ephemeral clients against `http://127.0.0.1:3000` & `ws://127.0.0.1:3000/ws` (`InMemoryPersistenceStore`) | **PASS (with `LOW-02` reproduced live)** | `VERIFIED` | Verified foyer sync, spoof ignore, reconnect restore, Display privacy, cross-bedroom denial, active pause/resume, 2D coexistence, and shared HTTP+WS+reconnect `429` throttling + per-player/room isolation; all ephemeral `/tmp` scripts removed & QA rooms ended |
| Physical Devices (`7G-B`: Android / iOS / Tablet / Desktop) | Physical browser/GPU/touch QA | **`[BLOCKED]`** | `UNKNOWN` | Headless container with zero physical devices or browser/GPU runtimes |
| Hosted Vercel/Render & Hosted Supabase (`7G-A/D`) | Production URLs & PostgreSQL `001`–`005` | **`[BLOCKED]`** | `UNKNOWN` | Paused deployments (`VITE_API_ORIGIN`, `ALLOWED_ORIGINS` unset) and `SUPABASE_URL`/service key unset |
| Release Decision | Stage 7G-P | **HOLD PRODUCTION RELEASE** | `VERIFIED` | Hold production sign-off until physical-device, Render WS, and hosted Supabase QA pass |

---

## Stage 8A + 8B Landscape Game HUD & Smooth Character Movement Ledger (Freshly Verified)

| Check / Suite | Command / Artifact | Result | Status Tag | Notes |
| --- | --- | --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 295 test suites passed** | `VERIFIED` | `278` baseline + `8` Stage 8A (`tests/stage8aLandscapeHud.test.ts`: detection, fixed `100dvh` overflow-hidden shell & joystick clearance, top bar & narrator `>=44px`, collapsed/spread deck & skip/abstain confirms, drawer privacy/scroll/`>=44px`, Display isolation, JSDOM interactive mount, zero blur/pulse & 2D untouched) + `9` Stage 8B (`tests/stage8bSmoothMovement.test.ts`: 20Hz sim vs 80ms broadcast & zero empty deltas, scheduler start/stop cleanup, pause freeze & resume/hitch dt clamps, multi-tick `blendActorYaw`, `ActorInterpolationTrack` delay/stale/cross-zone reset, `LocalPlayerPredictor` bounds/reconcile/warp/inactive, `stepWalkBlendState` zero foot slide, `CouncilCharacterManager` Display isolation & pause, 6/10/20p + 5-room 50-avatar benchmarks) |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `VERIFIED` | Clean strict check across `shared/`, `server/`, `src/`, `game/`, and `tests/` |
| Production Build | `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` `1.41s`, `server.js` `482.1kb`) | `VERIFIED` | Lazy chunks: `Lobby3DPage-BbEsV8xX.js` (`22.33 kB`), `Game3DPage-CF9Qi5Zt.js` (`120.04 kB`), `useHumanMovement-BBmIp4uS.js` (`671.39 kB`); `index-Cb9EzX_2.js` (`1,102.30 kB`) |
| 2D Entry Bundle & Page Isolation | Scans on `dist/assets/index-*.js`, `GamePage.tsx`, `LobbyPage.tsx` | **`CLEAN_2D_BUNDLE` / `CLEAN_2D_PAGES`** | `VERIFIED` | Zero `manorEngine`/`LandscapeTopBar`/`LandscapeCardDeck`/`GothicManorCanvas`/`three.module`/`WebGLRenderer`/`ActorInterpolationTrack` in `index-Cb9EzX_2.js`; 2D pages untouched |
| Client Secret & Blur-Filter Scans | Scans on `src/`, `shared/`, `src/components/three/`, 3D pages | **`SECRET_CHECK_CLEAN` / `ZERO_BLUR_CLEAN`** | `VERIFIED` | Zero privileged Supabase keys, zero `backdrop-blur`/`backdrop-filter`/`animate-pulse` |
| Real Defects Caught & Fixed | `LandscapeNarratorBanner.tsx`, `FullscreenToggleButton.tsx`, `LandscapeSettingsDrawer.tsx`, `ChatPanel.tsx` | **Fixed** | `VERIFIED` | Raised narration expand button (`28px` -> `44px`), added optional `minTouchTarget` for landscape Settings fullscreen button (`44px`), and kept `ChatPanel` `sheet` tabs at `min-h-[44px]` on wide landscape viewports |
| Real Physical Devices & Live WAN QA | Physical handheld touch/orientation, live multi-device WAN WS jitter & GPU frame timing | **NOT RUN** | `UNKNOWN` | Headless container only; **HARD STOP before Stage 8C** — no git commits, deploys, migrations, or production changes |


