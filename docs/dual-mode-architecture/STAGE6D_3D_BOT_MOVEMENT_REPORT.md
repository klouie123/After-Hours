# AFTER HOURS — Stage 6D Report: 3D Bot Movement, Navigation & Character Animation

**Stage:** 6D (Controlled Scope Implementation)
**Status:** COMPLETE (verified locally · **HARD STOP before Stage 6E**)
**Deployment / Database Migrations:** None
**External AI APIs / Physics Engines:** None

---

## 1. Objective & Scope Summary

Stage 6D adds visible, natural, server-authoritative movement and seated/standing/walking animations for server-managed bot participants **exclusively in 3D manor rooms** (`room.settings.gameMode === '3d'`).

- 2D rooms never initialize or broadcast movement state, and `LobbyPage.tsx`, `GamePage.tsx`, and the 2D entry bundle (`dist/assets/index-*.js`) remain strictly free of Three.js and movement runtime code.
- Zero changes were made to gameplay rules, bot reasoning, bot chat, role assignment, voting, night actions, victory logic, `ClientGameState`, or Supabase database schemas.
- Human-controlled 3D movement, HUD redesigns, manor geometry redesigns, and Stage 6E features were **not** added.

---

## 2. Files Changed

### Created
- `shared/manorMovement.ts` — Pure, dependency-free manor waypoint graph (`seat_*`, `stand_*`, `ring_0..15`, `alcove_0..3`), chamber clearance constants aligned to `proceduralManor.ts`, `MOVEMENT_ALLOWED_PHASES`, deterministic BFS `findShortestWaypointPath`, validation helpers (`isValidWaypointId`, `isValidManorPosition`), angle utilities, and ephemeral WebSocket message types (`MovementActorState`, `MovementSnapshotMessage`, `MovementDeltaMessage`, `MovementServerMessage`).
- `server/movementManager.ts` — Ephemeral, room-isolated, server-authoritative `MovementManager` strictly gated to 3D rooms, using an independent Mulberry32 PRNG derived from `botSeed` (never mutating gameplay `botRngState`).
- `tests/stage6dBotMovement.test.ts` — 7 focused behavioral test suites covering all Stage 6D requirements.
- `docs/dual-mode-architecture/STAGE6D_3D_BOT_MOVEMENT_REPORT.md` — This report.

### Modified
- `server/gameManager.ts` — Added `movementManager`, `movementListeners`, `lastMovementPhaseByRoom`, `onMovementUpdate`, `getMovementManager`, `getMovementSnapshot`, `emitMovement`, `syncMovementPhase`, `processMovement`, and `cleanupRoom` hooks across `emit()`, `removeBot()`, `pauseGame()`, `resumeGame()`, and `tickRoom()`. Zero modifications to `ClientGameState` or persistence payloads.
- `server.ts` — Subscribed to `manager.onMovementUpdate(...)` (unsubscribed cleanly on `wss.on('close')`), broadcast `movement:*` strictly to `client.roomId === roomId` sockets in 3D rooms, and sent `movement:snapshot` on `attachSession` (fresh attach, idempotent re-auth, and reconnect) for 3D rooms only. Client-sent `movement:*` frames remain ignored.
- `src/3d/councilCharacters.ts` — Separated static `chairsRoot` (`ChairRig`, permanently anchored chairs + `LOBBY` votive candle `readyFlame`) from movable `avatarsRoot` (`AvatarRig`, sibling group per player keyed in `avatarRigById`). Preserved the exact Stage 3 seated silhouette in `seatedPose`, added `standingPose` (cloak torso, robe, mantle, clasp, leg and swinging arm pivots), and added `applyMovementMessage()`, `clearMovementTargets()`, and GC-free `animateMovement()`. Kept `getRigs()` and `animateIdle()` backward-compatible.
- `src/3d/manorEngine.ts` — Added `applyMovementMessage(message)` delegating to `this.characters.applyMovementMessage(message, this.prefersReducedMotion)` and wired `this.characters.animateMovement(...)` into the existing `renderFrame()` loop (no extra animation loops).
- `src/services/realtime.ts` — Added optional `onMovement` callback to `subscribeToRoom()` using `import type { MovementServerMessage }`, routing `movement:snapshot` / `movement:delta` without altering `onState`, `revision`, or React state.
- `src/components/three/GothicManorCanvas.tsx` — Added `MovementHandlerRegistrar` type and optional `registerMovementHandler` prop registering `(msg) => engineRef.current?.applyMovementMessage(msg)` on mount and clearing on unmount.
- `src/pages/Lobby3DPage.tsx` & `src/pages/Game3DPage.tsx` — Forwarded optional `registerMovementHandler` to `<GothicManorCanvas />` (both Player and Display Mode mounts in `Game3DPage.tsx`).
- `src/App.tsx` — Added `movementHandlerRef`, active-room-scoped `latestMovementSnapshotRef` (so `Lobby3DPage` → `Game3DPage` hydrates immediately), `registerMovementHandler`, wired `onMovement` strictly when `activeRoomMode === '3d'`, and passed `registerMovementHandler` solely to `LazyLobby3DPage` and `LazyGame3DPage`.
- `tests/runAllTests.ts` — Imported and registered `registerStage6dBotMovementTests(test)`.
- `docs/coding-loop/STATE.md`, `docs/coding-loop/REGRESSION_LEDGER.md`, `docs/coding-loop/DECISION_LOG.md` — Updated Stage 6D state, verification ledger, and decision record (`DEC-050`).

