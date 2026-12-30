# AFTER HOURS — Stage 7D-A: THE MANOR'S JUDGMENT Architecture Audit

- **Stage:** `7D-A` (Strictly Read-Only Architecture Audit)
- **Mode:** Inspection, Analysis, and Documentation ONLY
- **Prerequisites Verified:** Stages 7A, 7B (`245/245` tests), and 7C (`253/253` tests, `tsc --noEmit` 0 errors, `npm run build` green, `ZERO MATCHES (CLEAN)` 2D bundle)
- **Source Files Modified:** **NONE** (`src/`, `server/`, `game/`, `shared/`, `server.ts`, `tests/`, `supabase/`, and `package.json` are completely untouched)
- **Hard Stop:** Do **not** implement Stage 7D until explicitly approved by the project owner. Do **not** push, deploy, add SQL migrations, or add dependencies.

> **Epistemic Status Legend**
> - **`[VERIFIED]`** — Directly observed in the actual current source files during Stage 7D-A.
> - **`[GAP/MISSING]`** — Required for *THE MANOR'S JUDGMENT* but absent today.
> - **`[CONFLICT/RISK]`** — Verified interaction hazard or design clash that Stage 7D must resolve explicitly.
> - **`[PROPOSED]`** — Recommended Stage 7D design (not yet approved or implemented).
> - **`[UNKNOWN]`** — Cannot be verified inside this headless container (requires real GPU browser or live Supabase).

---

## 1. Executive Summary

The existing voting, anonymity (`Option A`), tie handling, role reveal, victory evaluation, and Stage 7B/7C multi-zone movement foundations are structurally strong and server-authoritative. Implementing **THE MANOR'S JUDGMENT** (5-second synchronized voting results reveal followed by the exiled participant physically standing up, leaving the Council Chamber, crossing the Grand Foyer, and walking out through the massive front entrance doors) is achievable **without** modifying `game/engine/stateMachine.ts` (`VICTORY_CHECK`), voting rules, role reveals, 2D gameplay, or the database schema.

However, direct source inspection uncovered **8 concrete technical findings** that Stage 7D must solve cleanly:

1. **Results Interval vs. `executionDurationSec` (`[CONFLICT/RISK]`):** `enterExecution()` sets `room.phaseDeadlineAt = now + room.settings.executionDurationSec * 1000` (default `12s`, clamped `[6, 45]`). There is no separate `5,000ms` results interval, and `Game3DPage.tsx:1568` holds `<VotingResultsModal open={state.phase === 'EXECUTION'} />` open for the **entire** `EXECUTION` phase—which would completely cover the exile cinematic.
2. **Stubby Non-Animated Front Doors (`[GAP/MISSING]`):** In `src/3d/proceduralFoyer.ts:368–371`, `frontDoorL` and `frontDoorR` are only **`0.9m` tall** (`BoxGeometry(1.9, 0.9, 0.18)` at `y = 0.45`), lack hinge groups and exterior night/mist backing, and are not exposed on `ProceduralFoyerHandle`.
3. **Overlapping Lancet Window & Static North Door (`[CONFLICT/RISK]`):** In `src/3d/proceduralManor.ts:266`, `windowAngles[0] = Math.PI` sits directly over `FoyerConnectionPassage` (`z = -10.25`), and `pDoor` (`L286`) is a single static slab rather than hinged double doors.
4. **Immediate `isAlive = false` & Seated Dead-Rig Lock (`[CONFLICT/RISK]`):** `enterExecution()` (`server/gameManager.ts:3537`) sets `victim.isAlive = false` immediately when voting closes. Both `MovementManager.onPhaseTransition()` (`L696–719`) and `CouncilCharacterManager.animateMovement()` (`L433–439`) immediately force `!isAlive` / `rig.isEliminated` avatars to remain locked seated in their Council chair.
5. **Two Separate Scene Roots & Fixed Camera (`[CONFLICT/RISK]`):** `manor` (Council Chamber) and `foyer` (Grand Foyer) are disjoint `THREE.Group` roots toggled by `.visible`. One single Council camera cannot physically view the separate Foyer's south front doors (`z = +8.7`), requiring **one scripted fixed cinematic scene cut** (zero player-relative rotation) between the Council Chamber departure and the Grand Foyer front-door exit.
6. **Pause Timer Tracking (`[CONFLICT/RISK]`):** `game/engine/pauseManager.ts` tracks only `pausedRemainingMs` (`phaseDeadlineAt`) and `pausedNightRemainingMs` (`nightStepDeadlineAt`). Pausing during the 5-second results interval or mid-exile needs dedicated remaining-stage preservation so resuming never skips results or desynchronizes the exile animation.
7. **Stage 7A `DEC-053` Superseded (`[VERIFIED]`):** Stage 7A flagged a potential conflict around `revealRoleOnElimination: true`. **Stage 7D-A explicitly mandates that role reveals remain enabled** for both voting elimination and night kills. `DEC-053` is formally superseded.
8. **Plurality vs. "Majority" Copy (`[VERIFIED]` minor note):** `game/engine/actionResolver.ts:440–498` awards elimination to the highest weighted vote count (**plurality** without requiring `> 50%`), whereas `VotingResultsModal.tsx:71` says *"received the majority verdict"*. Copy nuance only; voting logic must remain untouched.

---

