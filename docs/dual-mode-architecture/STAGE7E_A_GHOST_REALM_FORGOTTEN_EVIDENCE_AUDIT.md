# AFTER HOURS — Stage 7E-A: THE FORGOTTEN EVIDENCE (Ghost Realm Architecture Audit)

- **Stage:** `7E-A` (Strictly Read-Only Architecture Audit)
- **Mode:** Inspection, Analysis, and Documentation ONLY
- **Prerequisites Verified:** Stages 7A, 7B (`245/245` tests), 7C (`253/253` tests), 7D-A (read-only audit), and 7D (*THE MANOR'S JUDGMENT*, `259/259` test suites passed, `tsc --noEmit` 0 errors, `npm run build` green, `ZERO_MATCHES` 2D entry bundle isolation)
- **Source Files Modified:** **NONE** (`src/`, `server/`, `game/`, `shared/`, `server.ts`, `tests/`, `supabase/`, and `package.json` remain 100% untouched)
- **Hard Stop:** Do **not** begin Stage 7E implementation until explicitly approved by the project owner. Do **not** push, deploy, add SQL migrations, or add dependencies.

> **Epistemic Status Legend**
> - **`[VERIFIED]`** — Directly observed in actual repository source files during Stage 7E-A inspection.
> - **`[GAP/MISSING]`** — Required for Ghost Realm & *THE FORGOTTEN EVIDENCE* but absent today.
> - **`[CONFLICT/RISK]`** — Verified code behavior or architectural clash that Stage 7E must resolve explicitly.
> - **`[PROPOSED]`** — Recommended Stage 7E design (not yet approved or implemented).
> - **`[UNKNOWN]`** — Cannot be verified inside this headless container (requires real WebGL GPU browser, live multi-client WS, or live Supabase).

---

## 1. Executive Summary

AFTER HOURS already includes a partial stub for `'ghost_realm'` in `shared/manorMovement.ts` (`ManorZone` union, `isRestrictedZone`, and `canViewerObserveActor` ghost exclusion for living players/Display Mode) alongside working `'ghost'` chat permissions for eliminated participants (`getAllowedReadChatChannels`, `getWritableChatChannels`, `botConversationEngine.ts`).

However, inspecting the actual codebase revealed **7 concrete gaps and conflicts** that Stage 7E must resolve safely:

1. **Ghosts Currently See Living Manor Movement (`[CONFLICT/RISK]`):** `canViewerObserveActor()` (`shared/manorMovement.ts:245–247`) unconditionally returns `true` for `'foyer'` and `'council'`. As a result, eliminated players currently still receive `'foyer'` and `'council'` coordinates/deltas of living participants. Stage 7E requires bidirectional invisibility: **living participants/Display Mode cannot see ghosts, AND ghosts in the Ghost Realm cannot see living participants** (outside active Day-Vote Exile before the victim completes their manor exit).
2. **Hard Blocks on Dead Movement in Server & 3D Rig (`[CONFLICT/RISK]`):**
   - `MovementManager.applyHumanInput()` (`server/movementManager.ts:489–497`) rejects `!player.isAlive` and checks `isMovementAllowedInPhase(room.phase)` (`['LOBBY', 'MORNING_ANNOUNCEMENT', 'NIGHT_INTRO']`).
   - `MovementManager.tickRoom()` (`server/movementManager.ts:873–875`) explicitly skips `actor.zone === 'ghost_realm'`, and `onPhaseTransition()` / `tickRoom()` seat all `!player.isAlive` actors in `'council'`.
   - `CouncilCharacterManager` (`src/3d/councilCharacters.ts:561–567, 679–687`) hard-locks `rig.isEliminated` seated at `(seatX, seatZ)` regardless of zone.
   - `Game3DPage.tsx:402–408` gates `movementActive` on `state.self.isAlive && isMovementAllowedInPhase(state.phase)`.
3. **Stage 7D Exile-to-Ghost Timing Handoff (`[CONFLICT/RISK]`):** `enterExecution()` (`server/gameManager.ts:3618`) sets `victim.isAlive = false` immediately when voting closes, while the Stage 7D 3D exile walk plays from `resultsEndsAt` to `exileEndsAt` (`10,000ms`). If an eliminated participant shifted to `'ghost_realm'` immediately on `isAlive = false`, they would vanish mid-verdict or skip their own Judgment walk. The handoff must occur **at Dawn** (for `night_attack` / `bodyguard_sacrifice`) and **upon exile completion** (`checkVictoryAfterExecution` or once `exileEndsAt` finishes for `day_vote`).
4. **No Dedicated 3D Ghost Realm Environment or Spectral Materials (`[GAP/MISSING]`):** `ActiveSceneZone` (`shared/manorMovement.ts:35`) supports only `'foyer' | 'council' | 'bedroom'`. There is no `ProceduralGhostRealm`, no obstacle/waypoint/station graph for Ghost Realm tasks, and no non-role-leaking spectral material swap in `CouncilCharacterManager`.
5. **Eliminated Bots Chat Only — No Movement or Task Engine (`[GAP/MISSING]`):** `botConversationEngine.ts:1171` already supports `ghost_comment`/`ghost_reply` when `!obs.selfIsAlive`, but `botEngine.ts:604` returns `{ kind: 'none' }` immediately and `MovementManager` halts all dead bot motion. Stage 7E needs a dedicated pause-safe, server-side Ghost Bot pathing & task driver.
6. **Zero *FORGOTTEN EVIDENCE* Task/Clue State & Validation (`[GAP/MISSING]`):** There is no individual task generator, station proximity/challenge validator, idempotent completion dedupe, shared progress pool (`6–20` scaled), or truthful non-identifying Clue synthesizer.
7. **2D Preservation & Shared Display Boundary (`[CONFLICT/RISK]`):** 2D gameplay (`GamePage.tsx`) and lazy 3D bundle isolation (`index-*.js` zero Three.js/manor symbols) must stay 100% intact. Ghost Realm visuals/tasks/movement should cleanly respect `room.settings.gameMode === '3d'` while keeping 2D ghost spectator chat untouched.

All 7 findings can be solved **without modifying `game/engine/stateMachine.ts` (`VICTORY_CHECK`), voting/night resolution rules, role reveals (`revealRoleOnElimination`), 2D pages, or requiring destructive SQL migrations**.

---

## 2. Exact Files & Line Ranges Inspected (`[VERIFIED]`)

| File | Verified Lines Read | Key Findings Confirmed |
| --- | --- | --- |
| `docs/coding-loop/STATE.md` | `1–88` | Stage 7D complete (`259/259` tests, `ZERO_MATCHES` 2D bundle); Stage 7E gated |
| `docs/coding-loop/DECISION_LOG.md` | `1–80` | Latest entry `DEC-071` (Stage 7D Hard Stop) |
| `docs/coding-loop/REGRESSION_LEDGER.md` | `330–380` | Stage 7B–7D ledger metrics & headless verification boundaries |
| `docs/dual-mode-architecture/STAGE7D_A_THE_MANORS_JUDGMENT_ARCHITECTURE_AUDIT.md` | `1–160` | Format & superseding of `DEC-053` (`DEC-066`: role reveals preserved) |
| `shared/types.ts` | `1–477` | `GamePhase`, `PublicPlayer`, `PrivateRolePayload`, `PublicNarratorEvent`, `ClientGameState`, `JudgmentStateDTO`, `RoomSettings` |
| `shared/manorMovement.ts` | `1–1162` | `'ghost_realm'` in `ManorZone`, `ActiveSceneZone` lacking `'ghost_realm'`, `canViewerObserveActor` returning `true` for `'foyer'`/`'council'`, obstacle & waypoint conventions |
| `game/engine/stateMachine.ts` | `1–69` | Immutable `ALLOWED_TRANSITIONS` & `VICTORY_CHECK` contract |
| `game/narration/narratorTemplates.ts` | `1–120` | `PublicNarratorEvent` structure, `type` union, neutral narration privacy guarantees |
| `server.ts` | `1–1499` | WS session auth, `movement:input`, `bedroom:request`/`enter`, per-socket `filterMovementMessageForViewer`, rate limiters |
| `server/movementManager.ts` | `380–540`, `760–960` | `filterMessageForViewer`, `buildSnapshot`, `applyHumanInput`, `onPhaseTransition`, `tickRoom` skipping `'ghost_realm'` |
| `server/gameManager.ts` | `400–1180`, `1950–2065`, `2480–2720`, `2850–4149` | `restartToLobby`, `endMatchByHost`, `sendChatMessage`, `postInternalBotChat`, chat channels, `enterExecution` (`L3590–3710`), `buildClientState` (`L3970–4149`), persistence/hydration |
| `server/persistence/repository.ts` & `supabaseStore.ts` | Full / `1–400` | `rooms.settings` internal key stripping (`qa_bots`, `qa_bot_match`, `qa_bot_language`), `game_sessions` schema & graceful JSONB fallback |
| `supabase/migrations/001`, `002`, `004` | Full | PostgreSQL tables, `archive_match_and_update_stats` QA bot exclusion, `jsonb` columns |
| `server/bots/botEngine.ts` | `1–648` (`595–648`) | Line `604`: returns `{ kind: 'none' }` when `!observation.selfIsAlive` |
| `server/bots/botSocialObservation.ts` | `1–250` | `ghostMessages` already populated strictly when `!selfIsAlive` |
| `server/bots/botConversationEngine.ts` | `1170–1198` | Eliminated bots already generate `ghost_comment`/`ghost_reply` into `ghost` chat |
| `src/3d/councilCharacters.ts` | `1–1095` (`550–720`) | `rig.isEliminated` seated lock (`L561–567`, `L679–687`), `exileFadeCloakMat`/`HeadMat`, public accessory/cloak rigs |
| `src/3d/manorEngine.ts` | `1–1067` (`580–840`) | 3 disjoint scene roots, lighting damping on `manor`, zone-aware `applyCameraPreset`, `updateExileChoreography`, `resolveActiveSceneZone` |
| `src/3d/proceduralBedroom.ts` | `1–436` | Single local-origin template pattern (`<= 4` lights budget, tracked flames) |
| `src/pages/Game3DPage.tsx` | `1–1931` (`380–450`, `655–765`) | `movementActive` gate (`L402–408`), Display Mode branch, joystick & HUD layers |

---

## 3. Audit of Current Elimination, Ghost & Zone Foundations (`[VERIFIED]`)

### 3.1 Elimination & Role Reveal Invariants
- Both night deaths (`night_attack`, `bodyguard_sacrifice`) and day voting eliminations (`day_vote`) set `player.isAlive = false`, `player.eliminationReason`, `player.eliminatedDay`, and when `room.settings.revealRoleOnElimination` is true (`default: true`), populate `player.revealedRole` and `player.revealedFaction`.
- During active phases (`MORNING_ANNOUNCEMENT`, `DISCUSSION`, `VOTING`, `EXECUTION`, night phases), living players' secret roles remain hidden unless revealed on elimination (`buildClientState` strips `room.roles` for everyone except self, fellow living/dead imposters? Note: let's preserve exact existing `buildClientState` role visibility!). Only in `GAME_OVER` are all survivors' roles revealed.
- Stage 7E **MUST NOT alter** death triggers, Bodyguard intercept, Doctor save, role reveal behavior, or `VICTORY_CHECK`.

