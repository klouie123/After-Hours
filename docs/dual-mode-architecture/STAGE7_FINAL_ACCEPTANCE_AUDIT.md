# AFTER HOURS — Stage 7 Final Acceptance Audit
## The Complete 3D Manor Gameplay System

**Audit Mode:** Strictly READ-ONLY source, security, integration, and regression audit  
**Repository:** `klouie123/After-Hours` (`main`)  
**Reported Commit:** `6f3e283ff49d62a6b595ca90c55ef005b28ed6a3` — `[REPORTED BUT NOT REPRODUCED]` (`.git/` directory is absent in this container)  
**Scope:** Stages 7A through 7F.1  
**Source Modifications Made:** **NONE** (documentation files only)

### Evidence Labels Used in This Report
- `[VERIFIED IN SOURCE]` — Directly inspected in current workspace files.
- `[TESTED LOCALLY]` — Directly executed and observed in this audit session.
- `[REPORTED BUT NOT REPRODUCED]` — Referenced in prior reports/prompts or git metadata unavailable in this container.
- `[NOT TESTED]` — Not executed in a live runtime/device/service environment.
- `[BLOCKED]` — Could not be verified due to environment limitations.

---

## A. Executive Verdict

**PASS WITH NON-BLOCKING FINDINGS — READY FOR REAL-DEVICE & LIVE MULTIPLAYER ACCEPTANCE TESTING** *(not yet signed off as production-ready without live browser/mobile/WS/hosted-Supabase QA).*

Across Stages 7A–7F.1, the actual codebase is internally consistent, server-authoritative, strictly zone-isolated, cleanly separated from 2D mode, and passes all **278/278** automated test suites and strict TypeScript checks. **Zero Critical** and **Zero High** defects were found. One **Medium** architectural disclosure (`GhostTaskChallengeDTO.pattern` transmitted over the wire to the owning ghost client), four **Low** hardening/consistency items, and five **Informational** observations are documented below.

---

## B. Stage-by-Stage Acceptance Matrix

| Stage | Scope | Status | Evidence | Notes |
| --- | --- | --- | --- | --- |
| **7A** | Full 3D Manor Architecture Audit | Accepted | `[VERIFIED IN SOURCE]` | Design baseline present under `docs/dual-mode-architecture/STAGE7A_FULL_3D_MANOR_GAMEPLAY_ARCHITECTURE_AUDIT.md`. |
| **7B** | Multi-Zone Manor & Human Movement | Accepted | `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]` | `LOBBY`/`MORNING_ANNOUNCEMENT` Foyer roaming, `MOVEMENT_ALLOWED_PHASES`, server-validated `applyHumanInput`, `canViewerObserveActor` filtering, fixed Council camera. |
| **7C** | Private Bedrooms & Night Actions | Accepted | `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]` | Room+match-scoped `bedroom:<roomId>:<matchId>:<playerId>` IDs, `requestBedroomAccess` ownership checks, `NIGHT_INTRO` roam, `NIGHT_ACTIONS` sleeping lock, `NIGHT_ACTION_CUTOFF_MS = 10_000` (3D only, idempotency preserved). |
| **7D-A / 7D** | *The Manor's Judgment* | Accepted | `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]` | Separate `VOTING_RESULTS_REVEAL_MS = 5_000` + `EXILE_CINEMATIC_MS = 10_000` (`0ms` on ties), `JudgmentStateDTO` persistence/pause shifting, untouched 2D `executionDurationSec`, Option A anonymous tally, preserved role reveals. |
| **7E-A / 7E-1** | Ghost Realm Foundation & Zone Isolation | Accepted | `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]` | Strict bidirectional `canViewerObserveActor`, Dawn & post-Exile Ghost Realm handoff, uniform neutral spectral avatars, `ProceduralGhostRealm` (`3 <= 4` lights), `_ghost_realm_state` stripped publicly. |
| **7E-2** | *The Forgotten Evidence* Backend | Accepted | `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]` | 5 task categories/stations, `6–20` scaled quota, equal faction-neutral eligibility, shared `submitGhostTaskAction` validator for humans+bots, dwell/cooldown/proximity/pause/idempotency checks, `_ghost_evidence_state` stripped publicly. |
| **7E-3** | Ghost Gameplay Integration | Accepted | `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]` | 5 composite shrines, `GhostEvidencePanel` public-only clues vs ghost tasks, `Escape` close, zero blur filters. |
| **7F** | Final 3D Manor Polish | Accepted | `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]` | `ManorEngine.handleResize()` toggles shadows on all 4 zones (`manor`, `foyer`, `bedroom`, `ghostRealm`, `characters`). `LandscapeOrientationGate` best-effort auto-lock (minor `42px` vs `44px` button note — see **LOW-03**). |
| **7F.1** | Ghost Evidence Reliability Corrections | Accepted | `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]` | Shared HTTP+WS `rateLimits.ghostTask` (`10s / max 8`) keyed by authenticated `(roomId, playerId)`, phase-independent `Living Assembly Census` clue, observe-and-recall `GhostEvidencePanel` UX. |

