# AFTER HOURS — Stage 7C Implementation Report

**Stage:** 7C — Private Bedrooms, Nightfall Exploration & Night Action Experience
**Mode:** Controlled Implementation
**Status:** Complete (verified locally)
**Hard Stop:** Stage 7C only. **Stage 7D has not been started.**

---

## 1. Summary

Stage 7C implements room-and-match-scoped private bedrooms for living humans and living bots (`6–20` players), private bedroom roaming during `NIGHT_INTRO`, automatic supine sleeping during `NIGHT_ACTIONS` / `NIGHT_RESOLUTION`, an authoritative final 10-second submission cutoff (`NIGHT_ACTION_CUTOFF_MS = 10_000`) for 3D rooms (preserving 2D behavior unchanged), and 3D-only skill-card flight and local rune pulse animations.

All existing gameplay rules (Night 1 Truce, roles, abilities, Assassin/Imposter rules, Skip behavior, role reveals after elimination/kill, `VICTORY_CHECK` transitions, bots, 2D pages, WebSocket architecture, and Vercel/Render/Supabase architecture) remain intact.

---

## 2. Changed Files

### Created
- `src/3d/proceduralBedroom.ts` — Single reusable local-origin gothic private bedroom (`ProceduralPrivateBedroom`) aligned 1:1 with `BEDROOM_OBSTACLES` and `BED_MATTRESS_TOP_Y` (`0.62`): procedural wood-plank floor texture (headless-safe), wainscoted walls with low south dado for open camera sightline, rug, two arched moonlit windows, four-poster bed with duvet/pillows/canopy, twin nightstands + candles, wardrobe, writing desk + parchment/candle, hope chest, corner stone hearth + embers/flames, capped at 4 lights.
- `src/components/three/NightSkillCardFlight.tsx` — Lightweight 3D-only card flight overlay (`pending` → `confirmed` only after server `ok: true`, or `rejected` on failure) and `NightCutoffClosedBanner`. No glass blur filters; honors `prefers-reduced-motion: reduce`; zero WebSocket traffic.
- `tests/stage7cPrivateBedroomsAndNight.test.ts` — 8 comprehensive Stage 7C suites covering bedroom uniqueness (`6/10/20`), room+match scoping & rotation, strict WS privacy/forged ID rejection, `NIGHT_INTRO` roaming/collision/pause safety, `NIGHT_ACTIONS` sleeping alignment & `ChairRig` isolation, 3D final-10s cutoff (humans, bots, idempotency, Skip, Dawn resolution), 3D vs 2D `SkillDeck` locking, repeated cycle leak safety, and 2D/blur-filter checks.
- `docs/dual-mode-architecture/STAGE7C_IMPLEMENTATION_REPORT.md` — This report.

### Modified
- `shared/manorMovement.ts` — Added `'sleeping'` pose, `'bedroom_floor' | 'bedroom_bed'` waypoint kinds, `ActiveSceneZone`, `NIGHT_ACTION_CUTOFF_MS = 10_000`, `NIGHT_INTRO` in `MOVEMENT_ALLOWED_PHASES`, `getSceneZoneForPhase()`, `isBedroomZone()`, `buildBedroomZoneId(roomId, matchId, playerId)`, `parseBedroomZone()`, scoped `canViewerObserveActor(..., scope)`, 1:1 bedroom layout constants/obstacles/waypoints (`BEDROOM_HALF_WIDTH`, `BEDROOM_HALF_DEPTH`, `BED_MATTRESS_TOP_Y`, `BEDROOM_WALKABLE_BOUNDS`, `BEDROOM_OBSTACLES`, `BEDROOM_BED_ANCHOR`, `BEDROOM_SPAWN_POS`, `BEDROOM_WAYPOINTS`, `BEDROOM_ROAM_NODE_IDS`), `buildBedroomWaypointGraph()`, `isValidBedroomPosition()`, and `clampAndSlideBedroomStep()`.
- `server/movementManager.ts` — Added `matchId` on room state, `BedroomAssignment`, `getBedroomAssignment()`, `getAllBedroomAssignments()`, `requestBedroomAccess()`, `resetMatchBedrooms()`, owner-only filtered `buildSnapshot()`/`filterMessageForViewer()`, `NIGHT_INTRO` bedroom roaming for living humans & bots, `NIGHT_ACTIONS`/`NIGHT_RESOLUTION` sleeping placement & movement lockout, and `validateDestination()` bedroom bounds check.
- `server/gameManager.ts` — Added `matchId` lifecycle initialization and rotation (`startMatch()`, `restartToLobby()` + `resetMatchBedrooms()`), moved `idempotencyKey`/`inFlightLockKey` checks ahead of deadline/cutoff checks in `submitNightAction()`, enforced `NIGHT_ACTION_CUTOFF_MS` (`HTTP 408`) for new submissions & Skips in 3D rooms (`gameMode === '3d'`), and aligned `processBots()` cutoff handling.
- `server.ts` — Added explicit `bedroom:request` / `bedroom:enter` WS handlers rejecting Display Mode, unauthenticated sockets, 2D rooms, eliminated players, and unauthorized/forged IDs with `{ type: 'bedroom:denied', error }`, returning only the owner's own filtered snapshot when authorized.
- `src/3d/councilCharacters.ts` — Added `localPlayerId`, `setLocalPlayerId()`, `refreshZoneVisibility()` (hides `chairsRoot` and all non-local avatars in `'bedroom'`), supine `sleeping` pose aligned to `BED_MATTRESS_TOP_Y`, and disposable `LocalSkillPulseRing` via `triggerLocalSkillPulse('primary' | 'skip')`.
- `src/3d/manorEngine.ts` — Mounted reusable `ProceduralPrivateBedroom`, switched scene visibility via `getSceneZoneForPhase()`, added `NIGHT_INTRO` follow camera and `NIGHT_ACTIONS`/`NIGHT_RESOLUTION` bedside camera, animated bedroom flames, and exposed `triggerSkillCardPulse(kind)`.
- `src/components/three/GothicManorCanvas.tsx` — Added optional `skillPulseTrigger` prop forwarding to `ManorEngine.triggerSkillCardPulse`.
- `src/components/game/SkillDeck.tsx`, `src/components/player/NightActionPanel.tsx`, `src/components/game/ActionConfirmDock.tsx` — Added strictly optional `submissionClosed?: boolean` / `submissionCutoffMs?: number` props defaulting to `false` / `0` so 2D behavior remains untouched.
- `src/pages/Game3DPage.tsx` — Wired `nightCutoffClosed`, `skillFlight`, `skillPulseTrigger`, `submitNightActionWithFlight()` (including `TargetSelectionOverlay`), `NightCutoffClosedBanner`, and `NightSkillCardFlight`.
- `tests/runAllTests.ts` — Registered `registerStage7cPrivateBedroomsAndNightTests`.
- `tests/stage6dBotMovement.test.ts`, `tests/stage6eFinalBotIntegration.test.ts`, `tests/stage7bMultiZoneMovement.test.ts` — Updated legacy assertions where `NIGHT_INTRO` / `NIGHT_ACTIONS` / `NIGHT_RESOLUTION` were previously listed as council-only stationary phases.

