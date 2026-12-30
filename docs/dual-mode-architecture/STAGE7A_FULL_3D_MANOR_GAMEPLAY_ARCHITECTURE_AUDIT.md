# AFTER HOURS — Stage 7A: Full 3D Manor Gameplay Architecture & Human Movement Audit

- **Stage:** `7A` (Strictly Read-Only Architecture Audit)
- **Mode:** Inspection, Analysis, and Documentation ONLY — Zero application source, dependency, migration, UI, test, or config modifications
- **Repository:** `https://github.com/klouie123/After-Hours` (container workspace `/app/applet`; `.git/` is absent in this environment)
- **Verified Baseline:** Stage 6E Complete (`237/237` test suites passing, `tsc --noEmit` 0 errors, `npm run build` green, `CLEAN_2D_BUNDLE` verified per `docs/dual-mode-architecture/STAGE6E_FINAL_INTEGRATION_SECURITY_PERFORMANCE_QA_REPORT.md`)
- **Hard Stop:** Do **not** begin Stage 7B or implement any application feature without explicit human approval. Do **not** push, deploy, run migrations, or alter infrastructure.

> **Epistemic Status Legend**
> - **`[VERIFIED EXISTING]`** — Directly observed in inspected repository files during Stage 7A.
> - **`[MISSING]`** — Requested Stage 7 capability does not exist in the current repository.
> - **`[DEFECT/RISK]`** — Verified gap, edge case, or privacy/gameplay hazard in current architecture when extended to Stage 7.
> - **`[CONFLICT]`** — Direct contradiction between a current default/setting and a stated Stage 7 requirement requiring an explicit human decision.
> - **`[PROPOSED]`** — Recommended Stage 7B–7F design (not yet implemented or approved).
> - **`[UNKNOWN]`** — Cannot be verified inside this headless container (requires real device, browser WebGL GPU, or live Supabase).

---

## 1. Executive Summary

Stage 6 established a solid, clean foundation: server-authoritative gameplay (`server/gameManager.ts`), pure deterministic engines (`game/engine/*`), zero-leak bot observations (`server/bots/*`), decoupled `ChairRig`/`AvatarRig` 3D figures (`src/3d/councilCharacters.ts`), ephemeral `movement:*` WebSocket sync (`shared/manorMovement.ts`, `server/movementManager.ts`), dynamic `N`-seat generation (`6–20` players), untimed immutable voting (`phaseDeadlineAt = null`), anonymous aggregate vote tallies (`Option A`), strict 2D bundle isolation (`CLEAN_2D_BUNDLE`), and a working fullscreen helper (`src/hooks/useFullscreen.ts`).

**Expanding 3D mode into the full Stage 7 explorable Gothic Manor requires architectural extensions across 6 major areas:**

1. **Multi-Zone Manor & Instance Isolation (`[MISSING]`):** Current 3D geometry (`src/3d/proceduralManor.ts`) and navigation graph (`shared/manorMovement.ts`) model only **one circular council chamber**. Grand Foyer (`LOBBY`), entrance doors that open/close (exile cinematic), individual private bedrooms (`NIGHT_INTRO` / `NIGHT_ACTIONS`), and the dedicated Ghost Realm do not exist yet.
2. **Human 3D Movement & Zone-Filtered WS Broadcast (`[MISSING]` + `[DEFECT/RISK]`):** `server/movementManager.ts` tracks **bots only** and rejects/deletes humans. `server.ts:463–472` broadcasts `movement:snapshot`/`movement:delta` to **every socket in the room**, which would immediately leak private bedroom positions and ghost locations if reused unchanged.
3. **Movement Phase Policy Inversion (`[CONFLICT]`):** `MOVEMENT_ALLOWED_PHASES` currently permits wandering in `LOBBY` and **`DISCUSSION`**, while keeping bots seated in `NIGHT_INTRO`, `NIGHT_ACTIONS`, and `MORNING_ANNOUNCEMENT`. Stage 7 requires **seated living players in `DISCUSSION`**, free roaming in `LOBBY` (Grand Foyer), `NIGHT_INTRO` (private bedroom), `MORNING_ANNOUNCEMENT` (manor), and **Ghost Realm roaming for ghosts**.
4. **Night Cutoff, Cinematics & Anonymous Killer Model (`[MISSING]` + `[DEFECT/RISK]`):** `submitNightAction()` has no server-side 10-second cutoff (`now >= phaseDeadlineAt` only). There are no night skill-card 3D animations, no `sleeping` avatar pose, no private assassination cinematic, and no separate anonymous black-clothed killer rig.
5. **Ghost Realm & *THE FORGOTTEN EVIDENCE* (`[MISSING]`):** Eliminated avatars currently stay **seated in their darkened Council chairs**, visible to living players (`councilCharacters.ts:362–368`). Ghost Realm, spectral materials, ghost-only visibility filtering, individual ghost tasks, and shared progress clues do not exist.
6. ***THE MANOR'S JUDGMENT* Exile Conflict & Timing (`[CONFLICT]` + `[DEFECT/RISK]`):**
   - `game/roles/roleRegistry.ts:730` defaults `revealRoleOnElimination: true`, `server/gameManager.ts:3472–3484` populates `revealedRole`/`revealedFaction`, `game/narration/narratorTemplates.ts:336–340` narrates the revealed role, and `src/components/voting/VotingResultsModal.tsx:78–82` renders `Revealed identity`. **This directly conflicts with the Stage 7 requirement that the exile cinematic must NOT reveal the eliminated player's hidden role or faction.**
   - `game/roles/roleRegistry.ts:726` defaults `executionDurationSec: 12` (clamped `6..45` in `server/gameManager.ts:1184`), whereas Stage 7 specifies a **5-second Council Voting Reveal interval** before the exile sequence.

---

## 2. Verified Current Architecture & File-by-File Inventory