---

## C. Source Files & Critical Integration Paths Inspected

- **Server & Security:** `server.ts`, `server/rateLimiter.ts`, `server/gameManager.ts`, `server/movementManager.ts`, `server/ghostEvidenceManager.ts`, `server/persistence/supabaseStore.ts`
- **Shared Pure Contracts:** `shared/manorMovement.ts`, `shared/ghostEvidence.ts`
- **3D Engine & UI:** `src/3d/manorEngine.ts`, `src/3d/proceduralGhostRealm.ts`, `src/components/three/GhostEvidencePanel.tsx`, `src/components/three/LandscapeOrientationGate.tsx`, `src/pages/Game3DPage.tsx`
- **2D Isolation Check Targets:** `src/pages/GamePage.tsx`, `src/pages/LobbyPage.tsx`, `dist/assets/index-*.js`
- **Verification Suite:** `tests/runAllTests.ts` (including `tests/stage7e1GhostRealmFoundation.test.ts`, `tests/stage7e2e3fCompletion.test.ts`, `tests/stage7f1GhostEvidenceReliability.test.ts`)

---

## D. Security & Privacy Findings

- **Authentication & Identity Binding `[VERIFIED IN SOURCE]`:**
  - `server.ts` authenticates HTTP via `requireAuth` and WebSocket via `attachSession` (`manager.authenticateToken`).
  - `movement:input`, `bedroom:request`/`bedroom:enter`, and `ghost:task_submit` derive identity strictly from server-held `activeClient.roomId`, `activeClient.playerId`, and `activeClient.isDisplayMode` — client-supplied identity/zone/position fields are ignored.
  - WebSocket `verifyClient` validates Origin headers via `isHeaderOriginAllowed` (`server.ts:1279–1284`).
- **Bidirectional Zone & Ghost Privacy `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]`:**
  - `canViewerObserveActor()` (`shared/manorMovement.ts:259–301`) enforces:
    - Unauthenticated viewers observe nothing.
    - Living players observe `foyer`, `council`, and only their own `bedroom:<roomId>:<matchId>:<self>`; never `ghost_realm` or other bedrooms.
    - Display Mode observes `foyer` and `council` only; never `ghost_realm` or any bedroom.
    - Eliminated non-Display ghosts (outside `LOBBY`, `GAME_OVER`, and self-exile) observe `ghost_realm` only; never `foyer`, `council`, or bedrooms.
  - `buildForgottenEvidenceClientDTO()` (`server/ghostEvidenceManager.ts:513–587`) sends only `unlockedClues[]` to living players and Display Mode.
- **Internal Persistence Stripping `[VERIFIED IN SOURCE]`:**
  - `_ghost_realm_state`, `_ghost_evidence_state`, `qa_bots`, `qa_bot_match`, and `qa_bot_language` are explicitly deleted in both `supabaseStore.ts:567–573` and `gameManager.ts:721–722, 4299–4303`.