### Untouched Protected Areas
- `src/pages/LobbyPage.tsx`, `src/pages/GamePage.tsx` (2D UI)
- `game/engine/stateMachine.ts`, `game/roles/*`
- `server/bots/*` (bot reasoning & conversation)
- `supabase/migrations/*` (zero DB changes)
- `package.json` (zero new dependencies)
- `public/audio/*`, `public/audio-ai/*`, `src/services/audioRegistry.ts`

---

## 3. Architecture & Authority Boundaries

### Waypoint Navigation Graph (`shared/manorMovement.ts`)
Chamber geometry constants match `src/3d/proceduralManor.ts` and `src/3d/councilCharacters.ts` exactly:
- `seatRadius = clamp(3.25 + max(0, count - 6) * 0.048, 3.25, 3.92)`
- `MANOR_PROMENADE_RING_RADIUS = 5.05` (`16` evenly spaced nodes)
- `MANOR_DAIS_RADIUS = 5.65`
- `MANOR_ALCOVE_RADIUS = 6.25` (`4` alcoves avoiding the south camera lane)
- `MANOR_PILLAR_RING_RADIUS = 8.3` (`MANOR_PILLAR_CLEARANCE_RADIUS = 0.92`)
- `MANOR_OUTER_WALL_RADIUS = 10.6`
- `MANOR_MIN_ACTOR_SEPARATION = 0.85`, `MANOR_SEAT_CLEARANCE_RADIUS = 0.56`

`isValidManorPosition()` rejects:
- Table interior positions
- Pillar plinth collision envelopes
- Outer wall out-of-bounds positions
- Non-finite / `NaN` coordinates
- Other players' reserved seat nodes

### Server Authority (`server/movementManager.ts`)
- Only the server computes destinations, paths, coordinates, yaw, speed, and pose (`seated` | `standing` | `walking`).
- `BOT_WALK_SPEED_MPS = 1.35`, `BOT_RETURN_SPEED_MPS = 2.05`.
- Step delta clamped to `[0.05s, 0.6s]` (`MIN_STEP_DT_SEC` / `MAX_STEP_DT_SEC`) to eliminate resume/jitter teleporting.
- Delta emission uses epsilon suppression (`EMIT_POS_EPSILON = 0.015`, `EMIT_YAW_EPSILON = 0.03`) to suppress redundant network frames when stationary or settled.
- Overlap avoidance keeps wandering bots separated (`MANOR_MIN_ACTOR_SEPARATION = 0.85`).
- Bots never move during non-permitted phases; any bot displaced when a permitted phase ends smoothly routes back to its own `seat_*` node at `BOT_RETURN_SPEED_MPS` and seats cleanly.