### Explicitly Untouched
- `src/pages/GamePage.tsx` and `src/pages/LobbyPage.tsx` (zero edits).
- `game/engine/stateMachine.ts` (`VICTORY_CHECK` transitions preserved).
- `supabase/migrations/*` (zero SQL migrations).
- `package.json` (zero new dependencies).

---

## 3. Key Architecture & Design Decisions

### Room- and Match-Scoped Private Bedrooms
- Every living human and living bot receives a unique identifier via `buildBedroomZoneId(roomId, matchId, playerId)`.
- Rotating `matchId` in `startMatch()` and `restartToLobby()` invalidates previous-match bedroom identifiers immediately.
- `MovementManager.filterMessageForViewer()` and `buildSnapshot()` pass `{ roomId, matchId }` to `canViewerObserveActor()`, ensuring:
  - Living owners receive only their own bedroom `zone` and actor.
  - Other players receive zero bedroom actors or coordinates.
  - Display Mode and eliminated players stay in `'council'` with zero bedroom actors.
  - Unauthenticated/forged/cross-room/cross-match `bedroom:request` and `bedroom:enter` frames return `bedroom:denied`.
- Clients mount a single reusable local-origin `ProceduralPrivateBedroom` template rather than generating 20 room meshes.

### `NIGHT_INTRO` Exploration vs. `NIGHT_ACTIONS` Sleeping
- During `NIGHT_INTRO`, living humans and bots spawn inside their own bedroom at `BEDROOM_SPAWN_POS` and can roam freely within `BEDROOM_WALKABLE_BOUNDS`, with 1:1 obstacle clamping against walls, bed, nightstands, wardrobe, desk, chest, and hearth. Pause freezes actors immediately; resume continues cleanly without teleporting.
- During `NIGHT_ACTIONS` and `NIGHT_RESOLUTION`, living participants transition into `pose: 'sleeping'` (`speed: 0`) aligned supine above `BED_MATTRESS_TOP_Y` (`0.62`), movement input and wandering destinations are rejected, and `CouncilCharacterManager` hides council `chairsRoot` and all non-local avatars.

### Final 10-Second Cutoff (3D-Only Decision & Minimum Duration Note)
- Existing tests in `tests/runAllTests.ts` explicitly verify that **2D** rooms accept Instinct Card submissions at `phaseDeadlineAt - 1` and `phaseDeadlineAt - 10`, and Stage 7C requires leaving 2D gameplay and 2D Night Action UI unchanged.
- Therefore, `NIGHT_ACTION_CUTOFF_MS = 10_000` is enforced authoritatively on the server for **`room.settings.gameMode === '3d'`** (humans and bots), paired with 3D-only UI lockout props (`submissionCutoffMs` / `submissionClosed`, defaulting to `0` / `false`).
- Pre-cutoff accepted actions survive the cutoff and resolve normally at Dawn. Idempotency and in-flight lock checks execute **before** the cutoff rejection so accepted pre-cutoff retries succeed without reopening the submission window. Unsubmitted players are treated as skipped at Dawn.
- **Minimum `nightActionDurationSec` note:** Existing `updateSettings()` clamps `[15, 120]` with default `30s`. This clamp was preserved without silently altering existing room settings: `30s` yields `20s` active + `10s` cutoff, and `15s` yields `5s` active + `10s` cutoff (bot scheduling safely clamps via `Math.max(now, submissionCutoffAt - 1000)`).