- **Uniform Spectral Appearance & Zero Role Leaks `[VERIFIED IN SOURCE]`:**
  - Grep across `src/3d/` and `src/components/three/` confirms zero role, faction, killer, or assassination identity references in rendering code; `councilCharacters.ts:251` uses uniform neutral spectral materials across all ghosts.
- **Client Secrets & XSS/Blur Scans `[TESTED LOCALLY]`:**
  - `SECRET_CHECK_CLEAN`: zero `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` in `src/`.
  - `ZERO_BLUR_CLEAN`: zero `backdrop-blur` / `backdrop-filter` across `src/3d/` and `src/components/three/`.
- **Client Payload Disclosure (MED-01) `[VERIFIED IN SOURCE]`:**
  - `GhostTaskChallengeDTO.pattern` is still sent to the owning ghost client over the wire (`server/ghostEvidenceManager.ts:554–560`). For `manuscript`, `puzzles`, `symbols`, and `memories`, `pattern` matches `solution`. Client-side observe-and-recall hiding improves gameplay experience and prevents accidental side-by-side copying, **not** inspection by a modified client. `task.solution` itself is never sent in `ClientGameState`, and all verification remains server-authoritative.

---

## E. Server-Authority & Stage 7F.1 Rate Limiter Findings

- **Shared HTTP & WebSocket Throttling `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]`:**
  - Both `POST /api/game/ghost-task` (`server.ts:1120–1136`) and WS `ghost:task_submit` (`server.ts:1468–1484`) use `rateLimits.ghostTask` (`windowMs: 10_000`, `max: 8`, `maxEntries: 10_000`), `buildGhostTaskRateLimitKey(roomId, playerId)`, `GHOST_TASK_RATE_LIMIT_MESSAGE`, and `ghostTaskPayloadSchema`.
  - WS invokes `processGhostTaskWsSubmission()` which checks auth → rate limit **before** schema parsing → Zod validation → room/player lookup → `manager.submitGhostTask()`.
  - Multiple simultaneous sockets, reconnects, and alternating HTTP+WS requests for the same `(roomId, playerId)` share the exact same bucket. Different players and rooms have independent buckets.
  - Zero rate-limit timestamps are persisted to Supabase; `rateLimits.disposeAll()` runs on shutdown (`server.ts:1583`).
- **`FixedWindowRateLimiter` Saturation Analysis (`server/rateLimiter.ts:54–86`) `[VERIFIED IN SOURCE]`:**
  - When `buckets.size >= maxEntries` (`10_000`), `check()` runs `pruneExpired(now)` and, if still full, deletes the oldest key in `Map` insertion order.
  - Allowed increments refresh insertion order (`delete` + `set`), while blocked attempts (`count >= max`) do **not** refresh insertion order. Thus a spammer hammering an already-blocked key cannot pin other buckets or extend their own eviction pressure.
  - To evict legitimate active buckets inside a `10s` window, an attacker would have to authenticate `>10,000` distinct `(roomId, playerId)` pairs within 10 seconds — strongly constrained by `roomCreate` (`20 / 15m / IP`) and `roomJoin` (`60 / 5m / IP`).
  - **Assessment:** Acceptable bounded-memory single-instance tradeoff (protects Render Node heap against unbounded growth). Not classified as a vulnerability.
- **`deleteByPrefix` Usage Check `[VERIFIED IN SOURCE]`:**
  - Implemented in `server/rateLimiter.ts:104–114` and exercised in unit tests, **not invoked anywhere in production `server.ts` or `server/gameManager.ts`**. Expiration pruning (`60s` interval) and `maxEntries` eviction already handle cleanup (see **LOW-04**).
- **HTTP vs WS Error Consistency `[VERIFIED IN SOURCE]`:**
  - Rate limit (`429`), invalid payload (`400`), missing/inactive (`404`/`409`), and validation errors match across HTTP and WS, except Display Mode returns `401` on WS vs `403` on HTTP (see **LOW-02**).
