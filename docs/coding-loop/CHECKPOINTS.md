# AFTER HOURS — Phase Checkpoints & Rollback Ledger

---

## `CHK-000` — Pre-Redesign Architecture Baseline (Audited & Verified)
- **Date:** 2026-12-25
- **Scope Included:** Completed Hybrid Retro Midnight Pixel UI, `D-01` (`phaseDeadlineReconciler.ts`), `15s` Nightfall countdown (`nightIntroDurationSec: 15`), `32/46` narrator MP3 assets (`16` EN, `16` FIL), and all 12 audit/planning documents under `docs/mobile-game-ui/`.
- **Verification:** `npm test` (`101/101`), `tsc --noEmit` (`0` errors), `npm run build` (`dist/` + `server.js`), `32/32` audio SHA-256 checksums intact.
- **Git Availability:** `.git/` absent (`GIT_ABSENT`).

---

## `CHK-A0` — Orchestration Setup & Stage A Readiness Gate
- **Date:** 2026-12-25
- **Preconditions Satisfied:**
  - `AGENT_REGISTRY.md`, `FILE_OWNERSHIP.md`, `DECISION_LOG.md`, `TASK_BOARD.md`, `REGRESSION_LEDGER.md`, `CHECKPOINTS.md`, and `STATE.md` synchronized under `docs/coding-loop/`.
  - `frontend-design` skill and domain guides (`4_games_2d_casual.md`, `10_mobile_touch_apps.md`) reviewed.
  - Zero source files modified prior to entering A1–A6.

---

## `CHK-A1` — Stage A Completion Gate (**APPROVED — STAGE B AUTHORIZED**)
- **Date:** 2026-12-25
- **Verdict:** **PASS WITH LIMITATIONS** (`.git/` absent; real Android Chrome / iOS Safari runtime tests `NOT RUN`).
- **Scope Delivered:** `GameViewportShell.tsx`, `CompactGameHeader.tsx`, `BottomGameDock.tsx`, `FixedNarratorStage.tsx`, `PlayerRosterStage.tsx`, `PlayerDetailOverlay.tsx`, `ChatBottomSheet.tsx`, `PrivateRoleOverlay.tsx`, `CinematicNarrator.tsx` (`fixedLayout` + modal Audio Deck + `D-04` fix), `ChatPanel.tsx` (optional controlled channel/draft), `PauseOverlay.tsx` mobile spacing, `src/index.css` touch/landscape helpers, `GamePage.tsx` Stage A integration, and `tests/stageAMobileShell.test.ts`.
- **Verification Snapshot:** `npm test` (`106/106` suites passed), `tsc --noEmit` (`0` errors), `compile_applet` + `npm run build` (`dist/` `1.01s`, `server.js` `239.4kb`), `32/32` audio SHA-256 checksums intact, `diff -rq public/audio dist/audio` clean, read-only Checker audit returned `0` blocking `FAIL` items.
- **Stop Rule:** Approved by human operator; unlocks Stage B only.

---

## `CHK-B1` — Stage B Completion Gate (**APPROVED — STAGE C AUTHORIZED**)
- **Date:** 2026-12-25
- **Verdict:** **PASS WITH LIMITATIONS** (`.git/` absent; real Android Chrome / iOS Safari runtime tests `NOT RUN`).
- **Scope Delivered:**
  - **Stage B0:** `HomePage.tsx` (compact `h-[100dvh]` viewport hub, `Play` / `How to Play` / `Roles` tabs + shared `Archive` modal, desktop `md+` intact), `CreateRoomPage.tsx` (`Host & Emblem` / `Room Rules` consistent-height setup + pinned submit CTA), `LobbyPage.tsx` (strict Host vs read-only Guest `Room Info` separation, SSR-safe share URL, `data-lobby-roster-scroll="true"` internal `6–20` player list scroll).
  - **Stage B1:** `src/hooks/useCardDrag.ts`, `src/components/game/SkillCard.tsx`, `src/components/game/DragOverlayGhost.tsx`, `src/components/game/SkillDeck.tsx`, `src/components/game/ActionConfirmDock.tsx`, `src/components/game/PlayerRosterStage.tsx` (`data-player-drop-id`, confirmed/staged/locked visuals), `src/pages/GamePage.tsx` (`mobileSkillDeckSlot`, `mobileConfirmDockSlot`, `DragOverlayGhost`, Private Notes modal), and `tests/stageBMobileSkillDeck.test.ts`.