| File | Current Role | Stage 7 Status |
|---|---|---|
| `shared/manorMovement.ts` (366 lines) | Pure single-chamber circular graph (`MANOR_OUTER_WALL_RADIUS = 10.6`, `PILLAR = 8.3`, `DAIS = 5.65`, `PROMENADE = 5.05`), 16 ring nodes, 4 alcoves, `N` `seat_i`/`stand_i` nodes. `MOVEMENT_ALLOWED_PHASES = Set(['LOBBY', 'DISCUSSION'])`. `MovementPose = 'seated' \| 'standing' \| 'walking'`. | `[VERIFIED EXISTING]` — single zone, bots only, no `sleeping`/exile/ghost poses. |
| `server/movementManager.ts` (729 lines) | Ephemeral, non-persisted bot movement manager driven by the 500ms tick (`MIN_STEP_DT_SEC = 0.05`, `MAX_STEP_DT_SEC = 0.6`, walk `1.35 m/s`, return `2.05 m/s`, `EMIT_POS_EPSILON = 0.015`, `ARRIVAL_EPSILON = 0.04`). Stage 6D.1 `isActorStationaryAtSeat()` prevents phase-transition teleports. | `[VERIFIED EXISTING]` — explicitly deletes non-bot actors (`tickRoom` L390) & skips humans (`syncActorsWithRoster` L505). |
| `server/gameManager.ts` (3,959 lines) | Authoritative room lifecycle, 500ms tick loop (`L834`), simultaneous night queue (`buildNightQueue` L2531), `submitNightAction` (`L2048–2265`), untimed immutable `submitVote` (`L2267–2316`), `checkPlayerAbandonmentExpiry` (`L2336–2363`), `enterVoting` (`L3416–3427`), `enterExecution` (`L3429–3558`), `checkVictoryAfterExecution` (`L3560–3591`), `buildClientState` (`L3661–3955`), chat auth (`getWritableChatChannels` L2502, `isAuthorizedHumanMessageForChannel` L2916), bot scheduling (`processBots`, `processBotSocial`). | `[VERIFIED EXISTING]` — solid authority foundation; lacks 10s night cutoff, exile phase split, zone filtering, ghost tasks, assassination cinematic triggers. |
| `server.ts` (1,426 lines) | Express + `ws` server, origin/CSRF checks, Zod schemas, rate limits, cookie/Bearer auth, `/ws` heartbeat (`25s` ping, `75s` stale). Client WS frames accepted: `auth`, `ping` only. Outgoing: `state`, `movement:snapshot`, `movement:delta`, `pong`. | `[VERIFIED EXISTING]` — `movement:*` broadcasts blindly to all sockets in `roomId` (`L463–472`); no human movement input frame. |
| `src/services/realtime.ts` (317 lines) | Single WebSocket client managing reconnect, revision mismatch checks, fallback polling, and `onMovement`. | `[VERIFIED EXISTING]` — no outgoing movement/cinematic/ghost-task frames. |
| `src/services/movementCache.ts` (28 lines) | Merges `movement:snapshot` / `movement:delta` for seamless `Lobby3D` ↔ `Game3D` handoff. | `[VERIFIED EXISTING]` — must key/reset safely on zone change. |
| `src/3d/proceduralManor.ts` (516 lines) | Single procedural Gothic circular Council Chamber. Perimeter wall intentionally skips segment `i === 0` (south camera sightline opening). Zero foyer, doors, stairs, bedrooms, or Ghost Realm. | `[VERIFIED EXISTING]` — single chamber only. |
| `src/3d/councilCharacters.ts` (783 lines) | Decoupled static `ChairRig` (with stationary `readyFlame` at `(0, 0.85, 0.62)`) and movable `AvatarRig` (`seatedPose`/`standingPose` binary visibility swap). `computeCouncilSeatTransforms()` dynamically scales `N` chairs (`6–20`). | `[VERIFIED EXISTING]` — no `sleeping` pose, no sit/stand blend, no spectral ghost material, no anonymous killer rig; forces dead avatars to stay seated in Council chairs (`L362–368`). |
| `src/3d/manorEngine.ts` (816 lines) | Direct Three.js engine (`pointerEvents = 'none'` on canvas L259), 5-light rig, quality tiers, reduced-motion snap, `applyCameraPreset` with subtle idle sway (`sin * 0.18`, `cos * 0.05`). | `[VERIFIED EXISTING]` — single fixed chamber camera with subtle drift; no zone switching, follow-camera, or cinematic camera tracks. |
| `src/3d/lightingChoreography.ts` (340 lines) | Public-only per-phase lighting presets with exponential damping and non-flashing `1.8s` `EXECUTION` dip (`>= 0.74x`). | `[VERIFIED EXISTING]` — reusable as Council/Foyer baseline; needs bedroom/Ghost Realm presets. |
| `src/3d/qualityProfile.ts` (141 lines) | WebGL probe + `software_safe` / `mobile_conservative` / `desktop` tiers. | `[VERIFIED EXISTING]` — ready to govern LOD/shadow/fog budgets across zones. |
| `src/3d/sceneInput.ts` (32 lines) | Strict public-only projection (`buildPublicManorSceneInput`). Never copies `privateRole`, `activePrompt`, `privateEvents`, `voteStatus`, `revealedRole`, `revealedFaction`, or `chat`. | `[VERIFIED EXISTING]` — privacy invariant must be preserved! |
| `src/3d/types.ts` (64 lines) | Public 3D scene interfaces (`ManorScenePlayer`, `ManorSceneInput`, `SeatTransform`). | `[VERIFIED EXISTING]` — needs optional public zone/cinematic descriptors without secret leaks. |
| `src/components/three/GothicManorCanvas.tsx` (73 lines) | React mount host for `ManorEngine` (`fixed inset-0 z-0 pointer-events-none`). | `[VERIFIED EXISTING]` — note actual path is `/src/components/three/GothicManorCanvas.tsx` (not `/src/3d/GothicManorCanvas.tsx`). |
| `src/pages/Lobby3DPage.tsx` (656 lines) | Lazy-loaded 3D lobby reusing `BotGuestsPanel`, `HostSettingsPanel`, `PlayerListPanel`, `ChatPanel`. | `[VERIFIED EXISTING]` — HUD sits over fixed diorama; no movement controls or landscape orientation gate. |
| `src/pages/Game3DPage.tsx` (1,615 lines) | Lazy-loaded 3D gameplay page reusing `GameViewportShell`, `SkillDeck`, `useCardDrag`, `ActionConfirmDock`, `TargetSelectionOverlay`, `VotingResultsModal`, `PrivateRoleCard`, `NightActionPanel`, `VotingPanel`. | `[VERIFIED EXISTING]` — portrait-first mobile shell (`< md`), desktop 12-col sidebar (`md+`); no landscape-first 3D HUD, joystick, WASD, or cinematic layer. |
| `src/components/game/GameViewportShell.tsx` (120 lines) | Responsive mobile/desktop container (`mp-landscape-shell-grid` in `src/index.css:279–300` for `orientation: landscape` & `max-height: 520px`). | `[VERIFIED EXISTING]` — reusable shell foundation, but layout is card/narrator-centered rather than open 3D viewport-centered. |
| `src/components/game/SkillDeck.tsx` (523 lines) | Collects role/instinct/vote/skip/abstain/ready/notes cards with drag/tap staging and Confirm/Skip semantics. | `[VERIFIED EXISTING]` — no 10s card disable lock and no 3D card-to-character launch animation. |
| `src/components/player/NightActionPanel.tsx` (262 lines) | Desktop night prompt panel; **already has `isLowTime = !isPaused && remainingMs > 0 && remainingMs <= 10000`** (`L49`) visual highlight, NOT an action lockout. | `[VERIFIED EXISTING]` — visual warning only; server & client still allow submission in last 10s. |
| `src/components/voting/VotingResultsModal.tsx` (136 lines) | Displays anonymous aggregate vote totals (`candidateResults`), total ballots, abstentions, **and `tally.revealedRoleName` if present** (`L78–82`). | `[VERIFIED EXISTING]` — `[CONFLICT]` with Stage 7 Section 13.D non-reveal rule. |
| `src/hooks/useFullscreen.ts` (205 lines) | Complete, tested browser fullscreen controller (`isFullscreenSupported`, `createFullscreenController`, `useFullscreen`). | `[VERIFIED EXISTING]` — no Screen Orientation API (`screen.orientation.lock`) or portrait fallback overlay yet. |
| `src/App.tsx` (960 lines) | Lazy-loads `Lobby3DPage` / `Game3DPage` behind `ErrorBoundary` + `Suspense`; keeps 2D bundle strictly clean of Three.js. | `[VERIFIED EXISTING]` — preserve lazy isolation invariant. |
| `game/engine/stateMachine.ts` (69 lines) | Strict phase transitions including `VICTORY_CHECK -> GAME_OVER \| NIGHT_INTRO \| DISCUSSION`. | `[VERIFIED EXISTING]` — **non-negotiable invariant** (`AGENTS.md`). |
| `game/engine/actionResolver.ts` (499 lines) | Pure 12-step night resolver (`resolveNight`) and `tallyVotes`. | `[VERIFIED EXISTING]` — authoritative kill/save/block/investigate logic; must stay unchanged. |
| `game/roles/roleRegistry.ts` (829 lines) | 15 roles, defaults: `nightActionDurationSec: 30` (`L724`), `morningDurationSec: 20` (`L725`), `executionDurationSec: 12` (`L726`), `nightIntroDurationSec: 15` (`L728`), `revealRoleOnElimination: true` (`L730`), `tieEliminatesNobody: true` (`L731`). | `[VERIFIED EXISTING]` — defaults diverge from Stage 7 5s reveal & no-reveal exile. |
| `game/narration/narratorTemplates.ts` (412 lines) | `buildExecutionNarration` (`L303–345`) outputs revealed role when `eliminated.revealedRoleName` is set. | `[VERIFIED EXISTING]` — `[CONFLICT]` if `revealRoleOnElimination` stays `true` in 3D. |
| `server/bots/botObservation.ts` (289 lines) & `botSocialObservation.ts` (487 lines) | Deeply frozen field-by-field allowlists; zero raw votes, zero other players' roles, strict channel read/write checks. | `[VERIFIED EXISTING]` — ghost tasks & clues must follow the same allowlist pattern. |
| `server/persistence/repository.ts` (198 lines) & `supabaseStore.ts` (950 lines) | Supabase PostgreSQL JSONB persistence (`rooms.settings`, `last_vote_summary`), `supabase/migrations/001`–`005`. | `[VERIFIED EXISTING]` — additive JSONB can persist room state without breaking 2D or requiring risky migrations. |

---

## 3. Grand Foyer (`LOBBY`) Architecture Analysis