- **WebSocket `maxPayload` `[VERIFIED IN SOURCE]`:**
  - `new WebSocketServer({ server, path: '/ws', verifyClient })` omits an explicit `maxPayload` cap (see **LOW-01**).

---

## F. Movement & Phase-Transition Findings

| Phase | Expected Zone / Behavior | Source Verification |
| --- | --- | --- |
| `LOBBY` | Living roam Grand Foyer | `[VERIFIED IN SOURCE]` `MOVEMENT_ALLOWED_PHASES`, `getZoneForPhase` → `'foyer'`. |
| `ROLE_ASSIGNMENT` / `ROLE_BRIEFING` | Council Chamber seats | `[VERIFIED IN SOURCE]` `getZoneForPhase` → `'council'`; movement input rejected. |
| `NIGHT_INTRO` | Private bedrooms, roam allowed | `[VERIFIED IN SOURCE]` `isMovementAllowedInPhase('NIGHT_INTRO')` + `inOwnBedroomIntro` check (`movementManager.ts:622–625`). |
| `NIGHT_ACTIONS` | Sleeping in own bedroom, no move | `[VERIFIED IN SOURCE]` movement input rejected; `NIGHT_ACTION_CUTOFF_MS = 10_000` enforced on server (`gameManager.ts:2340–2350`) with pre-cutoff idempotency preserved (`2326–2331`). |
| `MORNING_ANNOUNCEMENT` | Survivors roam Grand Foyer; night deaths enter Ghost Realm | `[VERIFIED IN SOURCE]` `getZoneForPhase` → `'foyer'`; `gameManager.ts:3619–3638` adds deaths to `ghostEnteredPlayerIds` and assigns ghost tasks. |
| `DISCUSSION` | Living sit in Council Chamber | `[VERIFIED IN SOURCE]` `isMovementAllowedInPhase('DISCUSSION') === false`; seated return uses `isActorStationaryAtSeat()`. |
| `VOTING` / `EXECUTION` | Seated except authorized Stage 7D exile walk | `[VERIFIED IN SOURCE]` `activeExile` controlled solely by server `enterExecution()` + `judgment` timeline. |
| Ghosts (eliminated) | Dedicated Ghost Realm | `[VERIFIED IN SOURCE]` `shouldActorResideInGhostRealm` + `canViewerObserveActor` strict isolation. |

- **Match Restart Cleanup `[VERIFIED IN SOURCE]`:** `restartToLobby()` (`gameManager.ts:2091–2140`) clears `judgment`, `ghostEvidence`, `ghostEnteredPlayerIds`, `votes`, `nightSilenceIds`, generates a new `matchId`, and calls `movementManager.resetMatchBedrooms(room.id, room.matchId)`.
- **Pause/Resume `[VERIFIED IN SOURCE]`:** `gameManager.ts:2255–2266` shifts `room.judgment` timestamps and calls `shiftGhostEvidenceTimersOnResume(room, shiftMs)`. `applyHumanInput` and `processMovement` freeze while paused.

---

## G. Ghost Realm & Forgotten Evidence Findings

- **All 5 Categories (`restore`, `manuscript`, `symbols`, `memories`, `puzzles`) `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]`:**
  - Equal faction-neutral assignment (`server/ghostEvidenceManager.ts:215–238`), deterministic PRNG, `6–20` scaled quota, `MAX_EVIDENCE_CLUES = 3`, `MAX_ACTIVE_TASKS_PER_GHOST = 3`, `GHOST_TASK_COOLDOWN_MS = 4000`, `GHOST_TASK_MIN_DWELL_MS = 1800`.
  - Shared `submitGhostTaskAction()` validates 3D mode, non-Display, `!player.isAlive`, active phase, not paused, not actively exiling, idempotency, ownership, match ID, cap, `actor.zone === 'ghost_realm'`, `isWithinGhostStationRange`, dwell, cooldown, and server-held `task.solution`.
  - Bot ghosts (`processGhostBots`, `gameManager.ts:505–536`) navigate BFS waypoints and call `submitGhostTask()` once arrived & eligible (see **INFO-02**).