- **Verification Snapshot:** `npm test` (`113/113` suites passed = `106` baseline/Stage A + `7` Stage B suites), `tsc --noEmit` (`0` errors), `compile_applet` + `npm run build` (`dist/` `1.02s`, `server.js` `239.4kb`), `32/32` audio SHA-256 checksums intact, `diff -rq public/audio dist/audio` clean, read-only Checker audit returned `0` blocking `FAIL` items.
- **Stop Rule:** Approved by human operator; unlocks Stage C only.

---

## `CHK-C1` — Stage C Completion Gate (**PASS WITH LIMITATIONS — AWAITING HUMAN APPROVAL FOR STAGE D/E**)
- **Date:** 2026-12-25
- **Verdict:** **PASS WITH LIMITATIONS** (`.git/` absent; real Android Chrome / iOS Safari runtime tests `NOT RUN`; Sheriff exact `cooldownRemainingNights` omitted outside `NIGHT_ACTIONS` because `PrivateRolePayload` is server-locked in Stage C; extreme short constrained viewport heights `< 44px` tile threshold trigger documented grid scroll fallback).
- **Scope Delivered:**
  - `src/components/game/roleUx.ts` (Role UX derivation across all 15 roles, Night 1 Truce, Doctor repeat block, Sheriff recharge state, Silencer non-blocking ally caution, Executioner/Bodyguard/Psychic/Crew Instinct clarity).
  - `src/index.css`, `src/components/game/SkillCard.tsx`, `src/components/game/SkillDeck.tsx` (collectible Yu-Gi-Oh-inspired layered Midnight Pixel card showcase, viewport-adaptive sizing, preserved Stage B drag/touch-none exports).
  - `src/components/game/TargetSelectionOverlay.tsx` (full-screen adaptive `6/10/15/20` CSS Grid target selector, floating draggable Skill Card, explicit Confirm/Skip/Abstain/Cancel, lock & Silencer ally caution indicators).
  - `src/components/game/NoticeOverlayLayer.tsx` (non-layout-shifting `position: absolute pointer-events-none` `max 2` overlay pill stack with dismiss buttons).
  - `src/components/game/GameViewportShell.tsx`, `src/components/game/ActionConfirmDock.tsx`, `src/components/roles/PrivateRoleCard.tsx`, `src/pages/GamePage.tsx` (omitted permanent Story roster keeping `Players` dock intact, auto-open overlay on target card tap/drag, removed redundant `Open My Role` button from `ROLE_ASSIGNMENT`, kept `ROLE_BRIEFING`, `I'm Ready`, desktop panels, and Display Mode isolation).
  - `tests/stageCAdaptiveTargetUx.test.ts` + `tests/runAllTests.ts` (`5` new suites).
- **Verification Snapshot:** `npm test` (`118/118` suites passed), `tsc --noEmit` (`0` errors), `compile_applet` + `npm run build` (`dist/` `927ms`, `server.js` `239.4kb`), `32/32` audio SHA-256 checksums intact (`sha256sum -c /tmp/stage_c_audio_baseline.sha256 --quiet`), `diff -rq public/audio dist/audio` clean, read-only Checker audit returned `0` blocking `FAIL` items.
- **Stop Rule:** Approved by human operator (`Stage D` + `Option A` voting transparency selected).

---