### Client Presentation (`src/3d/councilCharacters.ts` & `src/3d/manorEngine.ts`)
- Static `ChairRig` stays anchored in `chairsRoot`; the `LOBBY` votive candle `readyFlame` remains attached to the chair/table so flames never walk with the avatar.
- `AvatarRig` moves inside `avatarsRoot` with exponential position damping, shortest-arc yaw damping, proportional walk stride/bob, and zero per-frame object allocations.
- Eliminated bots are locked seated.
- `prefersReducedMotion` snaps positions/poses cleanly without walk oscillation.
- Client renders only what `movement:*` delivers and never sends authoritative movement updates.

---

## 4. Ephemeral WebSocket Protocol

```ts
export interface MovementActorState {
  id: string;
  nodeId: string;
  targetNodeId: string | null;
  x: number;
  z: number;
  yaw: number;
  pose: 'seated' | 'standing' | 'walking';
  speed: number;
  updatedAt: number;
}

export interface MovementSnapshotMessage {
  type: 'movement:snapshot';
  roomId: string;
  ts: number;
  actors: Record<string, MovementActorState>;
}

export interface MovementDeltaMessage {
  type: 'movement:delta';
  roomId: string;
  ts: number;
  updates: MovementActorState[];
}
```

- **Zero `ClientGameState` additions** (game state revision and secret projections stay completely clean).
- **Zero Supabase persistence** (ephemeral in-memory only; rebuilt deterministically per active 3D room).
- **Room isolation**: broadcast strictly to sockets with `client.roomId === roomId` where `room.settings.gameMode === '3d'`.
- **Reconnect hydration**: `attachSession` emits a fresh `movement:snapshot` on both initial join and reconnect for 3D rooms.
- **No React rerenders per frame**: messages bypass React state via `movementHandlerRef` directly into `ManorEngine.applyMovementMessage()`.

---

## 5. Phase Behavior Matrix

| Phase | Bot Movement Permitted? | Behavior |
| --- | --- | --- |
| `LOBBY` | **Yes** | Bots stand, walk, dwell, and circulate between valid waypoints |
| `DISCUSSION` | **Yes** | Bots stand, walk, dwell, and circulate between valid waypoints |
| `ROLE_ASSIGNMENT` | No | Seated & stationary (smooth return if displaced) |
| `ROLE_BRIEFING` | No | Seated & stationary (smooth return if displaced) |
| `NIGHT_INTRO` | No | Seated & stationary (smooth return if displaced) |
| `NIGHT_ACTIONS` | No | Seated & stationary (smooth return if displaced) |
| `NIGHT_RESOLUTION` | No | Seated & stationary (smooth return if displaced) |
| `MORNING_ANNOUNCEMENT` | No | Seated & stationary (smooth return if displaced) |
| `EXECUTION` | No | Seated & stationary (smooth return if displaced) |
| `VICTORY_CHECK` | No | Seated & stationary (smooth return if displaced) |
| `GAME_OVER` | No | Seated & stationary (smooth return if displaced) |
| `VOTING` | No | Seated & stationary (smooth return if displaced) |

---

## 6. Pause, Resume, Reconnect & Lifecycle Behavior

- **Pause (`pauseGame()`):** Freezes every bot's movement immediately in place (`onPauseChanged(room, true)`), emitting zero deltas while paused.
- **Resume (`resumeGame()`):** Resets `lastTickAtMs` cleanly and clamps `dt`, continuing from exact frozen coordinates with zero teleporting.
- **Phase transitions:** Cancels incompatible wander paths immediately; displaced bots smoothly navigate back to their assigned seat at `BOT_RETURN_SPEED_MPS` and settle into `seated`.
- **Reconnect / View switch (`Lobby3DPage` → `Game3DPage`):** Server sends `movement:snapshot` on `attachSession`; client caches latest snapshot scoped to the active 3D `roomCode` so scene mount hydrates immediately.
- **Bot removal & room cleanup:** `removeBot()` removes the bot actor immediately (including compensating failure paths); `cleanupRoom()` drops room movement state (`movementManager.cleanupRoom(roomId)`, `lastMovementPhaseByRoom`), and `getMovementSnapshot` / `syncMovementPhase` / `processMovement` guard against `roomsById` membership so cleaned-up rooms can never re-initialize movement state. On graceful shutdown, `server.ts` unsubscribes `unsubscribeMovementUpdates()`, closes `wss`, and calls `manager.getMovementManager().dispose()`.
- **Hidden tab & WebGL context loss:** Existing `ManorEngine` visibility pause and context-loss/recovery halt and restore the single render loop cleanly with zero duplicate loops.