- **Clue Truthfulness & Deduplication `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]`:**
  - `Living Assembly Census` (`server/ghostEvidenceManager.ts:344–348`) reports `${aliveCount} living ${aliveCount === 1 ? 'guest remains' : 'guests remain'} in the manor.` — accurate across all phases with zero seating/location/identity leaks.
  - `The Fallen Ledger` and `Shadow Count` gated by `deadCount >= 2` (aggregate-only, zero individual identities).
- **Observe-and-Recall UI `[VERIFIED IN SOURCE]` `[TESTED LOCALLY]`:**
  - `GhostEvidencePanel.tsx` separates `Observe` (`data-ghost-pattern-observe="true"`, calm `5s–7.5s` reading window paused when `isPaused`, explicit `I'm Ready` button) from `Recall` (`GhostTaskModalContent`, no inline `Reference:`/`Sequence:` beside inputs, `4s` repeek cooldown that clears draft).
  - Keyboard `Escape` dismisses modals, `aria-live="polite"` on status/timer updates, `>=44px` buttons across `GhostEvidencePanel.tsx`, zero blur tokens, zero continuous motion animations (`prefers-reduced-motion` safe).
  - See **MED-01** for the honest wire-level payload boundary.

---

## H. Voting & Exile (*The Manor's Judgment*) Findings

- **Preserved Core Rules `[VERIFIED IN SOURCE]`:**
  - Untimed voting, immutable ballots, abstention, plurality/majority rules, tie means nobody eliminated (`tieEliminatesNobody: true`, `gameManager.ts:3764`).
  - Anonymous aggregate tally (`candidateResults` contains only candidate counts, never voter-to-target mappings).
  - `revealRoleOnElimination` preserved cleanly (`gameManager.ts:3791–3803`).
- **Separate Server-Managed Stages `[VERIFIED IN SOURCE]`:**
  - 3D `EXECUTION` sets `resultsEndsAt = now + 5_000` (`VOTING_RESULTS_REVEAL_MS`).
  - If someone is eliminated, sets `exileStartsAt = resultsEndsAt`, `exileEndsAt = exileStartsAt + 10_000` (`EXILE_CINEMATIC_MS`), `phaseDeadlineAt = exileEndsAt`. On a tie, `exileDurationMs = 0` and `phaseDeadlineAt = resultsEndsAt`.
  - 2D mode leaves `room.judgment = null` and keeps `executionDurationSec` unchanged.
  - Server tick (`gameManager.ts:2901–2938`) advances `results → exile → VICTORY_CHECK → GAME_OVER | NIGHT_INTRO`. Newly exiled victims enter Ghost Realm inside `checkVictoryAfterExecution()` (`3935–3941`), never prematurely during their exile walk.
  - Client animations cannot alter elimination, victory checks, or zone transitions.

---

## I. 2D Regression & Shared Gameplay Isolation Findings

- `src/pages/GamePage.tsx` and `src/pages/LobbyPage.tsx` contain **zero** imports from `src/3d/`, `GhostEvidencePanel`, `VirtualJoystick`, `LandscapeOrientationGate`, or Stage 7 constants (`CLEAN_2D_PAGES`) `[TESTED LOCALLY]`.
- `dist/assets/index-*.js` entry bundle contains **zero** matches for `proceduralGhostRealm`, `GhostEvidencePanel`, `THREE.`, `three.module`, `WebGLRenderer`, `PerspectiveCamera`, `VirtualJoystick`, `LandscapeOrientationGate`, `FOYER_OBSTACLES`, `BEDROOM_OBSTACLES`, or `evaluateExileTimeline` (`CLEAN_2D_BUNDLE`) `[TESTED LOCALLY]`.
- `forgottenEvidence` returns `null` in 2D mode; `judgment` returns `null` in 2D mode; `NIGHT_ACTION_CUTOFF_MS` applies strictly when `room.settings.gameMode === '3d'`.

---

## J. Performance & Mobile Readiness Findings