## 2. Exact Files & Documentation Inspected

### Documentation Read
- `docs/dual-mode-architecture/STAGE7A_FULL_3D_MANOR_GAMEPLAY_ARCHITECTURE_AUDIT.md`
- `docs/dual-mode-architecture/STAGE7B_IMPLEMENTATION_REPORT.md`
- `docs/dual-mode-architecture/STAGE7C_IMPLEMENTATION_REPORT.md`
- `docs/coding-loop/STATE.md`
- `docs/coding-loop/DECISION_LOG.md`
- `docs/coding-loop/REGRESSION_LEDGER.md`

### Source Files Inspected Directly
- `server/gameManager.ts` — lines `1205–1240`, `2000–2085`, `2315–2420`, `2550–2610`, `2640–2735`, `2895–2960`, `3310–3395`, `3480–3670`, `3920–4027`
- `game/engine/actionResolver.ts` — lines `430–499` (`tallyVotes`)
- `game/engine/stateMachine.ts` — full file (`69` lines)
- `game/engine/pauseManager.ts` — full file (`164` lines)
- `game/narration/narratorTemplates.ts` — lines `300–360` (`buildExecutionNarration`)
- `game/roles/roleRegistry.ts` — grep-verified defaults (`L726`, `L730`)
- `shared/types.ts` — lines `325–350` (`VoteStatusDTO`, `VictorySummaryDTO`)
- `shared/manorMovement.ts` — lines `1–620`
- `server/movementManager.ts` — lines `1–260`, `620–1080`
- `server/persistence/supabaseStore.ts` — lines `350–372` + grep-verified `last_vote_summary` / `phase_deadline_at`
- `server.ts` — lines `425–525`, `1395–1430` + grep-verified WS handlers
- `src/services/realtime.ts` — lines `1–160`
- `src/services/audio.ts` — lines `815–865` (`playPhaseCue`)
- `src/services/audioRegistry.ts` — lines `140–170` (`EXECUTION` / `VICTORY_CHECK`)
- `src/3d/proceduralFoyer.ts` — lines `1–60`, `310–420`, `475–551`
- `src/3d/proceduralManor.ts` — lines `220–420`
- `src/3d/councilCharacters.ts` — lines `290–550`
- `src/3d/manorEngine.ts` — lines `580–860`
- `src/3d/lightingChoreography.ts` — lines `225–265`
- `src/3d/types.ts` — full file (`65` lines)
- `src/3d/sceneInput.ts` — full file (`33` lines)
- `src/components/voting/VotingResultsModal.tsx` — full file (`136` lines)
- `src/pages/Game3DPage.tsx` — lines `1555–1590` + grep-verified `EXECUTION`/`VotingResultsModal`
- `src/pages/GamePage.tsx` — lines `1358–1372` (read-only isolation check)

---

## 3. Audit of the Existing Voting System (`[VERIFIED]`)

| Lifecycle Step | File & Lines | Verified Current Behavior |
| --- | --- | --- |
| **Phase Initialization** | `server/gameManager.ts:3484–3495` (`enterVoting`) | Calls `assertTransition(phase, 'VOTING')`, sets `phaseDeadlineAt = null` (**untimed**), clears `room.votes`, `room.abandonedVoterIds`, and `room.lastVoteSummary`. |
| **Eligible Voter Calculation** | `server/gameManager.ts:2372–2377` (`getEligibleVoters`) | `Array.from(room.players.values()).filter((p) => p.isAlive && !abandoned.has(p.id))`. Includes living humans and living bots equally. |
| **Disconnect Abandonment** | `server/gameManager.ts:2390–2417` (`checkPlayerAbandonmentExpiry`) | During `VOTING` (unpaused), living **non-bot** disconnected humans past `playerDisconnectGraceMs` are added to `abandonedVoterIds`, then `checkVotingCompletion()` runs so deadlocks never occur. |
| **Immutable Ballot Storage** | `server/gameManager.ts:2321–2370` (`submitVote`) | Rejects Display (`403`), dead (`403`), paused (`409`), wrong phase (`400`), abandoned (`403`), duplicate/change (`409` — immutable single ballot), invalid/dead target (`400`), self-vote (`400`). Applies Mayor `voteWeight: 2` from `ROLE_REGISTRY`. |
| **Abstention Handling** | `server/gameManager.ts:2346`, `actionResolver.ts:453–455` | `targetId === null` stores a valid immutable ballot. In `tallyVotes()`, abstention adds `vote.weight` to `totalVotes` and `abstainCount` without entering `countsByTarget`. |
| **Bot Voting** | `server/gameManager.ts:2895–2941` (`processBots`) | Routes bots through the exact same `submitVote()` path with `buildBotObservation` + `decideBotAction` (`reasoningCtx`), bounded retry on `>=500`, permanent failure on validation rejection. |
| **Completion Detection** | `server/gameManager.ts:2379–2388` (`checkVotingCompletion`) | Called on every `submitVote()`, abandonment expiry, and every unpaused 500ms tick (`L2688`). Closes voting strictly when `eligible.every((p) => room.votes.has(p.id))`. |
| **Aggregate Tally & Plurality** | `game/engine/actionResolver.ts:440–498` (`tallyVotes`) | Sums weighted ballots per alive target. Picks highest `count` (**plurality**). `leaders.length === 0 || topCount === 0` → `eliminatedPlayerId: null, wasTie: false`. `leaders.length > 1` → `wasTie: true`, `eliminatedPlayerId: tieEliminatesNobody ? null : leaders[0]`. |
| **Tie Resolution** | `server/gameManager.ts:1229–1231, 3513` | `tieEliminatesNobody` is permanently forced `true`. Ties never eliminate anyone. |
| **Authoritative Decision Point** | `server/gameManager.ts:3497–3626` (`enterExecution`) | Single synchronous atomic server point: computes tally, snapshots `candidateResults` sorted `(votes DESC, seatIndex ASC)`, sets `victim.isAlive = false`, `eliminationReason = 'day_vote'`, `eliminatedDay`, `revealedRole`/`revealedFaction` (when `revealRoleOnElimination` is true), builds `room.lastVoteSummary`, updates Joker/Executioner objectives, pushes narration, and calls `this.emit(room)`. |
| **Ballot Privacy & DB Purge** | `server/gameManager.ts:3970–3988`, `supabaseStore.ts:357–366` | `buildClientState()` never exposes voter-to-target mappings. Once `EXECUTION` commits aggregate `last_vote_summary`, raw per-voter rows in Supabase `votes` are purged for `(session_id, day_number)`. |
| **Victory Evaluation & Next Phase** | `server/gameManager.ts:3628–3659` (`checkVictoryAfterExecution`) | Triggered when `now >= room.phaseDeadlineAt` in `tickRoom()` (`L2712–2714`). Asserts `EXECUTION -> VICTORY_CHECK`, evaluates victory (`GAME_OVER` if won), otherwise clears `lastVoteSummary`, increments `dayNumber`, asserts `VICTORY_CHECK -> NIGHT_INTRO`, and starts `nightIntroDurationSec`. |