- **Current State:** `[MISSING]` — `LOBBY` renders inside the single circular Council Chamber (`proceduralManor.ts`). Bots walk on the promenade ring (`r = 5.05`) and 4 alcoves; humans stand/sit at their chairs without controls.
- **Target Spatial Layout (`[PROPOSED]`):**
  - Separate logical zone `zone: 'foyer'` with distinct coordinate bounds (disjoint from Council Chamber, Bedrooms, and Ghost Realm — or toggled/swapped scene root so the GPU renders **only the player's active zone**).
  - Landmarks: oversized double **Grand Entrance Doors** (shared visual motif with the Council exit/exile doors), **fireplace + hearth lounge** (warm point/emissive reuse within the 5-light budget), **twin flanking grand staircases** (upper landing balustrade non-walkable or capped to keep pathfinding simple & fast), and **central arched passage** leading visually to the Council Chamber.
  - **20-Player Capacity:** Free-roam convex polygon / waypoint navmesh supporting `20` simultaneous living avatars (humans + bots) with soft separation steering (`minDist ~0.85m`) and deterministic spawn slots so 20 players never spawn stacked on `(0,0,0)`.
  - **Server-Authoritative Free Movement:** Humans send bounded velocity/direction intent vectors (not raw world coordinates!). Server clamps speed, checks collision SDF / walkable polygon bounds, updates authoritative `(x, z, yaw, pose)`, rejects out-of-bounds or cross-player inputs (`actorId` derived strictly from authenticated session, never client payload), and broadcasts only `foyer` occupants to `foyer` viewers.
  - **Transition to Council Chamber:** When `LOBBY -> ROLE_ASSIGNMENT` fires, actors smoothly transition/fade or walk into the central passage and mount onto their deterministic Council Chamber seats (`seat_i`). **No teleport snapping during active movement inside the same zone** (Stage 6D.1 invariant extended to cross-zone cut/fade transitions).

---

## 4. Council Chamber & Dynamic Seating (`6–20` Players)

- **`[VERIFIED EXISTING]` Seat Geometry Already Scales Dynamically:**
  - `src/3d/councilCharacters.ts:62–96` (`computeCouncilSeatTransforms`) creates exactly `players.length` chairs/seats (`6=6`, `10=10`, `20=20`) — it does **not** render 20 empty chairs for a 6-player match.
  - Radius formula: `seatRadius = clamp(3.25 + max(0, count - 6) * 0.048, 3.25, 3.92)`:
    - `6` players → `3.25m` (chord spacing `3.25m`)
    - `10` players → `3.442m` (chord spacing `2.13m`)
    - `20` players → `3.92m` (chord spacing `1.23m`)
  - Half-step offset `Math.PI / max(count, 6)` cleanly flanks the south camera sightline.
- **`[DEFECT/RISK]` Dense Array Index vs. `player.seatIndex`:**
  - Both `computeCouncilSeatTransforms()` (`councilCharacters.ts:80`) and `MovementManager.syncActorsWithRoster()` (`movementManager.ts`) iterate by sorted array index (`index` / `slotIdx`) rather than guaranteeing gap-free `seatIndex` persistence if a player leaves or disconnects in Lobby. During an active match, roster membership is locked, so indices match; on reconnect, server preserves `player.seatIndex` deterministically. Recommendation: enforce explicit deterministic `seatIndex` compaction on Lobby departure and preserve exact `seatIndex` everywhere post-start.
- **Chair vs. Avatar Split (`[VERIFIED EXISTING]`):** `ChairRig` and `AvatarRig` are already cleanly separated (`councilCharacters.ts:98–120`).
  - **Defect for Exile & Ghost Realm:** `readyFlame` is anchored on `ChairRig`, which is great for Lobby, and `CouncilCharacterManager.animateMovement()` (`L362–368`) currently keeps eliminated avatars **seated at their Council chair with darkened materials** instead of hiding them from living players and keeping their chair visibly empty (or softly dimmed/memorialized without revealing role). Stage 7 must leave eliminated chairs empty once the exile cinematic finishes (or after morning death reveal).
- **Doorway Requirement for Exile (`[MISSING]`):** `proceduralManor.ts` omits wall segment `i === 0` (south opening for camera sightline). For *The Manor's Judgment* exile walk, add grand double entrance doors on the **far north wall (`z < 0`, opposite camera)** so the exiled player naturally stands up, walks *away* from the camera between flanking chairs through the opening doors, and exits into mist — never colliding with the camera!

---

## 5. Fixed Cinematic Discussion Camera Analysis

- **User Decision:** During `DISCUSSION`, there must be **no player-relative rotation** — use a stable, elevated cinematic Council Chamber camera showing the central table and all seated participants (`6–20` chairs).
- **Current Camera Baseline (`src/3d/manorEngine.ts:590–611`):**
  - Landscape: `pos = (0, 4.65, 7.85)`, `lookAt = (0, 1.05, -0.3)`, `vFOV = 40°` → distance to center `d = 8.91m`.
  - Portrait: `pos = (0, 5.6, 9.6)`, `vFOV = 50°`.
  - Subtle idle sway: `swayX = sin(t * 0.22) * 0.18`, `swayY = cos(t * 0.17) * 0.05`.
- **Verified FOV Framing Math (Landscape `vFOV = 40°`, `tan(20°) = 0.3640`):**

| Player Count | `seatRadius` | Required Span (incl. `~0.35m` shoulder) | `16:9` (`aspect 1.78`, half-W `5.77m`) | `4:3` (`aspect 1.33`, half-W `4.32m`) | `667×375` Short Mobile (`aspect 1.78`, half-H `3.24m`) | `844×390` Wide Mobile (`aspect 2.16`, half-W `7.02m`) |
|---:|---:|---:|---|---|---|---|
| **6** | `3.25m` | `±3.60m` | Comfort (`62%`) | Comfort (`83%`) | OK (keep HUD slim) | Wide margin (`51%`) |
| **10** | `3.44m` | `±3.79m` | Comfort (`66%`) | Slight tight (`88%`) | OK (keep HUD slim) | Wide margin (`54%`) |
| **20** | `3.92m` | `±4.27m` | Comfort (`74%`) | **TIGHT (`99%`)** | Vertical HUD pressure | Comfort (`61%`) |

- **Recommendations (`[PROPOSED]`):**
  - **Disable idle camera sway during `DISCUSSION` (and `VOTING`)** when user decision requires a truly fixed cinematic frame (or keep sway strictly off under reduced motion).
  - Add a **distance zoom profile** keyed to `(seatCount, aspect)` so `4:3` tablets at `20` players pull back slightly (`z ≈ 8.9m–9.3m`, `y ≈ 5.1m–5.4m`), keeping all 20 avatars clearly inside safe margins.
  - **Camera Matrix Across All Phases:**
    - `LOBBY` (Foyer): Elevated smooth follow camera behind/above local avatar (no disorienting mouse-lock rotation required).
    - `ROLE_ASSIGNMENT` / `ROLE_BRIEFING`: Fixed elevated Council framing (same stability as `DISCUSSION`).
    - `NIGHT_INTRO`: Private bedroom elevated/3/4 explore camera following local player inside bedroom bounds.
    - `NIGHT_ACTIONS`: Locked bedside framing pointing at local sleeping avatar (leaves right side clear for Skill Deck + card launch path).
    - `MORNING_ANNOUNCEMENT`: Return to Grand Foyer/Manor exploration follow camera (living players) or Ghost Realm follow camera (ghosts).
    - `DISCUSSION` / `VOTING`: **Fixed cinematic Council Chamber camera** (zero user rotation).
    - `EXECUTION`: Fixed Council view during 5s vote reveal → subtle scripted dolly/pan framing the north **Grand Entrance Doors** during exile walk (no user rotation).
    - `GAME_OVER`: Elevated warm-lit Council Chamber overview (all participants revealed only after authoritative `GAME_OVER`).

---

## 6. Phase-Based Locations & Movement Policy Matrix

**`[CONFLICT]` with current `shared/manorMovement.ts`:**
Current code sets `MOVEMENT_ALLOWED_PHASES = new Set(['LOBBY', 'DISCUSSION'])` — the exact opposite of Stage 7 for `DISCUSSION`, `NIGHT_INTRO`, and `MORNING_ANNOUNCEMENT`!

| Game Phase | Living Human Location & Movement | Living Bot Location & Movement | Eliminated Player / Ghost Location & Movement | Camera Mode |
|---|---|---|---|---|
| `LOBBY` | **Grand Foyer** — Free roam (WASD / joystick) | **Grand Foyer** — Natural waypoint roam | N/A (all alive in Lobby) | Follow / Foyer overview |
| `ROLE_ASSIGNMENT` | **Council Chamber** — Auto-move to assigned seat (`seat_i`), input disabled | **Council Chamber** — Auto-move to assigned seat | N/A | Fixed Council |
| `ROLE_BRIEFING` | **Council Chamber** — Seated, private role card auth intact, input disabled | **Council Chamber** — Seated & still | N/A | Fixed Council |
| `NIGHT_INTRO` (*Nightfall*) | **Own Private Bedroom** (`bedroom:<selfId>`) — Free roam inside room | **Own Private Bedroom** (server-simulated / idle, never visible to others) | **Ghost Realm** — Free roam, spectral, ghost chat | Follow (bedroom / Ghost Realm) |
| `NIGHT_ACTIONS` | **Own Private Bedroom** — Auto-walk to bed, **sleeping pose**, input disabled, Skill Deck active | **Own Private Bedroom** — Sleeping (server state only; invisible to humans) | **Ghost Realm** — Free roam, ghost tasks active | Bedside fixed (living) / Follow (ghost) |
| `NIGHT_RESOLUTION` | **Own Private Bedroom** — Sleeping / cinematic hold (assassination ONLY for Assassin & victim) | Same server hold | **Ghost Realm** — Free roam (optional ambient non-identifying pulse) | Cinematic / Follow |
| `MORNING_ANNOUNCEMENT` (*Dawn*) | **Grand Foyer / Manor** — Return & free roam (dead players hidden & moved to Ghost Realm) | **Grand Foyer / Manor** — Free roam | **Ghost Realm** — Free roam, ghost tasks active | Follow (manor / Ghost Realm) |
| `DISCUSSION` | **Council Chamber** — Auto-return to seat & **stay seated** (input disabled) | **Council Chamber** — Auto-return to seat & **stay seated** | **Ghost Realm** — Free roam + spectral observation option (no interference) | **Fixed Cinematic Council** (living) / Follow (ghost) |
| `VOTING` | **Council Chamber** — Seated, immutable ballot | **Council Chamber** — Seated | **Ghost Realm** — Free roam / observing Council tally only | **Fixed Cinematic Council** (living) / Follow (ghost) |
| `EXECUTION` | **Council Chamber** — Seated during 5s reveal & exile cinematic | **Council Chamber** — Seated (if exiled: scripted door exit) | **Ghost Realm** (newly exiled transitions at end of walk!) | Fixed Council → scripted door exile track |
| `VICTORY_CHECK` | Hold current zone silently | Hold current zone silently | Hold current zone silently | Hold |
| `GAME_OVER` | **Council Chamber** — All gathered, authoritative victory & full roster reveal | **Council Chamber** — Celebratory/solemn idle | **Council Chamber** (returned for final ceremony) | Elevated warm Council |
| `PAUSE` | **ALL movement & timers frozen** in current zone; resume with zero teleport | Frozen; resume with zero teleport | Frozen; resume with zero teleport | Locked current frame |

**Note on `Shared Display Mode` (`isDisplayMode: true`):** Strictly public view only! Never enters a private bedroom, never renders Ghost Realm players/chat/tasks, never receives assassination cinematics, never shows secret roles/targets/ballots. Display Mode remains locked to public Grand Foyer / Council Chamber views.

---

## 7. Human Movement Controls, Orientation & Fullscreen

- **Current Status:**
  - `[MISSING]` Desktop WASD/Arrow movement handler (no `KeyW`/`ArrowUp` listeners anywhere).
  - `[MISSING]` Mobile lower-left virtual joystick (touch-safe, non-overlapping with Skill Deck/chat).
  - `[MISSING]` Screen Orientation API (`screen.orientation.lock('landscape')`) & portrait fallback prompt.
  - `[VERIFIED EXISTING]` `src/hooks/useFullscreen.ts` already handles `requestFullscreen` / `exitFullscreen` safely with error/busy/unsupported states.
  - `[VERIFIED EXISTING]` `src/index.css:279–344` already defines `@media (orientation: landscape) and (max-height: 520px)` compact rules (`.mp-landscape-shell-grid`, `.mp-tcg-showcase`).
- **Desktop Controls (`[PROPOSED]`):**
  - `WASD` + `Arrow` keys mapped relative to the active camera forward/right ground-plane vectors (`XZ`).
  - **Strict Typing Block:** Ignore all movement keys whenever `document.activeElement` matches `input`, `textarea`, `select`, or `[contenteditable="true"]`, or while a modal/overlay/pause screen is open.
  - Also clear held keys on `window.blur` and `document.visibilitychange` (`hidden`) to eliminate "stuck key" drift!
  - Input throttling: emit quantized directional intent (`{ dx, dz, seq }`, normalized `hypot <= 1`) over WS at `10–15 Hz` max (plus immediate `{ dx: 0, dz: 0 }` stop packet), never raw client position.
- **Mobile & Tablet Landscape Controls (`[PROPOSED]`):**
  - Lower-left floating **virtual joystick** (deadzone `0.12`, clamp radius `48px`, `touch-action: none`, multi-touch pointer ID tracking so simultaneous thumb movement + tapping a card/button works cleanly without conflicts).
  - Rendered **only** when `isMovementAllowedForPlayer(phase, isAlive, isPaused)` is true (auto-hidden/disabled when seated in `DISCUSSION`, `VOTING`, `ROLE_BRIEFING`, or sleeping in `NIGHT_ACTIONS`).
  - **Android vs. iOS Safari Reality Check:**
    - **Android Chrome:** Generally supports `requestFullscreen()` on user gesture + `screen.orientation.lock('landscape')` while fullscreen.
    - **iOS Safari (iPhone):** Does **NOT** support `documentElement.requestFullscreen()` on non-video elements reliably and does **NOT** support `screen.orientation.lock()`. Users must rotate their device physically (or install PWA with `orientation: landscape`).
    - **Mandatory Fallback:** A crisp, non-blocking (or phase-safe modal during 3D exploration) **Portrait Rotate Prompt** overlay instructing mobile players to rotate to landscape — while never breaking auth, chat, pause, or voting if a user stays in portrait or on desktop narrow split-screen.

---

## 8. Dedicated 3D Gameplay HUD Layout Architecture

- **Current Status:** `Game3DPage.tsx` currently reuses the portrait-first 2D card shell (`GameViewportShell`), which places narrator + skill cards across the center of the screen over the dimmed 3D scene.
- **Target Landscape-First 3D HUD (`[PROPOSED]`):**
  - **Top Edge (Minimal Slim Bar):** Phase badge, Day/Night counter, single authoritative server countdown (`useServerCountdown`), room code, Pause/Resume, connection alert, fullscreen toggle, settings gear.
  - **Lower-Left Corner:** Virtual joystick (coarse touch/mobile, only during roaming phases) OR subtle desktop `WASD` movement hint pill (auto-dimmed when seated/sleeping).
  - **Lower-Right / Right Edge:** Collectible **Skill Deck** (existing `SkillDeck` artwork/descriptions/role permissions/Skip card, compactly anchored so the center 3D scene stays clearly visible).
  - **Upper-Right / Side Drawers:** Collapsible **Chat** (preserving isolated `lobby`/`public`/`imposter`/`ghost` tabs + unread badge), **Guest List / Roster**, **My Role** (strictly concealed-by-default), **Ghost Evidence Progress Bar** (shared progress in Ghost Realm / minimal diegetic counter for living players).
  - **Zero `backdrop-blur`** (`AGENTS.md`/Stage 3–6 perf discipline — keep translucent dark panels + crisp brass/slate borders for GPU safety).
  - **Pointer Handling:** `GothicManorCanvas` stays `pointer-events-none` unless a specific 3D raycast interaction is introduced later; HUD controls explicitly use `pointer-events-auto`.

---

## 9. Private Bedroom Architecture & Security Isolation

- **User Decision:** Each living player receives an **individual private bedroom** during `NIGHT_INTRO` and `NIGHT_ACTIONS`. No sharing, entering, or inspecting another player's bedroom.
- **Critical Security Finding (`[DEFECT/RISK]`):**
  - **Client-side hiding is completely insufficient.** Today, `server.ts:463–472` sends **every** `movement:*` message to **every** socket in `roomId`. If bedrooms share coordinates or broadcast coordinates globally, a modified client could read every other player's movement, sleep state, or visit activity via DevTools!
- **Required Server-Side Isolation (`[PROPOSED]`):**
  - **Logical Zone Tag:** Every player gets a deterministic private zone ID `bedroom:<playerId>` (assigned server-side upon `ROLE_ASSIGNMENT -> NIGHT_INTRO`; restored on reconnect via authenticated session; cleaned up on death or `restartToLobby`).
  - **Strict WS Recipient Filtering:** In `server.ts` / `MovementManager`:
    - When `actor.zone.startsWith('bedroom:')`: **ONLY** sockets whose authenticated `client.playerId === ownerPlayerId` may receive that actor's `movement:snapshot` or `movement:delta`. **Zero** bytes sent to other players, ghosts, bots, or Shared Display Mode!
    - Reject any client frame attempting to specify a zone or cross bedroom bounds.
  - **Single Reusable Local-Origin Geometry:** All clients render the exact same bedroom 3D mesh template at `(0, 0, 0)` (tinted only with neutral/public avatar props, **zero** role-revealing furniture). The client only ever knows its own room because the server only ever sends its own player's bedroom state!
  - **Performance Bonus:** Zero extra GPU geometry cost for 20 bedrooms — only **1** bedroom is instantiated per client!
  - **Reconnect Safety:** On WS reconnect during `NIGHT_INTRO`/`NIGHT_ACTIONS`, server checks `player.isAlive`, computes `zone = bedroom:<player.id>`, and sends a scoped snapshot containing strictly that single actor (sleeping if `NIGHT_ACTIONS`, standing/roaming if `NIGHT_INTRO`).

---

## 10. Night Skills & 10-Second Submission Cutoff Analysis

- **Verified Current Behavior:**
  - `server/gameManager.ts:2076`: `submitNightAction()` rejects only when `now >= room.phaseDeadlineAt`.
  - `src/components/player/NightActionPanel.tsx:49`: Already flags `isLowTime = !isPaused && remainingMs > 0 && remainingMs <= 10000`, **but** keeps buttons clickable until `remainingMs <= 0`.
  - `game/roles/roleRegistry.ts:724`: Default `nightActionDurationSec = 30`.
  - `server/gameManager.ts:1182`: Clamps `nightActionDurationSec` to **`15..120` seconds**!
- **`[DEFECT/RISK]` Minimum Night Duration vs. 10s Cutoff:**
  - If a host sets `nightActionDurationSec = 15`, subtracting a 10-second cutoff leaves **only 5 seconds** to read targets and act! Recommend raising the minimum clamp in Stage 7 to `25–30s` (or making the cutoff explicitly documented as `NIGHT_CUTOFF_MS = 10_000` with `min = 25s` in 3D mode).
- **`[PROPOSED]` Authoritative Cutoff Design:**
  - Define `export const NIGHT_ACTION_CUTOFF_MS = 10_000;` (shared server constant, **never** trust client clocks).
  - In `submitNightAction()` (server-side):
    - Reject **new** or **modified** submissions when `room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt - NIGHT_ACTION_CUTOFF_MS` (HTTP `408`, message: `"The night action window has locked for final resolution."`).
    - **Idempotency Replay Preserved:** Check `room.idempotencyKeys.has(idempotencyKey)` and `inFlightNightActionKeys` **before** or safely with the cutoff check so a pre-cutoff accepted retry never returns a false error!
    - **Accepted Pre-Cutoff Actions Survive Animation Playback:** Once validated and pushed to `room.nightActions` before `deadline - 10s`, a player's action remains queued in `room.nightActions` even while their 3D skill-card animation finishes during the final 10 seconds.
    - **Bots Obey Identical Cutoff:** Update `processBots()` scheduling so bots target `[phaseStartedAt + stagger, phaseDeadlineAt - NIGHT_ACTION_CUTOFF_MS - 1_500]` and route through `submitNightAction()` so bots cannot cheat the cutoff!
    - **Pause Interaction:** Existing `pauseGame()`/`resumeGame()` freezes `pausedRemainingMs` and shifts `phaseDeadlineAt` on resume, so `deadlineAt - 10_000` automatically pauses and resumes with zero drift.
    - **No Auto-Skip Change:** Players who neither submit nor explicitly skip before cutoff resolve cleanly as no-action (preserving existing Confirm vs. Skip semantics and `active.skipped` finality).
    - **Client UX:** Disable/grey out all targetable skill cards & confirm buttons when `!isPaused && remainingMs <= 10_000`, showing a calm `"Resolving in X..."` lock state while allowing any already-launched animation to finish cleanly.

---

## 11. Night Skill Card Animations & Privacy

- **Current Status:** `[MISSING]` — Cards confirm via REST/overlay with zero 3D card-to-character animation.
- **Proposed Flow (`[PROPOSED]`):**
  1. Player selects card + target (or Skip) and taps **Confirm** (strictly before `deadline - 10s`).
  2. Client shows a smooth, local-only card flight (card rises from lower-right deck → arcs toward local avatar's bedside in bedroom → neutral rune/glow skill pulse → awaits server HTTP response).
  3. **Authoritative Gate:** Final visual confirmation (e.g., green seal vs. rejected shake) reflects **only** the server response (`ok: true` vs. error). If server rejects (e.g., cutoff race, stale prompt, invalid target), animation smoothly cancels/reverts without faking success.
  4. **Privacy Guarantee:** Skill-card animations are **100% local to the acting player's bedroom**. Zero target names, role glyphs, card flights, or animation events are ever broadcast to other players, ghosts, or Display Mode!
  5. **Bot Compatibility:** Bots never play local human animations and never emit public night-action indicators. Their actions run silently on the server within identical role/cutoff rules.
  6. **Reduced Motion:** Under `prefers-reduced-motion: reduce`, skip card arc flight and show instant fade/seal state.

---

## 12. Assassination Cinematics & Anonymous Killer Model

- **Current Status:** `[MISSING]` — No assassination cinematic, no separate black-clothed killer rig, no private cinematic WS event.
- **Strict Anonymity & Security Requirements (`[PROPOSED]`):**
  - **Recipients:** Server sends a **private** ephemeral WS event `{ type: 'cinematic:assassination', ... }` **strictly to:**
    1. The **Assassin** (if human & connected) — sees the night strike scene.
    2. The **Victim** (if human & connected) — sees **ONLY a completely separate, generic, anonymous black-clothed hooded figure mesh** (`createAnonymousKillerRig()` in `src/3d/councilCharacters.ts`).
    - **CRITICAL:** Never reuse the Assassin player's `AvatarRig`, cloak color, `AVATAR_ACCESSORY_STYLE`, name, `playerId`, `seatIndex`, or `userData`! Zero identifying fields are sent in the victim's payload (`{ role: 'victim', eventId, durationMs }` only).
  - **Bodyguard Intercept / Doctor Save:**
    - If Doctor/Self-Defense saves the target: **no** lethal assassination cinematic plays (optional subtle neutral shield flash only to Doctor/saved target per existing private events — never revealing the Assassin!).
    - If Bodyguard intercepts and dies: cinematic recipients reflect the actual server outcome without exposing the Assassin's identity.
  - **Timing vs. Night Resolution:** Play during the transition window between `NIGHT_ACTIONS` lock / `NIGHT_RESOLUTION` and `MORNING_ANNOUNCEMENT` (bounded, e.g. `4–6s`, never blocking `NIGHT_RESOLUTION` integrity or delaying match progression if a client disconnects/skips/has WebGL unavailable).
  - **Bots as Killer or Victim:** Works seamlessly (no WS sent to bot; human victim still sees anonymous killer model; human Assassin still sees strike scene).
  - **Reconnect / Skip / Failure Safety:** If a player reconnects after the cinematic window or has WebGL `unavailable`/`context_lost`, simply drop/skip the cinematic and show authoritative `MORNING_ANNOUNCEMENT` state. Zero gameplay rules change (`resolveNight` remains untouched).

---

## 13. *THE MANOR'S JUDGMENT* — Council Voting Reveal & Manor Exile Cinematic

> Dedicated comprehensive audit covering requirements **A through I**.

### A. Untimed Voting (`[VERIFIED EXISTING]`)
- `server/gameManager.ts:3416–3427` (`enterVoting`) **already sets `room.phaseDeadlineAt = null`**.
- `submitVote()` (`server/gameManager.ts:2267–2316`) **already enforces:**
  - Living, non-abandoned, authenticated player only (`403` for Display Mode, dead, abandoned).
  - Single immutable ballot (`409` on attempting to change vote).
  - No self-voting (`400`).
  - Mayor `voteWeight: 2` applied server-side from `ROLE_REGISTRY`.
  - Bots submit via the exact same `submitVote()` path during `processBots()`.
  - `checkPlayerAbandonmentExpiry()` (`L2336–2363`) prevents deadlock if a human disconnects past `playerDisconnectGraceMs`.
- **Stage 7 Action Needed:** None for voting mechanics — preserve verbatim!

### B. Public Aggregate Vote Reveal (`[VERIFIED EXISTING]` + `[CONFLICT]`)
- `enterExecution()` (`server/gameManager.ts:3429–3498`) already builds `lastVoteSummary.candidateResults` sorted by `votes DESC, seatIndex ASC` containing **only** `{ playerId, playerName, avatar, seatIndex, votes, isEliminated }`, plus `totalVotes` and `abstainCount`.
- **Secret Ballot Privacy (`Option A`):** Zero voter-to-candidate mappings exist anywhere in `ClientGameState`, `VoteStatusDTO`, WS frames, or `VotingResultsModal`.
- **`[CONFLICT]` — Hidden Role/Faction Reveal:**
  - **Current Default:** `game/roles/roleRegistry.ts:730` sets `revealRoleOnElimination: true`.
  - **Current Code Path:**
    1. `server/gameManager.ts:3472–3484` copies `rec.roleId` & `faction` into `victim.revealedRole`, `victim.revealedFaction`, `lastVoteSummary.revealedRoleName`, and `lastVoteSummary.revealedFaction`.
    2. `game/narration/narratorTemplates.ts:336–340` narrates `Revealed identity: ${eliminated.revealedRoleName}.`
    3. `src/components/voting/VotingResultsModal.tsx:78–82` renders `Revealed identity: {tally.revealedRoleName}`.
  - **Stage 7 Requirement (Section 13.D):** *"The exile must not reveal the eliminated player's hidden role or faction."*
  - **Required Human Decision Before Stage 7B:** Choose one:
    - **Option 1 (Recommended for 3D Manor):** Force/default `revealRoleOnElimination: false` for **3D mode rooms** (leaving 2D rooms untouched with their host-configurable setting).
    - **Option 2:** Change the global default to `false` for both 2D and 3D (note: affects existing 2D matches and may require updating 2D regression expectations).
    - **Option 3:** Keep the host toggle, and strictly omit role/faction from the **exile cinematic** while honoring the host toggle only in text/UI (weaker secrecy — inconsistent with "must not reveal").

### C. Five-Second Results Interval (`[CONFLICT]` + `[PROPOSED]`)
- **Current Default:** `game/roles/roleRegistry.ts:726` sets `executionDurationSec: 12` (clamped `6..45` at `server/gameManager.ts:1184`).
- **Stage 7 Requirement:** **Exactly 5 seconds (`5,000ms`)** synchronized server-side results interval after voting finishes, before the exile walk (or before advancing on tie/no-elimination).
- **Proposed Sub-Phase Timing (preserving `EXECUTION` phase inside `stateMachine.ts`!):**
  - Keep `EXECUTION` as the single authoritative phase so `VICTORY_CHECK` transitions (`game/engine/stateMachine.ts`) are **NOT modified** (honoring `AGENTS.md` invariant!).
  - Track ephemeral/JSONB sub-stage metadata on `EXECUTION`:
    - `verdictRevealEndsAt = phaseStartedAt + 5_000` (5s synchronized public vote tally reveal).
    - If `eliminatedPlayerId === null` (tie / zero elimination): `phaseDeadlineAt = verdictRevealEndsAt` (5s total, then `VICTORY_CHECK`!).
    - If `eliminatedPlayerId !== null`: `phaseDeadlineAt = verdictRevealEndsAt + EXILE_CINEMATIC_MS` (e.g. `~7–9s` scripted stand → walk to north doors → doors open → exit → doors close → Ghost Realm transition).
  - **Vote Lockout:** Already guaranteed — `submitVote()` rejects any frame when `room.phase !== 'VOTING'`.
  - **No Early Exile:** Exile cinematic starts strictly when `serverTime >= verdictRevealEndsAt` **after** authoritative `enterExecution()` has finalized the tally.
  - **Reconnect Mid-Interval:** Server sends `phaseStartedAt`, `verdictRevealEndsAt`, and `phaseDeadlineAt`; client seeks directly to remaining countdown or current exile progress (`clamp((serverTime - verdictRevealEndsAt) / EXILE_CINEMATIC_MS, 0, 1)`).

### D. Manor Exile Cinematic (`[MISSING]` + `[PROPOSED]`)
- Sequence anchored to north **Grand Entrance Doors** (`z < 0`, opposite the Council camera so the camera watches the exiled player depart away from the table):
  1. `0.0s – 1.0s`: **Stand Up** — Exiled `AvatarRig` smoothly transitions from seated to standing beside its chair (other living avatars remain seated, heads gently tracking).
  2. `1.0s – 4.5s`: **Walk to Doors** — Follows valid central aisle waypoints avoiding the table and seated chairs (`ChairRig` stays empty behind them).
  3. `4.5s – 5.8s`: **Doors Open** — Twin north Gothic doors swing outward into fog/moonlight with warm-vs-cold contrast lighting + creak cue.
  4. `5.8s – 7.2s`: **Exit Manor** — Exiled avatar walks through threshold into mist and fades out.
  5. `7.2s – 8.2s`: **Doors Close** — Heavy twin doors swing shut + solemn thud cue.
  6. `8.2s+`: **Ghost Transition** — For the exiled player only, camera fades through indigo mist straight into the **Ghost Realm** (spectral material, free roam, ghost chat unlocked). Living players stay in Council Chamber with the exiled player's chair now empty!
- **Strict Non-Reveal:** Uses only public `avatar`, `name`, and neutral cloak colors. Zero role/faction emblems, aura tints, or dramatic sound variations by faction!

### E. Player Perspectives
- **Living Voters (Humans):** Watch 5s tally reveal on fixed Council view → scripted north-door exile cinematic → chair remains empty → transition to `NIGHT_INTRO` (own bedroom) or `GAME_OVER`.
- **Exiled Player:** Watches 5s tally reveal → watches own avatar walk out doors → fades seamlessly into **Ghost Realm** with spectral avatar, ghost movement unlocked, Ghost Chat unlocked, and personal Ghost Task assigned.
- **Existing Ghosts:** Stay inside **Ghost Realm**; receive 5s public tally summary banner and brief neutral arrival fade as the newly exiled ghost joins them in Ghost Realm.
- **Bots (Living / Exiled / Ghost):** Living bots stay seated. If a bot is exiled, living players watch the exact same scripted exile walk; once completed, the bot enters Ghost Realm server state.
- **Shared Display Mode:** Watches 5s public tally reveal + scripted north-door exile cinematic (zero roles/factions/ballot history).

### F. No-Elimination Outcome (Tie / All Abstain)
- `server/gameManager.ts:3445` hardcodes `tieEliminatesNobody: true` (ties never pick a random player).
- Shows 5s synchronized reveal (`Council Tied — No Elimination` or `No One Eliminated`) with aggregate totals + abstentions.
- **Zero exile cinematic** plays; everyone remains seated; after 5s, advances to `VICTORY_CHECK -> NIGHT_INTRO`.

### G–H. Server Authority & Preserved Invariants
- Server alone determines: voting completion, Mayor 2x weight, aggregate tally, tie resolution, elimination (`isAlive = false`, `eliminationReason = 'day_vote'`), `VICTORY_CHECK`, `GAME_OVER`, and Ghost Realm entry.
- **Non-Negotiable Invariants Preserved:** `ALLOWED_TRANSITIONS` (`VICTORY_CHECK`), `ALIVE`/`KILLED`/`VOTED OUT` lifecycle states, `Option A` anonymous ballots, independent Joker/Executioner post-vote win triggers (`server/gameManager.ts:3500–3549`), Ghost Chat write-only authorization (`!player.isAlive`).

### I. Required Test Plan (18 Voting & Exile Scenarios)

| # | Scenario | Verification Type |
|---:|---|---|
| 1 | Untimed voting stays open indefinitely while >=1 eligible living human hasn't voted | Automated (`gameManager`) |
| 2 | Voting closes strictly when last eligible living voter (human or bot) casts/abstains | Automated (`gameManager`) |
| 3 | Disconnect grace expiry removes stalled human voter without deadlock | Automated (`gameManager`) |
| 4 | Immutable ballot rejects vote changes (`409`) | Automated (`gameManager`) |
| 5 | Mayor `voteWeight: 2` accurately reflected in aggregate candidate totals | Automated (`actionResolver` + `gameManager`) |
| 6 | Secret ballot anonymity: zero voter-to-candidate mapping in HTTP/WS/Display/bots | Automated (`buildClientState` + WS) |
| 7 | Post-vote aggregate tally includes 0-vote living candidates + abstentions | Automated (`gameManager`) |
| 8 | 5-second reveal interval enforced server-side before exile/next phase | Automated (`tick` + timing) |
| 9 | Votes rejected immediately once `EXECUTION` starts (`phase !== 'VOTING'`) | Automated (`gameManager`) |
| 10 | Exile sequence never triggers before authoritative tally & 5s interval finish | Automated (state/movement) |
| 11 | **Non-reveal invariant (3D):** exiled player's hidden role/faction absent from tally, narrator, scene input, and exile payload | Automated (security test) |
| 12 | Tie / all-abstain outcome: 5s reveal, zero exile cinematic, advances cleanly | Automated (`gameManager`) |
| 13 | Exiled human transitions to Ghost Realm & gains ghost chat/movement post-walk | Automated + Browser |
| 14 | Exiled bot executes identical exile walk & enters Ghost Realm server state | Automated + Browser |
| 15 | Existing ghosts remain isolated in Ghost Realm & see newly arrived ghost | Automated + Browser |
| 16 | Reconnect mid-5s reveal and mid-exile walk restores exact phase/progress | Automated + Browser |
| 17 | Pause/resume mid-5s reveal or mid-exile freezes timers & animations with zero teleport | Automated + Browser |
| 18 | **2D Mode Regression:** 2D rooms keep existing modal flow, zero Three.js/exile overhead | Automated + Bundle Check |

---

## 14. Ghost Realm Architecture & Isolation

- **Current State:** `[MISSING]` — Eliminated players remain seated in darkened Council chairs (`src/3d/councilCharacters.ts:362–368`) visible to living players.
- **Target Architecture (`[PROPOSED]`):**
  - Dedicated logical zone `zone: 'ghost_realm'` with its own atmospheric procedural chamber (floating stone sanctuary, spectral cyan/mist lighting, translucent lanterns, memory pedestals for Ghost Tasks).
  - **Strict Server Visibility Filter:**
    - `ghost_realm` movement frames broadcast **ONLY** to authenticated sockets where `!player.isAlive` (never living players, never Display Mode).
    - Once a player dies (via night kill, bodyguard sacrifice, or vote exile), their avatar is removed from living-visible Council/Foyer movement sets immediately upon entering Ghost Realm (no lingering darkened body in Council chairs).
  - **Spectral Appearance:** Dedicated translucent cool-silver/cyan emissive material (`transparent: true, opacity: 0.58`, subtle hover bob) on a standard `AvatarRig` (no hidden role accessories!).
  - **Ghost Chat Integration:** Reuses existing `'ghost'` channel (`getWritableChatChannels` L2505 already allows eliminated players strictly `'ghost'`, never `'public'`).
  - **Zero Physical Interference:** Ghosts can never enter Foyer/Council/Bedrooms, block movement, submit night actions, vote, or influence living players' cameras.
  - **Optional Selected Public Observation & Assassination Cue:** Ghosts may view the **public** Council tally / morning report (matching existing read access `['public', 'ghost']` at L2486) and optionally see a **non-identifying** distant ripple/chime pulse in Ghost Realm when a night fatality occurs — **never** seeing the Assassin's identity, targets, or private bedroom interiors.
  - **Persistent Phase Rule:** Ghosts stay in `ghost_realm` throughout `NIGHT_INTRO`, `NIGHT_ACTIONS`, `MORNING_ANNOUNCEMENT`, `DISCUSSION`, `VOTING`, and `EXECUTION` — rejoining the living Council overview only at `GAME_OVER`.

---

## 15. Individual Ghost Tasks & Shared Progress — *THE FORGOTTEN EVIDENCE*

- **User Decision:** Eliminated players each receive **individual unique tasks** in Ghost Realm contributing to **one shared progress bar**. Reaching the threshold awards the living crew a **balanced, verified, non-role-revealing clue**.
- **Design Principles (`[PROPOSED]`):**
  - **Server-Authoritative Assignment:** On death (or match transition), assign `K` (e.g. `2–3`) deterministic, non-overlapping interactable tasks located at Ghost Realm waypoints (`interact_evidence_lectern`, `align_clock_hands`, `gather_ash_shard`, etc.).
  - **Role-Independence & Fairness:** Tasks and rewards **never** depend on the ghost's former role/faction (even an eliminated Imposter ghost can only perform the same neutral evidence tasks or — **design question to confirm** — should eliminated Imposters be excluded from advancing Crew evidence or given cosmetic decoy tasks? *Recommended:* Keep tasks neutral and **exclude/cap eliminated Imposters from advancing living Crew's shared progress bar**, OR make every clue strictly non-role-revealing and symmetric so dead Imposters cannot sabotage or unfairly meta-game!).
  - **Safe, Non-Role-Revealing Clue Pool:** When shared progress hits `100%` (e.g. `max(4, ceil(deadCount * 2))` weighted tasks — scaled dynamically so early deaths don't auto-win and late games can still complete!), the server injects **one verified public clue** into the next `MORNING_ANNOUNCEMENT` / public narrator log, e.g.:
    - *"At least one guest stepped outside their chamber on Night N."* (verified from `visitedByPlayer`)
    - *"A protective hand deflected danger during Night N."* (only if true)
    - *"The previous council vote included at least one abstention."* (only if true)
    - **NEVER** names a player's role or faction, never directly outs the Assassin, and never leaks private chat or ballot mappings!
  - **Anti-Manipulation & Dedupe:**
    - Server verifies: `!player.isAlive`, task assigned to `player.id`, task not already completed (`completedTaskIds`), minimum interaction duration / proximity check (`dist <= 1.8m` in `ghost_realm`), room not paused, idempotency key.
    - Reject duplicate submissions (`409`), cross-player task IDs (`403`), or living-player requests (`403`).
  - **Reconnect & Bot Ghosts:**
    - Persist `{ tasks, completedIds, sharedProgress, sharedThreshold, cluesUnlocked }` in ephemeral room state + additive JSONB snapshot (zero SQL migrations required).
    - Bot ghosts can periodically walk to their assigned Ghost Realm task node and complete it after a realistic bounded delay (scaled below human speed so bots never insta-finish the bar!).
  - **Match Reset:** `restartToLobby()` clears all ghost tasks, progress, and unlocked clues completely.

---

## 16. Bot & Human Coexistence Architecture

- **Current Gap (`[DEFECT/RISK]`):** `MovementManager` explicitly deletes/skips non-bot players (`server/movementManager.ts:390, 505`).
- **Unified Actor Model (`[PROPOSED]`):**
  - Extend `MovementActorState` with `isBot: boolean` and `zone: ManorZone`.
  - **Humans:** Driven strictly by throttled server-validated directional intent packets (`movement:input` `{ seq, dx, dz }`) clamped to zone walkable polygon + speed cap (`HUMAN_WALK_SPEED_MPS ~2.6`, slightly snappier than bot stroll `1.35`).
  - **Bots:** Driven strictly by server-side waypoint navigation (same zone graph & collision bounds as humans!).
  - **Zero Special Privilege:** Bots obey the exact same phase locks (seated in `DISCUSSION`/`VOTING`, sleeping in `NIGHT_ACTIONS`, 10s night cutoff, immutable votes, Ghost Realm isolation).
  - **Collision Soft Separation:** Lightweight radius repulsion (`~0.65m`) prevents 20 players/bots from stacking solidly into a single silhouette without expensive physics engines.

---

## 17. Transport, Protocol & Security Boundary Summary

| Channel / Frame | Direction | Auth / Filtering | Payload Limit |
|---|---|---|---|
| `movement:input` (NEW WS) | Client → Server | Authenticated living/ghost session; **derives `playerId` from socket**, ignores client zone/id/pos; rate-limited (`<= 20 Hz`) | `{ type, seq, dx, dz }` (`< 80 B`) |
| `movement:snapshot` / `delta` | Server → Client | **ZONE + VISIBILITY FILTERED** (living never get `ghost_realm`; nobody gets another player's `bedroom:<id>`; Display Mode gets public zones only) | Quantized `x, z, yaw, pose, zone` |
| `cinematic:assassination` (NEW WS) | Server → Client | **Recipient-locked:** Assassin & victim only. Victim payload contains **zero** killer identity fields. | `{ type, eventId, role, durationMs }` |
| `cinematic:exile` (NEW WS) | Server → Client | Public Council/Display + newly exiled (no role/faction fields!) | `{ type, playerId, startedAt, endsAt }` |
| `POST /api/ghost/task/complete` (NEW HTTP) | Client → Server | `!player.isAlive`, owner of `taskId`, proximity in `ghost_realm`, not paused, rate-limited | `{ taskId, idempotencyKey }` |
| `ClientGameState` (Existing) | Server → Client | Unchanged public/private separation (`hostBotConfig` host-only, `privateRole` self-only, `Option A` tally only). Optional public `ghostEvidenceProgress` (`{ completed, threshold }`). | Unchanged structure |

**2D Mode Isolation Guarantee:** Zero movement input handlers, Three.js geometry, bedroom logic, Ghost Realm scenes, or cinematic modules enter `src/pages/LobbyPage.tsx`, `src/pages/GamePage.tsx`, or the root `index-*.js` entry bundle.

---

## 18. Performance, GPU & Hosting Budget (Vercel + Render + Supabase)

- **Render Single-Instance Server:**
  - `20` actors × `15 Hz` movement input → capped server broadcast at `5 Hz`–`10 Hz` (or existing `500ms` tick upgraded to `100ms`–`150ms` **only** when a 3D room has active moving humans, staying `500ms` idle/2D!).
  - Bandwidth estimate for `20` players in Foyer: ~`20 * 48 B * 8 Hz ≈ 7.7 KB/s` per client (`~154 KB/s` fan-out per full 20-player room) — well within single-instance Node capacity.
  - **Zero Supabase writes for movement!** Movement remains 100% ephemeral in RAM.
- **Browser GPU / Three.js Budget:**
  - Render **one active zone scene graph** at a time (unload/hide inactive zones cleanly; reuse shared geometries/materials).
  - Keep existing **5-light budget** (`hemi`, `key`, `rim`, `candelabra`, `chandelier`) — swap light color/intensity presets instead of spawning 20+ dynamic point lights (which cripples mobile WebGL!).
  - Reuse existing `qualityProfile.ts` tiers (`software_safe`, `mobile_conservative`, `desktop`); **zero `backdrop-blur`** anywhere in 3D HUD.
  - **Memory Cleanup:** Dispose bedroom/foyer/ghost geometries and textures properly when leaving a room or triggering WebGL context loss.
- **Supabase PostgreSQL:**
  - **Zero mandatory SQL migrations!** Additive JSONB under existing `rooms.settings` / `last_vote_summary` (or ephemeral-only for pure presentation timers).

---

## 19. Recommended Phased Implementation Roadmap (Stage 7B–7F)

| Stage | Scope | Dependencies | Hard Stop Gate |
|---|---|---|---|
| **Stage 7B** | **Multi-Zone Manor Foundation & Human Movement** — Zone enum (`foyer`, `council`, `bedroom`, `ghost_realm`), **zone-filtered WS broadcasts**, Grand Foyer procedural hall, dynamic north Council entrance doors, unified bot+human `MovementManager`, `movement:input` WS intent handler, desktop `WASD`/arrows (typing-blocked) + mobile lower-left virtual joystick, updated phase movement matrix (living seated in `DISCUSSION`!), orientation/portrait fallback prompt using existing `useFullscreen.ts`. | Approval of Stage 7A decisions (esp. Section 20) | Verify 20-player foyer roam, WS bedroom/ghost isolation tests, `CLEAN_2D_BUNDLE` |
| **Stage 7C** | **Private Bedrooms, Night 10s Cutoff & Card Animations** — Single-template local bedroom scene, `sleeping` avatar pose, server-side `NIGHT_ACTION_CUTOFF_MS = 10_000` (plus minimum duration adjustment), client card lockout at `<= 10s`, pre-cutoff accepted action preservation, local-only card flight animation, bot cutoff alignment. | Stage 7B | Verify zero cross-bedroom leaks, cutoff race/retry tests, pause/resume safety |
| **Stage 7D** | ***THE MANOR'S JUDGMENT* (5s Voting Reveal & Exile Cinematic)** — `5s` server-synchronized `verdictRevealEndsAt` sub-phase, fixed cinematic `DISCUSSION`/`VOTING` camera (zero sway/zoom clamp for `4:3` 20p), non-reveal enforcement (per Section 20 decision), north-door stand → walk → doors open → exit → doors close → Ghost transition cinematic, no-elimination 5s branch. | Stage 7B | All 18 Section 13.I tests passing + 2D modal regression green |
| **Stage 7E** | **Ghost Realm, *THE FORGOTTEN EVIDENCE* & Assassination Cinematic** — Spectral Ghost Realm scene, ghost-only visibility filtering, individual unique ghost tasks + shared progress bar + verified non-role-revealing clue pool, bot ghost pacing, private assassination cinematic with **separate anonymous black-clothed killer rig**, Bodyguard/Doctor safety. | Stage 7B, 7C, 7D | Verify killer anonymity payload tests, ghost task anti-manipulation, reset on restart |
| **Stage 7F** | **Dedicated Landscape-First 3D HUD Polish, Performance & Comprehensive QA** — Final compact landscape HUD layout (`667×375`, `844×390`, tablet `4:3`, desktop `16:9`), 20-player stress benchmark, WS multi-room E2E, full manual QA checklist across devices. | Stage 7B–7E | Release candidate gate + manual real-device QA |

---

## 20. Open Decisions & Confirmed Conflicts Requiring Human Approval Before Stage 7B

1. **`[CONFLICT]` `revealRoleOnElimination` vs. Exile Non-Reveal (Section 13.B/D):**
   - Current default is `true` (`game/roles/roleRegistry.ts:730`). Confirm whether **3D mode rooms force/default `revealRoleOnElimination: false`** (preserving 2D room configurability), or change both modes globally.
2. **`[CONFLICT]` Night Duration Minimum vs. 10-Second Cutoff (Section 10):**
   - Current `nightActionDurationSec` clamps to `15..120s` (`server/gameManager.ts:1182`). With a 10s cutoff, a `15s` night leaves only `5s` to act. Confirm raising the 3D/global minimum to **`25s` or `30s`**.
3. **Eliminated Imposter Ghosts & *The Forgotten Evidence* (Section 15):**
   - Confirm whether eliminated Imposters should (a) be excluded from advancing Crew's shared evidence bar (recommended) or (b) participate symmetrically with strictly neutral non-role-revealing clues.
4. **Fixed Discussion Camera Sway (Section 5):**
   - Confirm setting **zero** idle camera sway during `DISCUSSION` / `VOTING` (truly locked cinematic frame) vs. keeping the subtle `±0.18m` breathing drift.
5. **Ghost Public Observation Scope (Section 14):**
   - Confirm whether ghosts see only text/tally updates + a neutral Ghost Realm ripple when someone dies at night, vs. a live view into the empty Council Chamber.
6. **Human Tick Cadence on Render (Section 18):**
   - Confirm keeping the `500ms` loop for 2D/seated phases and dynamically upgrading to `100ms–150ms` **only** while a 3D room has active moving humans (with client interpolation).

---

## 21. Comprehensive Automated vs. Manual / Device Test Strategy

### Automated (Runnable in Headless Container — Node/TSX/Vite/WS)
- Zone-filtering WS leak tests (bedroom `A` never receives bedroom `B`, living never receives `ghost_realm`, Display Mode never receives private zones or cinematics).
- Unified human + bot movement validation (out-of-bounds clamping, speed cap, spoofed `playerId`/`zone` rejection, typing-block event logic, pause/resume no-teleport).
- All 18 *The Manor's Judgment* tests (Section 13.I).
- 10s night cutoff race tests (at `deadline - 10_001ms` accepted, at `deadline - 10_000ms` rejected `408`, pre-cutoff accepted action survives through resolution, idempotent retry accepted, bot respects cutoff, pause shifts cutoff window).
- Assassination cinematic recipient & anonymity payload tests (victim payload stripped of all killer identifiers; Doctor/Bodyguard outcomes respected).
- Ghost task anti-manipulation tests (living `403`, wrong owner `403`, duplicate `409`, out-of-range `400`, paused `409`, restart clears all, clue never reveals hidden roles/factions).
- `CLEAN_2D_BUNDLE` verification after every stage (`index-*.js` contains zero Three.js/movement/cinematic symbols).

### Manual / Real-Device / Live-Service QA (`NOT RUN` / `[UNKNOWN]` in Container)
- **Android Chrome (Physical):** Fullscreen toggle + `screen.orientation.lock('landscape')`, dual-thumb virtual joystick + card tap, WebGL FPS at 20 players in Foyer/Council.
- **iOS Safari (Physical iPhone):** Portrait rotate fallback UX (no orientation lock API), safe-area insets on notched devices, WebAudio unlock, thermal/FPS check.
- **Tablet `4:3` (e.g. iPad):** Verify 20-player Council Chamber camera margins (`±4.27m` span) with HUD open.
- **Desktop (`16:9` & narrow split-screen):** WASD/Arrow feel, typing inside chat never moves avatar, tab blur clears held keys, reduced-motion snap behavior.
- **Live Render + Supabase:** CPU/RAM headroom under concurrent 3D rooms, WS reconnect wake recovery during `EXECUTION` and `NIGHT_ACTIONS`, archive exclusion check for QA bot matches.

---

## 22. Known Limitations & Explicit Non-Goals (Stage 7A)

- **Zero application code modified** in Stage 7A — all findings reflect the verified repository state as inspected.
- **No external 3D asset pipeline or paid AI services introduced** — procedural Three.js and local deterministic bot logic remain the target architecture.
- **Non-negotiable invariants preserved:** `VICTORY_CHECK` transitions (`game/engine/stateMachine.ts`), Confirm vs. Skip semantics (`skip: false` vs `skip: true`), secret ballot `Option A` anonymity, inclusive deadlines, stale-prompt refresh, `CLEAN_2D_BUNDLE`, no secrets in client/`VITE_*`, no push/deploy/migrations.