### 3D Skill Card Flight & Local Rune Pulse
- Confirming a Night Action or Skip in 3D launches `NightSkillCardFlight` (`pending` → `confirmed` only after server `ok: true`, or `rejected` on error) and triggers a disposable `LocalSkillPulseRing` inside the bedroom scene.
- Zero `backdrop-blur` or glass blur filters are used, and `prefers-reduced-motion: reduce` is honored.

---

## 4. Verification Results (Executed Locally)

| Check | Command / Tool | Result |
| --- | --- | --- |
| Full Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **PASS — All 253 test suites passed** (245 prior + 8 Stage 7C suites) |
| TypeScript Check | `lint_applet` (`tsc --noEmit`) | **PASS — 0 errors** |
| Applet Compilation | `compile_applet` | **PASS — Build succeeded - the applet is compiled** |
| Production Build | `npm run build` (`vite build` + `esbuild server.ts`) | **PASS — `dist/` built in `1.28s`; `server.js` `410.0kb` (`35ms`)** |
| 2D Entry Bundle Isolation | `grep -rnIE 'WebGLRenderer\|PerspectiveCamera\|proceduralFoyer\|proceduralBedroom\|VirtualJoystick\|LandscapeOrientationGate\|NightSkillCardFlight\|FOYER_OBSTACLES\|BEDROOM_OBSTACLES' dist/assets/index-*.js` | **PASS — `ZERO MATCHES (CLEAN)`** |

### Bundle Sizes (from `npm run build`)
- `dist/index.html`: `1.62 kB` (gzip `0.78 kB`)
- `dist/assets/index-Cmb74FSz.css`: `68.38 kB` (gzip `13.13 kB`)
- `dist/assets/Lobby3DPage-CcGcgzhe.js`: `22.29 kB` (gzip `5.44 kB`)
- `dist/assets/Game3DPage-B5IdWPUw.js`: `44.40 kB` (gzip `11.00 kB`)
- `dist/assets/useHumanMovement-SRoWPREn.js`: `631.80 kB` (gzip `159.70 kB`)
- `dist/assets/index-sMqbk_Qp.js`: `1,100.30 kB` (gzip `300.26 kB`)
- `server.js`: `410.0kb`

### Known Pre-Existing Non-Blocking Warnings
- `THREE.Material: parameter 'map' has value of undefined.` in headless Node test runs (`CanvasTexture` unavailable outside browser canvas; `map: floorTex ?? undefined`).
- `vite.config.ts:81:40` `__dirname` native configLoader warning.
- Vite `> 500 kB` chunk size informational notice.
- Pre-existing React 19 + `jsdom` `attachEvent` log in `Stage 4 Privacy (2)` and mock `.delete is not a function` log in `Stage 6B (4)` (all assertions pass).

---

## 5. Checks NOT RUN (Headless Environment)

- Real-device mobile GPU WebGL rendering & FPS profiling (Android Chrome / iOS Safari) — **NOT RUN**.
- Live multi-device WebSocket gameplay QA & reconnect validation across physical devices — **NOT RUN**.
- Live hosted Supabase PostgreSQL / Render / Vercel production verification — **NOT RUN**.

---

## 6. Manual QA Checklist (Before Stage 7D)

1. Join a 3D room with 2+ human players and bots; verify each living player enters their own private bedroom during `NIGHT_INTRO` and cannot see or request another player's bedroom.
2. Verify Display Mode stays in the Council Chamber during `NIGHT_INTRO` and `NIGHT_ACTIONS` with zero bedroom actors visible.
3. Walk around the bedroom with keyboard (`WASD`/Arrows) and mobile joystick during `NIGHT_INTRO`; confirm smooth wall/furniture collision and pause/resume stability.
4. Enter `NIGHT_ACTIONS`; verify living avatars lie supine cleanly on the mattress with no clipping/floating and movement locked.
5. Submit a Night Action and a Skip before the final 10 seconds in 3D; confirm the card flight animates and displays `"Confirmed"` / `"Night Passed"` only after server acknowledgment, and the local rune pulse plays.
6. Attempt a new submission or Skip inside the final 10 seconds in 3D; confirm cards are greyed out, the `Submissions Closed · Final 10s` banner displays, and the server rejects late submissions while resolving pre-cutoff actions normally at Dawn.
7. Confirm 2D rooms keep existing Night Action UI and deadline behavior unchanged.

---

## 7. Hard Stop Confirmation

Stage 7C is complete and verified locally. **Stage 7D has not been started.** No pushes, deployments, database resets, SQL migrations, or external AI integrations were performed.