- **Lighting Budget `[VERIFIED IN SOURCE]`:** `ProceduralGhostRealm` uses exactly **3** lights (`HemisphereLight`, `DirectionalLight`, `PointLight` — strictly `<= 4`).
- **Shadow Toggling `[VERIFIED IN SOURCE]`:** `ManorEngine.handleResize()` (`src/3d/manorEngine.ts:448–458`) toggles shadows on all 5 tracked collections (`manor`, `foyer`, `bedroom`, `ghostRealm`, `characters`).
- **Cleanup & Context Loss `[VERIFIED IN SOURCE]`:** `ManorEngine` cancels animation frames (`1094–1095`), registers/removes `webglcontextlost` (`1142, 1169`), disposes materials/geometries/textures/PMREM/renderer (`95–118, 514–542, 1187`).
- **Landscape Gate & Touch Targets `[VERIFIED IN SOURCE]`:** Auto best-effort `screen.orientation.lock('landscape')` with graceful portrait fallback on handhelds; desktop untouched. Button height is `min-h-[42px]` (**LOW-03**).
- **GPU FPS / Thermal / Mobile Safari / Android Chrome:** `[NOT TESTED]` — build success does not verify real-device GPU performance.

---

## K. Automated Checks Actually Executed

| Check | Command | Result | Label |
| --- | --- | --- | --- |
| Full automated test suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 278 test suites passed** (0 failures) | `[TESTED LOCALLY]` |
| TypeScript check | `npm run lint` (`tsc --noEmit`) | **0 errors** | `[TESTED LOCALLY]` |
| 2D entry bundle isolation | `grep -qE ... dist/assets/index-*.js` (existing artifact, not overwritten) | **`CLEAN_2D_BUNDLE`** | `[TESTED LOCALLY]` |
| 2D page import scan | `grep -rnE ... src/pages/GamePage.tsx src/pages/LobbyPage.tsx` | **`CLEAN_2D_PAGES`** | `[TESTED LOCALLY]` |
| Client secret scan | `grep -rnIE "SUPABASE_SECRET_KEY\|SUPABASE_SERVICE_ROLE_KEY" src/` | **`SECRET_CHECK_CLEAN`** | `[TESTED LOCALLY]` |
| Blur-filter scan | `grep -rnE "backdrop-blur\|backdrop-filter" src/3d/ src/components/three/` | **`ZERO_BLUR_CLEAN`** | `[TESTED LOCALLY]` |
| `npm run build` / `compile_applet` | Skipped to avoid overwriting existing `dist/` / `server.js` unnecessarily | Last built cleanly in Stage 7F.1 (`dist/` `index-LoyoBT_5.js`, `server.js` `478.3kb`) | `[REPORTED BUT NOT REPRODUCED]` |
| Git commit verification | `test -d .git` | `.git/` absent (`NO_GIT_DIR`) | `[BLOCKED]` |

---

## L. Scenarios Still Requiring Physical Devices or Live Services (`[NOT TESTED]`)

1. Real Android Chrome & iOS Safari WebGL rendering, frame pacing, shadows, memory pressure, and battery/thermal behavior across 6–20 players.
2. Physical handheld portrait/landscape orientation locking and `VirtualJoystick` touch ergonomics.
3. Live multi-device WebSocket throttling, reconnects, packet loss, and Display Mode isolation against a deployed Render backend.
4. Hosted Supabase PostgreSQL persistence round-trips (active room recovery, pause/resume mid-exile, ghost task recovery, `restartToLobby` reset) under real network latency.
5. Screen-reader walkthrough (VoiceOver / TalkBack) on the observe-and-recall `GhostEvidencePanel`.

---

## M. Defect Ledger

