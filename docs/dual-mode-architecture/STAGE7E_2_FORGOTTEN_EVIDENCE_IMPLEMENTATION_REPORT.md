# Stage 7E-2 Implementation Report — *THE FORGOTTEN EVIDENCE*

## Scope & Status
- **Status:** Complete (verified locally in headless environment)
- **Prerequisite:** Stage 7E-1 Ghost Realm Foundation (`264/264` baseline)
- **SQL Migrations / Schema Changes:** None (zero-migration JSONB persistence inside `rooms.settings._ghost_evidence_state`, stripped from all public payloads)
- **2D Mode:** Untouched (`buildClientState` returns `forgottenEvidence: null` in 2D)

## What Was Implemented
1. **Shared Pure Contract (`shared/ghostEvidence.ts`)**
   - 5 faction-neutral Ghost task categories: `restore`, `manuscript`, `symbols`, `memories`, `puzzles`.
   - 5 shrine stations aligned 1:1 with `GHOST_REALM_OBSTACLES` and `GHOST_REALM_WAYPOINTS` (adjusted `station_manuscript`, `station_sigil`, and `station_memory` anchors in front of monuments so zero obstacle overlap occurs):
     - `station_manuscript` (`restore`): `(0, -5.75)`, waypoint `ghost_north_arc`, radius `2.95m`
     - `station_sigil` (`manuscript`): `(-6.35, 0)`, waypoint `ghost_outer_w`, radius `2.95m`
     - `station_reliquary` (`symbols`): `(0, 0)`, waypoint `ghost_south`, radius `3.65m`
     - `station_memory` (`memories`): `(6.35, 0)`, waypoint `ghost_outer_e`, radius `2.95m`
     - `station_lantern` (`puzzles`): `(0, 6.55)`, waypoint `ghost_south_deep`, radius `2.95m`
   - Player-scaled quota (`computeEvidenceQuota(N)` for `6–20` players), `MAX_EVIDENCE_CLUES = 3`, `GHOST_TASK_COOLDOWN_MS = 4000`, `GHOST_TASK_MIN_DWELL_MS = 1800`.
   - Deterministic seeded PRNG challenge generator (`generateGhostTaskChallenge`) and strict integer verifier (`verifyGhostTaskAnswer`).
2. **Server Authority (`server/ghostEvidenceManager.ts`, `server/gameManager.ts`, `server.ts`, `server/movementManager.ts`)**
   - Equal task eligibility and difficulty across former factions.
   - Human ghosts (`POST /api/game/ghost-task` & WS `ghost:task_submit`) and eliminated bots (`processGhostBots` using `setGhostBotTargetWaypoint` BFS routing) validate through the exact same `submitGhostTaskAction()` pipeline.
   - Guards: 3D-only, authenticated non-Display, `!isAlive`, active phase, not paused, not actively exiling, idempotency replay protection, task ownership, `matchId`, assigned status, personal/shared caps, `ghost_realm` zone, Euclidean proximity, dwell time, cooldown, and exact integer answer check.
   - Pause/resume shifts task dwell and cooldown timers cleanly via `shiftGhostEvidenceTimersOnResume`.
   - `synthesizeTruthfulClue()` (exported for direct verification) unlocks truthful settled night-ledger facts / aggregate tallies only, never names living players or hidden roles, and applies the aggregate-inference guard (`deadCount >= 2` when `!revealRoleOnElimination`).
   - Clean resets on `startMatch()` and `restartToLobby()`.
3. **Zero-Migration Persistence (`server/persistence/repository.ts`, `server/persistence/supabaseStore.ts`)**
   - Stores `_ghost_evidence_state` inside `rooms.settings` JSONB (skipped in `LOBBY`), restores `ghostEvidenceState` in `loadActiveRoomSnapshots()`, and strips `_ghost_evidence_state` from `cleanSettings` and `ClientGameState.settings`.
4. **Client API & Types (`shared/types.ts`, `src/services/gameApi.ts`)**
   - Optional `forgottenEvidence?: ForgottenEvidenceClientDTO | null` on `ClientGameState`.
   - Living players and Display Mode receive `unlockedClues[]` only; ghosts also receive `ghostProgress`.
   - Added `gameApi.submitGhostTask()`.

## Local Verification
- `npm test`: **All 271/271 test suites passed** (including new Stage 7E-2/7E-3/7F suite).
- `tsc --noEmit` / `lint_applet`: **0 errors**.
- `npm run build` / `compile_applet`: **Passed**.
- 2D entry bundle check (`dist/assets/index-CY4x1GWA.js`): **`CLEAN_2D_BUNDLE`** (0 matches).
- Secret scan (`src/`): **`SECRET_CHECK_CLEAN`**.

## Not Run in This Environment
- Live multi-device WebSocket gameplay, hosted Supabase PostgreSQL round-trip, and physical browser testing.