### Stage 6D.1 Phase-Transition No-Teleport Correction
- Replaced the insufficient `actor.nodeId === actor.seatNodeId` check in `MovementManager.onPhaseTransition()` and `tickRoom()` with a shared `isActorStationaryAtSeat(state, actor)` helper requiring:
  1. `actor.nodeId === actor.seatNodeId`
  2. `actor.pathQueue.length === 0 && actor.targetNodeId === null`
  3. `Math.hypot(actor.x - seatNode.x, actor.z - seatNode.z) <= ARRIVAL_EPSILON`
- A bot walking along the first segment from its seat toward its `stand_*` waypoint (where `nodeId` is still `seat_*`) now keeps its exact physical `(x, z)` coordinates on phase transition, cancels its incompatible wander path, sets `targetNodeId = seatNodeId`, and walks smoothly back to its assigned seat without teleporting.
- Only genuinely stationary bots already resting within `ARRIVAL_EPSILON` of their seat use the immediate seated branch.

---

## 7. Security & Privacy Invariants

- Movement payloads contain **only** public geometry/pose fields (`id`, `nodeId`, `targetNodeId`, `x`, `z`, `yaw`, `pose`, `speed`, `updatedAt`) — zero roles, factions, targets, actions, private events, chat text, or bot reasoning.
- Movement PRNG is strictly isolated from gameplay `botRngState`.
- Client-originated `movement:*` frames are ignored by `server.ts`.
- 2D rooms never instantiate or broadcast movement; `index-*.js` contains zero movement runtime symbols.

---

## 8. Verification Results

Executed locally in `/app/applet` after final Stage 6D.1 code and test edits:

| Check | Command / Tool | Result | Notes |
| --- | --- | --- | --- |
| TypeScript check | `npm run lint` (`tsc --noEmit`) | **PASS (0 errors)** | Clean across `shared/`, `server/`, `src/`, `game/`, `tests/` |
| Platform lint | `lint_applet` (`tsc --noEmit`) | **PASS (0 errors)** | Co-executed cleanly |
| Automated tests | `npm test` (`tsx tests/runAllTests.ts`) | **PASS — 205/205 suites** | `196` prior + `7` Stage 6D + `2` Stage 6D.1 suites (`tests/stage6dBotMovement.test.ts`) |
| Frontend build | `npm run build` (`vite build`) | **PASS (`1.40s`)** | `dist/assets/index-s6skRYuM.js` (`1,099.15 kB`); lazy `Lobby3DPage-Didr6Rkc.js` (`21.92 kB`), `Game3DPage-C-Ap-CK-.js` (`39.08 kB`), `GothicManorCanvas-Cvqc7oKg.js` (`597.98 kB`) |
| Backend build | `npm run build` (`esbuild server.ts`) | **PASS (`24ms`)** | `server.js` (`365.8kb`) |
| Applet build | `compile_applet` | **PASS** | Build succeeded |
| 2D bundle isolation | `grep -lE 'WebGLRenderer\|PerspectiveCamera\|lightingChoreography\|buildManorWaypointGraph\|MOVEMENT_ALLOWED_PHASES\|applyMovementMessage' dist/assets/index-*.js` | **`CLEAN_2D_BUNDLE` (0 matches)** | Zero Three.js or movement runtime leaked into 2D entry chunk |

