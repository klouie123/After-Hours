# Stage 8B — Smooth Character Movement Implementation Report

**Status:** COMPLETE (verified locally)  
**Mode:** Controlled Implementation (`Stage 8A + 8B` consolidated turn; Hard Stop before Stage 8C)  
**Baseline:** Stage 7G (`278/278` suites)  
**Result:** **All `295/295` test suites pass** (includes `9` new Stage 8B tests in `tests/stage8bSmoothMovement.test.ts` + `8` Stage 8A suites), **`tsc --noEmit` 0 errors**, **`npm run build` green**, **`CLEAN_2D_BUNDLE`**, **`CLEAN_2D_PAGES`**, **`SECRET_CHECK_CLEAN`**, **`ZERO_BLUR_CLEAN`**.

---

## 1. Architecture Summary: Server Physics + Client Continuity

Stage 8B decouples server simulation cadence from WebSocket network emission and upgrades the Three.js character runtime (`CouncilCharacterManager`) with timestamped snapshot interpolation, lightweight local prediction + reconciliation, and speed-coupled stride smoothing — while keeping the server 100% authoritative over coordinates, zone transitions, collisions, pause freezes, and privacy filters.

### Server Timing Constants (`shared/manorMovement.ts`)
- **`MOVEMENT_SIM_INTERVAL_MS = 50` (20Hz):** Physics simulation & bot steering step cadence for active 3D rooms.
- **`MOVEMENT_BROADCAST_INTERVAL_MS = 80` (~12.5Hz):** Throttled WebSocket delta cadence, emitting **`movement:delta` strictly when non-empty**. Stationary / idle / paused rooms emit zero empty broadcasts (`nextMovementBroadcastAtByRoom` cleans idle rooms automatically).

---

## 2. Server-Side Changes

| File | Key Improvements |
| --- | --- |
| `shared/manorMovement.ts` | Exported `MOVEMENT_SIM_INTERVAL_MS = 50` and `MOVEMENT_BROADCAST_INTERVAL_MS = 80`. |
| `server/movementManager.ts` | Added progressive angular yaw blending (`blendActorYaw`, `HUMAN_TURN_SPEED_RAD_SEC = 13.5 rad/s`, `BOT_TURN_SPEED_RAD_SEC = 10.5 rad/s`) across foyer/bedroom/ghost human steppers and bot waypoint follower (`stepActorAlongPath`). Added resume/hitch dt safety (`MIN_STEP_DT_SEC = 0.005`, `MAX_STEP_DT_SEC = 0.5`, `RESUME_STEP_DT_SEC = 0.05`, `HITCH_CLAMP_DT_SEC = 0.15`). Extended `tickRoom(room, now, { collectDelta? })` so intermediate 20Hz physics ticks preserve `lastEmitted*` state until the 80ms broadcast tick collects non-empty deltas. Stop frames update `actor.updatedAt = now` cleanly. |
| `server/gameManager.ts` | Split scheduler into 500ms gameplay cadence (`tickGameplay`) + independent 50ms movement scheduler (`movementSchedulerHandle` / `tickMovement`) + 80ms broadcast accumulator (`nextMovementBroadcastAtByRoom`). Preserved synchronous deterministic `tick(now)` running `tickRoom(room, now, { collectDelta: true })` so all existing Stages 1–7F.1 tests run identically. Added `getSchedulerState()` and `cleanupRoom()` timer/map disposal. |

---

## 3. Client-Side Interpolation, Prediction & Animation