## `CHK-D1` — Stage D Completion Gate (**COMPLETE — APPROVED BY OPERATOR**)
- **Date:** 2026-12-25
- **Execution Mode:** Strictly **READ-ONLY AUDIT & PROPOSAL** (`0` changes to `src/`, `game/`, `server/`, `server.ts`, `shared/`, `tests/`, `public/`, `supabase/`, `package.json`, or configs).
- **Verdict:** **PASS WITH LIMITATIONS** (`.git/` absent; real Android Chrome / iOS Safari runtime & live production DB verification `NOT RUN`).
- **Scope Delivered:**
  - `docs/stage-d/ROLE_ARCHITECTURE_AUDIT.md`, `GAMEPLAY_DISCREPANCIES.md`, `PLAYER_ELIMINATION_STATUS_PROPOSAL.md`, `ANONYMOUS_VOTING_RESULTS_PROPOSAL.md`, `VOTING_PRIVACY_AUDIT.md`, `ROLE_EXPANSION_PROPOSALS.md`, `BOT_COMPATIBILITY_AUDIT.md`, `STAGE_D_IMPLEMENTATION_PLAN.md`, and `CHK-D1_REPORT.md`.
  - Synchronized `docs/coding-loop/*` ledgers.
- **Verification Snapshot:** `npm test` (`118/118` suites passed), `npm run lint` (`tsc --noEmit`: `0` errors), `32/32` audio MP3 checksums intact, zero non-doc files touched.

---

## `CHK-E1` — Stage E Completion Gate (**COMPLETE & VERIFIED**)
- **Date:** 2026-12-25
- **Verdict:** **PASS WITH LIMITATIONS** (`.git/` absent; real physical mobile devices `NOT RUN`).
- **Scope Delivered:**
  - Elimination status (ALIVE / KILLED / VOTED OUT) across `PlayerRosterStage`, `TargetSelectionOverlay`, and `VictorySummary`.
  - Anonymous voting results modal during `EXECUTION` displaying candidate tallies without voter identities.
  - Multi-target Executioner selection with migration 004 schema support.
  - Role logic hardening: Silencer charge preservation on failed silence, Bodyguard intercept charge semantics, Doctor Shield Held confirmation, Sheriff cooldown.
  - New test suites: `tests/stageEEliminationStatus.test.ts` and `tests/stageEAnonymousVotingResults.test.ts`.
- **Verification Snapshot:** `npm test` (`120/120` suites passed), `npm run lint` (`0` errors), `compile_applet` clean, `32/32` audio intact.

---

## `CHK-F1` — Stage F Final Release-Readiness Audit (**COMPLETE & VERIFIED**)
- **Date:** 2026-12-25
- **Execution Mode:** Strictly **READ-ONLY AUDIT** (`0` modifications to application code or configs).
- **Verdict:** **READY FOR PUBLIC RELEASE (WITH LIMITATIONS)**.
- **Scope Delivered:**
  - Full comprehensive audit reports under `docs/stage-f/` (`CHK-F1_REPORT.md`, `FINAL_RELEASE_READINESS_REPORT.md`, `REMAINING_DEFECTS_AND_RISKS.md`, `MANUAL_DEVICE_QA_CHECKLIST.md`, etc.).
  - Cross-role verification, multiplayer synchronization, security posture, responsive layout audit, audio integrity.
- **Verification Snapshot:** `npm test` (`120/120` suites passed), `npm run lint` (`0` errors), `npm run build` clean.

---

## `RELEASE-PREP-1` — Release Preparation & Narrator Completion Gate (**COMPLETE & VERIFIED**)
- **Date:** 2026-12-25
- **Verdict:** **RELEASE PREPARATION COMPLETE WITH LIMITATIONS** (38 AI clips pending Gemini API quota; physical device QA recommended prior to store distribution).
- **Scope Delivered:**
  - Controlled release staging validation and audit.
  - AI Narrator archive verification: all 8 original Gemini TTS Charon recordings preserved under `archive/narrator/ai-charon/` with bit-for-bit SHA-256 match.
  - Runtime AI audio mirror deployed to `public/audio-ai/` (`4` EN, `4` FIL).
  - In-game voice lines preferences: `voiceSource: 'human' | 'ai'` with **Human Narrator strictly as default**.
  - UI Voice Lines selector in `CinematicNarrator.tsx` (`Human (Default)` vs `AI Charon`) with full accessibility.
  - Audio routing in `audio.ts` with strict caption fallback (no cross-substituting human voice for ungenerated AI lines).
  - `tests/releasePrepNarrator.test.ts` (7 suites) added to `tests/runAllTests.ts`.
  - 6 comprehensive release preparation reports authored in `docs/release-prep/`.