### Stage 6D & 6D.1 Test Suites (`tests/stage6dBotMovement.test.ts`)
1. `Stage 6D (1)` — Movement enabled strictly in 3D rooms; 2D rooms never initialize or broadcast movement.
2. `Stage 6D (2)` — Only `LOBBY` and `DISCUSSION` permit movement; all other phases keep bots stationary and seated.
3. `Stage 6D (3)` — Pause freezes movement, resume continues without teleporting, and phase transitions smoothly return bots to seats.
4. `Stage 6D (4)` — Invalid waypoints and out-of-bounds/table/pillar/wall/NaN/occupied-seat positions are strictly rejected.
5. `Stage 6D (5)` — Movement stays room-isolated, leaks zero secrets, leaves `ClientGameState` clean, and hydrates reconnects.
6. `Stage 6D (6)` — Bot removal and room cleanup release movement state and listeners cleanly (cleaned-up rooms cannot re-initialize on subsequent ticks/snapshots).
7. `Stage 6D (7)` — `ChairRig` stays anchored while `AvatarRig` animates smoothly, respects reduced motion, and avoids duplicate loops on WebGL context loss/restore.
8. `Stage 6D.1 (1)` — Phase transition mid-first-segment (while `nodeId` is still `seat_*`) preserves actual coordinates, cancels wander, keeps stationary seated bots stationary, traverses intermediate return coordinates, and settles into `seated` with zero subsequent deltas.
9. `Stage 6D.1 (2)` — Bot interrupted farther along a multi-waypoint path returns smoothly via valid waypoints with bounded steps and settles cleanly at its seat.

### Pre-Existing Non-Blocking Warnings (Unchanged)
- `TypeError: activeElement$1.attachEvent is not a function` in `Stage 4 Privacy (2)` (React 19 + `jsdom`).
- `__dirname` warning in `vite.config.ts:81:40` (Vite config loader).
- `[Persistence] Failed saving room LEG6BC: this.client.from(...).delete is not a function` in `Stage 6B (4)` mock stub (caught safely).
- Note: An earlier intermittent random-role shuffle flake occurred once in `Stage 6C (2)` (`tests/stage6cBotIntelligence.test.ts:252`, unrelated to movement) when 1 randomized imposter landed on the human host in a 6-player room; no Stage 6C logic or tests were altered, and the full 205-suite verification passed completely after all final Stage 6D.1 edits.

### Not Run in Headless Container
- Live browser WebGL visual inspection (smoothness of walk stride, cloak/chair clipping under real perspective, candle placement).
- Physical mobile GPU / low-end Android & iOS Safari FPS and thermal behavior.
- Live multi-client WebSocket reconnection testing across deployed Vercel + Render + Supabase instances.

---

## 9. Manual QA Checklist (Recommended Before Stage 6E / Release)

1. Open a **3D** room with 4–6 bots in `LOBBY`: confirm bots stand, walk smoothly along the ring/alcoves without walking through the table, pillars, or walls, while chairs and candles stay anchored.
2. Start the match and verify bots return smoothly to their seats and remain seated through `ROLE_ASSIGNMENT`, `ROLE_BRIEFING`, `NIGHT_INTRO`, `NIGHT_ACTIONS`, `NIGHT_RESOLUTION`, `MORNING_ANNOUNCEMENT`, `VOTING`, `EXECUTION`, and `GAME_OVER`.
3. During `DISCUSSION`, confirm bots circulate again without overlapping or clipping chairs.
4. Pause mid-walk and wait 5 seconds, then resume: confirm bots freeze immediately and resume from the exact position without teleporting.
5. Refresh/reconnect a 3D guest tab mid-`DISCUSSION`: confirm bots immediately hydrate to their current positions rather than starting at seats.
6. Toggle OS reduced motion: confirm bots snap cleanly without walk bobbing.
7. Open a **2D** room with bots: confirm zero `movement:*` frames in DevTools WS tab and identical 2D behavior.

---

## 10. Hard Stop

**Stage 6D + Stage 6D.1 correction are complete and halted.** Do **not** begin Stage 6E, push to GitHub, deploy, or run database migrations without explicit human approval.