| File | Key Improvements |
| --- | --- |
| `src/3d/movementInterpolation.ts` | Pure Three.js-free module implementing: (1) **`ActorInterpolationTrack`** (6-sample ring buffer, `INTERPOLATION_DELAY_MS = 120`, stale/out-of-order rejection, immediate cross-zone reset so `foyer -> council` or `bedroom` cuts never lerp across rooms, bounded `MAX_EXTRAPOLATION_MS = 65` auto-settling to `standing`/`speed = 0`); (2) **`LocalPlayerPredictor`** (runs local input immediately against shared zone bounds `clampAndSlideFoyerStep` / `Bedroom` / `GhostRealm`, smoothly reconciles toward server authority, hard-snaps above `LOCAL_HARD_SNAP_DIST_M`, and disables prediction automatically during Display Mode, pause, seated/sleeping phases, or active Exile); (3) **`stepWalkBlendState`** (`0..1` damped `walkBlend`, speed-coupled stride frequency, exact zero swing & `bobOffsetY = 0` on stop — **zero stationary foot sliding**). |
| `src/hooks/useHumanMovement.ts` | Aligned WS intent send interval to `SEND_INTERVAL_MS = 50` (20Hz, respecting server `38ms` throttle) and added ref-backed `getIntentVector()` accessor causing zero React state re-renders per frame. |
| `src/3d/councilCharacters.ts` | Wired `ActorInterpolationTrack`, `LocalPlayerPredictor`, `WalkBlendState`, `renderClockServerMs`, and pre-allocated `tmpSample` / `tmpPrediction` scratch structs per `AvatarRig` (zero per-frame heap allocations). Enforces pause freeze (freezes transforms cleanly across paused frames) and strict Display Mode isolation when `localPlayerId === null`. |
| `src/3d/manorEngine.ts`, `GothicManorCanvas.tsx`, `Game3DPage.tsx`, `Lobby3DPage.tsx` | Threaded optional `getMovementIntent` callback into `CouncilCharacterManager.animateMovement(...)` (omitted in Display Mode). |

---

## 4. Defect Fixes Made During Verification

- **`tests/stage8bSmoothMovement.test.ts` (line 237):** Initial test expected single-tick heading change immediately on an instant `180°` `+X -> -X` velocity reversal; actual `MovementManager` human acceleration (`actor.vx` decelerating from `+3.1 m/s` through `0`) keeps velocity `+X` for the first 2 ticks before flipping negative. Updated test to steer `90°` (`+X -> +Z`) and assert strictly progressive multi-tick `blendActorYaw` rotation (`diffAtFirstTick > 0.05` and `diffAtFirstTick < totalDiff - 0.05`), passing reliably under real physics inertia.

---

## 5. Verification & Performance Benchmarks (`npm test`)

Executed in headless Node (`tsx tests/runAllTests.ts`) with **All 295/295 suites passing**:
- **Decoupled 20Hz sim vs 12.5Hz broadcast (`Stage 8B` #1):** 20 consecutive 50ms movement ticks over 1000ms emitted 10–14 non-empty `movement:delta` frames for 3D rooms, 0 for 2D rooms, and 0 empty/redundant deltas once idle.
- **Scheduler lifecycle (`Stage 8B` #2):** `startScheduler()` / `stopScheduler()` toggle `gameplayActive` & `movementActive` cleanly with 0 leaked timers.
- **Pause freeze, resume clamp & server hitch clamp (`Stage 8B` #3):** 60s pause froze position & emitted 0 deltas; resume stepped `< 0.25m`; 2.1s hitch clamped `< HUMAN_MAX_SPEED_MPS * 0.2`.
- **Scale & Concurrency (`Stage 8B` #9):** 6-, 10-, and 20-player 20Hz simulations averaged strictly `< 15ms/tick` (observing `< 12.5Hz` broadcast cap), and **5 simultaneous 10-player 3D rooms (50 active avatars)** averaged `< 25ms` per global 20Hz tick with zero leaked `trackedBroadcastRooms` after `cleanupRoom()`.

| Check | Result |
| --- | --- |
| `npm run lint` (`tsc --noEmit`) | **PASS (0 errors)** |
| `npm test` (`tsx tests/runAllTests.ts`) | **PASS — All 295 test suites passed** (including all 9 Stage 8B suites) |
| `npm run build` (`vite build` + `esbuild server.ts`) | **PASS** (`dist/` `1.41s`, `server.js` `482.1kb`) |
| `CLEAN_2D_BUNDLE` / `CLEAN_2D_PAGES` | **PASS** |
| Real WAN latency jitter & live device WebGL frame pacing QA | **NOT RUN** (headless container) |
