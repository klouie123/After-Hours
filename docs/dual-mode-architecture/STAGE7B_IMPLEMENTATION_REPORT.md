# AFTER HOURS — Stage 7B Implementation Report
## Multi-Zone Manor Foundation & Human Movement

- **Stage:** `7B` (Controlled Implementation — Multi-Zone Manor Foundation & Human Movement)
- **Status:** **COMPLETE (verified locally · HARD STOP before Stage 7C)**
- **Hard Stop:** Do **not** begin Stage 7C without explicit human approval. Do **not** push to GitHub, deploy to Vercel/Render, reset the database, or run SQL migrations.

---

## 1. Scope & Preserved Invariants

Stage 7B implements **only** the multi-zone 3D manor foundation, Grand Foyer, Council Chamber passage + fixed cinematic camera, phase-based movement policy for living humans and bots, 3D-only human controls, zone-filtered WebSocket networking, and landscape-first mobile orientation helper.

**Preserved existing rules & architecture:**
- Server-authoritative gameplay, all roles, abilities, killing rules, voting rules, `VICTORY_CHECK` transitions, and Option A anonymous vote tallies remain unchanged.
- Existing role reveal behavior (`revealRoleOnElimination`) is **explicitly preserved** untouched in Stage 7B.
- Bots, personalities, chat scheduling, 6C.1/6C.2 authorization, and `isQaBotMatch` archive exclusions remain intact.
- 2D pages (`LobbyPage.tsx`, `GamePage.tsx`) are **untouched**; Three.js, foyer geometry, virtual joystick, landscape gate, and human movement code stay isolated to lazy 3D chunks.
- Existing Vercel + Render + Supabase + WebSocket architecture preserved with **zero** new paid dependencies, **zero** external AI APIs, and **zero** SQL migrations.

**Explicitly excluded (deferred to Stage 7C+):**
- Private bedrooms & Nightfall exploration, sleeping animations, 10-second night action cutoff, skill-card animations, assassination cinematic, anonymous killer rig, voting reveal/exile cinematic, Ghost Realm, *The Forgotten Evidence* ghost tasks, and human movement in 2D mode.

---

## 2. Files Created & Modified

### Created
- `src/3d/proceduralFoyer.ts` — Procedural Gothic Grand Foyer matching `FOYER_HALF_WIDTH`, `FOYER_HALF_DEPTH`, and `FOYER_OBSTACLES` 1:1 (checkered stone floor, crimson runner rug, south double front entrance doors, north Council Chamber archway passage + upper gallery balcony, west fireplace + animated fire meshes, lounge sofas & coffee tables, twin flanking grand staircases, east credenza, 4 gothic columns, chandelier silhouette, 5-light budget).
- `src/hooks/useHumanMovement.ts` — 3D-only human movement controller (`isEditableTarget`, `computeKeyboardVector`, `useHumanMovement`): `WASD`/Arrow keys merged with joystick input, ignores typing inside editable fields, sends immediate zero-stop packet on blur/visibility/pause/phase-exit, throttled ~14 Hz sends with keepalive.
- `src/components/three/VirtualJoystick.tsx` — Safe-area-aware left-side pointer-capture touch joystick (`onPointerCancel`/`onLostPointerCapture`/`blur`/`visibilitychange` reset, zero blur filters).
- `src/components/three/LandscapeOrientationGate.tsx` — 3D-only landscape-first helper requesting `screen.orientation.lock('landscape')` when supported with a dismissible rotate-device overlay for portrait handhelds (never blocks desktop or 2D, zero blur filters).
- `tests/stage7bMultiZoneMovement.test.ts` — Comprehensive Stage 7B test coverage across requirements 1–20.
- `docs/dual-mode-architecture/STAGE7B_IMPLEMENTATION_REPORT.md` — This report.

