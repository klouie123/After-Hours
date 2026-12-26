# AFTER HOURS — Coding-Loop State

External, session-resumable memory for the AFTER HOURS coding-loop workflow. Update this file at phase boundaries and orchestration milestones.

---

## Current Plan Status

| Phase / Stage | Scope | Status | Gate |
| --- | --- | --- | --- |
| **Prior Foundation (Phases 1–2, Stages 1–6, Balance/Audio, Voting, Imposter Intel, Shared Night Timer)** | Core server-authoritative game engine, 6–20 auto-balanced roster, Web Audio 3-bus mixer, `32/46` EN/FIL narrator MP3s, untimed secret-ballot voting, flexible shared night actions, `DEFECT-1/2/3` | **COMPLETE (verified)** | Superseded by UI redesign & reliability fixes |
| **Hybrid Retro Midnight Pixel Redesign** | Full Midnight Pixel 2D retro terminal UI across all pages and components (`D-04` audio label bug logged) | **COMPLETE (audited)** | Baseline in workspace |
| **D-01 Mobile Phase Transition Fix** | `src/services/phaseDeadlineReconciler.ts` bounded backoff reconciler integrated into `src/App.tsx` + 11 unit tests | **COMPLETE (`11` tests)** | Verified locally |
| **Nightfall Countdown Adjustment** | `nightIntroDurationSec: 10` → `15` in `game/roles/roleRegistry.ts` (`NIGHT_ACTIONS` 30s untouched) + 5 tests | **COMPLETE (`5` tests)** | Verified locally |
| **Mobile Game & Role Architecture Audit** | 12 read-only architecture, UX, role-ability, interaction, layout, and QA specs under `docs/mobile-game-ui/` | **COMPLETE (approved)** | Basis for Stages A–F |
| **Stage A — Mobile Game Foundation** | Fixed `h-[100dvh] overflow-hidden` shell, `CompactGameHeader`, `FixedNarratorStage` (`fixedLayout` + `D-04` fix), `PlayerRosterStage` + `PlayerDetailOverlay`, `ChatBottomSheet`, `PrivateRoleOverlay`, `BottomGameDock`, `GamePage` integration, Stage A tests (`5` suites) | **COMPLETE (`CHK-A1` APPROVED)** | Unlocked Stage B |
| **Stage B — Compact Pre-Game Layouts & Interactive Skill Deck** | Stage B0 (`HomePage`, `CreateRoomPage`, `LobbyPage` host/guest isolation + internal `20`-player scroll) & Stage B1 (`useCardDrag`, `SkillCard`, `DragOverlayGhost`, `SkillDeck`, `ActionConfirmDock`, `PlayerRosterStage` drop targets, `GamePage` mobile wiring, `7` test suites) | **COMPLETE (`CHK-B1` APPROVED)** | Unlocked Stage C |
| **Stage C — Adaptive Skill Deck, Full-Screen Target Overlay & Role UX** | `roleUx.ts`, collectible `SkillCard`/`SkillDeck` showcase, `TargetSelectionOverlay` (`6/10/15/20` adaptive grid + floating draggable card), non-shifting `NoticeOverlayLayer`, removal of redundant `ROLE_ASSIGNMENT` `Open My Role` button, omitted Story inline roster (`Players` dock intact), `PrivateRoleCard` rule lines, `5` Stage C test suites | **COMPLETE (`CHK-C1` APPROVED)** | Unlocked Stage D |
| **Stage D — Role Architecture Audit & Design Proposals** | Read-only audit of all 15 roles, Discrepancies A–J, ALIVE/KILLED/VOTED OUT design, Option A anonymous voting tally contract | **COMPLETE (`CHK-D1` APPROVED)** | Unlocked Stage E |
| **Stage E — Engine Implementation & Role Hardening** | Elimination status (ALIVE/KILLED/VOTED OUT), anonymous voting results modal during EXECUTION, multi-target Executioner with migration 004, Silencer resource-burn fix, Bodyguard intercept charge, Doctor Shield Held confirmation & Sheriff cooldown | **COMPLETE (verified)** | Unlocked Stage F |
| **Stage F — Final Release-Readiness Audit (CHK-F1)** | Final comprehensive read-only audit across roles, multiplayer reliability, security, responsive UI/UX, audio asset integrity, and 9 reports under `docs/stage-f/` | **COMPLETE (`CHK-F1` APPROVED)** | Unlocked Release Prep |
| **Release Preparation & Narrator Completion (RELEASE-PREP-1)** | Release staging validation, AI Charon narrator preservation (`archive/narrator/ai-charon/`), public runtime copies (`public/audio-ai/`), player-selectable Human/AI voice source settings (Human default), 7 new test suites | **COMPLETE (verified)** | Superseded by NARRATOR-COMPLETE-2 |
| **AI Narrator Completion Fix (NARRATOR-COMPLETE-2)** | Generation of 12 new AI Charon recordings (20 total: 10 EN, 10 FIL), bit-for-bit archive & runtime mirror, `AI_READY_AUDIO_KEYS` registration, quota pause documented at `night_whisper_4` | **COMPLETE (verified with limitations)** | **20/46 Ready, 26 Pending Quota** |
| **Header Fullscreen Toggle** | Single fullscreen toggle button in `CompactGameHeader` using `useFullscreen` hook & Fullscreen API (`fullscreenchange` synced) + 6 tests | **COMPLETE (verified)** | Baseline in workspace |
| **Quick Reliability Fix** | Vercel `/audio-ai/` rewrite & 8 missing runtime copies, audio engine volume/AbortError/readiness hardening, seamless crossfaded ambience & disconnect cleanup, `ChatBottomSheet` focus-trap fix & container-only scroll, Dawn `morningDurationSec: 12 → 20` + 6 tests | **COMPLETE (verified locally)** | Live Vercel & device QA pending |

