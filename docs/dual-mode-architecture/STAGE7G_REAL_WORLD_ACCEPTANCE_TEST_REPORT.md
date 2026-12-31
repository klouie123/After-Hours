# AFTER HOURS — Stage 7G: Real-Device & Live Multiplayer Acceptance Test Report

**QA Mode:** Strictly Controlled QA / Acceptance Testing (zero code, schema, dependency, git, or deployment modifications)  
**Scope:** Stages 1–7F.1 (2D Baseline + Full 3D Manor, Bots, Bedrooms, *The Manor's Judgment*, Ghost Realm & *The Forgotten Evidence*, Rate Limiting)  
**Repository:** `klouie123/After-Hours` (`main`)  
**Prior Audit Baseline:** `docs/dual-mode-architecture/STAGE7_FINAL_ACCEPTANCE_AUDIT.md` (Verdict: **CONDITIONAL GO** for live QA; Production Release **ON HOLD**)  
**Reported Commit:** `6f3e283ff49d62a6b595ca90c55ef005b28ed6a3` — `[REPORTED BUT NOT REPRODUCED]` (`.git/` directory absent in container)

### Evidence Labels Used Strictly in This Report
- `[VERIFIED ON PHYSICAL DEVICE]` — Observed directly on physical Android/iOS/Tablet/Desktop hardware in a real browser.
- `[VERIFIED IN LIVE MULTIPLAYER]` — Observed directly over real HTTP + WebSocket connections across multiple clients against a live running server.
- `[VERIFIED AGAINST HOSTED SUPABASE]` — Observed directly against a live hosted Supabase PostgreSQL project.
- `[TESTED LOCALLY]` — Observed directly via local automated suites (`npm test`), compiler (`tsc --noEmit`), static scans, or local single-process/ephemeral server inspection.
- `[REPORTED BUT NOT REPRODUCED]` — Claimed in prior docs/baselines or git metadata not independently reproduced here.
- `[BLOCKED]` — Cannot be executed in this container due to missing hardware, real browser runtime, hosted deployments, or hosted Supabase credentials.
- `[FAILED]` — Executed and failed acceptance criteria.

---

## A. Environment Readiness

| Dimension | Inspected Value / Mode (Secrets Redacted) | Status | Evidence |
| --- | --- | --- | --- |
| **Local Web + WS Server** | Express + Vite + `ws` running on `http://127.0.0.1:3000` (`/api/health` → HTTP `200 {"ok":true,"status":"ok"}`, `ws://127.0.0.1:3000/ws`) | Available & Active | `[TESTED LOCALLY]` |
| **Container Env Vars (Presence Only)** | `PORT=8080`, `.env` file absent, `SUPABASE_URL=UNSET`, `VITE_SUPABASE_URL=UNSET`, `SUPABASE_SECRET_KEY=UNSET`, `SUPABASE_SERVICE_ROLE_KEY=UNSET`, `ALLOWED_ORIGINS=UNSET`, `VITE_API_ORIGIN=UNSET`, `VITE_WS_ORIGIN=UNSET`, `HEALTH_CHECK_SECRET=UNSET` | In-Memory Local Mode | `[TESTED LOCALLY]` |
| **Persistence Mode (Local Runtime)** | `InMemoryPersistenceStore` fallback active (zero Supabase creds in runtime env) | Active (Non-Persistent Across Process Restart) | `[TESTED LOCALLY]` |
| **Hosted Frontend (Vercel)** | Configuration inspected (`vercel.json`, `DEPLOYMENT.md`); `VITE_API_ORIGIN` / `VITE_WS_ORIGIN` unset; production deploy paused | Unavailable in Session | `[BLOCKED]` |
| **Hosted Backend (Render)** | Configuration inspected (`render.yaml`, `numInstances: 1`); production deploy intentionally paused | Unavailable in Session | `[BLOCKED]` |
| **Hosted Supabase PostgreSQL** | Migrations `001`–`005` exist in `supabase/migrations/`; live project URL & service key unset | Unavailable in Session | `[BLOCKED]` |
| **Local Browser / GPU / Device Binaries** | Node `v22.24.0`, `tsx`, `vite` present; `chromium`, `chrome`, `playwright`, `puppeteer`, GUI display, and physical devices absent | No Browser/GPU Runtime | `[BLOCKED]` |

### Environment Availability Matrix
- **A. Local frontend + backend (`InMemoryPersistenceStore`):** Available & tested (`http://127.0.0.1:3000`, `ws://127.0.0.1:3000/ws`).
- **B. Hosted frontend (Vercel) + hosted backend (Render):** `[BLOCKED]` — production deployments intentionally paused per safety constraints (`VITE_API_ORIGIN`/`ALLOWED_ORIGINS` unset).
- **C. Hosted Supabase persistence:** `[BLOCKED]` — `SUPABASE_URL` and `SUPABASE_SECRET_KEY`/`SUPABASE_SERVICE_ROLE_KEY` unset; cannot execute hosted round-trip persistence QA.

---

## B. Device / Browser Matrix

| Target Class | Device / OS / Browser | WebGL / GPU / Touch Hardware | Status | Evidence |
| --- | --- | --- | --- | --- |
| **Android Mobile** | Android Chrome (360–412px portrait & landscape) | Physical device absent in container | **Not Run** | `[BLOCKED]` |
| **iOS Mobile** | iPhone iOS Safari (375–430px portrait & landscape) | Physical device / WebKit absent | **Not Run** | `[BLOCKED]` |
| **Tablet** | iPadOS Safari / Android Tablet Chrome (4:3, 16:9, 20:9) | Physical tablet / GPU absent | **Not Run** | `[BLOCKED]` |
| **Desktop** | macOS/Windows/Linux Chrome / Safari / Firefox | Physical browser / GPU / pointer lock / fullscreen absent | **Not Run** | `[BLOCKED]` |

*Policy Note:* Automated JS/JSDOM suites in headless Node are **never** substituted for physical device verification and remain strictly labeled `[TESTED LOCALLY]`.

---

## C. Android Results

- **Mobile Chrome touch, drag-and-drop `SkillCard`, `VirtualJoystick`, `LandscapeOrientationGate`, `100dvh` safe area, WebGL FPS, audio unlock, and background/foreground restore:** **Not executed** in this container (`[BLOCKED]`).
- **Pre-existing code observation (already audited):** `LandscapeOrientationGate` touch buttons use `min-h-[42px]` (`src/components/three/LandscapeOrientationGate.tsx:94,101`), 2px short of the `44px` mobile touch target guideline (`LOW-03` — unverified ergonomically on physical Android hardware `[BLOCKED]`).

---

## D. iOS Results

- **iPhone iOS Safari (`100dvh`, notch safe areas, `PrivateRoleCard` WebKit 3D flip, touch drag threshold `10px`, `screen.orientation.lock('landscape')` unsupported graceful portrait prompt, WebGL context loss/recovery, Web Audio autoplay & `visibilitychange` suspend/resume):** **Not executed** in this container (`[BLOCKED]`).

---

## E. Tablet Results

- **4:3 vs 16:9 vs 20:9 fixed Council camera aspect framing (`computeCouncilCameraFraming`), seat readability across `6–20` seats, Ghost Realm tablet HUD ergonomics, and split HUD contrast without backdrop blur:** **Not executed** on physical tablet hardware (`[BLOCKED]`).
- *Local Engine Geometry Math Sanity:* Fixed camera math across aspect ratios verified via unit assertions (`[TESTED LOCALLY]`).

---

## F. Desktop Results

- **Desktop Chrome/Safari/Firefox WebGL rendering, `WASD`/Arrow movement responsiveness, mouse/keyboard HUD parity, `Escape` modal dismissal, and `useFullscreen` API toggle:** **Not executed** in a live desktop browser (`[BLOCKED]`).

---

## G. Live Multiplayer Results

*(Executed via real multi-client HTTP `fetch` + Node 22 WebSocket clients against the live running local Express + Vite + `ws` server at `http://127.0.0.1:3000` / `ws://127.0.0.1:3000/ws` using ephemeral `QA_*` rooms cleanly ended and left afterward. Hosted Render cross-device network multiplayer remains `[BLOCKED]`.)*

| Scenario | Live Check Performed (Local `:3000` Multi-Client) | Result | Evidence |
| --- | --- | --- | --- |
| **Display Mode Initial Privacy** | Connected Shared Display client (`/api/rooms/display` + WS) to active 3D room with `QA_Host`, `QA_Guest`, and 4 bots | **PASS** — `isDisplayMode: true`, `privateRole: null` | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **Lobby Foyer Snapshot & Sync** | Verified initial `movement:snapshot` for `QA_Host` and `QA_Guest` | **PASS** — `zone: 'foyer'`, shared actor list synchronized across clients | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **Human Movement & Anti-Spoof** | Sent sustained `movement:input` across server `500ms` tick from `QA_Host`, plus spoofed `{ playerId: guestId, zone: 'ghost_realm' }` | **PASS** — Host moved `x: 0.000 -> 1.378` synced to Guest; spoofed identity/zone ignored | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **WebSocket Reconnect Restore** | Opened secondary WS socket for `QA_Host`, closed it, reconnected with valid session token | **PASS** — Fresh `movement:snapshot` restored cleanly in `'foyer'` | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **Match Start & Council Privacy** | Started match (`ROLE_ASSIGNMENT`), inspected Display snapshot & WS zone | **PASS** — Display retained `privateRole: null`, `unlockedClues: []`; living actors placed in `'council'` | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **Pause & Resume Authority** | Sent `POST /api/game/pause` in `LOBBY` (rejected `400` by design); sent in active `ROLE_ASSIGNMENT`, then `POST /api/game/resume` | **PASS** — Active pause returned `200` (`isPaused: true`, `phaseDeadlineAt: null`); resume returned `200` (`isPaused: false`, deadline restored) | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **2D Room Coexistence** | Created parallel 2D room `QA_2DHost` alongside live 3D room | **PASS** — `gameMode: '2d'`, `forgottenEvidence: null`, `judgment: null` | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **Full Live Match Progression (Night Cutoff, Voting, Exile, Bot Chat Over Real Browsers)** | Timed `ROLE_BRIEFING` (`18s`) → `NIGHT_INTRO` → `NIGHT_ACTIONS` (`10s` cutoff) → `VOTING` → `EXECUTION` in live browser UI | Not run end-to-end in live browsers; full phase & cutoff logic covered deterministically via automated integration suites | `[TESTED LOCALLY]` (automated) / `[BLOCKED]` (live browser UI) |
| **Hosted Render Multi-Device Network (Cellular/Wi-Fi Packet Loss)** | Multi-device gameplay across Vercel + Render | Not run (`VITE_API_ORIGIN` / Render deployment paused) | `[BLOCKED]` |

---

## H. WebSocket Rate-Limit Results

*(Tested live against `http://127.0.0.1:3000` and `ws://127.0.0.1:3000/ws`, plus local Stage 7F.1 automated tests.)*

| Check | Live Observation / Test Behavior | Result | Evidence |
| --- | --- | --- | --- |
| **Shared Bucket Across HTTP + WS + Multiple Sockets + Reconnect (`10s / max 8`)** | `QA_Host` submitted 8 mixed ghost-task requests across `POST /api/game/ghost-task`, `wsHost1`, and `wsHostReconnect` → all returned `403` (living non-ghost, counted pre-validation). 9th request on WS returned `429`; 10th request on HTTP immediately returned `429`. | **PASS** — Same `(roomId, playerId)` bucket enforced seamlessly across HTTP, multiple sockets, and reconnects | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **Cross-Player Bucket Independence** | Immediately after `QA_Host` hit `429`, `QA_Guest` in the same room submitted `ghost:task_submit` → returned `403` (not throttled) | **PASS** — Independent per-player buckets in same room | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **Cross-Room Bucket Independence** | Immediately after `QA_Host` hit `429`, `QA_OtherHost` in `Room2` submitted `ghost:task_submit` → returned `403` (not throttled) | **PASS** — Independent per-room buckets | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **Display Mode HTTP vs WS Error Status Mismatch (`LOW-02`)** | Live `Display` WS socket sent `ghost:task_submit` → `{ status: 401, error: 'Unauthorized ghost task submission.' }` (unthrottled pre-check); Live `Display` HTTP `POST /api/game/ghost-task` → `{ status: 403, error: 'Only eliminated participants can complete ghost tasks.' }` | **Reproduced (`LOW-02`)** — Safe rejection on both transports, minor `401` vs `403` inconsistency | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **Valid Ghost Submission, Invalid Answer & Malformed Payload Throttling** | Verified valid immediate submission, rapid invalid answer throttling, malformed Zod payload counting against limit, and bounded memory cleanup (`10_000` cap) via Stage 7F.1 suites | **PASS** | `[TESTED LOCALLY]` |

---

## I. Ghost Realm Privacy Results

| Check | Observation | Result | Evidence |
| --- | --- | --- | --- |
| **Bedroom Cross-Player & Display Rejection** | Live `Display` socket and `QA_Host` requesting `QA_Guest`'s private bedroom (`bedroom:request`) both received `bedroom:denied` over WS | **PASS** | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **Zone Spoofing (`ghost_realm`) Immunity** | Live `movement:input` spoofing `{ playerId: guestId, zone: 'ghost_realm' }` ignored by server | **PASS** | `[VERIFIED IN LIVE MULTIPLAYER]` |
| **Bidirectional `canViewerObserveActor` & Cache Quarantine** | Living & Display never receive `ghost_realm` coords; ghosts (outside `LOBBY`/`GAME_OVER`/self-exile) never receive `foyer`/`council`/`bedroom` coords; uniform spectral avatars; zero role/faction cues | **PASS** | `[TESTED LOCALLY]` |
| **Client Payload Boundary (`MED-01`)** | Inspected `buildForgottenEvidenceClientDTO`: `GhostTaskChallengeDTO.pattern` is still sent to the owning ghost client over the wire (client UI hides it during Recall stage; server validates `task.solution`) | **Documented (`MED-01`)** | `[TESTED LOCALLY]` |

---

## J. Ghost Evidence Results

- **Observe vs Recall Separation, 5 Shrine Categories (`restore`, `manuscript`, `symbols`, `memories`, `puzzles`), Truthful Phase-Independent Clues (`Living Assembly Census`), Quota Scaling (`6–20`), Equal Faction Neutrality, and Pause Timer Shifting:** Verified passing across all **278/278** automated test suites (`tests/stage7e2e3fCompletion.test.ts` and `tests/stage7f1GhostEvidenceReliability.test.ts`) `[TESTED LOCALLY]`.
- **Live Browser & Multi-Player Ghost Shrine Interaction / Mobile Readability / Screen Reader Check:** Not run due to absent physical browser/device (`[BLOCKED]`).

---

## K. Voting & Exile Results

- **Untimed Secret Ballot, Plurality/Tie Rules (`tieEliminatesNobody`), Anonymous Option A Tallies, Preserved `revealRoleOnElimination`, `5,000ms` Reveal + `10,000ms` Exile Cinematic Split, Pillar Clearance, Hinged Double Doors, Pause Shifting, and Post-Exile Ghost Realm Handoff:** Verified passing in `tests/stage7dTheManorsJudgment.test.ts` and `tests/stage7e1GhostRealmFoundation.test.ts` (`278/278` suite pass) `[TESTED LOCALLY]`.
- **Visual Camera Cut Framing, Exile Mist Fade, and Modal Timing Under Real GPU FPS / Packet Latency:** Not run in a physical browser (`[BLOCKED]`).

---

## L. Supabase Persistence Results

- **Hosted Supabase PostgreSQL Connection & Migrations (`001`–`005`):** **`[BLOCKED]`** — `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are unset in this container; live Render/Supabase integration cannot be exercised.
- **Store Fallback, Snapshot Stripping (`_ghost_realm_state`, `_ghost_evidence_state`, `qa_bots`, `qa_bot_match`, `qa_bot_language`), Executioner Schema Safeguard, and `InMemoryPersistenceStore` Cold Recovery Equivalence:** Verified via automated persistence suites in `npm test` `[TESTED LOCALLY]`.

---

## M. 2D Regression Results

Re-executed read-only during this Stage 7G session without modifying source or overwriting build outputs:

| Check | Command / Target | Result | Evidence |
| --- | --- | --- | --- |
| **Full Automated Test Suite** | `npm test` (`tsx tests/runAllTests.ts`) | **All 278/278 test suites passed** (0 failures) | `[TESTED LOCALLY]` |
| **TypeScript Strict Check** | `npm run lint` (`tsc --noEmit`) | **0 errors** | `[TESTED LOCALLY]` |
| **2D Entry Bundle Isolation** | Static scan on existing `dist/assets/index-LoyoBT_5.js` | **`CLEAN_2D_BUNDLE`** (0 matches for `proceduralGhostRealm`, `GhostEvidencePanel`, `THREE.`, `three.module`, `WebGLRenderer`, `PerspectiveCamera`, `VirtualJoystick`, `LandscapeOrientationGate`, `FOYER_OBSTACLES`, `BEDROOM_OBSTACLES`, `evaluateExileTimeline`, `manorEngine`, `proceduralManor`, `ManorCanvas`) | `[TESTED LOCALLY]` |
| **2D Page Import Isolation** | Static scan on `src/pages/GamePage.tsx` & `src/pages/LobbyPage.tsx` | **`CLEAN_2D_PAGES`** (0 3D imports) | `[TESTED LOCALLY]` |
| **Client Secret Scan** | Static scan on `src/` | **`SECRET_CHECK_CLEAN`** | `[TESTED LOCALLY]` |
| **Blur-Filter Guard Scan** | Static scan on `src/3d/` & `src/components/three/` | **`ZERO_BLUR_CLEAN`** | `[TESTED LOCALLY]` |
| **Live 2D Room Coexistence** | Created 2D room alongside live 3D room on `:3000` | **PASS** (`gameMode: '2d'`, `forgottenEvidence: null`, `judgment: null`) | `[VERIFIED IN LIVE MULTIPLAYER]` |

---

## N. Defect Register

*(Strictly QA reporting — ZERO code patches applied during Stage 7G.)*

| ID | Severity | Platform / Scope | Reproduction / Evidence | Expected vs Actual | Recommended Action Stage |
| --- | --- | --- | --- | --- | --- |
| **MED-01** | **Medium** | All 3D Ghosts (`ClientGameState`) | Inspect `GhostEvidencePanel` / `buildForgottenEvidenceClientDTO()` (`server/ghostEvidenceManager.ts:554–560`) `[TESTED LOCALLY]` | **Expected:** Puzzle recall pattern hidden from wire once challenge begins. **Actual:** `GhostTaskChallengeDTO.pattern` (`=== solution` for 4 categories) is delivered to the owning ghost client in `ClientGameState` and hidden only in React UI; server validation remains authoritative. | Optional **Post-Stage 7 Hardening** (accept as party-game tradeoff or gate reveal behind timed reveal endpoint) |
| **LOW-01** | **Low** | Backend WebSocket Server | Inspect `server.ts:1276–1285` `[TESTED LOCALLY]` | **Expected:** Bounded WebSocket frame cap (`maxPayload`). **Actual:** Uses `ws` library `100 MiB` default (`maxPayload` unset). | **Stage 7H Hardening** (`maxPayload: 32 * 1024`) |
| **LOW-02** | **Low** | Display Mode / `ghost:task_submit` API | Reproduced live on `:3000`: Display socket sent `ghost:task_submit` vs HTTP `POST /api/game/ghost-task` `[VERIFIED IN LIVE MULTIPLAYER]` | **Expected:** Consistent authorization error across HTTP & WS (`403`). **Actual:** WS rejects Display Mode with `401 Unauthorized` before rate limiting, while HTTP returns `403` after rate limiting & schema validation. | **Stage 7H Hardening** |
| **LOW-03** | **Low** | Mobile / Handheld (`LandscapeOrientationGate`) | Inspect `src/components/three/LandscapeOrientationGate.tsx:94,101` `[TESTED LOCALLY]` (`[BLOCKED]` physically) | **Expected:** `>= 44px` minimum touch target height. **Actual:** Action buttons specify `min-h-[42px]`. | **Stage 7H UI Polish** |
| **LOW-04** | **Low** | Backend Rate Limiter Cleanup | Inspect `server/rateLimiter.ts:54–62,104–114` `[TESTED LOCALLY]` | **Expected:** `deleteByPrefix` used or pruned cleanly. **Actual:** `deleteByPrefix()` exists and is tested, but unused in `server.ts`/`gameManager.ts` (periodic `60s` expiry & `10_000` LRU still protect memory). | **Stage 7H Cleanup** |
| **INFO-01** | **Informational** | Workspace Repo | `test -d .git` `[TESTED LOCALLY]` | `.git/` directory absent in container; reported commit hash `6f3e283ff49d62a6b595ca90c55ef005b28ed6a3` is `[REPORTED BUT NOT REPRODUCED]`. | External Git verification |
| **INFO-02** | **Informational** | Bot Ghosts | `server/gameManager.ts:520–534` `[TESTED LOCALLY]` | Bot ghosts submit `next.task.solution` deterministically once navigated within range past dwell/cooldown (validated by `submitGhostTaskAction()`). | As designed |

---

## O. Remaining Blockers

1. **Blocker B1 (`7G-B`) — Zero Physical Devices or Headless GPU Browsers:** Android Chrome, iOS Safari, Tablet (`4:3` / `16:9` / `20:9`), and Desktop WebGL rendering, pointer drag ergonomics, orientation locking, real audio unlock, `100dvh` safe areas, and GPU frame rates are completely **`[BLOCKED]`** in this headless Linux container.
2. **Blocker B2 (`7G-A/B` Hosted) — Hosted Frontend & Backend Paused:** Vercel and Render deployments are intentionally paused (`VITE_API_ORIGIN`, `VITE_WS_ORIGIN`, `ALLOWED_ORIGINS` unset); real multi-device internet WebSocket latency, reconnection over mobile networks, and proxy HTTPS/WSS CORS behavior are **`[BLOCKED]`**.
3. **Blocker B3 (`7G-D`) — Live Hosted Supabase Credentials Unavailable:** `SUPABASE_URL` and `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` are unset; PostgreSQL migrations `001`–`005`, PostgREST schema cache compatibility, active-room snapshot recovery, and match archiving against hosted Supabase are **`[BLOCKED]`**.

---

## P. Production-Release Recommendation

### **HOLD PRODUCTION RELEASE — DO NOT RELEASE TO PRODUCTION YET**

- **Local & Ephemeral Live QA Verdict:** **PASS (`[TESTED LOCALLY]` + `[VERIFIED IN LIVE MULTIPLAYER]` on local `:3000`)** — Zero Critical/High defects, **278/278** tests green, `tsc --noEmit` **0** errors, clean 2D isolation, clean client secret & blur scans, and verified live multi-client WS movement sync, anti-spoof, bedroom denial, active pause/resume, and shared HTTP+WS+reconnect `ghost:task_submit` `429` throttling.
- **Required Before Production Go:** Complete staging/pre-production runs on:
  1. Physical Android Chrome, iOS Safari, Tablet, and Desktop browsers (WebGL FPS, orientation gate, touch drag, audio unlock, Display Mode).
  2. Live Render WebSocket + Vercel frontend cross-origin deployment under real multi-player latency & reconnects.
  3. Hosted Supabase PostgreSQL round-trip persistence & archive verification (`migrations 001–005`).
  4. Human review of whether to address optional `MED-01` and `LOW-01`..`LOW-04` before launch.

---

**HARD STOP:** Stage 7G controlled QA completed cleanly. Zero application source files, tests, schemas, dependencies, git history, or deployments were modified.