### Modified
- `shared/manorMovement.ts` — Added `ManorZone` (`'foyer' | 'council' | 'bedroom:<id>' | 'ghost_realm'`), `ActiveStage7BZone`, `isRestrictedZone`, `canViewerObserveActor`, `getZoneForPhase`, updated `MOVEMENT_ALLOWED_PHASES` to `Set(['LOBBY', 'MORNING_ANNOUNCEMENT'])`, added `zone`/`isBot?` to `MovementActorState`, `zone` to `MovementSnapshotMessage`, `MovementInputMessage`, Grand Foyer geometry/obstacles/waypoints/spawn ring/sliding collision (`clampAndSlideFoyerStep`), `computeCouncilCameraFraming`, and human speed/accel constants.
- `server/movementManager.ts` — Tracks **both living humans and bots** across `'foyer'` and `'council'`; added `applyHumanInput()` with strict server validation (3D mode, living human, unpaused, permitted phase, finite clamped `dx`/`dz`, monotonic `seq`, ignores spoofed extras), server-side accel/decel + sliding collision, `setActorZone()`, viewer-filtered `buildSnapshot()` & `filterMessageForViewer()` enforcing `canViewerObserveActor`, foyer↔council phase transitions, Stage 6D.1 no-teleport return inside `'council'`, and synced `state.lastTickAtMs = now` on phase transition so the first post-transition tick uses real elapsed time.
- `server/gameManager.ts` — Added viewer-filtered `getMovementSnapshot()`, `filterMovementMessageForViewer()`, and `submitMovementInput()`.
- `server.ts` — Added Zod `movementInputSchema` (strips extras), `MOVEMENT_INPUT_MIN_INTERVAL_MS = 38` (zero-stop packets bypass throttle), per-socket filtering on `onMovementUpdate` and both `attachSession` snapshot sends, and WS `movement:input` handler deriving `playerId` strictly from authenticated `activeClient.playerId`.
- `src/3d/proceduralManor.ts` — Added north-wall `FoyerConnectionPassage` double-door archway linking Council Chamber to Grand Foyer.
- `src/3d/types.ts` & `src/3d/sceneInput.ts` — Added optional public `localPlayerId?: string | null` (`state.self?.id ?? null`).
- `src/3d/councilCharacters.ts` — Added `setActiveZone()`/`getActiveZone()`/`getAvatarPosition()`, hides `chairsRoot` and eliminated avatars in `'foyer'`, grounds avatars at `y = 0` in `'foyer'` / `seatY` in `'council'`, ignores opposite-zone updates, tightened walking gait gating.
- `src/3d/manorEngine.ts` — Mounts both `manor` and `foyer`, switches `.visible` by `activeZone = getZoneForPhase(input.phase)`, applies **Fixed Cinematic Council Camera** via `computeCouncilCameraFraming` with **zero sway**, Grand Foyer elevated 3/4 follow camera (overview in Display Mode), animates foyer flames & fireplace flicker, propagates `setShadowsEnabled`.
- `src/services/realtime.ts` — Added `sendMovementInput` on `RealtimeSubscription`.
- `src/App.tsx`, `src/pages/Lobby3DPage.tsx`, `src/pages/Game3DPage.tsx` — Wired `sendMovementInput` exclusively to lazy 3D pages, mounted `LandscapeOrientationGate`, `VirtualJoystick`, and `useHumanMovement` on 3D pages only.
- `tests/stage3ThreeEngine.test.ts` — Updated foyer camera FOV assertions from `40`/`50` to `46`/`54`.
- `tests/stage6dBotMovement.test.ts` — Updated phase matrix (`LOBBY`/`MORNING_ANNOUNCEMENT` roam in foyer; `DISCUSSION` seated in council) and adjusted Stage 6D.1 (1) loop step from `200ms` to `100ms` (`0.205m` step across `0.426m` segment) so genuine intermediate return coordinates are verified.
- `tests/stage6eFinalBotIntegration.test.ts` — Aligned Tests 22–25 with Stage 7B permitted phases, cross-zone + council mid-segment no-teleport check, human+bot actor count (`6`, `5` bots), and required `zone` field.
- `tests/runAllTests.ts` — Registered `registerStage7bMultiZoneMovementTests(test)`.

---

## 3. Architecture Summary

