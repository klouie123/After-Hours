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
| **Supabase Persistence Schema Mismatch Fix** | Additive migration `005_persistence_schema_safeguard.sql`, graceful fallback in `SupabasePersistenceStore` for missing Executioner columns/stale PostgREST schema cache, +1 test suite | **COMPLETE (verified)** | Ready for Supabase SQL Editor & Render deploy |
| **AI Narrator Phase 2 (Charon TTS)** | Generated 13 new AI Charon MP3s (7 EN, 6 FIL) → **33/46** verified (17 EN, 16 FIL); registered in `AI_READY_AUDIO_KEYS`, mirrored bit-for-bit to `public/audio-ai/`, paused safely on Free-Tier quota at `fil/execution_tie` | **PARTIAL (quota paused)** | **33/46 Ready, 13 Pending Quota** |
| **Dual-Mode 2D/3D — Stage 1 Architecture Audit** | Read-only architecture audit under `docs/dual-mode-architecture/STAGE1_DUAL_MODE_2D_3D_ARCHITECTURE_AUDIT.md` | **COMPLETE (approved)** | Unlocked Stage 2 |
| **Dual-Mode 2D/3D — Stage 2 Contract, Entry Flow & Mode-Locked Plumbing** | `GameMode = '2d' \| '3d'`, server validation & post-creation immutability, defensive `'2d'` legacy hydration, Mobile/Desktop 2D/3D lobby selection, lazy `Lobby3DPage`/`Game3DPage` Stage 2 placeholders, `LobbyPage`/`GamePage` untouched, +7 test suites | **COMPLETE (verified)** | Unlocked Stage 3 |
| **Dual-Mode 2D/3D — Stage 3 Three.js Engine & Procedural Gothic Manor** | Direct `three` (`^0.188.0`) `ManorEngine`, adaptive mobile/desktop/software quality & WebGL context-loss fallback, procedural gothic manor chamber, deterministic `6–20` seated public-only silhouettes, `<GothicManorCanvas />` behind `Lobby3DPage`/`Game3DPage`, +5 test suites | **COMPLETE (verified)** | Unlocked Stage 4 |
| **Dual-Mode 2D/3D — Stage 4 3D Gameplay HUD Parity & Interaction Integration** | Full 2D `LobbyPage`/`GamePage` + Shared Display HUD parity layered cleanly over `<GothicManorCanvas />` inside `Lobby3DPage`/`Game3DPage` (`backdrop-blur` omitted, optional transparency props preserving 2D byte-for-byte), role/vote/chat/pause/victory parity, +6 test suites | **COMPLETE (verified)** | Superseded by Privacy Correction |
| **Dual-Mode 2D/3D — Stage 4 Privacy Correction** | Removed `isTyping` guard & decoupled `pauseChanged`/`phaseChanged` in `Game3DPage.tsx` so `VOTING`/`ROLE_BRIEFING` always reset `isRoleRevealed`, close overlays, clear selected player, and return mobile focus to `story`; +6 `jsdom` + React 19 `createRoot`/`act` lifecycle tests | **COMPLETE (verified)** | Unlocked Stage 5 |
| **Dual-Mode 2D/3D — Stage 5 3D Audio & Lighting Choreography** | Phase-locked 5-light/window/flame/fog damping (`lightingChoreography.ts`, `manorEngine.ts`, `proceduralManor.ts`), non-flashing `1.8s` `EXECUTION` dip, unified public-only `audioEngine.playPhaseCue`, tracked cue timers, hidden-tab audio/voice silence & restore, unmount cleanup (`Lobby3DPage.tsx`, `Game3DPage.tsx`), +5 test suites | **COMPLETE (verified · Stage 5 of 5)** | Unlocked Stage 6 |
| **Stage 6A — AI Bots, Social Interaction & 3D Movement Audit** | Read-only architecture audit under `docs/dual-mode-architecture/STAGE6A_AI_BOTS_MOVEMENT_ARCHITECTURE_AUDIT.md` | **COMPLETE (audit delivered)** | Unlocked Stage 6B |
| **Stage 6B — AI Bot Player System, Lobby Management & Identity** | Shared `shared/botConfig.ts` (20-name atmospheric pool, `EASY\|NORMAL\|HARD`, 8 personalities, `ENGLISH\|FILIPINO`), host-only `BotGuestsPanel.tsx` (`"Bot Guests"`), persistent `BOT` badge, `PublicPlayer` stripped of `botProfile`, host-only `ClientGameState.hostBotConfig`, zero-migration `rooms.settings` JSONB persistence, `getRoomBotConfig()` server hook, `isQaBotMatch` archive block preserved, +6 test suites | **COMPLETE (approved)** | Unlocked Stage 6C |
| **Stage 6C — Bot Intelligence, Conversation & Social Behaviour** | Deeply frozen `BotSocialObservation`, deterministic local EN/FIL `botConversationEngine.ts` (8 distinct personalities, safety guards), bounded pause-safe social scheduler, internal server-only `postInternalBotChat` (`sendChatMessage` still rejects bots), difficulty/evidence-aware `botEngine.ts` (`BotReasoningContext`), zero external AI / zero SQL migrations / zero new HTTP endpoints, +6 test suites | **COMPLETE (reviewed · 1 follow-up fixed in 6C.1)** | Superseded by 6C.1 |
| **Stage 6C.1 — Channel-Aware Bot Conversation Chain Reset** | Replaced single `botChainLength` with `botChainLengthByChannel` & `lastObservedHumanMessageIdByChannel` in `server/gameManager.ts` + `isAuthorizedHumanMessageForChannel` & `getBotActiveSocialChannel` helpers, +4 behavioral scheduler regression tests | **COMPLETE (verified · auth aligned in 6C.2)** | Superseded by 6C.2 |
| **Stage 6C.2 — Bot Social Message Authorization Alignment** | Delegated `isAuthorizedHumanMessageForChannel()` directly to `getWritableChatChannels()` (with bot & pause guards) in `server/gameManager.ts` + 4 focused regression tests covering `NIGHT_ACTIONS`, `NIGHT_INTRO`, `ROLE_BRIEFING`, `GAME_OVER`, cross-channel isolation, and bot/system rejection | **COMPLETE (verified locally)** | Unlocked Stage 6D |
| **Stage 6D — 3D Bot Movement, Navigation & Character Animation** | Pure `shared/manorMovement.ts` waypoint graph, ephemeral 3D-only `server/movementManager.ts`, `movement:snapshot`/`movement:delta` WS transport (zero `ClientGameState` or DB additions), `ChairRig`/`AvatarRig` split & GC-free animation in `src/3d/councilCharacters.ts`, `ManorEngine`/`realtime.ts`/`App.tsx` wiring, +7 test suites | **COMPLETE (verified locally · refined in 6D.1)** | Superseded by 6D.1 |
| **Stage 6D.1 — Phase-Transition No-Teleport Correction** | Replaced `actor.nodeId === actor.seatNodeId` with `isActorStationaryAtSeat()` (coordinates + target + path state) in `server/movementManager.ts`, added `roomsById` cleanup guards in `server/gameManager.ts` + graceful WS/movement shutdown disposal in `server.ts`, +2 intermediate-coordinate regression suites | **COMPLETE (verified locally)** | Unlocked Stage 6E |
| **Stage 6E — Final Bot Integration, Security, Performance & QA** | Added `src/services/movementCache.ts` (`mergeMovementMessageIntoSnapshot`) + `src/App.tsx` delta cache & cleanup, cleared `nightSilenceIds`/`cameFromMorning` in `restartToLobby()`, made `fillBotsToMin` params optional, deterministic role-swap guard in `stage6cBotIntelligence.test.ts`, +32 comprehensive suites (`tests/stage6eFinalBotIntegration.test.ts`) covering 2D/3D lifecycles, privacy, auth, movement, 20-player perf, archive exclusions, legacy hydration, and live HTTP+WS | **COMPLETE (verified locally)** | Completed Stage 6 |
| **Stage 7A — Full 3D Manor Gameplay Architecture & Human Movement Audit** | Strictly read-only audit under `docs/dual-mode-architecture/STAGE7A_FULL_3D_MANOR_GAMEPLAY_ARCHITECTURE_AUDIT.md` (Grand Foyer, Council Chamber `6–20` seats, fixed camera math, phase movement matrix, human controls, private bedroom WS isolation, 10s night cutoff, skill-card animations, anonymous killer rig, Ghost Realm & *THE FORGOTTEN EVIDENCE*, *THE MANOR'S JUDGMENT* 5s reveal/exile + 18-case test plan, open conflicts & Stage 7B–7F roadmap); **zero application source files modified** | **COMPLETE (audit delivered · read-only)** | Unlocked Stage 7B |
| **Stage 7B — Multi-Zone Manor Foundation & Human Movement** | Grand Foyer (`LOBBY`/`MORNING_ANNOUNCEMENT`, 1:1 obstacle collision, fireplace/sofas/twin stairs/Council passage), Fixed Cinematic Council Camera (`computeCouncilCameraFraming`, zero sway, `6–20` seats), unified human+bot `MovementManager` with `zone` + per-socket `canViewerObserveActor` WS filtering, 3D-only `WASD`/Arrows + `VirtualJoystick` + `LandscapeOrientationGate`, `onPhaseTransition` `lastTickAtMs` sync fix, preserved `revealRoleOnElimination`, +8 Stage 7B suites (`245` total) | **COMPLETE (verified locally)** | **HARD STOP — Awaiting human approval before Stage 7C** |

---

## Environment Facts
- **Runtime:** Google AI Studio Build (React 19 + Vite + Express + `ws` + TypeScript).
- **Local Git state (`VERIFIED`):** `.git/` directory is **absent** in this container; `git diff` and git commits are unavailable. Coordination relies on `docs/coding-loop/FILE_OWNERSHIP.md` and checksums.
- **Subagent execution:** Google AI Studio Build executes specialist agents (`AGENT 00`–`10`) sequentially under strict file ownership rather than background worktree threads.
- **Hosting architecture:** Split Vercel (`dist/`) + Render/Railway single instance (`node server.js`) + Supabase PostgreSQL (`supabase/migrations/001`–`005`).

---

## Last Verified Snapshot (`Stage 7B Multi-Zone Manor Foundation & Human Movement`)
Verified via local execution:
- `npm test` (`tsx tests/runAllTests.ts`): **All 245 test suites passed** (0 failed, 0 skipped).
- `lint_applet` (`tsc --noEmit`): **0 errors**.
- `compile_applet` & `npm run build`: **Succeeded** (`dist/` `2.17s`; `index-Dvl8qDwd.js` `1,099.69 kB`, lazy chunks `Lobby3DPage-DTdXmYDZ.js` `22.28 kB`, `Game3DPage-Dul8nZPj.js` `39.53 kB`, `useHumanMovement-BPoNY8Iq.js` `617.04 kB`; `server.js` `388.6kb`).
- 2D entry bundle check (`dist/assets/index-Dvl8qDwd.js`): **0 runtime Three.js/foyer/joystick/movement symbols** (only Vite's lazy preload path string `"assets/useHumanMovement-BPoNY8Iq.js"`).
- Live browser WebGL / mobile GPU FPS / physical portrait-landscape orientation lock / live multi-client production Supabase PostgreSQL QA: **NOT RUN** (headless container only).

---

## Locked Invariants (Do Not Break)
- `game/engine/stateMachine.ts`: `ROLE_ASSIGNMENT → ROLE_BRIEFING → NIGHT_INTRO`; `EXECUTION → VICTORY_CHECK`, `MORNING_ANNOUNCEMENT → VICTORY_CHECK`, `VICTORY_CHECK → GAME_OVER | NIGHT_INTRO | DISCUSSION`.
- `game/roles/roleRegistry.ts`: `nightIntroDurationSec: 15`, `nightActionDurationSec: 30`; zero balance changes prior to Stage E authorization.
- `server/gameManager.ts`: All Confirm (`skip: false`) vs. Skip (`skip: true`), `rolesForResolution` non-mutation, secret ballot (`buildClientState`), Option A anonymity contract (candidate totals only, never voter identities), living-Imposter-only `fellowImposters`, and Shared Display isolation intact.
- `src/services/phaseDeadlineReconciler.ts` + `src/App.tsx`: `D-01` bounded phase-deadline reconciliation and stale-revision guards intact.
- `src/components/shared/CountdownTimer.tsx`: Single `useServerCountdown` timing source preserved (`sharedRemainingMs` passed cleanly into `NightActionPanel`).
- `src/components/roles/PrivateRoleCard.tsx`: WebKit-safe 3D flip (`.backface-hidden` free of `overflow-*`), DOM-empty secret content when concealed, mandatory re-concealment on overlay close / tab switch / `VOTING` / `ROLE_BRIEFING` / `visibilitychange`.
- `src/services/audioRegistry.ts`, `src/services/narrationLocalization.ts`, `public/audio/*`: Strictly read-only; `32/32` human MP3 checksums preserved. `src/services/audio.ts` extended compatibly in Stage 5 for neutral phase cues, timer tracking, and hidden-tab silence/stop.
- Security: Zero privileged Supabase keys in `src/` or `VITE_*`; `three` + `@types/three` isolated exclusively to `src/3d/*` and lazy 3D chunks (`LobbyPage`/`GamePage`/2D bundles untouched).

---

## Active Coordination Files (`docs/coding-loop/` & `docs/stage-d/`)
- `AGENT_REGISTRY.md` — Specialist agent definitions (`AGENT 00`–`10`) and activation locks.
- `FILE_OWNERSHIP.md` — Read-only Stage D documentation boundary (`docs/stage-d/*`, `docs/coding-loop/*` only).
- `DECISION_LOG.md` — Epistemic status ledger (`VERIFIED`, `INFERRED`, `PROPOSED`, `UNKNOWN`), including `DEC-020`–`DEC-024`.
- `TASK_BOARD.md` — Stages A–D deliverables (`D0`–`D9`) and queued Stages E–F.
- `REGRESSION_LEDGER.md` — Baseline and Stages A–D verification ledger.
- `CHECKPOINTS.md` — `CHK-000`, `CHK-A0`, `CHK-A1`, `CHK-B1`, `CHK-C1`, and `CHK-D1`.
- `docs/stage-d/*` — Full Stage D audit & proposal suite (`CHK-D1_REPORT.md` + 8 focused specs).