### 3.2 Ghost Chat & Bot Ghost Behavior Today
- `getAllowedReadChatChannels(room, player)` and `getWritableChatChannels(room, player)`:
  - Eliminated non-Display players (`!player.isAlive`) can read `'public'` and `'ghost'` (plus `'imposter'` if Imposter) and write strictly to `'ghost'` during active phases (and `'public'` again only in `GAME_OVER`).
  - Living players and Shared Display (`player === null`) **cannot read `'ghost'`** until `GAME_OVER`.
- `processBotSocial` + `decideBotConversation` (`botConversationEngine.ts:1171`) already let eliminated bots converse naturally in the `'ghost'` channel in EN/FIL while frozen on pause.

### 3.3 Current `'ghost_realm'` Stub & Privacy Gap
- `shared/manorMovement.ts:32`: `ManorZone` already includes `'ghost_realm'`.
- `shared/manorMovement.ts:248–251`: `canViewerObserveActor` already denies `'ghost_realm'` actors to living players (`isViewerAlive === true`), unauthenticated sockets (`!viewerPlayerId`), and Shared Display (`isDisplayMode === true`).
- **Verified Privacy Gap (`shared/manorMovement.ts:245–247`):**
  ```ts
  if (actorZone === 'foyer' || actorZone === 'council') {
    return true;
  }
  ```
  Because `'foyer'` and `'council'` return `true` unconditionally, a dead player (`!isViewerAlive`) currently receives WebSocket `movement:snapshot` and `movement:delta` frames for every living participant in the Grand Foyer and Council Chamber! Stage 7E must lock this down so Ghost Realm spectators receive **only** `'ghost_realm'` actors (except during `GAME_OVER` or an active public Stage 7D exile presentation before Ghost Realm transfer).

---

## 4. Section A: Dedicated 3D Ghost Realm Environment (`[GAP/MISSING]` + `[PROPOSED]`)

### 4.1 `ActiveSceneZone` & Scene Root Architecture
- Extend `ActiveSceneZone` in `shared/manorMovement.ts:35` from `'foyer' | 'council' | 'bedroom'` to:
  ```ts
  export type ActiveSceneZone = 'foyer' | 'council' | 'bedroom' | 'ghost_realm';
  ```