| ID | Severity | Area | Summary | Location |
| --- | --- | --- | --- | --- |
| **MED-01** | **Medium** | Ghost Evidence Privacy / Fairness | `GhostTaskChallengeDTO.pattern` is transmitted to the owning ghost client in `ClientGameState` (`pattern` equals `solution` for `manuscript`, `puzzles`, `symbols`, `memories`). UI hiding prevents casual copying, not modified-client inspection. Server verification remains authoritative. | `server/ghostEvidenceManager.ts:554–560`, `shared/ghostEvidence.ts:175–208` |
| **LOW-01** | **Low** | WebSocket Hardening | `WebSocketServer` does not specify an explicit `maxPayload` cap (uses `ws` default `100 MiB`). | `server.ts:1276–1285` |
| **LOW-02** | **Low** | API Consistency | Display Mode sending `ghost:task_submit` gets `401` on WS before rate limiting, vs `403` on HTTP `POST /api/game/ghost-task` after rate limiting & schema validation. | `server/ghostEvidenceManager.ts:771–777`, `server.ts:1120–1136` |
| **LOW-03** | **Low** | Mobile Touch Target | `LandscapeOrientationGate` buttons use `min-h-[42px]`, 2px below the `44px` mobile touch target standard. | `src/components/three/LandscapeOrientationGate.tsx:94,101` |
| **LOW-04** | **Low** | Rate Limiter Hygiene | `deleteByPrefix()` is exported and unit-tested but never called in production room cleanup; `maxEntries` LRU eviction is an acceptable bounded-memory tradeoff given upstream IP limits. | `server/rateLimiter.ts:54–62,104–114` |
| **INFO-01** | **Informational** | Environment | `.git/` absent (`NO_GIT_DIR`); commit `6f3e283ff49d62a6b595ca90c55ef005b28ed6a3` cannot be verified locally. | Workspace root |
| **INFO-02** | **Informational** | Bot Ghost Parity | Bot ghosts deterministically submit `next.task.solution` once at the waypoint & past dwell/cooldown (still validated through `submitGhostTaskAction`). | `server/gameManager.ts:520–534` |
| **INFO-03** | **Informational** | Transport Path | `GhostEvidencePanel` submits via HTTP `POST /api/game/ghost-task`; WS `ghost:task_submit` is server-ready and shares the same limiter/validator. | `src/services/gameApi.ts:556`, `server.ts:1468` |
| **INFO-04** | **Informational** | Headless Test Log | Three.js logs `material 'map' is undefined` in Node tests without a browser canvas; benign. | `npm test` stdout |
| **INFO-05** | **Informational** | Bundle Sizing | Pre-existing Vite >500 kB chunk warning on `index-*.js` and `useHumanMovement-*.js`; 3D remains fully lazy-loaded. | `dist/assets/` |

---

## N. Recommended Corrective Work (Optional, Post-Audit)

1. *(Optional, future hardening)* Add explicit `maxPayload: 32 * 1024` to `WebSocketServer` in `server.ts` (**LOW-01**).
2. *(Optional)* Bump `LandscapeOrientationGate` buttons from `min-h-[42px]` to `min-h-[44px]` (**LOW-03**).
3. *(Optional)* Align WS Display Mode rejection status (`403`) with HTTP (**LOW-02**).
4. *(Optional)* Wire `rateLimits.ghostTask.deleteByPrefix(\`ghost:${roomId}:\`)` into room cleanup or remove the unused method (**LOW-04**).
5. *(Optional, only if stronger anti-cheat is ever desired)* Move recall pattern retrieval behind a server-timed reveal step (**MED-01**); otherwise accept as documented party-game UX tradeoff.

---

## O. Final Release-Readiness Decision

**Conditional Go for Real-Device & Live Multiplayer Acceptance Testing — Hold Production Release Sign-Off Until Section L QA Passes.**

- Codebase integrity, server authority, zone isolation, voting/exile separation, Ghost Realm evidence logic, and 2D isolation are verified locally with **0 Critical / 0 High** defects and **278/278** passing test suites.
- Do **not** declare production readiness solely from headless local tests; run live Android/iOS browser QA, multi-device Render WebSocket testing, and hosted Supabase persistence verification before promoting to production.

---

**HARD STOP:** Read-only acceptance audit complete. No source code, tests, dependencies, migrations, git history, or deployments were modified.