---

## 4. Voting Results Presentation & `executionDurationSec` Analysis

### Current Behavior (`[VERIFIED]`)
- `game/roles/roleRegistry.ts:726` sets `executionDurationSec: 12` (clamped `[6, 45]` at `server/gameManager.ts:1219`).
- `enterExecution()` sets `room.phaseDeadlineAt = now + room.settings.executionDurationSec * 1000`.
- Both `GamePage.tsx:1363` (2D) and `Game3DPage.tsx:1568` (3D) render `<VotingResultsModal open={state.phase === 'EXECUTION'} />` for the **entire** duration of `EXECUTION`.
- `VotingResultsModal.tsx` already shows candidate names, avatars, aggregate votes, `Voted Out` verdict, `Revealed identity` (when enabled), `Total Ballots`, and `Abstentions`, with zero individual voter identities.

### Recommended Separation (Zero Modification to `executionDurationSec`) (`[PROPOSED]`)
1. Add a shared server-authoritative constant:
   ```ts
   export const VOTING_RESULTS_REVEAL_MS = 5_000;
   export const EXILE_CINEMATIC_MS = 10_000; // tuned within ~9–11s during Stage 7D
   ```
2. **Do NOT alter `executionDurationSec`**, its default (`12`), its clamp (`[6, 45]`), or its behavior in **2D mode** (`GamePage.tsx` stays untouched).
3. Keep `EXECUTION` as the single phase in `game/engine/stateMachine.ts` (preserving `EXECUTION -> VICTORY_CHECK`).
4. Add an optional, strictly public `judgment` descriptor on `ServerRoom` / `ClientGameState` (populated **only** during `EXECUTION` in `gameMode === '3d'`):
   - `eventId: string` (unique per day/execution — prevents duplicate replays!)
   - `stage: 'results' | 'exile'`
   - `resultsStartedAt: number`
   - `resultsEndsAt: number` (`resultsStartedAt + 5_000`)
   - `exileStartsAt: number | null` (`resultsEndsAt` when `eliminatedPlayerId !== null`, else `null`)
   - `exileEndsAt: number | null` (`exileStartsAt + EXILE_CINEMATIC_MS` when eliminated, else `null`)
   - `exilePlayerId: string | null` (public `playerId` only — zero role/faction/ballot fields!)
   - `exileDurationMs: number` (`0` for tie/no-elimination)
5. **3D `phaseDeadlineAt`:**
   - **Tie / no elimination (`eliminatedPlayerId === null`):** `phaseDeadlineAt = resultsEndsAt` (exact `5,000ms` total; never plays exile).
   - **Elimination (`eliminatedPlayerId !== null`):** `phaseDeadlineAt = exileEndsAt` (`5,000ms` results + `EXILE_CINEMATIC_MS` exile).
6. **UI Display in `Game3DPage.tsx`:**
   - Show `VotingResultsModal` strictly when `state.phase === 'EXECUTION' && judgment?.stage === 'results'` (with a display-only countdown synced to `resultsEndsAt - serverNow`, **no close/skip button** that ends the interval early).
   - When `serverNow >= resultsEndsAt` and `exilePlayerId !== null`, hide the modal cleanly so the full 3D manor exile cinematic plays unobstructed (with an optional subtle non-blurred verdict banner showing only public name + revealed role if enabled).
   - **Reconnect:** Restores exact `stage` and remaining countdown or mid-exile timeline position from `serverTime`, `resultsEndsAt`, `exileStartsAt`, and `exileEndsAt`.

---

## 5. *THE EXILE CINEMATIC* Architecture Audit