---

## Environment Facts
- **Runtime:** Google AI Studio Build (React 19 + Vite + Express + `ws` + TypeScript).
- **Local Git state (`VERIFIED`):** `.git/` directory is **absent** in this container; `git diff` and git commits are unavailable. Coordination relies on `docs/coding-loop/FILE_OWNERSHIP.md` and checksums.
- **Subagent execution:** Google AI Studio Build executes specialist agents (`AGENT 00`–`10`) sequentially under strict file ownership rather than background worktree threads.
- **Hosting architecture:** Split Vercel (`dist/`) + Render/Railway single instance (`node server.js`) + Supabase PostgreSQL (`supabase/migrations/001`–`004`).

---

## Last Verified Snapshot (`Quick Reliability Fix` Gate)
Verified via local execution:
- `npm test` (`tsx tests/runAllTests.ts`): **All 139 test suites passed**.
- `npm run lint` (`tsc --noEmit`): **0 errors**.
- `compile_applet` + `npm run build`: **Succeeded (`dist/` 1.06s, `server.js` 256.0kb)**.
- `32/32` protected MP3 human audio SHA-256 baseline (`16` EN, `16` FIL): intact and identical in `dist/audio/`.
- `20/20` preserved AI Charon audio SHA-256 baseline (`10` EN, `10` FIL): verified, mirrored in `public/audio-ai/`, and identical in `dist/audio-ai/`.
- `26/46` AI recordings pending free-tier daily quota reset: documented in `AI_NARRATOR_COMPLETION_AUDIT.md`.
- Live Vercel `/audio-ai/` serving & Android Chrome / iOS Safari physical device testing: **Pending live verification** (see `docs/quick-reliability-fix/QUICK_FIX_REPORT.md`).

---

## Locked Invariants (Do Not Break)
- `game/engine/stateMachine.ts`: `ROLE_ASSIGNMENT → ROLE_BRIEFING → NIGHT_INTRO`; `EXECUTION → VICTORY_CHECK`, `MORNING_ANNOUNCEMENT → VICTORY_CHECK`, `VICTORY_CHECK → GAME_OVER | NIGHT_INTRO | DISCUSSION`.
- `game/roles/roleRegistry.ts`: `nightIntroDurationSec: 15`, `nightActionDurationSec: 30`; zero balance changes prior to Stage E authorization.
- `server/gameManager.ts`: All Confirm (`skip: false`) vs. Skip (`skip: true`), `rolesForResolution` non-mutation, secret ballot (`buildClientState`), Option A anonymity contract (candidate totals only, never voter identities), living-Imposter-only `fellowImposters`, and Shared Display isolation intact.
- `src/services/phaseDeadlineReconciler.ts` + `src/App.tsx`: `D-01` bounded phase-deadline reconciliation and stale-revision guards intact.
- `src/components/shared/CountdownTimer.tsx`: Single `useServerCountdown` timing source preserved (`sharedRemainingMs` passed cleanly into `NightActionPanel`).
- `src/components/roles/PrivateRoleCard.tsx`: WebKit-safe 3D flip (`.backface-hidden` free of `overflow-*`), DOM-empty secret content when concealed, mandatory re-concealment on overlay close / tab switch / `VOTING` / `ROLE_BRIEFING` / `visibilitychange`.
- `src/services/audio.ts`, `src/services/audioRegistry.ts`, `src/services/narrationLocalization.ts`, `public/audio/*`: Strictly read-only; `32/32` checksums preserved.
- Security: Zero privileged Supabase keys in `src/` or `VITE_*`; zero dependency changes.

---

## Active Coordination Files (`docs/coding-loop/` & `docs/stage-d/`)
- `AGENT_REGISTRY.md` — Specialist agent definitions (`AGENT 00`–`10`) and activation locks.
- `FILE_OWNERSHIP.md` — Read-only Stage D documentation boundary (`docs/stage-d/*`, `docs/coding-loop/*` only).
- `DECISION_LOG.md` — Epistemic status ledger (`VERIFIED`, `INFERRED`, `PROPOSED`, `UNKNOWN`), including `DEC-020`–`DEC-024`.
- `TASK_BOARD.md` — Stages A–D deliverables (`D0`–`D9`) and queued Stages E–F.
- `REGRESSION_LEDGER.md` — Baseline and Stages A–D verification ledger.
- `CHECKPOINTS.md` — `CHK-000`, `CHK-A0`, `CHK-A1`, `CHK-B1`, `CHK-C1`, and `CHK-D1`.
- `docs/stage-d/*` — Full Stage D audit & proposal suite (`CHK-D1_REPORT.md` + 8 focused specs).
