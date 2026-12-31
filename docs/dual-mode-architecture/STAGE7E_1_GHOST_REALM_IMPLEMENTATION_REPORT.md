# AFTER HOURS — Stage 7E-1 Implementation Report
## Ghost Realm Foundation & Server-Authoritative Zone Isolation

**Stage:** `7E-1` (strictly limited scope — zero Stage 7E-2 / 7E-3 tasks, shrines, progress gauges, or clues)
**Status:** **COMPLETE (verified locally)**
**Hard Stop:** Halted cleanly after Stage 7E-1; Stage 7E-2 and Stage 7E-3 remain unstarted pending approval.

---

## 1. Objective & Scope Delivered
- **Server-authoritative Ghost Realm zone & strict bidirectional isolation:**
  - `shared/manorMovement.ts`: Ghost Realm walkable bounds, obstacles, waypoints, spawn ring (`computeGhostSpawnPosition`), `clampAndSlideGhostRealmStep`, `isValidGhostRealmPosition`, `getSceneZoneForPhase`, and strict bidirectional `canViewerObserveActor()`:
    - Living viewers observe living public zones (`foyer` / `council`) and their own private bedroom only — never `ghost_realm` or other players' bedrooms.
    - Display Mode observes public `foyer` / `council` only — never `ghost_realm` or bedrooms.
    - Unauthenticated viewers observe nothing.
    - Eliminated ghosts (outside `LOBBY` / `GAME_OVER` and active Stage 7D self-exile) observe `ghost_realm` only — never `foyer`, `council`, or any bedroom.
    - Actively exiling ghosts during Stage 7D `EXECUTION` temporarily observe the public exile path only (`foyer` / `council`), never `ghost_realm`.
  - `server/movementManager.ts`: Integrated `ghost_realm` waypoint graph, human ghost roaming + collision clamping, bot ghost wandering, pause/resume freezing without teleporting, Dawn entry for night-kill victims, and post-Exile handoff after Stage 7D (`EXECUTION -> VICTORY_CHECK -> NIGHT_INTRO`).
  - `server/gameManager.ts` & `server.ts`: Zone-filtered movement snapshots/deltas, Ghost Realm entry membership tracking (`ghostEnteredPlayerIds`, `ghostEnteredMatchId`), `restartToLobby()` reset, and safe WS zone push updates.
- **Zero-migration JSONB persistence (membership only, zero coordinates):**
  - `server/persistence/repository.ts` & `server/persistence/supabaseStore.ts`: Persisted `ghostRealmState: { matchId, ghostPlayerIds }` under internal `rooms.settings._ghost_realm_state` (unconditionally stripped from public settings on save/load/hydration). Zero SQL migrations and zero continuous `x/z/yaw` coordinates stored.
  - **Bug caught & fixed during Stage 7E-1 verification:** `SupabasePersistenceStore.loadActiveRoomSnapshots()` parsed `ghostRealmState` and scrubbed `_ghost_realm_state` from `cleanSettings`, but omitted `...(ghostRealmState ? { ghostRealmState } : {})` from `snapshots.push(...)`. Fixed in `server/persistence/supabaseStore.ts` and covered by the round-trip mock test in `tests/stage7e1GhostRealmFoundation.test.ts`.
- **Procedural 3D Ghost Realm, spectral avatars & lighting:**
  - `src/3d/proceduralGhostRealm.ts`: Procedural Moonlit Cloister Sanctuary (`2–4` real-time lights, zero Stage 7E-2 shrine/evidence/clue meshes).
  - `src/3d/lightingChoreography.ts`: `resolveZoneLightingPreset('ghost_realm', ...)` moonlit palette with fog.
  - `src/3d/councilCharacters.ts`: Uniform neutral translucent spectral cloak/head materials shared identically across all ghosts regardless of revealed role/faction (zero role/faction/hue cues), static float height (`0.14`) under `prefers-reduced-motion: reduce`, hidden `chairsRoot` and living players inside Ghost Realm, and clean restoration outside Ghost Realm.
  - `src/3d/manorEngine.ts`: Zone switching between `foyer`, `council`, `bedroom`, and `ghost_realm` with clean visibility toggling and disposal.