### A. Council Chamber (`[GAP/MISSING]` + `[CONFLICT/RISK]`)
- **Avatar Stand-Up:** Currently `CouncilCharacterManager.animateMovement()` (`councilCharacters.ts:433–439`) locks `rig.isEliminated` seated forever. In Stage 7D, when `judgment.stage === 'exile' && rig.playerId === judgment.exilePlayerId`, override the seated-dead lock for that single exiled rig so it smoothly transitions `seated -> standing -> walking`, while all other living participants remain seated (`rig.headGroup.rotation.y` may subtly track the exiled player's public direction).
- **Empty Chair:** `ChairRig` is already cleanly separated from `AvatarRig` (`councilCharacters.ts:308–314`), so when the exiled avatar stands and walks away, its chair stays naturally empty behind it!
- **North Passage Door Conflict (`src/3d/proceduralManor.ts:266, 276–291`):**
  - Currently `windowAngles = [Math.PI, Math.PI - PI/4, Math.PI + PI/4]` places a tall Gothic Lancet Window **directly on top of** `FoyerConnectionPassage` at angle `Math.PI` (`x = 0, z ≈ -10.3`).
  - `pDoor` (`L286`) is one static slab with no hinge pivot or returned handle.
  - **Fix for Stage 7D:** Shift/omit the rear-center lancet window behind `FoyerConnectionPassage` (e.g., use `[Math.PI - PI/4, Math.PI + PI/4]` or flank symmetrically) and replace `pDoor` with hinged left/right double doors (`passageDoorL`, `passageDoorR`) + dark passage threshold void exposed on `ProceduralManorHandle`.

### B. Manor Walkway (Council → Grand Foyer) (`[PROPOSED]`)
- **Unified Authoritative Path (Zero Teleportation):**
  - **Leg 1 (Council Chamber, e.g., `0%–42%` of `EXILE_CINEMATIC_MS`):** Stand from `(seatX, seatZ)` → step to `stand_i` (already in `councilGraph`) → walk along existing `councilGraph` promenade ring/aisle waypoints toward the north `FoyerConnectionPassage` threshold `(0, -9.8)` (never clipping through the table or seated chairs!).
  - **Clean Scripted Scene Cut (`~42%`):** Because Council (`manor`) and Foyer (`foyer`) are separate `THREE.Group` roots, cross-fade briefly (`~250ms` dark indigo mist veil) as the avatar clears the north passage archway, switching active visual zone to `'foyer'` at the matching north `foyer_passage` doorway `(0, -8.2)` — mirroring the exact doorway orientation between the two rooms.
  - **Leg 2 (Grand Foyer, `42%–88%`):** Walk straight south along the wide unobstructed central crimson runner from `foyer_passage (0, -8.2)` → `foyer_center (0, 0)` → `foyer_entry (0, 5.8)` → front entrance threshold `(0, 8.6)` → exterior clearance `(0, 10.2)` (all central aisle coordinates verified clear of `FOYER_OBSTACLES` in `shared/manorMovement.ts:287–310`!).

### C. Front Entrance Doors (`[GAP/MISSING]`)
- **Verified Defect in `src/3d/proceduralFoyer.ts:368–371`:**
  - `frontDoorL` is `BoxGeometry(1.9, 0.9, 0.18)` at `(-0.98, 0.45, -0.1)` and `frontDoorR` is `BoxGeometry(1.9, 0.9, 0.18)` at `(0.98, 0.45, -0.1)`. They are only **`0.9m` tall** (half the height of an avatar!), have no hinge pivots at `x = ±1.92`, no exterior doorway void/mist plane behind them, and are not exposed on `ProceduralFoyerHandle`.
- **Stage 7D Fix:**
  - Replace with massive full-height Gothic double doors (`~3.8m` tall, spanning `4.0m` wide between `entry_pillar_l`/`entry_pillar_r`), each wrapped in an outer hinge `THREE.Group` pivoted at `x = -1.92` and `x = +1.92` so `.rotation.y` swings them cleanly outward.
  - Add a deep midnight-blue exterior mist backdrop plane behind `z = FOYER_HALF_DEPTH + 0.1` so opening the doors reveals atmospheric fog rather than void clipping.
  - Expose `frontDoorHingeL`, `frontDoorHingeR` (and `setFrontDoorOpen(0..1)`) on `ProceduralFoyerHandle`, and similarly expose `passageDoorHingeL`, `passageDoorHingeR` (`setPassageDoorOpen(0..1)`) on `ProceduralManorHandle`.
  - Keep **0 extra lights** in Foyer (reuse existing `rimLight`/`hemiLight` and emissive mist tint).
  - Reuse existing `audioEngine` SFX bus for subtle procedural creak (door open) and solemn low thud (door close) — respecting mute & hidden-tab cleanup.
- **Note on Lobby Camera Sightline:** Raising the south doors in Foyer only blocks the camera if the Foyer camera sits *outside* `z > FOYER_HALF_DEPTH` (`8.8`). Current `manorEngine.ts:725` puts the Display Mode Foyer overview camera at `z = 12.8` (or `14.5` portrait) looking through the open south wall! Stage 7D should place the Foyer **lobby overview** slightly inside (`z ≈ 8.2`, higher elevation) or keep the tall doors open/semi-transparent only when viewed from behind during `LOBBY` — **or** place the tall exile doors on a clearly unobstructed side/keep them at full height with a dedicated interior exile camera at `(±2.2, 3.0, 2.2)` looking south at the doors. This is a critical visual check to resolve carefully in Stage 7D!

### D. After Exile (No Ghost Realm Yet)
- Server finishes `phaseDeadlineAt` (`exileEndsAt`) and calls `checkVictoryAfterExecution(room, now)` (`gameManager.ts:3628–3659`).
- Eliminated player already carries `isAlive: false`, `eliminationReason: 'day_vote'`, `eliminatedDay`, and `revealedRole`/`revealedFaction` (when `revealRoleOnElimination` is enabled).
- Victory evaluation runs unchanged (`GAME_OVER` or next `NIGHT_INTRO`).
- Ghost Realm transfer is **explicitly deferred to Stage 7E**.

---

## 6. Tie & No-Elimination Cases (`[VERIFIED]` + `[PROPOSED]`)

- `tallyVotes()` returns `eliminatedPlayerId: null` with `wasTie: true` on ties or `wasTie: false` when everyone abstains.
- `server/gameManager.ts:3513` hardcodes `tieEliminatesNobody: true`.
- Under Stage 7D:
  - `judgment` emits `{ stage: 'results', exilePlayerId: null, exileStartsAt: null, exileEndsAt: null, exileDurationMs: 0 }`.
  - `phaseDeadlineAt = phaseStartedAt + 5_000` (exact 5-second results interval).
  - Zero exile cinematic plays; zero actors stand or move; zero `isAlive` statuses change.
  - When `now >= phaseDeadlineAt`, `checkVictoryAfterExecution()` proceeds identically to today (`VICTORY_CHECK -> NIGHT_INTRO | GAME_OVER`).

---

## 7. Role Reveal Preservation (`[VERIFIED]`)

Per Stage 7D-A mandate, **role reveals remain enabled everywhere**:
- `game/roles/roleRegistry.ts:730`: `revealRoleOnElimination: true` (untouched).
- `server/gameManager.ts:3540–3552`: sets `victim.revealedRole`, `victim.revealedFaction`, `lastVoteSummary.revealedRoleName`, and `lastVoteSummary.revealedFaction` (untouched).
- `server/gameManager.ts:3384–3387` & `game/engine/actionResolver.ts:263–264, 301–302`: night kill role reveals (untouched).
- `src/components/voting/VotingResultsModal.tsx:78–82`: displays `Revealed identity: {tally.revealedRoleName}` (untouched).
- `game/narration/narratorTemplates.ts:336–340`: narrates `Revealed identity: ${eliminated.revealedRoleName}.` (untouched).
- **Superseded:** Stage 7A `DEC-053` recommendation to disable `revealRoleOnElimination` in 3D mode is formally superseded by Stage 7D-A.

---

## 8. Fixed Cinematic Camera Plan (`[PROPOSED]`)

**Principle:** Strictly **no player-relative camera rotation** anywhere during `VOTING` or `EXECUTION`.

| Sub-Stage | Active Scene | Camera Behavior | Mobile Landscape / Tablet / Desktop |
| --- | --- | --- | --- |
| **5s Voting Results** | Council Chamber (`manor`) | Fixed elevated `computeCouncilCameraFraming(players.length, aspect)` (`x = 0`, zero sway). | Already verified across `16:9`, `4:3`, and portrait. |
| **Exile Leg 1 (Stand + Council Walk)** | Council Chamber (`manor`) | Fixed elevated Council framing — optionally gentle eased tilt toward north `FoyerConnectionPassage` (no user input, stays at `x = 0`, keeps all seated guests in frame). | All `6–20` seated chairs remain visible while the exiled player walks away toward the north doors. |
| **Scene Cut (`~42%`)** | Brief `250ms` indigo dissolve | Smooth non-flashing cross-fade covering the room transition. | Honors `prefers-reduced-motion: reduce` (instant clean cut). |
| **Exile Leg 2 (Foyer Walk + Front Doors + Exit + Close)** | Grand Foyer (`foyer`) | **Fixed interior cinematic threshold camera** placed north-center inside the Foyer (e.g., `(0, 3.6, 0.8)` looking south at `(0, 1.5, 8.8)`), framing the crimson runner, flanking pilasters, massive opening doors, exterior mist, and closing doors. | Zero clipping against outer walls; symmetric composition works cleanly on `16:9`, `4:3`, and narrow mobile landscape. |

*(Single fixed Council camera alone is **insufficient** because the Foyer's front entrance doors live inside a separate `THREE.Group` toggled off during Council view. One clean scripted cut to a fixed Foyer threshold camera satisfies both fixed-camera stability and the full physical manor exit.)*

---

## 9. Server Authority & Security (`[PROPOSED]`)

| Responsibility | Authority | Guard |
| --- | --- | --- |
| Final vote tally, plurality, tie, elimination | **Server only** (`enterExecution`) | Single atomic execution; clients never send outcome. |
| `resultsEndsAt` (`+5,000ms`), `exileStartsAt`, `exileEndsAt` | **Server only** | Stored on `ServerRoom`; clients only render display countdown & interpolation progress. |
| Skipping results or forging cinematic completion | **Rejected** | No client WS/HTTP endpoint exists or will be added for skipping results or completing exile! |
| Exile path & coordinates | **Server / deterministic shared timeline** | Both server `MovementManager` and client `ManorEngine` derive the exiled actor's pose & position from the exact same `shared/manorMovement.ts` deterministic path + server-stamped `exileProgress = clamp((now - exileStartsAt) / EXILE_CINEMATIC_MS, 0, 1)`. Zero arbitrary client coordinates accepted! |
| `isAlive = false` & `revealedRole` | **Server only** | Committed atomically in `enterExecution()`. Ghost chat write gate can optionally wait until `now >= exileEndsAt` in 3D mode (or remain immediately active — recommended decision noted below). |
| Hung/failed client animation | **Never blocks match** | Server advances strictly by `now >= phaseDeadlineAt` inside the existing 500ms `tickRoom()` loop—zero client ACKs awaited! |

---

## 10. Multiplayer Synchronization & Reconnect (`[PROPOSED]`)

- **Single Shared Source of Truth:**
  - `judgment` lives on `ClientGameState` (strictly public fields: `eventId`, `stage`, `resultsStartedAt`, `resultsEndsAt`, `exileStartsAt`, `exileEndsAt`, `exileDurationMs`, `exilePlayerId`) — **zero DB writes per animation frame**.
  - On WS push or reconnect, every client computes `serverNow = Date.now() + clockOffsetMs` (already synchronized via `state.serverTime`).
  - **Duplicate events** with the same `eventId` are idempotent and never restart the animation or replay door SFX (`lastPlayedExileEventId` ref on client).
  - **Mid-exile reconnect / late observer / Display Mode:** Immediately seeks to `clamp((serverNow - exileStartsAt) / exileDurationMs, 0, 1)` along the deterministic path, setting door openness and camera leg immediately with zero catch-up lag or desync.
  - **Zero hidden leaks:** `Display Mode`, living players, bots, and ghosts all observe the exact same public exile descriptor (zero secret ballots or non-revealed data).
  - **Movement WS (`movement:delta`):** Continues honoring Stage 7B `canViewerObserveActor`. Public `'council'`/`'foyer'` exile positions are visible to authenticated room sockets; private `'bedroom:*'` and `'ghost_realm'` remain strictly isolated.

---

## 11. Pause, Disconnect & Failure Handling (`[PROPOSED]`)

| Edge Case | Deterministic Recovery Behavior |
| --- | --- |
| **Pause during 5s results interval** | Freeze `resultsRemainingMs`, `exileStartsAt` offset, and `phaseDeadlineAt`. On resume (honoring existing `canPlayerResume` host/initiator ownership!), shift `resultsEndsAt`, `exileStartsAt`, `exileEndsAt`, and `phaseDeadlineAt` forward identically by the paused duration. |
| **Pause during exile cinematic** | Freeze `exileRemainingMs` and `exileProgress`. `ManorEngine` freezes avatar walk, door angle, and flames (`motionActive = false` already respects `isPaused`!). Resume picks up cleanly at exact frozen progress with zero teleport. |
| **Eliminated participant disconnects** | Exile cinematic plays to completion on all other clients and server advances normally to `VICTORY_CHECK`. |
| **Host disconnects** | Existing `checkHostGraceExpiry()` handles host transfer without altering voting/exile timers. |
| **Eliminated participant or observer reconnects** | Receives current `ClientGameState.judgment` + `serverTime` and snaps cleanly to live `stage`/`progress`. |
| **3D scene fails to load / WebGL `context_lost`** | Client shows existing fallback canvas/HUD; narration & verdict remain readable; server advances on schedule without waiting for WebGL. |
| **Client animation takes too long / backgrounded tab** | Server `tickRoom()` advances strictly on `now >= phaseDeadlineAt`; returning tab immediately reconciles to live phase. |
| **Room shuts down / restarts to lobby** | `restartToLobby()` clears `room.judgment`, `room.lastVoteSummary`, and resets door hinges & `MovementManager` state cleanly. |

**Recommendation on `isAlive` Timing vs. Ghost Chat:**
- Keep `victim.isAlive = false` committed atomically inside `enterExecution()` (safest for crash recovery, persistence purge, victory evaluation, and zero duplicate-death bugs!).
- Add an explicit `activeExile` override in `MovementManager` and `CouncilCharacterManager` so the exiled rig stands and walks out instead of locking seated until `exileEndsAt`.
- Document clearly whether Ghost Chat opens immediately at `enterExecution` (existing behavior) or waits until `now >= exileEndsAt` (optional minor polish; recommended to keep immediate existing behavior unless human requests otherwise so chat tests stay 100% preserved).

---

## 12. Bot Compatibility (`[VERIFIED]` + `[PROPOSED]`)

- Bots already participate as full real players in `getEligibleVoters()`, `submitVote()`, `tallyVotes()`, `enterExecution()`, `revealedRole`, `isAlive`, and `MovementManager`.
- **Bot exile:** Uses the exact same `judgment` payload, Council stand-up, north passage exit, Foyer front-door walk, and door close sequence — zero bot-only code path.
- **Bot cleanup & archive protection:** Existing `removeBot()`, `cleanupRoom()`, and permanent `isQaBotMatch` archive/match-history exclusions (`server/gameManager.ts:527, 664, 4018`) remain completely untouched.

---

## 13. Server-Authoritative Timing Sequence (`[PROPOSED]`)

```
1. VOTING active (phaseDeadlineAt = null; untimed, immutable ballots)
2. All eligible living non-abandoned voters submit/abstain (or disconnect grace expires)
3. checkVotingCompletion() triggers enterExecution(room, now)
4. Server atomically calculates tally, sets victim.isAlive = false (if eliminated),
   applies revealRoleOnElimination, commits lastVoteSummary, purges raw vote rows,
   evaluates Joker/Executioner progress
5. [3D] stage = 'results': resultsEndsAt = now + 5_000 (5s exact)
   - Tie / no elimination: phaseDeadlineAt = resultsEndsAt  → step 14
   - Elimination:          exileStartsAt = resultsEndsAt,
                           exileEndsAt   = resultsEndsAt + EXILE_CINEMATIC_MS (10_000ms),
                           phaseDeadlineAt = exileEndsAt
6. 5,000ms results interval completes (no client skip allowed)
7. If no elimination → skip exile, advance to VICTORY_CHECK
8. If elimination → stage = 'exile' (server tick emits stage transition once)
9.  [0%–12%]  Exiled rig stands from assigned chair; other living stay seated
10. [12%–42%] Exiled rig walks valid Council aisle path to north passage doors; passage doors open
    [42%]     Scripted ~250ms mist cross-fade cut to fixed Foyer threshold camera
11. [42%–68%] Exiled rig walks central Foyer runner toward front entrance; front doors open
12. [68%–86%] Exiled rig clears doorway into exterior mist and fades out
13. [86%–100%] Massive front doors close (with solemn thud SFX)
14. Server tick hits now >= phaseDeadlineAt → checkVictoryAfterExecution(room, now)
15. VICTORY_CHECK → GAME_OVER (if won) or NIGHT_INTRO (dayNumber += 1)
```

*(2D rooms keep `phaseDeadlineAt = now + room.settings.executionDurationSec * 1000` and skip steps 8–13 entirely.)*

---

## 14. Comprehensive Automated Test Plan (32+ Scenarios)

### Voting
1. Voting remains untimed (`phaseDeadlineAt === null`) while `>= 1` eligible voter hasn't voted.
2. Voting closes strictly after the last eligible voter submits/abstains (including disconnect abandonment grace expiry).
3. Bots vote through the identical `submitVote()` pipeline and are included in `getEligibleVoters()`.
4. Ballots remain strictly immutable (`409` on repeat/change).
5. Aggregate vote counts reflect Mayor `2x` weight, abstentions, and `0`-vote living candidates.
6. Individual voter identities remain completely private across `ClientGameState`, `VoteStatusDTO`, WS frames, Display Mode, and bots (and raw rows are purged after `EXECUTION`).
7. Ties never eliminate anyone (`wasTie: true`, `eliminatedPlayerId: null`).
8. All-abstain / no valid elimination produces `eliminatedPlayerId: null`, `wasTie: false`, and no exile.

### Results Interval
9. Results begin strictly after server-side voting completion (`enterExecution`).
10. Results display aggregate candidate counts and final verdict outcome.
11. Role reveals remain intact when `revealRoleOnElimination` is true (both voting and night kill).
12. Five-second results interval (`5_000ms`) is strictly separate from `executionDurationSec` (default `12s` preserved) and 2D behavior remains unchanged.
13. Clients cannot skip or shorten the 5-second results interval.
14. Reconnect mid-results restores exact remaining countdown without resetting.

### Exile Cinematic
15. Only the server-selected `eliminatedPlayerId` is exiled (`exilePlayerId`).
16. Only the exiled rig stands up; all other living participants stay seated; chair stays empty behind exiled rig.
17. Deterministic shared exile path clears all Council table/seat obstacles and all `FOYER_OBSTACLES`.
18. Character interpolates smoothly with zero position teleportation inside a zone.
19. Both north Council passage doors and massive south Foyer front doors open and close at exact timeline windows (`0 → 1 → 0`).
20. Cinematic cannot alter `lastVoteSummary`, `eliminatedPlayerId`, or `isAlive`.
21. Forged client WS/HTTP frames cannot trigger, skip, or complete exile.
22. Duplicate `eventId` updates do not restart the exile animation or double-play door SFX.
23. Server advances cleanly on `now >= phaseDeadlineAt` even when clients fail WebGL or drop frames.
24. Exiled player or host disconnect does not permanently block the match.
25. Pause mid-results and mid-exile freezes both remaining timers and coordinates; resume shifts deadlines cleanly with zero jump.

### Regression & Isolation
26. Role reveal behavior remains intact across voting elimination and night kills.
27. Night kill resolution (`resolveNight`, Night 1 Truce, Doctor, Bodyguard) remains intact.
28. Existing voting rules (self-vote `400`, dead-vote `403`, Display `403`, pause `409`) remain intact.
29. Bot elimination runs the identical exile sequence, cleans up cleanly, and preserves `isQaBotMatch` archive exclusion.
30. Stage 7B zone privacy filtering (`canViewerObserveActor`) remains intact.
31. Stage 7C bedrooms (`NIGHT_INTRO` / `NIGHT_ACTIONS`) and 3D 10-second cutoff remain intact.
32. Existing 2D gameplay (`GamePage.tsx`, `LobbyPage.tsx`) remains unchanged and 2D entry bundle retains `ZERO MATCHES` for Three.js/exile/door code.
33. Repeated Day→Vote→Exile→Night→Vote cycles leak zero listeners, door handles, or room state.

---

## 15. Recommended Staged Implementation Plan for Stage 7D

1. **Shared Types & Deterministic Exile Path (`shared/types.ts`, `shared/manorMovement.ts`):**
   - Add `VOTING_RESULTS_REVEAL_MS = 5_000`, `EXILE_CINEMATIC_MS = 10_000`, optional `JudgmentStateDTO` on `ClientGameState`, and pure `evaluateExileTimeline(progress, seatTransform)` returning Council/Foyer position, yaw, pose, active visual zone, and door openness `[0..1]`.
2. **Server Timing, Pause & Authority (`game/engine/pauseManager.ts`, `server/gameManager.ts`, `server/movementManager.ts`):**
   - Preserve `executionDurationSec` untouched for 2D.
   - Add `judgment` lifecycle on 3D `EXECUTION` (`5s` results → optional `10s` exile → `VICTORY_CHECK`).
   - Support pause/resume shifting for `resultsEndsAt`, `exileStartsAt`, `exileEndsAt`, and `phaseDeadlineAt`.
   - Allow active exiled actor override inside `MovementManager` (zero arbitrary client inputs; clear on `restartToLobby` / next phase).
   - No new WS client-to-server endpoints; no new DB migrations (reuse existing `rooms` snapshot / ephemeral live fields; persist `judgment` safely inside optional snapshot fields only if desired for server-restart survival).
3. **3D Doors & Geometry (`src/3d/proceduralManor.ts`, `src/3d/proceduralFoyer.ts`):**
   - Resolve `windowAngles[0] = Math.PI` overlap with `FoyerConnectionPassage`; convert `pDoor` to hinged double doors exposed via `setPassageDoorOpen(0..1)`.
   - Upgrade Foyer `frontDoorL`/`frontDoorR` from `0.9m` to full-height massive Gothic hinged double doors + exterior mist backdrop exposed via `setFrontDoorOpen(0..1)`, verifying Lobby overview camera placement inside `z < FOYER_HALF_DEPTH` (or unobstructed framing).
4. **3D Exile Animation, Camera Cut & Audio (`src/3d/councilCharacters.ts`, `src/3d/manorEngine.ts`, `src/services/audio.ts`):**
   - Override `rig.isEliminated` seated lock for `activeExilePlayerId` so it stands, turns, walks, and exits cleanly.
   - Add scripted fixed cinematic cut (Council north departure → brief mist dissolve → fixed interior Foyer threshold camera looking south at the massive doors), honoring `prefers-reduced-motion: reduce`.
   - Add lightweight procedural door-creak & solemn thud cues on `audioEngine` reusing existing mute/hidden-tab cleanup.
5. **3D UI (`src/components/voting/VotingResultsModal.tsx`, `src/pages/Game3DPage.tsx`):**
   - Add optional non-blur countdown footer prop for 3D's 5-second results interval (leaving 2D `GamePage.tsx` untouched).
   - Close/hide `VotingResultsModal` strictly when `judgment.stage === 'exile'` so the exile cinematic is unobstructed; show subtle non-blurred verdict banner.
   - Deduplicate replay via `eventId`.
6. **Tests & Verification (`tests/stage7dTheManorsJudgment.test.ts`):**
   - Implement all 33 scenarios above, run `npm test`, `npm run build`, 2D bundle isolation scan, `compile_applet`, and `lint_applet`.

### Dependencies & Risks
- **New dependencies:** **None** (zero external AI APIs, zero paid deps, zero SQL migrations).
- **Performance:** Zero extra lights, zero `backdrop-blur`, zero per-frame React state updates or DB writes; `setFrontDoorOpen`/`setPassageDoorOpen` mutate existing `rotation.y` in place.
- **Key Risks to Watch:** Foyer Lobby overview camera sightline once south doors are raised to full height; pause/resume mid-exile exact alignment; ensuring `isAlive = false` + `activeExile` never leaves a ghost actor stuck standing after `EXECUTION`.

---

## 16. Manual QA Requirements (Post-Stage 7D Implementation)

- Real-device Android Chrome / iOS Safari / `4:3` tablet landscape visual framing of Council departure AND Foyer threshold front-door exit.
- Visual check of Foyer **Lobby** camera once south entrance doors are full height.
- Live multi-client test: verify all living humans, bots, Display Mode, and eliminated spectators observe synchronized 5s reveal, stand-up, door opening, exit, and door closing.
- Reconnect mid-5s-reveal and mid-exile on mobile network throttling.
- Audio check of door creak/thud SFX volume balance, mute toggle, and hidden-tab silence.
- Verify 2D rooms still behave identically.

---

## 17. Strict Read-Only Confirmation & Hard Stop

- **Application source files modified:** **NONE** (`0` files changed in `src/`, `server/`, `game/`, `shared/`, `server.ts`, `tests/`, `supabase/`, `package.json`).
- **Tests / Build:** Not re-run (read-only audit turn; last verified baseline remains Stage 7C: `253/253` suites passing, `tsc --noEmit` 0 errors, `npm run build` green, `ZERO MATCHES (CLEAN)` 2D bundle).
- **Stage 7D implementation started:** **NO.**
- **HARD STOP:** Awaiting explicit human approval before implementing Stage 7D.