- **Verification Snapshot:** `npm test` (`127/127` suites passed), `npm run lint` (`tsc --noEmit`: `0` errors), `compile_applet` clean, `32/32` human audio intact, `8/8` AI audio bit-for-bit match, production bundle clean.

---

## `NARRATOR-COMPLETE-2` — AI Narrator Completion & Quota Audit Gate (**COMPLETE WITH LIMITATIONS**)
- **Date:** 2026-12-25
- **Verdict:** **COMPLETED TO FREE QUOTA LIMIT (20/46 READY, 26 PENDING QUOTA)**.
- **Scope Delivered:**
  - Generated 12 new AI Charon recordings (bringing total to 20 files: 10 EN, 10 FIL) using `gemini-3.8-flash-tts` with voice Charon and approved scripts.
  - All 20 files validated with `ffmpeg` decoding and `ffprobe` format verification (mono, 44.1 kHz, ~80 kbps, -16 LUFS target).
  - Deployed bit-for-bit runtime copies to `public/audio-ai/en/` and `public/audio-ai/fil/`.
  - Registered all 20 ready keys in `AI_READY_AUDIO_KEYS` in `src/services/audioRegistry.ts`.
  - Updated audio service `playNarratorEvent` to consume authoritative `AI_READY_AUDIO_KEYS`.
  - Quota pause documented safely at `night_whisper_4` (10 requests/day free tier ceiling).
  - Created `docs/release-prep/AI_NARRATOR_COMPLETION_AUDIT.md` with 46-file tracking matrix.
- **Verification Snapshot:** `npm test` (`127/127` suites passed), `npm run lint` (`0` errors), `compile_applet` clean, `32/32` human audio intact, `20/20` AI audio bit-for-bit match, production bundle clean.

---

## `QUICK-FIX-1` — Quick Reliability Fix Gate (**COMPLETE — VERIFIED LOCALLY**)
- **Date:** 2026-12-26
- **Verdict:** **PASS WITH LIMITATIONS** (Live Vercel `/audio-ai/` response headers & physical Android Chrome / iOS Safari checks pending).
- **Scope Delivered:**
  - **FIX A:** Restored 8 missing runtime mirror copies in `public/audio-ai/` from `archive/narrator/ai-charon/`, excluded `audio-ai/` in `vercel.json` rewrite, hardened `audio.ts` (handler detach before `src = ''`, ignore `AbortError`/stale rejections, remove unnecessary `crossOrigin = 'anonymous'`, allow volume `0` & always sync `activeVoiceEl.volume`, AI-aware `isVoiceAssetReady` / `getSampleVoiceKey` / `getAiManifestSummary`), updated `CinematicNarrator.tsx` AI status labels.
  - **FIX B:** Seamless equal-power crossfaded brown-noise loop, gentle master limiter, full ambient node `.disconnect()` cleanup, error-safe `startAmbience()` teardown.
  - **FIX C:** Fixed `ChatBottomSheet.tsx` focus effect (`onCloseRef`, deps `[open]`, `isConnected` restore guard), replaced `ChatPanel.tsx` `scrollIntoView` with direct container scroll + flexible compact height, memoized `closeChatOverlay` in `GamePage.tsx`.
  - **FIX D:** Increased default `morningDurationSec` from `12`s → `20`s (`game/roles/roleRegistry.ts`), preserving Night (`30`s), Discussion (`120`s), Voting (`60`s), Nightfall (`15`s), Execution (`12`s), and server authority.
  - Added `tests/quickReliabilityFix.test.ts` (6 suites) and `docs/quick-reliability-fix/QUICK_FIX_REPORT.md`.
- **Verification Snapshot:** `npm test` (`139/139` suites passed), `tsc --noEmit` (`0` errors), `compile_applet` + `npm run build` (`dist/` `1.06s`, `server.js` `256.0kb`), `32/32` human audio intact & in `dist/audio`, `20/20` AI audio bit-for-bit match in `public/audio-ai` & `dist/audio-ai`.