- **Client movement cache quarantine & 3D HUD controls:**
  - `src/services/movementCache.ts` & `src/App.tsx`: Strict cross-zone quarantine in `mergeMovementMessageIntoSnapshot` and stale snapshot clearing across living ↔ ghost transitions.
  - `src/pages/Game3DPage.tsx`: Ghost Realm status messaging and `VirtualJoystick` (`data-virtual-joystick="true"`) + WASD/Arrow movement enabled strictly for unpaused non-exiling ghosts in Ghost Realm, unmounted when paused or actively exiling, with zero `backdrop-blur` and zero Stage 7E-2 evidence UI.

---

## 2. Preserved Invariants
- `game/engine/stateMachine.ts` and `VICTORY_CHECK` transitions untouched.
- Voting rules, untimed ballots, Option A anonymity, night action resolution, and `revealRoleOnElimination` untouched.
- Stage 7D timing (`5,000ms` verdict + `10,000ms` exile = `15,000ms`; ties `5,000ms` only) preserved; existing ghosts stay isolated during Exile.
- 2D mode (`src/pages/GamePage.tsx`, `src/pages/LobbyPage.tsx`, `dist/assets/index-*.js`) untouched with zero Three.js / Ghost Realm runtime imports.
- Zero SQL migrations, zero new npm dependencies, zero external AI APIs, zero privileged keys in client code.

---

## 3. Defects Caught & Fixed During Final Verification
1. `server/persistence/supabaseStore.ts`: Added missing `...(ghostRealmState ? { ghostRealmState } : {})` to `loadActiveRoomSnapshots()` return payload so cold recovery restores Ghost Realm membership from Supabase.
2. `server/gameManager.ts`: Fixed strict TypeScript cast for `snapshot.settings` in `hydrateRoom()` (`as unknown as Record<string, unknown>`).
3. `tests/stage7e1GhostRealmFoundation.test.ts`: Aligned test helper API calls (`joinRoom({ roomCode })`, `submitNightAction`, `buildClientState(room, player, isDisplayMode)`, `sendChatMessage(session, { channel, body, now })`, `flushPendingWrites`, `recoverFromPersistence`, `pauseGame`/`resumeGame`, `CouncilCharacterManager.updatePlayers`/`animateIdle`/`getAvatarRigs`, `VirtualJoystick` `data-virtual-joystick="true"`, strict fixture types) and added `forceDeterministicNightKill` so tests are immune to random role assignment or bot Doctor protection.

---

## 4. Verification Gates (Freshly Executed)
- `npm test` (`tsx tests/runAllTests.ts`): **All 264 test suites passed** (0 failed, including all 5 Stage 7E-1 suites).
- `npm run lint` / `lint_applet` (`tsc --noEmit`): **0 errors**.
- `npm run build` (`vite build` + `esbuild server.ts`) & `compile_applet`: **Build succeeded** (`dist/` `2.36s`; `index-Dbhe_GbP.js` `1,101.55 kB`, lazy chunks `Lobby3DPage-CHxzBgLg.js` `22.29 kB`, `Game3DPage-DIG858_n.js` `49.16 kB`, `useHumanMovement-C99VR7vo.js` `652.06 kB`; `server.js` `442.8kb`).
- 2D entry bundle check (`dist/assets/index-*.js`): **`CLEAN_2D_BUNDLE`** (zero `proceduralGhostRealm`, `GhostRealm`, `ManorEngine`, or `WebGLRenderer`).
- Live browser WebGL / mobile GPU FPS / multi-device WS / live production Supabase QA: **NOT RUN** (headless container only).