1. **Grand Foyer (`LOBBY`, `MORNING_ANNOUNCEMENT`):** Living humans and bots spawn on a collision-free ring inside `FOYER_WALKABLE_BOUNDS` and roam freely with shared obstacle collision (`FOYER_OBSTACLES`) synced 1:1 between server physics and procedural Three.js geometry.
2. **Council Chamber (`ROLE_ASSIGNMENT`, `ROLE_BRIEFING`, `NIGHT_INTRO`, `NIGHT_ACTIONS`, `DISCUSSION`, `VOTING`, `EXECUTION`, `GAME_OVER`):** All actors are seated and stationary at unique assigned chairs (`6–20` seats) beneath a **fixed cinematic centered camera** (`x = 0`, zero sway) framed via `computeCouncilCameraFraming(playerCount, aspect)`. Tuned `minVerticalDist * 0.7` so horizontal frustum rules govern narrower `4:3` framing (`fTablet.z >= fWide.z`) without clipping side seats.
3. **Human Controls & Server Authority:** Clients send only `{ type: 'movement:input', seq, dx, dz }`. Server derives `playerId` from the authenticated WS session, strips unexpected fields via Zod, enforces monotonic `seq`, clamps vectors to unit length, validates mode/phase/pause/alive state, applies smooth accel/decel + sliding collision, and broadcasts per-socket filtered updates.
4. **Zone Privacy Filtering:** Every `movement:snapshot` and `movement:delta` sent over WS is filtered per socket via `canViewerObserveActor`. Future restricted zones (`bedroom:<id>`, `ghost_realm`) never leak to unauthorized viewers or Display Mode.
5. **Phase-Transition Timing Fix:** Discovered during Stage 6D.1 verification that `onPhaseTransition()` did not sync `state.lastTickAtMs = now`, allowing a stale elapsed time to clamp to `dtSec = 0.5` on the first post-transition tick. Fixed in `server/movementManager.ts`.

---

## 4. Verification Results (Executed Locally)

| Check | Command | Result |
| --- | --- | --- |
| Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 245 test suites passed** (0 failed, 0 skipped) |
| TypeScript Check | `lint_applet` (`tsc --noEmit`) | **0 errors** |
| Applet Compilation | `compile_applet` | **Build succeeded** |
| Production Build | `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` `2.17s`, `server.js` `388.6kb`) |
| 2D Entry Bundle Check | Symbol scan on `dist/assets/index-Dvl8qDwd.js` | **Clean** — 0 matches for `WebGLRenderer`, `PerspectiveCamera`, `proceduralFoyer`, `VirtualJoystick`, `LandscapeOrientationGate`, `FOYER_OBSTACLES`, `lightingChoreography`, `buildManorWaypointGraph`, `MOVEMENT_ALLOWED_PHASES`, `applyMovementMessage`; only Vite's lazy preload path string `"assets/useHumanMovement-BPoNY8Iq.js"` appears |

**Chunk sizes:**
- `dist/assets/index-Dvl8qDwd.js`: `1,099.69 kB` (gzip `300.00 kB`)
- `dist/assets/Lobby3DPage-DTdXmYDZ.js`: `22.28 kB` (gzip `5.44 kB`)
- `dist/assets/Game3DPage-Dul8nZPj.js`: `39.53 kB` (gzip `9.68 kB`)
- `dist/assets/useHumanMovement-BPoNY8Iq.js` (shared lazy 3D chunk): `617.04 kB` (gzip `155.73 kB`)
- `server.js`: `388.6 kb`

**Known non-blocking warnings (pre-existing):**
- `vite.config.ts:81:40` `__dirname` native config loader notice.
- Vite `> 500 kB` chunk size advisory (lazy 3D chunk + main entry).
- `Stage 4 Privacy (2)` `activeElement$1.attachEvent is not a function` (React 19 + `jsdom`).
- `Stage 6B (4)` mock `.delete is not a function` (safely caught inside `persistRoom`).

---

## 5. Checks NOT RUN (Headless Container Boundary)

- **Real-device Android Chrome / iOS Safari / tablet WebGL QA** (touch joystick ergonomics, safe-area insets, `screen.orientation.lock('landscape')`, virtual keyboard interactions): **NOT RUN**.
- **Real GPU browser visual inspection** (Grand Foyer lighting, staircases, fireplace flames, Council Chamber framing across `6–20` seats): **NOT RUN**.
- **Live multi-client production Supabase PostgreSQL / Render / Vercel QA**: **NOT RUN**.

---

## 6. Known Limitations & Hard Stop

- `computeCouncilCameraFraming` and `proceduralFoyer` geometry are verified mathematically and structurally in unit tests; visual polish (material warmth, flame scale, camera elevation taste) should be reviewed in a real browser GPU session before final release.
- Vite auto-named the shared lazy chunk between `Lobby3DPage` and `Game3DPage` as `useHumanMovement-*.js`; runtime code remains completely absent from `index-*.js`.
- **HARD STOP:** Stage 7B is complete. Do **not** begin Stage 7C (private bedrooms / nightfall exploration) until explicitly approved by the project owner.