- Create a standalone, lazy-chunk-isolated module `src/3d/proceduralGhostRealm.ts` following `proceduralBedroom.ts` & `proceduralFoyer.ts`:
  - **Self-contained local-origin `THREE.Group`** (`ghostRealm.root`) toggled cleanly inside `ManorEngine.resolveActiveSceneZone()` so **zero** overlap occurs with `manor`, `foyer`, or `bedroom`.
  - **Architectural Aesthetic:** Ethereal moonlit crypt / sunken astral cloister detached from the living manor — octagonal or vaulted obsidian courtyard (`GHOST_REALM_HALF_WIDTH = 10.0`, `GHOST_REALM_HALF_DEPTH = 9.0`), mist-veiled colonnade arches, broken manor balustrades echoing the Council/Foyer silhouette, cold slate/indigo fog (`FogExp2` `#0d1322`), floating ashlar stepping flagstones, and 5 distinct atmospheric evidence ritual alcoves/plinths positioned 1:1 with shared obstacle/station geometry.
  - **Lighting & Performance Budget:** Strict **`<= 4` lights total** (1 cool moonlight `HemisphereLight`, 1 crisp silver-indigo `DirectionalLight`, 2 subtle alcove/lantern `PointLight`s matching `proceduralBedroom.ts`'s `<= 4` mobile-safe budget), **zero `backdrop-blur`**, pre-allocated geometries/materials, zero per-frame allocations, cleanly disposed in `ManorEngine.dispose()`.

### 4.2 Single Source of Truth Obstacles, Stations & Waypoints (`shared/manorMovement.ts`)
- Mirror the exact Stage 7B/7C pattern (`FOYER_OBSTACLES`, `BEDROOM_OBSTACLES`):
  - `GHOST_REALM_HALF_WIDTH`, `GHOST_REALM_HALF_DEPTH`, `GHOST_REALM_ACTOR_RADIUS = 0.40`, `GHOST_REALM_WALKABLE_BOUNDS`.
  - `GHOST_REALM_OBSTACLES: readonly FoyerRectObstacle[]` — perimeter colonnade pillars, central sunken reliquary dais, and 5 evidence shrine plinths (matching procedural meshes 1:1).
  - `GHOST_REALM_STATIONS` — 5 distinct station anchors (`station_manuscript`, `station_sigil`, `station_reliquary`, `station_echo`, `station_lantern`), each with exact `(x, z)` pedestal position and `interactionRadius` (`e.g. 2.1m`) slightly larger than collision clearance (`pedestal footprint + actorRadius + reach`) so standing beside a shrine satisfies server proximity cleanly without clipping into it.
  - `GHOST_REALM_WAYPOINTS` + `buildGhostRealmWaypointGraph()` — connected BFS network for deterministic bot ghosts + `clampAndSlideGhostRealmStep(curX, curZ, nextX, nextZ)` for smooth wall/plinth sliding for humans.
  - `computeGhostSpawnPosition(slotIndex)` — collision-free spectral arrival ring around the sunken cloister center so up to 19 concurrent ghosts never stack on `(0, 0)`.

### 4.3 When Eliminated Players Enter & Roam `'ghost_realm'` (Stage 7D Handoff)
- **Transfer Timing Matrix (Critical Stage 7D Compatibility):**
  1. **Night Attack / Bodyguard Sacrifice:** Victim dies during `NIGHT_RESOLUTION`. At the start of `MORNING_ANNOUNCEMENT` (Dawn, once morning death is announced — never leaked prematurely during `NIGHT_ACTIONS`/`NIGHT_RESOLUTION` if anything looks at client state!), victim enters `'ghost_realm'`. Note: during `NIGHT_RESOLUTION`, before Dawn reveals the kill, the dead victim has `isAlive = false` only inside `enterNightResolution` right before transitioning into `MORNING_ANNOUNCEMENT` — keeping them out of bedroom movement and placing them at Dawn spawn in `'ghost_realm'` atomically on entry to `MORNING_ANNOUNCEMENT` prevents premature self-exit spoilers.
  2. **Daytime Voting Exile (`EXECUTION`):** Wait until the Stage 7D Manor's Judgment ends! Specifically:
     - While `room.phase === 'EXECUTION' && room.judgment` is active (`stage === 'results'` `5s` + `stage === 'exile'` `10s`), the voted-out victim **remains part of the public Council → Foyer exile cinematic** (`activeExile`) so the exiled player also watches their verdict and dramatic walk through the Foyer doors!
     - As soon as `checkVictoryAfterExecution()` (`VICTORY_CHECK`) advances the match to `NIGHT_INTRO` (assuming game not over), the exiled player transfers smoothly into `'ghost_realm'`!
- **Phase Availability for Ghost Free-Roam:**
  - Inside `'ghost_realm'`, dead non-Display players (humans and bots) roam **freely across all active post-elimination match phases**: `MORNING_ANNOUNCEMENT`, `DISCUSSION`, `VOTING`, `EXECUTION` (unless currently the `exilePlayerId` mid-exile walk), `NIGHT_INTRO`, `NIGHT_ACTIONS`, and `NIGHT_RESOLUTION`.
  - Ghosts freeze immediately when `room.pause.isPaused === true`, and Ghost Realm roam halts at `GAME_OVER` or `LOBBY`.
  - **`getSceneZoneForPhase` update (`shared/manorMovement.ts:158`):** Return `'ghost_realm'` when `options?.isDisplayMode === false && options?.isAlive === false && isMatchActive(phase)` AND `!(phase === 'EXECUTION' && options?.isActiveExileParticipant)` (where during `EXECUTION`, existing exiled participant views `'council'`/`'foyer'` while already-dead prior ghosts remain inside `'ghost_realm'`!).
  - **`applyHumanInput` & `Game3DPage` updates:** Allow `!player.isAlive && !player.isBot && actor.zone === 'ghost_realm' && isMatchActive(room.phase) && !room.pause.isPaused` (and not active exile target) to send `movement:input` and drive `<VirtualJoystick />` + `WASD`/Arrows in `Game3DPage.tsx`.

### 4.4 Ghost Realm Camera & Accessibility
- Elevated atmospheric 3rd-person follow camera (matching Stage 7B Foyer feel, smooth exponential damp inside `GHOST_REALM_CAMERA_BOUNDS` focusing local ghost + nearest alcove sightline) with fixed overview framing under `prefers-reduced-motion` (zero idle bob/particle sway).
- Reuse existing WebGL availability check & graceful 2D-canvas/fallback banner from `ManorEngine` if WebGL context is unavailable or lost.

---

## 5. Section B: Spectral Ghost Avatars (`[GAP/MISSING]` + `[PROPOSED]`)

- **Public-Only Visual Derivation (Zero Role/Faction Leakage):**
  - Avatar visuals derive strictly from the player's public `seatIndex` cloak hue and `avatar` accessory (`AVATAR_ACCESSORY_STYLE`), **never** from `roleId` or `faction` (even when `revealedRole`/`revealedFaction` is already public via voting/kill, keeping spectral shaders uniform preserves visual clarity and prevents subtle faction glow cues; role reveal badges remain strictly in existing public roster/verdict UI).
  - Inside `CouncilCharacterManager` (`src/3d/councilCharacters.ts`):
    - Pre-allocate shared/per-rig spectral material pair (`spectralCloakMat`, `spectralHeadMat`: cool silver-blue tint blended subtly with public avatar hue, `transparent: true`, `opacity: 0.54`, gentle `emissiveIntensity: 0.28`, `depthWrite: false` or tuned sorted opacity) at rig construction (zero GC allocations per frame).
    - Add an optional wispy lower hem halo / floating spirit wisp ring only while `activeZone === 'ghost_realm'` (hidden in `'council'`/`'foyer'`/`'bedroom'`).
- **Breaking the Seated Chair Lock Safely (`councilCharacters.ts:561–567, 679–687`):**
  - When `this.activeZone !== 'ghost_realm'`, preserve Stage 7D's exact behavior: eliminated actors stay locked seated in Council (`rig.isEliminated && !exile`) and hidden in Foyer/Bedroom.
  - When `this.activeZone === 'ghost_realm'`:
    - Hide `chairsRoot` completely (no Council table/chairs in Ghost Realm!).
    - Show **only** actors present in `'ghost_realm'` (`actor.zone === 'ghost_realm'` / `rig.isEliminated && !isActiveExile`).
    - Allow full standing, walking, and subtle vertical spectral hover (`groundY + 0.14 + sin(...) * 0.06`, clamped to `0` offset under `prefers-reduced-motion`).
    - Note for `ExileCharacterOverride`: keep `rig.isEliminated` distinct from `!isGhostRealmActor` so the currently exiling victim still finishes their Foyer exit before appearing in `'ghost_realm'`.

---

## 6. Section C: Strict Visibility, Privacy & Exclusion Matrix (`[CONFLICT/RISK]` + `[PROPOSED]`)

Stage 7E enforces **mutual spatial isolation** between the Living Manor and the Ghost Realm while preserving existing role reveals and ghost spectator chat:

| Viewer | Sees `'foyer'` / `'council'` Living Actors? | Sees Own `'bedroom:...'`? | Sees Other `'bedroom:...'`? | Sees `'ghost_realm'` Positions & Spectral Avatars? | Sees Individual Ghost Tasks? | Sees Unlocked *FORGOTTEN EVIDENCE* Clues? |
| --- | --- | --- | --- | --- | --- | --- |
| **Living Human (`3D`)** | Yes (in Foyer/Council) | Yes (Night only) | **NEVER** | **NEVER** | **NEVER** | **YES** (truthful, non-identifying clue notification) |
| **Shared Display (`3D` `isDisplayMode`)** | Yes (public Manor views) | **NEVER** | **NEVER** | **NEVER** | **NEVER** | **Configurable / Public Manor Feed Only** *(see §9.3)* |
| **Ghost Human (`!isAlive`, not exiling)** | **NEVER** | **NEVER** | **NEVER** | Yes (all Ghost Realm actors) | Own tasks only + shared progress % | Yes (shared completion tally + clue text) |
| **Ghost Human (currently exiling in `EXECUTION`)** | Yes (exile walk only) | **NEVER** | **NEVER** | Wait until `VICTORY_CHECK` | Wait until Ghost Realm entry | Already revealed / public |
| **`GAME_OVER` (All Viewers)** | Final Council / Public | **NEVER** | **NEVER** | Transition out or post-match summary | Revealed/Closed | Public summary |

### Critical Fix in `shared/manorMovement.ts:238–266` (`canViewerObserveActor`)
Today line `245` allows eliminated players to see `'foyer'` and `'council'` actors. In Stage 7E:
- Update signature/scope to include optional `isViewerCurrentlyExiling?: boolean` (and `phase?: GamePhase`):
  - If `phase === 'GAME_OVER'`: public manor actors remain visible.
  - Else if `!isDisplayMode && viewerPlayerId && !isViewerAlive && !isViewerCurrentlyExiling`:
    - Return `actorZone === 'ghost_realm'` **ONLY**. Return **`false`** for `'foyer'`, `'council'`, and every `'bedroom:...'`!
  - Else (Living viewer, Display Mode, or active Stage 7D exile viewer):
    - Return `true` for `'foyer'` / `'council'`, owner-match for `'bedroom:...'`, and **strictly `false`** for `'ghost_realm'`.
- Mirror the exact rule inside `MovementManager.buildSnapshot()` (`server/movementManager.ts:450–461`) and `filterMessageForViewer()` (`server/movementManager.ts:398–402`):
  - When building a snapshot for an eliminated non-Display viewer (outside `GAME_OVER` and active self-exile), set `snapshotZone = 'ghost_realm'` even while `state.activeZone` for living players is `'foyer'`, `'council'`, or private bedrooms!
  - Never accept Ghost chat, task actions, or Ghost Realm state inside `BotSocialObservation` for living bots (`botSocialObservation.ts`), nor reveal living bedrooms, night actions, or unrevealed living roles inside Ghost Realm state!

---

## 7. Section D: *THE FORGOTTEN EVIDENCE* — Individual Ghost Task System (`[GAP/MISSING]` + `[PROPOSED]`)

### 7.1 Design Philosophy & Role Fairness
Eliminated players often lose agency for the rest of a long social-deduction match. *THE FORGOTTEN EVIDENCE* transforms Ghost Realm time into meaningful, skill-paced haunting that produces **public, truthful, non-role-identifying manor clues** once shared progress thresholds are reached.

**Former-Role / Faction Fairness Analysis (Critical Design Decision):**
- Should former Imposters and former Independent players (dead Assassin, Framer, Silencer, Joker, Executioner) participate in Ghost Realm tasks alongside dead Crew?
  - **Recommended Rule (`DEC-075`):** **YES — Equal-Weight Ghost Tasks for ALL Eliminated Roles, OR Crew-Helpful Non-Sabotage Evidence.** Why?
    1. Requiring faction discrimination in Ghost Realm UI/tasks leaks alignment subtly (e.g., if dead Imposters received a red sabotage queue or zero tasks, Ghost Realm bots/humans could immediately deduce whether an eliminated `revealRoleOnElimination: false` ghost was Imposter!).
    2. Giving every eliminated participant equal individual tasks guarantees 100% uniform UI, uniform bot behavior, zero dead-player boredom, and zero hidden faction leakage — while the clues generated remain **non-identifying and neutral/analytical** (helping sharpen public discussion without acting as a cheat radar or auto-win button).
    3. Even better: completed tasks strictly increment the shared evidence ledger (`>= 0`, no griefing/undoing progress), so formerly eliminated Imposters still stay occupied cleanly without being handed unfair ghost sabotage tools that break living-player balance.

### 7.2 Five+ Atmospheric Task Categories (3D Station-Anchored)
Each active Ghost receives an assigned queue of **2–3 tasks at a time** (replenishing up to fair player cap so ghosts always have engaging stations cleanly mapped to the 5 Ghost Realm shrines):

| Task Type Key | Shrine Station | Flavor & Player Action (Mini-Interaction) | Server Validation |
| --- | --- | --- | --- |
| `manuscript_restoration` | **Archivist's Lectern** (`station_manuscript`) | Assemble 3 torn parchment fragments in chronological order (`[fragA, fragB, fragC]` sequence match). | Station proximity + challenge solution check |
| `sigil_alignment` | **Astral Astrolabe** (`station_sigil`) | Rotate 3 concentric manor rings (`[r0, r1, r2]` mod `4`) to match the carved reference cipher. | Station proximity + target ring state match |
| `reliquary_shard` | **Sunken Reliquary** (`station_reliquary`) | Collect/stabilize 3 scattered heirloom shard offsets within the shrine ring (`hold/tap sequence` or glyph pair match). | Station proximity + pair/glyph match + min dwell `>= 1.5s` |
| `memory_echo` | **Echoing Mirror** (`station_memory`) | Repeat a server-seeded 4-note/4-glyph manor echo sequence (`Memory Echo Sequencing`). | Station proximity + exact sequence array match |
| `spectral_lantern` | **Vigil Brazier** (`station_lantern`) | Hold-charge (`~2.0s` unpaused) or tap-attune flame cadences across twin wick pins to relight the vigil ember. | Station proximity + server-tracked start/finish elapsed duration (`>= 1800ms` unpaused) |

*(Accessibility & Mobile Ergonomics: Every mini-interaction uses large tap targets `>= 44px`, keyboard alternatives `1–4` / `Space`, color-independent symbols/numbers for color-blind accessibility, zero `backdrop-blur`, and generous pause-friendly deadlines.)*

### 7.3 Quota Scaling Across `6–20` Players
A 6-player match might see only `1–3` total eliminations before finishing; a 20-player match can see `8–14+` eliminations over multiple nights/days. Fixed static quotas fail at both extremes:
- **Dynamic Shared Clue Threshold Formula (`targetEvidenceUnits`):**
  Let `N = initialPlayerCount` (`6..20`):
  - **Shared Evidence Quota per Clue Milestone:** `milestoneSize = Math.max(4, Math.min(12, Math.round(N * 0.6)))`:
    - `6` players → `4` tasks per clue (achievable cleanly by 1–2 ghosts across 1–2 days!)
    - `10` players → `6` tasks per clue
    - `15` players → `9` tasks per clue
    - `20` players → `12` tasks per clue
  - **Maximum Clues Per Match:** Cap at `3` distinct Clue Tiers (`totalMaxUnits = milestoneSize * 3`, e.g., `12` for 6p, `18` for 10p, `27` for 15p, `36` for 20p).
  - **Per-Ghost Individual Contribution Cap:** `perGhostMaxTasks = Math.max(4, Math.min(8, Math.ceil(milestoneSize * 1.0)))` so 1 lone ghost can contribute meaningfully while multiple ghosts cannot blitz all 3 clues in 10 seconds, and each ghost's UI clearly displays their own personal `completedByMe / perGhostMaxTasks` AND the shared `sharedProgress %` (`0..100`).
  - **Cooldown / Pace Guard:** Minimum `4,000ms` unpaused dwell per completed task (`lastTaskCompletedAt` check) + station proximity check prevents instant spam.

### 7.4 Task Generation, Assignment & Lifecycle
- **Match-Scoped & Deterministic:** Generated lazily/idempotently inside `GhostEvidenceManager` using `room.matchId` + `(playerId, ordinal)` seeded PRNG (isolated from `botRngState` / gameplay RNG!).
- **Assigned on Ghost Realm Entry:** When a player transfers to `'ghost_realm'`, assign 3 distinct initial tasks across different `stationId`s (weighted so no duplicate back-to-back stations). Completing one grants the next task until `personalCap` or `totalMaxUnits` is reached.
- **No Unreachable Tasks on Late Elimination:** Total `sharedProgress` is monotonically cumulative across the match (newly eliminated players join the ongoing Ghost Realm without shrinking existing shared progress or altering already-unlocked clues).

---

## 8. Section E: Shared Progress & *THE FORGOTTEN EVIDENCE* Clue System (`[PROPOSED]`)

### 8.1 Shared Ghost Progress State
- Maintained server-authoritatively:
  - `completedUnits: number` (monotonically increases on verified completion; clamped `<= totalMaxUnits`)
  - `milestoneUnitSize: number` (exact unit count per clue threshold: `[1 * m, 2 * m, 3 * m]`)
  - `unlockedClues: ForgottenEvidenceClueDTO[]` (up to `3`, emitted strictly once per milestone ID)
- **Progress Display:**
  - Ghosts see the live shared progress bar (`completedUnits / nextMilestoneUnits` & total `1/3`, `2/3`, `3/3` Evidence Seals), their active individual tasks, and unlocked clues.
  - Living participants do **NOT** see individual ghost tasks, ghost names, or per-second haunted coordinates. They receive a clean subtle *"Forgotten Evidence Progress"* seal bar / counter **or** clean delivery strictly upon clue unlock (`0%` → Clue Revealed). *(Design choice recommendation: show Living players only the sealed/unlocked clue drawer & subtle manor omen notification when a threshold hits 100%, keeping Ghost Realm activity mysterious until the evidence actually manifests!)*

### 8.2 Truthful, Non-Identifying Clue Synthesis Rules (CRITICAL INVARIANT)
Clues MUST be **100% factually true** from the server's authoritative ledger (`room.nightActions`, `room.players`, `room.roles`, `room.lastVoteSummary`) AND **MUST NEVER**:
- Name or implicate a specific living Assassin, Imposter, or Independent player directly;
- Expose exact secret roles of living players or hidden roles of unrevealed dead players;
- Reveal private ballots (`who voted for whom`) or private bedroom zones;
- Spoil future outcomes or fabricate fake facts.

**Approved Clue Templates (Guaranteed Truthful & Non-Identifying):**
1. **Tier 1 (Factions & Alignment Census — Settled Eliminations Only):**
   - E.g. *"The Ledger Counts: {elimImposterCount} of the fallen belonged to the Shadow Faction."* (computed ONLY when eliminated players exist; if `revealRoleOnElimination` is already `true`, reinforces historical analysis—or computes aggregate count of fallen Independent/Shadow/Crew safely once `>= 2` fallen exist so a single dead player's unrevealed role isn't singled out!). Wait: when `revealRoleOnElimination === false` and only `1` player is dead, saying `1 of the 1 fallen is Imposter` WOULD identify that dead player! Therefore **Rule:** Faction/category aggregate clues require `deadCount >= 2` (or `revealRoleOnElimination === true`), else fall back cleanly to Tier 2 night-ledger mechanics!
2. **Tier 2 (Night Ledger Mechanics — Strictly Aggregate Past Nights):**
   - Examples derived directly from settled `room.nightActions` & `resolution` outcomes on past nights:
     - *"An Unseen Shield Held: At least once after dusk, a protective vigil prevented bloodshed before dawn."* (true iff `savedPlayerIds.length > 0` on any resolved past night — gives Crew genuine tactical signal about Doctor/Bodyguard activity without naming the Doctor or saved target!).
     - *"A Voice Was Bound in Ink: Silencing ink touched at least one chamber during a recent night."* (true iff `silencedPlayerIds.length > 0` on any past night).
     - *"Forged Shadows Walked the Hall: Deception tampered with investigative trails on a past night."* (true iff Framer acted on any past night).
     - *"Steel Crossed Twice in Darkness: More than one strike echoed on a single night — another hand may have moved beside the Assassin."* (true iff `killAttempts >= 2` or Vigilante/Executioner/Assassin overlap occurred on a settled night).
3. **Tier 3 (Suspect Window / Living Coalition Census — Non-Identifying Mathematical Bound):**
   - *"Remaining Threat Census: Between {minRemainingShadow} and {maxRemainingShadow} agents of Shadow remain standing in the Council"* OR *"No living Imposter fell last night — the Shadow coalition still counts {aliveImposterCount} among the living"* **only when `alivePlayers.length >= 4` and strictly phrased as remaining count without naming ANY player or seat**!
   - Even safer alternative for Tier 3 so it aligns cleanly with existing balance: **"Dead-Zone Elimination / Safe Fact"** from already-settled public eliminations or night non-kills (e.g., *"No blade struck on Night {n}: either the shadows withheld their hand, or protection intervened."* or *"Exact Fallen Faction Tally Across {totalDead} Fallen Souls: {deadCrew} Manor Allies · {deadImposter} Shadow · {deadIndep} Outsiders"* — when `totalDead >= 2`).

**Deduplication & Clean Delivery:**
- Each clue carries a unique deterministic `clueId` (`matchId:tier`) and `thresholdUnits`.
- When `completedUnits >= tier * milestoneSize` for an un-emitted tier, `GhostEvidenceManager` records the clue once in `room.ghostEvidence.unlockedClues` and pushes a `PublicNarratorEvent` (`type: 'system'` / `'dawn'` or new `'evidence_clue'`, `scene: 'council'`, `title: 'The Forgotten Evidence'`, neutral audio cue — zero `window.alert`!) plus surfaces it inside `ClientGameState.forgottenEvidence` cleanly for living participants (and optionally Shared Display only for public manor narration without ghost names/tasks!).

---

## 9. Section F: Bot Ghost Participation (`[GAP/MISSING]` + `[PROPOSED]`)

1. **Preserving Existing Chat (`VERIFIED`):** `server/bots/botConversationEngine.ts:1170–1198` and `botSocialObservation.ts` already drive natural EN/FIL `'ghost'` chat for eliminated bots (`!selfIsAlive && canWrite('ghost')`). Keep untouched!
2. **Server-Authoritative Ghost Bot Navigation & Task Runner:**
   - Inside `MovementManager.tickRoom()` (for `actor.zone === 'ghost_realm'` & `actor.isBot`):
     - When `!room.pause.isPaused && isMatchActive(room.phase)`:
       - Maintain per-bot target station waypoint from `buildGhostRealmWaypointGraph()` paired to the bot's active assigned `GhostTask`.
       - Walk along BFS shortest path (`BOT_WALK_SPEED_MPS`), pause on arrival for `taskDwellMs` (`4,500ms–8,500ms` scaled lightly by deterministic movement PRNG), then invoke the **exact same server-side** `completeGhostTaskForActor(room, botId, taskId)` validator (checking proximity & dwell timing — zero shortcuts!).
       - Freeze timers & movement immediately when `room.pause.isPaused === true` (shifting `taskStartedAt` / `dwellUntilMs` symmetrically or tracking accumulated active ms).
3. **Host Removal & Cleanup:** Removing a bot in Lobby (`removeBot`), `restartToLobby()`, `endMatchByHost()`, or room TTL cleanup immediately cancels bot ghost tasks, clears `'ghost_realm'` actors, and rotates `matchId`.

---

## 10. Security & Threat Model (`[PROPOSED]`)

| Threat / Exploit Vector | Attack Surface | Mandatory Defense in Stage 7E |
| --- | --- | --- |
| **Spoofed Task Completion** | Client sends `ghost:task_complete` / HTTP `POST` without visiting shrine or solving challenge | Server validates: `gameMode === '3d'`, authenticated non-Display player, `!player.isAlive`, `actor.zone === 'ghost_realm'`, `!isPaused`, `isMatchActive(phase)`, Euclidean distance to authoritative `station` `(x, z) <= station.interactionRadius`, elapsed active time `>= minDwellMs`, and exact server challenge answer verification. |
| **Living / Ghost Cross-Visibility Leak** | Dead client sniffs `'foyer'`/`'council'` WS deltas; living client or Display sniffs `'ghost_realm'` | Fix `canViewerObserveActor` so living & Display return `false` for `'ghost_realm'`, and Ghost Realm viewers return `false` for `'foyer'`, `'council'`, and `'bedroom:*'`. Strip `ghostEvidence.personalTasks` & `sharedCompletedUnits` from living/Display `ClientGameState` (living receives ONLY `unlockedClues[]`!). |
| **Replay / Double-Count / Race Spam** | Rapidly re-sending completion with same `taskId` or `idempotencyKey` | Track `completedTaskIds` Set + `processedIdempotencyKeys` + `task.status === 'pending'` atomic transition before incrementing `completedUnits`; enforce per-socket WS/HTTP rate limit (`>= 4s` cooldown per task). |
| **Forged `roomId` / `matchId` / `playerId`** | Spoofing another player's `taskId` or another room's clue trigger | Derive `room` and `player` strictly from authenticated WS/Bearer session (`authenticateSession` / WS socket context); validate `task.ownerPlayerId === player.id && task.matchId === room.matchId`. |
| **Ghost Entering Private Bedroom or Council** | Sending `bedroom:request` or `bedroom:enter` while dead | Existing `server.ts` handlers already check `player.isAlive` (`bedroom:enter` checks `!isDisplayMode && isAlive`); audit & add Stage 7E regression tests guaranteeing eliminated players receive rejection. |
| **Role Reveal / Living Assassin Probe via Clue** | Inferring exact living Assassin from clue text or task ownership | Strict server allowlist on clue templates (`deadCount >= 2` for fallen faction tallies; zero living player names, zero seat numbers, zero ballot data, zero task-author names). |

---

## 11. Persistence, Reconnect, Pause & Lifecycle Reset (`[PROPOSED]`)

### 11.1 Database Strategy: Zero-Migration JSONB vs. Optional Additive Migration
- **`[VERIFIED]` Pattern Check:** Inspecting `001_after_hours_schema.sql`, `002_persistence_and_archive.sql`, `005_persistence_schema_safeguard.sql`, and `server/persistence/supabaseStore.ts` confirms that **`rooms.settings` (`jsonb`)** and **`game_sessions.victory_summary` / `idempotency_keys` (`jsonb`)** already persist room/match state cleanly across Render restarts without breaking live PostgreSQL tables:
  - Stage 6B (`qa_bots`, `qa_bot_language`) and Stage 7D (`judgment`) achieved **100% cold-recovery parity with zero SQL migrations** by storing internal keys inside `rooms.settings` on persistence and stripping them inside `buildClientState()` / `cleanSettings`.
- **Recommended Strategy for Stage 7E:**
  - **Primary (Zero-Migration Required):** Serialize `ghostEvidence` (`matchId`, `milestoneUnitSize`, `completedUnits`, `maxUnits`, `clues[]`, `tasksByPlayer`, `completedTaskIds`) as an internal sanitized JSONB object inside the persisted snapshot (`rooms.settings._ghost_evidence_state`, stripped unconditionally before sending `settings` to any client!).
  - **Alternative Optional Additive Migration (`006_ghost_realm_forgotten_evidence.sql`):** Could add `ghost_evidence jsonb` on `game_sessions` (mirroring `005` graceful fallback). However, since zero-migration JSONB worked cleanly in Stage 6B & 7D without requiring manual SQL Editor execution before deploy, **zero-migration internal JSONB persistence is strongly recommended** unless the owner explicitly wants a dedicated SQL column.

### 11.2 Reconnect, Pause & Match Lifecycle Rules
- **Pause (`pauseGame` / `resumeGame`):**
  - Freeze all Ghost Realm movement (`MovementManager.tickRoom` already freezes when `room.pause.isPaused`), freeze bot ghost task timers, and reject human task submissions with `409 Conflict` (`Game is paused`).
  - Track elapsed unpaused task duration (`accumulatedActiveMs` or shift `assignedAt`/`minReadyAt` by pause duration on resume) so pausing never prematurely unlocks or expires tasks.
- **Disconnect / Reconnect:**
  - Disconnected dead human keeps their `'ghost_realm'` actor & assigned `personalTasks` + `unlockedClues`; upon WS reconnect, `buildSnapshot` delivers `'ghost_realm'` actors and `buildClientState` delivers `forgottenEvidence` synced to exact server progress.
- **Reset Boundaries (`restartToLobby`, `endMatchByHost`, `cleanupRoom`):**
  - `restartToLobby()`: clears `room.ghostEvidence = null`, rotates `room.matchId`, returns all players (`isAlive = true`) cleanly to `'foyer'`.
  - `endMatchByHost()` / `GAME_OVER`: closes task submissions, stops Ghost Bot scheduler, preserves final `unlockedClues` cleanly for post-match summary (no further progress increments).

---

## 12. Resolved Conflicts & Edge-Case Decisions (`[PROPOSED]`)

| Conflict / Edge Case | Verified Root Cause | Recommended Stage 7E Resolution |
| --- | --- | --- |
| **Day Exile Victim Dies Before Walk Finishes** | `enterExecution()` sets `victim.isAlive = false` at start of 5s results (`gameManager.ts:3618`), whereas exile walk ends `15,000ms` later | Gate Ghost Realm transfer on `activeExile === null`: while `room.phase === 'EXECUTION' && room.judgment?.exilePlayerId === player.id`, viewer & actor remain in Stage 7D exile flow; on `VICTORY_CHECK -> NIGHT_INTRO`, transfer atomically to `'ghost_realm'`. |
| **Ghosts Seeing Living Manor Coordinates** | `canViewerObserveActor()` (`manorMovement.ts:245`) returns `true` for `'foyer'` and `'council'` | Restrict `!isViewerAlive && !isDisplayMode && !isExiling && phase !== 'GAME_OVER'` viewers strictly to `actorZone === 'ghost_realm'`. |
| **Dead Movement Hard-Blocked** | `applyHumanInput` & `MOVEMENT_ALLOWED_PHASES` & `Game3DPage.movementActive` reject `!isAlive` and active-day/night phases | Allow `!isAlive && !isBot && actor.zone === 'ghost_realm' && isMatchActive(phase) && !isPaused && !isExiling` in both server `applyHumanInput` and client `Game3DPage`. |
| **Council Rig Seated Lock Breaking Ghost Walk** | `CouncilCharacterManager` locks `rig.isEliminated` seated (`L561`, `L679`) | Apply seated lock only when `this.activeZone !== 'ghost_realm'`; inside `'ghost_realm'`, animate spectral walking/hovering avatars & hide `chairsRoot`. |
| **Night Attack Victim Transfer Timing** | `resolveNight()` kills victim at end of `NIGHT_ACTIONS`; Dawn runs `MORNING_ANNOUNCEMENT` | Transfer night victims into `'ghost_realm'` atomically when `MORNING_ANNOUNCEMENT` begins (after Dawn announces deaths), never leaking mid-`NIGHT_ACTIONS`. |
| **Zero Ghosts Early Match / Few Ghosts in `GAME_OVER`** | Night 1 save or Voting Tie leaves `0` ghosts | `GhostEvidenceManager` initializes cleanly with `0` tasks and stays dormant until the 1st eliminated participant enters `'ghost_realm'`. |
| **0 Living Survivors / Victory Precedence** | Simultaneous endgame check (`VICTORY_CHECK`) | `evaluateVictory()` and `VICTORY_CHECK -> GAME_OVER` always win immediately over Ghost Realm clues or ongoing tasks. |
| **2D Compatibility & Bundle Isolation** | Stage 7B–7D enforce `ZERO_MATCHES` in `index-*.js` | Scope `'ghost_realm'` 3D geometry/movement/tasks strictly to `gameMode === '3d'` & `src/3d/*` + lazy `Game3DPage` chunk; leave `GamePage.tsx` and 2D spectator `'ghost'` chat untouched. |

---

## 13. Target TypeScript Architecture Contracts (`[PROPOSED]`)

*(Blueprint only — not implemented in Stage 7E-A.)*

```ts
// Proposed additions in shared/types.ts & shared/ghostEvidence.ts

export type GhostTaskKind =
  | 'manuscript_restoration'
  | 'sigil_alignment'
  | 'reliquary_shard'
  | 'memory_echo'
  | 'spectral_lantern';

export type GhostStationId =
  | 'station_manuscript'
  | 'station_sigil'
  | 'station_reliquary'
  | 'station_memory'
  | 'station_lantern';

export interface GhostTaskChallengePrompt {
  kind: GhostTaskKind;
  // Server-seeded public-to-owner puzzle seed/target (never contains hidden living player roles)
  sequenceOrTarget: number[];
  holdDurationMs?: number;
}

export interface GhostTaskClientDTO {
  taskId: string;
  stationId: GhostStationId;
  kind: GhostTaskKind;
  title: string;
  instruction: string;
  status: 'assigned' | 'completed';
  prompt: GhostTaskChallengePrompt;
  minReadyAt: number;
}

export interface ForgottenEvidenceClueDTO {
  clueId: string;
  tier: 1 | 2 | 3;
  title: string;
  text: string;
  unlockedAt: number;
  unlockedDay: number;
  unlockedPhase: GamePhase;
}

export interface ForgottenEvidenceClientDTO {
  enabled: boolean;
  /** Populated strictly for Living Players & (public tier clues only) — never includes Ghost personal tasks */
  unlockedClues: ForgottenEvidenceClueDTO[];
  /** Populated strictly for Ghost Realm viewers (`!self.isAlive && !isDisplayMode`); undefined for Living & Display */
  ghostProgress?: {
    sharedCompletedUnits: number;
    milestoneUnitSize: number;
    maxUnits: number;
    nextThresholdUnits: number | null;
    cluesUnlockedCount: number;
    maxClues: number;
    personalCompletedCount: number;
    personalCap: number;
    activeTasks: GhostTaskClientDTO[];
    activeStationIds: GhostStationId[];
  };
}
```

---

## 14. Stage 7E Staged Implementation Plan (`[PROPOSED]`)

1. **Stage 7E-1 — Ghost Realm 3D Sanctuary, Spectral Avatars & Strict Zone Isolation**
   - Update `shared/manorMovement.ts`: `'ghost_realm'` in `ActiveSceneZone`, `GHOST_REALM_OBSTACLES`, `GHOST_REALM_STATIONS`, `GHOST_REALM_WAYPOINTS`, `clampAndSlideGhostRealmStep`, `computeGhostSpawnPosition`, strict `canViewerObserveActor` ghost-to-living & living-to-ghost mutual exclusion, and Stage 7D exile handoff inside `getSceneZoneForPhase`.
   - Update `server/movementManager.ts`: Ghost Realm human input acceptance (`applyHumanInput`), Dawn/post-Exile transfer, `buildSnapshot` `'ghost_realm'` routing for dead viewers, and active Ghost Realm simulation in `tickRoom()`.
   - Build `src/3d/proceduralGhostRealm.ts` (`<= 4` lights), integrate into `ManorEngine` (`lightingChoreography`, `resolveActiveSceneZone`, camera, disposal), update `CouncilCharacterManager` with non-role-leaking spectral materials & unlocked Ghost Realm movement, and wire `Game3DPage.tsx` `movementActive`.

2. **Stage 7E-2 — *THE FORGOTTEN EVIDENCE* Task Engine, Validation & Bot Ghost Participation**
   - Build `shared/ghostEvidence.ts` (challenge generator + pure verifier helpers, `6–20` quota formula) and `server/ghostEvidenceManager.ts` (task assignment, proximity + dwell + puzzle verification, idempotency, rate limit, truthful clue synthesis).
   - Add authenticated HTTP/WS endpoint (`POST /api/rooms/:code/ghost-task` or WS `ghost:task_submit` + rate limit) respecting `room.pause.isPaused` and `room.matchId`.
   - Add server-side Ghost Bot station traversal & task completion controller inside `MovementManager` + `GameManager`.

3. **Stage 7E-3 — Ghost HUD, Shared Progress UI, Living Clue Delivery, Persistence & Verification**
   - Build 3D Ghost Realm interactive station prompt HUD + mini-interaction overlays + Shared Evidence Progress bar (`Game3DPage`-scoped, zero `backdrop-blur`, `>= 44px` touch targets, `prefers-reduced-motion` safe) and subtle Living Clue notice drawer/narrator cue.
   - Persist `ghostEvidence` safely inside internal JSONB snapshot (cold hydration parity + `restartToLobby` / `endMatchByHost` cleanup).
   - Add full automated Stage 7E test suite (`25+` tests), verify `npm test`, `tsc --noEmit`, `npm run build`, and `ZERO_MATCHES` 2D bundle isolation.

---

## 15. Comprehensive Automated Test Plan (`>= 24` Cases — Stage 7E Target)

1. `GhostRealm_LivingCannotSeeGhosts`: Living 3D socket receives zero `'ghost_realm'` actors in `movement:snapshot` and `movement:delta`.
2. `GhostRealm_DisplayModeCannotSeeGhostsOrTasks`: Display Mode socket never enters `'ghost_realm'`, receives zero ghost positions, and `ClientGameState` omits `ghostProgress`.
3. `GhostRealm_GhostCannotSeeLivingPlayers`: Eliminated Ghost socket receives zero `'foyer'`, `'council'`, or `'bedroom:*'` actors across Lobby/Dawn/Discussion/Night (`canViewerObserveActor` strict isolation).
4. `GhostRealm_HumanAndBotSharedMovement`: Ghost human + ghost bot in the same room's `'ghost_realm'` observe each other's spectral coordinates cleanly.
5. `GhostRealm_ExileHandoffWaitsForStage7D`: Voted-out player stays on Stage 7D exile walk during `EXECUTION` and enters `'ghost_realm'` on `VICTORY_CHECK -> NIGHT_INTRO`.
6. `GhostRealm_NightKillEntersAtDawn`: Night-killed human/bot stays hidden from Ghost Realm during `NIGHT_RESOLUTION` and spawns in `'ghost_realm'` at `MORNING_ANNOUNCEMENT`.
7. `GhostRealm_GhostMovementAcrossActivePhases`: Ghost `movement:input` succeeds in `MORNING_ANNOUNCEMENT`, `DISCUSSION`, `VOTING`, `NIGHT_INTRO`, `NIGHT_ACTIONS`, and non-self `EXECUTION`.
8. `GhostRealm_WallAndPedestalCollision`: `isValidGhostRealmPosition` & `clampAndSlideGhostRealmStep` block clipping into the 5 shrines and outer crypt walls.
9. `GhostRealm_PauseFreezesMotionAndTasks`: Pausing freezes ghost human `applyHumanInput`, freezes ghost bot pathing/timers, and rejects task completions with `409`.
10. `GhostRealm_BedroomEntryDeniedForGhosts`: Dead player sending `bedroom:request` or `bedroom:enter` is rejected.
11. `GhostRealm_AllFiveTaskKindsSolvable`: Each of the 5 task kinds (`manuscript_restoration`, `sigil_alignment`, `reliquary_shard`, `memory_echo`, `spectral_lantern`) generates valid challenges and completes when rules are met.
12. `GhostRealm_RejectsOutOfRangeProximity`: Task submission while standing `> station.interactionRadius` away fails authoritatively.
13. `GhostRealm_RejectsWrongChallengeOrEarlySubmit`: Wrong puzzle answer or completion prior to `minReadyAt` dwell threshold fails cleanly without incrementing progress.
14. `GhostRealm_IdempotencyAndDoubleCompleteBlocked`: Repeating identical `taskId` or `idempotencyKey` never double-increments `completedUnits`.
15. `GhostRealm_QuotaScaling6To20Players`: Verified quota & cap monotonic scaling for `6`, `10`, `15`, and `20` players.
16. `GhostRealm_EqualFairnessCrewAndImposterGhosts`: Eliminated Imposter, Independent, and Crew ghosts all receive fair Ghost Realm tasks without faction leakage in public rig state.
17. `GhostRealm_SharedProgressAndThreeClueMilestones`: Completing tasks unlocks Clue 1, Clue 2, and Clue 3 once each at exact thresholds, capped at `3` tiers.
18. `GhostRealm_CluesTruthfulAndNonIdentifying`: Generated clues accurately match settled night/match records and contain zero living Assassin names, zero hidden living roles, and zero voter mappings.
19. `GhostRealm_NoRevealSafetyOnSingleDeath`: When `revealRoleOnElimination: false` and `deadCount === 1`, Tier 1 fallen-faction clue never exposes that single corpse's faction.
20. `GhostRealm_BotGhostPathingAndTaskCompletion`: Ghost bot deterministically walks to assigned Ghost Realm shrines and completes tasks legitimately on server ticks (no instant teleport cheats).
21. `GhostRealm_MatchResetClearsTasksAndClues`: `restartToLobby()` clears `ghostEvidence`, clears `'ghost_realm'`, rotates `matchId`, and revives all participants in `'foyer'`.
22. `GhostRealm_ReconnectAndColdHydration`: Disconnecting/reconnecting or hydrating snapshot restores `completedUnits`, `activeTasks`, `unlockedClues`, and `'ghost_realm'` placement.
23. `GhostRealm_ManorEngineZoneAndLightsBudget`: `ProceduralGhostRealm` uses `<= 4` lights, toggles visibility cleanly, strips `chairsRoot` seated lock in Ghost Realm, uses non-role spectral materials, honors `prefers-reduced-motion`, and disposes cleanly.
24. `GhostRealm_Zero2DBundlePollution`: 2D `GamePage.tsx` remains untouched and `dist/assets/index-*.js` contains zero `proceduralGhostRealm` / `GHOST_REALM_*` runtime symbols.

---

## 16. Headless Verification Boundary (`[UNKNOWN]`)

Because Stage 7E-A is strictly read-only inside a headless container:
- Live WebGL rendering, shader transparency sorting overlap (`spectralCloakMat`), GPU mobile FPS (`667x375` / `844x390` landscape), multi-device WS sync, and live PostgreSQL roundtrips remain **`NOT RUN` (`[UNKNOWN]`)** until Stage 7E implementation + real-device/browser QA.

---

## 17. Hard Stop Confirmation

- **Audit Status:** Stage 7E-A complete. Zero source, server, engine, shared, test, migration, or dependency files were modified.
- **Next Gate:** Awaiting explicit owner review and approval of `DEC-072`–`DEC-077` before authorizing Stage 7E implementation (`Stage 7E-1`).
