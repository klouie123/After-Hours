# AFTER HOURS — Stage 1: Dual-Mode 2D/3D Architecture Audit

> **Mode:** STRICTLY READ-ONLY — NO IMPLEMENTATION  
> **Scope:** Comprehensive architecture audit preparing AFTER HOURS (`klouie123/After-Hours`) for an optional future 3D game mode alongside the preserved 2D game.  
> **Hard Stop:** **STOP AFTER THIS AUDIT.** Do not begin Stage 2 implementation until explicit human approval is granted.

---

## Epistemic Labeling Legend

Every major claim in this document is explicitly classified under one of four labels:
- **`[VERIFIED FACT]`** — Directly observed in repository source files, configs, migrations, or runtime outputs inspected during Stage 1.
- **`[RECOMMENDATION]`** — Proposed target architecture, schema/contract, or library decision derived from verified constraints.
- **`[ASSUMPTION]`** — Reasonable engineering premise inferred from standard platform behavior (e.g., mobile GPU budgets) that has not yet been profiled in-device on a 3D build.
- **`[UNKNOWN]`** — Requires live device QA, production environment inspection, or pending product/design decisions before Stage 2 starts.

---

## 1. Executive Summary

- **`[VERIFIED FACT]` Repository & Baseline Health:** AFTER HOURS is a React `19.0.1` + TypeScript `^7.0.2` + Vite `^8.3.0` SPA paired with an Express `^4.21.2` + `ws` `^8.23.4` + Supabase PostgreSQL (`@supabase/supabase-js` `^2.121.0`) authoritative backend (`package.json:17-43`). In this workspace, `.git/` and `.github/` are absent (`DEC-002` in `docs/coding-loop/DECISION_LOG.md:10`), `docs/coding-loop/STATE.md` records `CHK-F1` Release-Readiness Approved plus completed Quick Reliability Fix, Supabase Persistence Safeguard (`005`), Header Fullscreen Toggle, and Partial AI Narrator Phase 2 (`33/46` clips).
- **`[VERIFIED FACT]` Clean Server-Authoritative Foundation:** Every gameplay rule, phase transition, role distribution, night resolution, secret ballot tally, pause lock, and privacy filter lives inside `game/` and `server/gameManager.ts`. The UI renders strictly from `ClientGameState` (`shared/types.ts:349-377`), produced exclusively per viewer by `AfterHoursGameManager.buildClientState()` (`server/gameManager.ts:2964-3252`).
- **`[VERIFIED FACT]` Zero-Migration `gameMode` Storage Path:** The Supabase `rooms` table persists room configuration in `settings jsonb not null default '{}'::jsonb` (`supabase/migrations/001_after_hours_schema.sql:6-14`), serialized verbatim via `{ ...(snapshot.settings) }` in `server/persistence/supabaseStore.ts:78-108` and deserialized in `supabaseStore.ts:481-492, 593`. Adding `gameMode: '2d' | '3d'` inside `RoomSettings` requires **zero SQL migrations**.
- **`[VERIFIED FACT]` Critical Hydration Gotcha Discovered:** `AfterHoursGameManager.hydrateRoom()` (`server/gameManager.ts:416`) assigns `settings: snapshot.settings` directly without merging `createDefaultSettings()`. Legacy rooms already persisted in Supabase (or snapshots without `gameMode`) will hydrate with `room.settings.gameMode === undefined` unless a defensive default normalizer (`'2d'`) runs during hydration and `buildClientState()`.
- **`[VERIFIED FACT]` Room-Level Mode Locking Is Naturally Enforced:** `AfterHoursGameManager.updateSettings()` (`server/gameManager.ts:911-1020`) constructs `next: RoomSettings = { ...room.settings }` and whitelists every mutable key explicitly. Keeping `gameMode` out of `/api/rooms/settings` and `updateSettings()` prevents host or guest mutation after room creation.
- **`[RECOMMENDATION]` Dual-Mode Architecture & 3D Stack:**
  1. Introduce `export type GameMode = '2d' | '3d'` and `gameMode: GameMode` on `RoomSettings` (default `'2d'`).
  2. Offer **`Create 2D Lobby`** and **`Create 3D Lobby`** from `HomePage` (`src/pages/HomePage.tsx`), carrying the pre-selected mode into `CreateRoomPage` (`src/pages/CreateRoomPage.tsx`) and locking it on `POST /api/rooms/create`.
  3. Dispatch `LOBBY` and active match views at `src/App.tsx` through a pure mode router (`React.lazy` boundary for `'3d'`, direct static import for `'2d'`) so 2D players download **0 KB** of 3D code/assets.
  4. Use **direct `three` (Three.js)** inside a thin React WebGL host component instead of `@react-three/fiber` + `@react-three/drei`, avoiding React 19 reconciler edge cases (`vite.config.ts:92-96`), keeping gzipped 3D runtime code minimal, and giving deterministic `.dispose()` and dynamic DPR control on budget Android devices.
  5. Keep existing Vercel (frontend) + Render (`numInstances: 1` single-instance Node/Express+WS) + Supabase architecture unchanged.

---

## 2. Verified Current Architecture

### 2.1 Deployment & Build Topology
- **`[VERIFIED FACT]` Split Production Deployment:**
  - Frontend compiles via `npm run build:frontend` (`vite build` → `dist/`, `package.json:9`) for Vercel (`vercel.json:1-23`), injecting `__AFTER_HOURS_API_ORIGIN__`, `__AFTER_HOURS_REQUIRE_API_ORIGIN__`, `__AFTER_HOURS_SUPABASE_URL__`, and `__AFTER_HOURS_SUPABASE_CLIENT_KEY__` (`vite.config.ts:62-67`). Vercel builds fail fast if `VITE_API_ORIGIN` is unset (`vite.config.ts:55-59`).
  - Vercel `vercel.json:7-12` rewrites non-asset paths (`assets/`, `src/assets/`, `audio/`, `audio-ai/`, etc.) to `/index.html`. Future 3D static assets placed under `public/models/` or `public/3d/` will require extending that negative lookahead regex in `vercel.json:9` so 404s do not return `index.html` (`text/html`).
  - Backend compiles via `npm run build:backend` (`esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=server.js`, `package.json:10`) and runs on Render as a **single Web instance** (`plan: free`, `numInstances: 1`, `render.yaml:5-6`).
  - In local development (`npm run dev`, `tsx server.ts`), Express serves `/api/*` + `/ws` and mounts `vite.middlewares` (`server.ts:1249-1255`) with HMR explicitly disabled (`vite.config.ts:104-106`, `server.ts:1252`).

### 2.2 Authoritative State Model
- **`[VERIFIED FACT]`** All room state resides in memory inside `AfterHoursGameManager` (`server/gameManager.ts:207-220`) backed by `roomsById` and `roomIdByCode`, synchronized to clients via:
  1. HTTP JSON responses returning `{ state: ClientGameState }` (`server.ts:595-1044`).
  2. Per-socket tailored WebSocket pushes on `/ws` via `pushStateToSocket()` (`server.ts:1153, 1168`, calling `manager.buildClientState(room, player, isDisplayMode)`).
- **`[VERIFIED FACT]`** Only a single phase countdown clock exists on the client (`useServerCountdown` in `src/components/shared/CountdownTimer.tsx` wired inside `src/pages/GamePage.tsx`, `DEC-007`), reconciled against missed transitions by `PhaseDeadlineReconciler` (`src/services/phaseDeadlineReconciler.ts`, wired in `src/App.tsx:116, 129, 371-382`).
- **`[VERIFIED FACT]`** The 12 `GamePhase` values (`shared/types.ts:26-38`) are `LOBBY`, `ROLE_ASSIGNMENT`, `ROLE_BRIEFING`, `NIGHT_INTRO`, `NIGHT_ACTIONS`, `NIGHT_RESOLUTION`, `MORNING_ANNOUNCEMENT`, `DISCUSSION`, `VOTING`, `EXECUTION`, `VICTORY_CHECK`, and `GAME_OVER`.

---

## 3. Frontend & Backend Map

### 3.1 Frontend (`src/`)
| Area | File(s) | Role in Current Architecture (`[VERIFIED FACT]`) |
| --- | --- | --- |
| Entry & Error Shell | `src/main.tsx`, `src/components/shared/ErrorBoundary.tsx` | Mounts React `App` wrapped in `ErrorBoundary` (`src/App.tsx:787-793`). |
| Session Router & Sync | `src/App.tsx` | Owns `Screen = 'home' \| 'create' \| 'join' \| 'display_join'` (`:53`), `gameState` (`:67`), revision monotonic guard `applyAuthoritativeState()` (`:104-133`), boot `?room=&view=display` parser (`:355-369`), WS lifecycle (`:385-425`), and switches between `LobbyPage` (`phase === 'LOBBY'`, `:608-653`) and `GamePage` (`:655-735`). |
| Landing & Discovery | `src/pages/HomePage.tsx`, `src/components/roles/RoleEncyclopedia.tsx` | Mobile `< md` fixed `h-[100dvh]` Play/How-to-Play/Roles/Archive hub (`:180-366`) + Desktop `md+` landing hero (`:369-426`). Desktop top bar currently renders `Create Room` (`:166-173`) and hero renders `Create Private Room` (`:398-405`). Mobile Play tab renders `Create Private Room` (`:246-254`). |
| Room Entry Flows | `src/pages/CreateRoomPage.tsx`, `src/pages/JoinRoomPage.tsx` | `CreateRoomPage` collects `hostName`, `hostAvatar`, `minPlayers`, `maxPlayers` (`:26-29, 75-80`). `JoinRoomPage` joins player or display by `roomCode` (`:8-53`). |
| Pre-Game Room | `src/pages/LobbyPage.tsx`, `src/components/lobby/HostSettingsDrawer.tsx` | `LobbyPage` splits host (`HostSettingsPanel` + bot tools + Start) vs guest (`GuestRoomInfoCard` + ready toggle, `DEC-012`). |
| Match Workspace (2D) | `src/pages/GamePage.tsx`, `src/components/game/GameViewportShell.tsx`, `src/components/game/CompactGameHeader.tsx` | Dual layout (`< md` fixed mobile shell vs `md+` 12-col sticky sidebar, `GameViewportShell.tsx:38-112`) + strictly public Display Mode branch (`GamePage.tsx:388-449`). |
| Gameplay HUD & Modals | `CinematicNarrator`, `PrivateRoleCard`, `PrivateRoleOverlay`, `NightActionPanel`, `SkillDeck`, `TargetSelectionOverlay`, `ActionConfirmDock`, `VotingPanel`, `VotingResultsModal`, `ChatPanel`, `ChatBottomSheet`, `PauseOverlay`, `VictorySummary` | Reusable rule/phase presentation & action submission widgets driven by `ClientGameState` callbacks passed from `App.tsx:658-733`. |
| Networking & Audio | `src/services/apiConfig.ts`, `src/services/gameApi.ts`, `src/services/realtime.ts`, `src/services/audio.ts`, `src/services/audioRegistry.ts`, `src/services/phaseDeadlineReconciler.ts`, `src/services/supabaseAuth.ts`, `src/services/matchArchive.ts` | Cross-origin fetch/WS resolution, in-memory `memorySessionToken` (`gameApi.ts:6`), `ah_last_room` `sessionStorage` hint (`gameApi.ts:11`), Render cold-start wake retry (`reconnectWithWakeRetry`), WS `/ws` auto-reconnect + fallback poll (`realtime.ts:16-199`), Web Audio 3-bus mixer (`audio.ts`). |

### 3.2 Shared & Game Engine (`shared/`, `game/`)
- **`[VERIFIED FACT]`** `shared/types.ts`: Single contract shared by Express, `AfterHoursGameManager`, `PersistenceRepository`, and React components (`RoomSettings`, `ClientGameState`, `PublicPlayer`, `PrivateRolePayload`, `PrivateActionPrompt`, `VoteStatusDTO`, `VictorySummaryDTO`).
- **`[VERIFIED FACT]`** `game/roles/roleRegistry.ts`: All 15 roles, `ROLE_PRESETS`, `createDefaultSettings()` (`:699-736`), `getBalancedRoleCounts()`, `validateRoleSetup()`.
- **`[VERIFIED FACT]`** `game/engine/`: `stateMachine.ts`, `roleDistributor.ts`, `actionResolver.ts`, `victoryChecker.ts` (`:1-243`), `pauseManager.ts`, `botEngine.ts`.

### 3.3 Backend & Persistence (`server.ts`, `server/`)
- **`[VERIFIED FACT]`** `server.ts`: Express app, Zod validation (`createRoomSchema :299-323`, `joinRoomSchema :325-329`, `archiveSaveSchema :333-339`), origin/CSRF checks (`isOriginAllowed`, `isCookieMutationOriginAllowed`, WS `verifyClient :1090-1095`), cookie helpers (`setSessionCookies :216-229` using `HttpOnly; SameSite=None; Secure; Partitioned`), rate limiters (`server/rateLimiter.ts`), WS heartbeat (`25s` ping / `75s` stale terminate, `:1098-1122`), and `boot()` recovery before `listen()` (`:1226-1248`).
- **`[VERIFIED FACT]`** `server/gameManager.ts`: Room creation (`:711-791`), display join (`:793-800`), player join (`:802-869`), host settings mutation (`:911-1020`), start/restart (`:1422-1564`), hydration (`:362-456`), startup recovery (`:559-631`), per-room serialized persistence (`persistRoom`), `emit()` revision increments (`:633`), and `buildClientState()` (`:2964-3252`).
- **`[VERIFIED FACT]`** `server/persistence/`: `repository.ts` interface, `inMemoryStore.ts` fallback, `supabaseStore.ts` PostgreSQL adapter (`001`–`005`).

---

## 4. Complete Room Lifecycle Trace

All steps below are **`[VERIFIED FACT]`**:

1. **Create Room:** User triggers `onGoCreate` on `HomePage.tsx:169 / 250 / 401` → `App.tsx:738-745` renders `CreateRoomPage` → `handleCreateRoom()` (`App.tsx:459-467`) calls `gameApi.createRoom()` (`src/services/gameApi.ts:314-328`) → `POST /api/rooms/create` (`server.ts:586-608`). Zod `createRoomSchema` (`server.ts:299-323`) validates `hostName`, `hostAvatar`, `minPlayers`, `maxPlayers`, `preset`. `manager.createRoom()` (`server/gameManager.ts:711-791`) calls `createDefaultSettings()`, creates `ServerRoom` in `LOBBY`, hashes `sessionToken`, calls `this.persistRoom(room)`, and returns `{ sessionToken, roomCode, state }`.
2. **Client Session Attachment:** `gameApi.createRoom` stores `sessionToken` strictly in JS memory (`memorySessionToken`, `gameApi.ts:6`) and `roomCode` in `sessionStorage` (`ah_last_room`, `gameApi.ts:11,32`). Response sets HTTP-only cookie (`server.ts:602`). `applyAuthoritativeState()` (`App.tsx:104-133`) updates `gameState`, triggering `useEffect` (`App.tsx:386-425`) to open `subscribeToRoom()` on `/ws` (`src/services/realtime.ts:18-199`).
3. **WS Authentication & Sync:** Socket opens (`realtime.ts:137`), immediately sends `{ type: 'auth', token, roomCode }` (`:152-158`). `server.ts:1133-1184` validates via `manager.authenticateToken()`, marks `player.isConnected = true`, registers `SocketClient`, and calls `pushStateToSocket()` (`:1168`).
4. **Player Join / Display Join / `?room=` Deep Link:**
   - Invite URLs `?room=CODE` or `?room=CODE&view=display` set `initialRoomCode` and `screen = 'join' | 'display_join'` (`App.tsx:355-366`).
   - `JoinRoomPage` submits to `POST /api/rooms/join` (`server.ts:610-632` → `manager.joinRoom` `:802-869`) or `POST /api/rooms/display` (`server.ts:634-653` → `manager.joinDisplay` `:793-800`). Joiners immediately receive `state` including `state.settings`.
5. **Host Lobby Configuration:** Host updates settings via `HostSettingsPanel` → `POST /api/rooms/settings` (`server.ts:699-715`) → `manager.updateSettings()` (`server/gameManager.ts:911-1020`). Only whitelisted fields update in `LOBBY`.
6. **Match Start & Role Assignment:** Host clicks Start → `POST /api/game/start` → `manager.startMatch()` (`server/gameManager.ts:1422-1520`) locks auto-balanced roles for `room.players.size`, distributes roles (`distributeRoles`), resets match state, enters `ROLE_ASSIGNMENT`, and calls `emit(room)`.
7. **Briefing → Night → Resolution → Morning → Discussion → Voting → Execution → Victory Check:** Controlled exclusively by server `tick()` / `startScheduler()` and player HTTP endpoints (`/api/game/ready`, `/api/game/action`, `/api/game/vote`, `/api/game/pause`, `/api/game/resume`, `/api/game/advance`).
8. **Tab Backgrounding / Page Refresh / Cold Wake:** `App.tsx` triggers `attemptReconnect()` using cookie + `ah_last_room` hint via `POST /api/game/reconnect` (`server.ts:1028-1044`) wrapped in `reconnectWithWakeRetry()` (`gameApi.ts:176-252`) to tolerate Render free-tier cold boots.
9. **Server Restart Recovery:** Before accepting HTTP traffic, `boot()` (`server.ts:1226-1248`) awaits `manager.recoverFromPersistence()` (`server/gameManager.ts:559-631`), loading non-ended rooms from Supabase, resetting human `isConnected = false`, preserving paused timers frozen (`:596-601`), and granting `10s` night grace windows (`:608-619`).
10. **Match Completion, Restart & Leave:** Reaching `GAME_OVER` populates `victory` (`VictorySummary`). Signed-in humans may save verified outcomes to `match_archive` (`POST /api/archive/save`). Host can call `restartToLobby()` (`server/gameManager.ts:1522-1564`), returning to `LOBBY` while preserving `room.settings` and `room.sessionId`. Leaving calls `POST /api/rooms/leave` (`server.ts:655-670`), closing sockets and clearing tokens.

---

## 5. Current Persistence & Hydration Behavior

- **`[VERIFIED FACT]` Schema Overview (`supabase/migrations/001`–`005`):**
  - `rooms`: `(id uuid pk, code text, status text, host_player_id uuid, settings jsonb not null default '{}'::jsonb, created_at timestamptz)` (`001_after_hours_schema.sql:6-14`).
  - `game_sessions`, `players`, `display_tokens`, `player_roles`, `player_actions`, `player_effects`, `votes`, `chat_messages`, `game_events`, `private_events`, `profiles`, `match_archive`.
  - Migrations `002`–`005` add columns/indexes for recovery, RLS security hardening, multi-target Executioner (`004` + `005`), and PostgREST schema cache reload.
- **`[VERIFIED FACT]` Settings Serialization (`server/persistence/supabaseStore.ts:78-108`):**
  `saveRoomSnapshot()` clones `snapshot.settings` into `persistedSettings`, injects internal `qa_bots` / `qa_bot_match` metadata, and upserts `settings: persistedSettings` into `rooms.settings` (`jsonb`). Any JSON-serializable property on `RoomSettings` (such as `gameMode: '2d' | '3d'`) persists automatically across crashes and Render redeploys without altering table columns.
- **`[VERIFIED FACT]` Settings Deserialization (`supabaseStore.ts:481-492, 593` & `gameManager.ts:416`):**
  - `supabaseStore.loadActiveRoomSnapshots()` extracts `qa_bots`/`qa_bot_match` and assigns `settings: cleanSettings as unknown as RoomSettings` (`supabaseStore.ts:593`).
  - `AfterHoursGameManager.hydrateRoom()` (`server/gameManager.ts:416`) stores `settings: snapshot.settings` verbatim without backfilling missing `RoomSettings` fields against `createDefaultSettings()`.
  - Consequence: Existing rows or snapshots created prior to `gameMode` will have `room.settings.gameMode === undefined` in memory after recovery unless normalized!
- **`[VERIFIED FACT]` Transient vs Persistent Boundary:** Individual ballots are purged from `votes` (`supabaseStore.ts:322-331`, `inMemoryStore.ts:53-55`) on `EXECUTION`; only aggregate `last_vote_summary` (`jsonb`) stays persisted. Archive saves read `rooms` / `game_sessions` via `loadCompletedMatchByPlayerSession` (`repository.ts:151-159`) and do not depend on `settings.gameMode` (though optionally recording mode in future archive metadata is additive).

---

## 6. Recommended Dual-Mode Architecture

```
HomePage
 ├── "Create 2D Lobby" ──▶ CreateRoomPage (mode='2d') ──▶ POST /api/rooms/create { ..., gameMode: '2d' }
 └── "Create 3D Lobby" ──▶ CreateRoomPage (mode='3d') ──▶ POST /api/rooms/create { ..., gameMode: '3d' }
                                                                     │
                                            Server locks room.settings.gameMode
                                            (Immutable via /api/rooms/settings)
                                                                     │
App.tsx (client mode = normalizeGameMode(gameState.settings?.gameMode))
 ├── mode === '2d' ──▶ Existing LobbyPage (static) / GamePage (static)  [0 KB 3D bundle loaded]
 └── mode === '3d' ──▶ ErrorBoundary + Suspense
                        └── React.lazy Lobby3DPage / Game3DPage
                             ├── Shared hooks: useServerCountdown, gameApi, realtime.ts, audio.ts
                             ├── Shared public HUD: Voting, Chat, Role Card, Pause, VictorySummary
                             └── Lazy Three.js Manor Scene + Ephemeral Spatial Transform Sync
```

### Key Architectural Principles (`[RECOMMENDATION]`)
1. **Shared Rules, Split Presentation:** `game/` and `server/gameManager.ts` remain 100% single-source-of-truth for roles, timers, actions, voting, pause, narrator, and victory. Neither 2D nor 3D clients compute rules locally.
2. **Strict Room Mode Boundary (`gameMode: '2d' | '3d'`):** Determined once at `createRoom()` and persisted in `RoomSettings` (`rooms.settings` JSONB). A room never mixes 2D and 3D renderers: joining players (`joinRoom`), Shared Displays (`joinDisplay`), and reconnects inherit `state.settings.gameMode` automatically.
3. **Immutable Post-Creation:** `/api/rooms/settings` (`server.ts:699-715`) and `manager.updateSettings()` (`server/gameManager.ts:911-1020`) MUST NOT accept `gameMode`. Even hosts cannot flip a room from 2D to 3D or vice versa once created (especially critical because 3D assets/WebGL init happen on room entry, and remixing prevents desyncs).
4. **Zero-Impact Separation for 2D:** Existing `LobbyPage.tsx` and `GamePage.tsx` remain completely untouched for `gameMode === '2d'`. Shared helper logic (e.g., audio controls, vote submission, night action submission, countdown hook) is reused without refactoring 2D JSX structure unless extracted cleanly with regression proof.
5. **HUD Reuse Over Rebuilding Gameplay UI in WebGL:** In 3D mode, render the 3D gothic manor & player avatars in the WebGL viewport canvas, while overlaying React/Tailwind HTML HUD components (`CompactGameHeader`, `PrivateRoleOverlay` / `PrivateRoleCard`, `ChatBottomSheet`, `VotingPanel` / `VotingResultsModal`, `PauseOverlay`, `VictorySummary`, night action confirm modal) for accessibility, touch targets, WebKit-safe role card concealment (`DEC-009`), and identical gameplay parity.
6. **Display Mode in 3D:** Shared Display (`state.isDisplayMode === true`) in a 3D room can render a dedicated spectator overview camera inside the 3D scene showing strictly public avatar seating/standing and `CinematicNarrator`, with **zero** secret roles, prompts, ballots, or private chat (`GamePage.tsx:388-449` parity).

---

## 7. Recommended `gameMode` Data Flow

All transitions below are **`[RECOMMENDATION]`** grounded in **`[VERIFIED FACT]`** code paths:

1. **Home Entry (`src/pages/HomePage.tsx` & `src/App.tsx`):**
   - Replace single `onGoCreate()` callback with `onGoCreate(mode: GameMode)` (or pass selected `initialGameMode: GameMode` into `screen === 'create'`).
   - Expose clear choices: **`Create 2D Lobby`** and **`Create 3D Lobby`** on mobile Play CTAs (`HomePage.tsx:246-254`) and desktop Hero/Header (`HomePage.tsx:165-173, 397-423`). Keep desktop top-bar slot discipline crisp (no pill clutter).
2. **Create Flow (`src/pages/CreateRoomPage.tsx`):**
   - Receives `gameMode: '2d' | '3d'` from `App.tsx`, displays an explicit mode badge/selector confirmation (defaulting to what was clicked on Home, optionally toggleable *only before* room creation), and passes `gameMode` in `onCreate({ hostName, hostAvatar, minPlayers, maxPlayers, gameMode })`.
3. **API Transport & Validation (`src/services/gameApi.ts` & `server.ts`):**
   - `gameApi.createRoom()` sends `gameMode` in JSON body to `POST /api/rooms/create`.
   - `createRoomSchema` (`server.ts:299-323`) adds `gameMode: z.enum(['2d', '3d']).optional().default('2d')`. Malformed values return HTTP `400`.
   - On `POST /api/rooms/settings` (`server.ts:699-715`), add strict Zod schema stripping unknown keys (`gameMode` explicitly excluded/ignored).
4. **Authoritative Creation (`server/gameManager.ts:711-791`):**
   - `manager.createRoom()` passes `gameMode` into `createDefaultSettings(preset, { minPlayers, maxPlayers, gameMode })` (`game/roles/roleRegistry.ts:699-736`), setting `room.settings.gameMode`.
5. **Persistence (`server/persistence/supabaseStore.ts:78-108`):**
   - Automatically stored inside `rooms.settings` JSONB (`{ ..., "gameMode": "3d" }`).
6. **Join, Display, & Reconnect (`server.ts` + `src/App.tsx`):**
   - `joinRoom()`, `joinDisplay()`, `reconnect`, and `/ws` `state` frames all serialize `ClientGameState.settings` via `buildClientState()` (`server/gameManager.ts:3235`). Joiners read `state.settings.gameMode` automatically—no URL hack needed (even `?room=CODE` invites resolve to the room's authoritative mode immediately upon join).
7. **Frontend Mode Dispatch (`src/App.tsx:608-735`):**
   - Resolve `const activeGameMode = normalizeGameMode(gameState.settings?.gameMode);`.
   - If `'2d'`, render `<LobbyPage>` / `<GamePage>`.
   - If `'3d'`, render `<ErrorBoundary fallback={...}><Suspense fallback={<Loading3DShell />}><Lobby3DPage /> / <Game3DPage /></Suspense></ErrorBoundary>`.

---

## 8. Backward Compatibility Strategy

- **`[VERIFIED FACT]`** `RoomSettings` in `shared/types.ts:102-124` currently has no `gameMode` field, and `supabase/migrations/001`–`005` do not enforce JSONB keys inside `rooms.settings`.
- **`[VERIFIED FACT]`** Existing persisted rooms in Supabase `rooms` table have `settings` JSONB objects lacking `gameMode`.
- **`[RECOMMENDATION]` Four-Layer Defensive Normalization:**
  1. **Type Contract:** In `shared/types.ts`, add `export type GameMode = '2d' | '3d';` and `gameMode: GameMode;` to `RoomSettings`, plus a pure helper `normalizeGameMode(mode: unknown): GameMode` returning `mode === '3d' ? '3d' : '2d'`.
  2. **Settings Defaults:** In `createDefaultSettings()` (`game/roles/roleRegistry.ts:713-735`), default `gameMode: bounds?.gameMode === '3d' ? '3d' : '2d'`.
  3. **Server Hydration & State Projection:** Fix `AfterHoursGameManager.hydrateRoom()` (`server/gameManager.ts:416`) to merge `{ ...createDefaultSettings(), ...snapshot.settings, gameMode: normalizeGameMode(snapshot.settings?.gameMode) }`, AND normalize `settings: { ...room.settings, gameMode: normalizeGameMode(room.settings?.gameMode) }` in `buildClientState()` (`server/gameManager.ts:3235`).
  4. **Client Defensive Fallback:** `src/App.tsx` uses `normalizeGameMode(gameState.settings?.gameMode)` so even an older cached state snapshot missing `gameMode` cleanly renders the 2D experience without crashing or flashing 3D UI.

---

## 9. Recommended 3D Technology & Tradeoffs

Context from **`[VERIFIED FACT]`** `package.json`: React `^19.0.1`, Vite `^8.3.0`, TypeScript `^7.0.2`, Vite `optimizeDeps.include` + `dedupe: ['react', 'react-dom']` (`vite.config.ts:92-96`), Tailwind CSS v4.

| Option | Bundle Impact (`[ASSUMPTION]`) | React 19 + Vite 8 Compatibility | Control & Maintainability | Verdict (`[RECOMMENDATION]`) |
| --- | --- | --- | --- | --- |
| **Direct `three` (`three` + `@types/three` + `three/examples/jsm/*`)** wrapped in an imperative controller + thin `React.lazy` shell | Smallest: tree-shakeable ESM (~130–160 KB gzipped core, loaded **only** in 3D rooms) | **100% immune** to React 19 internal reconciler changes and `vite.config.ts` HMR-disabled dep-splitting | Explicit `requestAnimationFrame` loop, direct `.dispose()` cleanup, trivial dynamic `setPixelRatio()`, direct `webglcontextlost` recovery | **RECOMMENDED** |
| **`@react-three/fiber` (v9) + `@react-three/drei`** | Medium–Large: R3F reconciler + `scheduler`/`its-fine`/`suspend-react`; `drei` risks pulling `troika-three-text`, physics/postprocessing helpers if not guarded | `@react-three/fiber` v9 targets React 19, but adds peer-dependency fragility against `react ^19.0.1` + `vite ^8.3.0` + `optimizeDeps` rules | Declarative JSX scenes are ergonomic, but AFTER HOURS gameplay HUD already uses React DOM cleanly—R3F only drives the background manor & avatars | **Secondary Alternative** (only if team strictly requires declarative scene authoring; avoid full `drei`) |
| **Babylon.js (`@babylonjs/core`)** | Heavyweight (~400–800+ KB gzipped even ES6 tree-shaken) | Framework-agnostic | Overkill full game/GUI engine duplicating existing React HUD & Tailwind styling | **Not Recommended** |

- **`[RECOMMENDATION]`** Choose **direct `three` (`three` + `@types/three`)** mounted via a clean `ManorSceneController` class inside a `React.lazy(() => import('./pages/Game3DPage.tsx'))` boundary:
  - Keeps 2D initial bundle delta at **0 bytes**.
  - Avoids adding reconciler peer dependencies into `vite.config.ts:92-96`.
  - Clean separation: Three.js owns only lighting, gothic manor stage geometry, seat anchors, stylized avatars, camera choreography (Day manor hall, Night candlelit shadow, Voting hall, Morning fog), and pointer raycasting for 3D player selection; React DOM owns all role privacy, skill cards, chat sheet, countdown, and voting controls.

---

## 10. Multiplayer Sync Strategy

- **`[VERIFIED FACT]`** Current WS architecture (`server.ts:1086-1223`, `src/services/realtime.ts:181-208`) pushes full `ClientGameState` snapshots on every `manager.emit(room)` (`room.revision += 1` + `persistRoom(room)`). Persisting or bumping `revision` on 10 Hz avatar movement would flood Supabase PostgreSQL writes and cause React full-tree re-renders and false `onRevisionMismatch` state refreshes (`src/App.tsx:406-409`).
- **`[RECOMMENDATION]` Dual-Channel Realtime Split:**
  1. **Authoritative Game Channel (Existing — Unchanged):** HTTP mutations + WS `{ type: 'state', payload: ClientGameState }` drives all phases, timers, actions, votes, chat, and pause state.
  2. **Ephemeral 3D Spatial Channel (New — 3D Rooms Only, Zero DB Writes):**
     - Dedicated WS frame types (`spatial_input` client → server, `spatial_snapshot` server → room clients) ignored/never broadcast in `'2d'` rooms.
     - **Never persists to Supabase** and **never increments `room.revision`** (so existing `pong.revision > localRevision` recovery stays untouched).
     - Server maintains transient `Map<playerId, { x, z, yaw, animState, updatedAt }>` on `ServerRoom` in memory (initialized cleanly around the manor table/hall using `player.seatIndex`, 6–20 seats).
     - Client sends throttled position/facing intents (`10–12 Hz` max while moving, capped per-socket rate limit + clamped to manor walkable bounds `[minX..maxX, minZ..maxZ]` server-side).
     - Server broadcasts quantized snapshots at `10–15 Hz` only when positions change; clients interpolate with dead-reckoning / `lerp`.
- **`[RECOMMENDATION]` Phase-Aware Spatial Rules:**
  - `LOBBY` & `DISCUSSION`: Free or seated manor mingling + public emotes/looking; bots stand idle or gently animate at assigned `seatIndex` waypoints.
  - `PAUSE` (`room.pause.isPaused === true`): Freeze 3D movement updates & timer visuals, matching Universal Pause semantics (`DEC-004`/`HomePage.tsx:319-323`).
  - `VOTING`, `EXECUTION`, `MORNING_ANNOUNCEMENT`, `ROLE_ASSIGNMENT`, `ROLE_BRIEFING`: Return avatars to council circle seats facing center so camera framing highlights nominees, eliminated ghosts/lanterns, and narrator focus.
  - `NIGHT_INTRO` & `NIGHT_ACTIONS`: **CRITICAL PRIVACY RULE** — freeze or dim all avatars to neutral sleeping/seated poses facing inward/masked. **Zero real-time player movement, head-tracking, looking-at-target, or action animations are relayed during night turns**, preventing anyone (or Display Mode) from inferring who is active or who is being targeted!

---

## 11. Security & Privacy Considerations

All Stage D / Stage F invariants (`DEC-009`, `DEC-020`, `tests/runAllTests.ts:147-185, 758-844, 1051-1065`) MUST hold equally in 3D:

1. **Zero Secret Leaks in `spatial_snapshot` (`[RECOMMENDATION]`):**
   - Spatial frames carry ONLY `{ playerId, x, z, yaw, anim: 'idle' | 'walk' | 'seated' | 'eliminated' }`.
   - Never attach `roleId`, `faction`, `hasNightActionPending`, `silencedThisNight`, `lastProtectedTargetId`, `targetId`, or `myVoteTargetId` to 3D avatar data or WS spatial frames.
2. **Display Mode Isolation (`[VERIFIED FACT]` + `[RECOMMENDATION]`):**
   - `buildClientState()` (`server/gameManager.ts:2978, 3095, 3178, 3243`) strictly nulls `privateRole`, `activePrompt`, `privateEvents`, and `imposter`/`ghost` chat for `isDisplayMode === true`.
   - Shared Display in 3D renders only public spectator camera + public spatial positions + `CinematicNarrator`, and may NOT submit `spatial_input` (`session.player === null` rejected server-side).
3. **Elimination Reason Privacy (`[VERIFIED FACT]`):**
   - `PublicPlayer.eliminationReason` (`night_attack` vs `bodyguard_sacrifice` vs `day_vote`) is collapsed to `'KILLED'` vs `'VOTED OUT'` in public 2D panels (`PlayerDetailOverlay.tsx:103`, `PlayerRosterStage.tsx:309`). 3D graveyard/ghost visuals must obey the exact same distinction (killed vs voted out; exact role revealed only if `settings.revealRoleOnElimination` or `GAME_OVER`).
4. **Role Card Concealment Parity (`[VERIFIED FACT]`):**
   - `PrivateRoleCard.tsx` (`DEC-009`) clears secret DOM on close, tab switch, `visibilitychange`, `VOTING`, and `ROLE_BRIEFING`. Reusing `PrivateRoleOverlay` directly in 3D HUD preserves this automatically.
5. **WS & Input Hardening (`[VERIFIED FACT]` + `[RECOMMENDATION]`):**
   - Retain existing `verifyClient` Origin guard (`server.ts:1090-1095`), session token checks (`attachSession :1133-1169`), and `RateLimiter` (`server/rateLimiter.ts`), adding per-socket frame size caps (`<= 512 bytes`) and flood dropping for 3D `spatial_input` messages (reject invalid floats / `NaN` / `Infinity` / teleport bounds).
6. **Secret Keys (`[VERIFIED FACT]`):**
   - `SUPABASE_SECRET_KEY` remains strictly server-side (`tests/runAllTests.ts:758-844`). Zero WebGL asset fetches require privileged credentials.

---

## 12. Mobile Performance Considerations

- **`[VERIFIED FACT]`** Primary target audience plays on guests' own phones (`HomePage.tsx:204`), with existing mobile viewport locked to `h-[100dvh] overflow-hidden` (`GameViewportShell.tsx:39`, `HomePage.tsx:121`).
- **`[ASSUMPTION]` & `[RECOMMENDATION]` Strict Budget for 6–20 Players on Mid/Low-End Android & iOS Safari:**
  1. **Zero 2D Penalty:** Dynamic `import()` / `React.lazy` ensures 3D bundle (`three` + scene modules + GLB/procedural assets) never executes or downloads in `'2d'` rooms.
  2. **Procedural / Low-Poly Stylized Aesthetic:** Match AFTER HOURS' gothic pixel-noir palette (`#17191F`, `#D7B273`, `#B58A4A`, `#8F353B`) using procedural PBR/unlit stylized low-poly geometry or compressed `.glb` (`Meshopt` / `Draco` only if models exist) targeting **<= 30–50 draw calls total**, instanced props/lanterns, and **<= 2–4 MB** total downloaded 3D assets.
  3. **Pixel Ratio & Frame Budget:** Cap `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))` (dropping to `1.0` if FPS dips `< 24 fps`); avoid heavy real-time shadow maps on 20 dynamic lights (use baked/hemisphere lighting + 1 directional/spot key light max or fake blob ground shadows).
  4. **Memory & WebGL Lifecycle:** Strictly call `.dispose()` on geometries, materials, textures, and `renderer.dispose()` on leaving room / switching away; handle `webglcontextlost` / `webglcontextrestored` (very common when switching apps or pausing on mobile Safari/Chrome) with automatic HUD-only fallback (`ErrorBoundary` + 2D roster fallback) so a WebGL crash **never** disconnects or bricks a player's vote or night action!
  5. **Touch Ergonomics:** Use `touch-action: none` on the canvas viewport without hijacking HTML overlay scrolls (`ChatBottomSheet`, `TargetSelectionOverlay`, `PrivateRoleOverlay`), keeping `min-h-[44px]` touch targets per existing Stage A–C contract.
  6. **Battery / Backgrounding:** Pause the `requestAnimationFrame` render loop whenever `document.hidden === true` or `navigator` backgrounded.

---

## 13. File Impact Table (Future Stage 2+ Roadmap — Zero Files Modified Now)

| Layer | Target File(s) | Change Type | Planned Responsibility in Future Stages (`[RECOMMENDATION]`) |
| --- | --- | --- | --- |
| Shared Contract | `shared/types.ts` | Modify | Add `GameMode = '2d' \| '3d'`, `RoomSettings.gameMode`, `normalizeGameMode()`, and optional ephemeral spatial DTO types. |
| Role/Settings Registry | `game/roles/roleRegistry.ts` | Modify | Accept/default `gameMode: '2d'` in `createDefaultSettings()`. |
| Server HTTP & WS | `server.ts` | Modify | Validate `gameMode` on `createRoomSchema`; strip/reject `gameMode` on `/api/rooms/settings`; relay quantized ephemeral 3D spatial frames on `/ws` with bounds + rate-limit checks. |
| Server Game Manager | `server/gameManager.ts` | Modify | Accept `gameMode` in `createRoom()`; backfill default `'2d'` in `hydrateRoom()` (`:416`) & `buildClientState()` (`:3235`); never mutate `gameMode` in `updateSettings()`; hold transient spatial positions for `'3d'` rooms only. |
| Client Entry & Routing | `src/App.tsx`, `src/services/gameApi.ts`, `src/services/realtime.ts` | Modify | Pass `gameMode` from Home → Create → API; dispatch `'2d'` vs lazy `'3d'` lobby/match views cleanly; optionally pipe spatial WS frames to 3D subscribers. |
| Landing & Room Creation | `src/pages/HomePage.tsx`, `src/pages/CreateRoomPage.tsx` | Modify | Add `Create 2D Lobby` & `Create 3D Lobby` actions on Home; display/confirm chosen mode in `CreateRoomPage`. |
| 3D Mode Views (Lazy) | `src/3d/*`, `src/pages/Lobby3DPage.tsx`, `src/pages/Game3DPage.tsx` | New | Lazy-loaded Three.js manor controller, avatar/emblem seat representations, camera rig, WebGL context-loss fallback, and HTML HUD overlay composition reusing existing modals/panels. |
| Shared HUD Extraction (Optional) | `src/components/game/*` | Minimal Refactor (only if needed) | Extract pure state-action controller hook (`useMatchActions`) if sharing between `GamePage` and `Game3DPage` avoids duplication while keeping `GamePage.tsx` 2D DOM identical. |
| Build & Vercel Static Routing | `package.json`, `vite.config.ts`, `vercel.json` | Modify (Stage 3+) | Add `three` + `@types/three`, verify manualChunks keeps `three` isolated from 2D entry, and exclude `/3d/` or `/models/` from SPA rewrite in `vercel.json` if static assets are added. |
| Persistence / Migrations | `supabase/migrations/*`, `server/persistence/supabaseStore.ts` | **No Change Required** (optional future analytics column only) | `rooms.settings` (`jsonb`) already persists `gameMode` seamlessly (`supabaseStore.ts:104`). |
| Existing 2D Views & Audio | `src/pages/LobbyPage.tsx`, `src/pages/GamePage.tsx`, `src/services/audio.ts`, `src/services/audioRegistry.ts`, `public/audio/*` | **Preserve Untouched** | Maintain 100% 2D visual/audio parity and SHA-256 narrator baselines. |

---

## 14. Testing & Regression Matrix

| # | Area | Scenario (`[RECOMMENDATION]`) | Expected Outcome | Verification Method |
| --- | --- | --- | --- | --- |
| 1 | Room Creation (`2D`) | `createRoom()` called without `gameMode` or with `gameMode: '2d'` | `settings.gameMode === '2d'`; legacy callers unaffected | Unit + API test (`tests/runAllTests.ts`) |
| 2 | Room Creation (`3D`) | `createRoom({ ..., gameMode: '3d' })` | `settings.gameMode === '3d'` persisted & returned in `state` | Unit + API test |
| 3 | Invalid Mode Input | `POST /api/rooms/create` with `gameMode: 'vr'` or `123` | HTTP `400` Zod rejection | API contract test |
| 4 | Mode Immutability | Host calls `POST /api/rooms/settings` with `{ gameMode: '3d' }` on a `'2d'` room (or vice versa) | `room.settings.gameMode` unchanged; cannot mix/flip post-creation | Server unit + HTTP test |
| 5 | Guest & Display Inheritance | Player joins or Display connects to a `'3d'` room | Both receive `settings.gameMode === '3d'` immediately | Integration test |
| 6 | Restart to Lobby | Host triggers `restartToLobby()` in a `'3d'` room | Remains `'3d'` across rematches | Unit test |
| 7 | Legacy DB Hydration | Snapshot with `settings` lacking `gameMode` passes through `hydrateRoom()` & `buildClientState()` | Normalized safely to `'2d'` (`supabaseStore` + `gameManager`) | Persistence recovery test |
| 8 | Server Restart (`3D`) | `'3d'` room persisted to store, recovered by fresh `AfterHoursGameManager` | Recovers as `'3d'` with roles/timers/pause intact | Persistence recovery test |
| 9 | 2D Zero-Overhead Bundle | Inspect `npm run build:frontend` `dist/` manifest & network requests during a 2D session | Main/2D chunks contain zero `three` symbols; `three` chunk never fetched in 2D | Build inspection (`dist/` check) + browser network check |
| 10 | Privacy & Night Isolation | `'3d'` room in `NIGHT_ACTIONS`, `VOTING`, and Display Mode | Zero role/prompt/ballot data in `spatial_snapshot`; night movement frozen/masked; Display sees no private state | WS frame audit + manager privacy test |
| 11 | Stage D/E Invariants | 15 roles, Confirm vs Skip, Silencer resource preservation, Option A tally, Executioner multi-target, Universal Pause | All existing invariants behave identically in 2D and 3D sessions | Full `npm test` (`tests/runAllTests.ts`) |
| 12 | WebGL Context Loss Fallback | Trigger `webglcontextlost` inside `'3d'` match | Game degrades gracefully to 2D-safe HTML HUD; voting, chat, and night actions remain usable | Browser simulation + device QA |
| 13 | Mobile Viewport & Keyboard | 360px mobile Chrome / iOS Safari in `'3d'` match opening `ChatBottomSheet` or `PrivateRoleCard` | Zero horizontal overflow, canvas pauses when backgrounded, role re-conceals on tab switch | Real device QA checklist (`UNKNOWN` until run on hardware) |

---

## 15. Identified Risks & Blockers

1. **`[VERIFIED FACT]` Missing Default Merge on Hydration (`server/gameManager.ts:416`):** `hydrateRoom()` sets `settings: snapshot.settings` directly without merging `createDefaultSettings()`. **Impact:** Existing rooms recovered from Supabase after deploying dual-mode would have `gameMode: undefined` unless fixed in Stage 2.
2. **`[VERIFIED FACT]` React `19.0.1` + Vite `8.3.0` + `optimizeDeps` Deduping (`package.json:27-29`, `vite.config.ts:92-96`):** HMR is disabled in AI Studio and Vite pre-bundles React explicitly. Using `@react-three/fiber` risks duplicate React instance or reconciler incompatibilities across `.vite/deps`. **Mitigation:** Prefer framework-free `three` behind `React.lazy`.
3. **`[VERIFIED FACT]` Vercel SPA Catch-All Rewrite (`vercel.json:7-12`):** Any newly added static 3D asset prefix (e.g. `/models/`, `/3d/`) not added to the rewrite exclusion regex will silently serve `index.html` on Vercel, failing GLTF/texture parsing.
4. **`[VERIFIED FACT]` Single-Instance Free-Tier Render Constraints (`render.yaml:5-6`):** Current backend is `plan: free`, `numInstances: 1`. High-frequency 3D spatial traffic across multiple concurrent 20-player rooms could increase event-loop CPU & bandwidth if spatial tick rate (`>15 Hz`) or payload size isn't strictly throttled/quantized, or if stale sockets aren't culled.
5. **`[ASSUMPTION]` Mobile GPU / WebGL Context Eviction on Budget Phones:** Keeping high poly counts, shadow maps, or large textures alongside React DOM overlays (`backdrop-blur`, `ChatBottomSheet`, `TargetSelectionOverlay`) can crash Safari/Chrome WebGL contexts on 2–3 GB RAM phones. Requires strict poly/draw-call budgets and graceful 2D HUD fallback on context loss.
6. **`[VERIFIED FACT]` Concurrent Gameplay Logic Drift Risk:** Duplicating night action / voting / pause logic into separate 3D components risks regressions against existing `GamePage.tsx` handlers. Mitigation: share hooks/components for interactive HUD overlays.
7. **`[UNKNOWN]` Visual Asset Source:** It is not yet decided whether 3D scenes/avatars use purely procedural stylized Three.js geometry (zero external assets, tiny download, fastest delivery) or authored `.glb` models (higher art complexity, asset pipeline & Vercel caching required).

---

## 16. Proposed Implementation Stages

| Stage | Objective | Entry Gate | Exit Criteria & Verification |
| --- | --- | --- | --- |
| **Stage 1 (Current)** | **Dual-Mode 2D/3D Architecture Audit (Read-Only)** | Completed | Audit report approved; open technical questions answered. |
| **Stage 2** | **Core Dual-Mode Contract, Entry Flow & Mode-Locked Plumbing** | Human approves Stage 1 & answers Q1–Q4 | `GameMode` added to `RoomSettings`, `hydrateRoom` backfills `'2d'`, Home exposes `Create 2D Lobby` / `Create 3D Lobby`, `CreateRoomPage` carries mode, `/api/rooms/settings` stays mode-locked, temporary 3D shell routes cleanly while keeping 2D 100% identical; `npm test`, `npm run lint`, `npm run build` green. |
| **Stage 3** | **Lazy-Loaded 3D Engine & Manor Scene Foundation** | Stage 2 Gate Approved | Install `three` + `@types/three` (or approved stack), build `Lobby3DPage` & `Game3DPage` behind `React.lazy`, verify `dist/` isolates `three` chunk from 2D sessions, add `webglcontextlost` fallback + adaptive DPR. |
| **Stage 4** | **HUD Overlay Parity & Ephemeral Spatial Sync** | Stage 3 Gate Approved | Bind shared Gameplay HUD (`NightActionPanel`/`SkillDeck`, `VotingPanel`, `VotingResultsModal`, `PrivateRoleOverlay`, `ChatBottomSheet`, `PauseOverlay`, `VictorySummary`, Display view) over 3D canvas; add server-validated quantized ephemeral spatial WS relay with Night/Pause privacy freeze. |
| **Stage 5** | **Full Regression, Audio/Phase Choreography & Mobile QA** | Stage 4 Gate Approved | Day/Night/Dawn/Voting 3D lighting & camera transitions, Web Audio cue sync, full regression matrix verification + live mobile Chrome/Safari device testing. |

---

## 17. Open Technical Questions Requiring Approval

Before authoring any Stage 2 code, please confirm decisions on the following:

1. **3D Engine Selection (Q1):** Do you approve **direct `three` (Three.js)** inside a lazy-loaded React boundary (smallest bundle, React 19 + Vite 8 risk-free, full disposal/FPS control) over `@react-three/fiber`?
2. **3D Visual Representation & Asset Pipeline (Q2):** For Stage 3 MVP, should the 3D Manor & 20-seat Guest avatars start with **procedural stylized gothic low-poly Three.js geometry** (fast, tiny bundle, matches pixel/noir lighting cleanly) with optional `.glb` swap-ins later, or do you want an external `.glb` model pipeline from day one?
3. **3D Spatial Scope in Match Phases (Q3):** Should 3D players freely walk around the Manor during `LOBBY` and `DISCUSSION` (via virtual joystick / tap-to-move) and snap cleanly to council seats for `NIGHT`, `VOTING`, and `EXECUTION`, OR start with a cinematic **seated council diorama** with subtle idle/turn/spotlight choreography first and add free roaming in a later stage?
4. **3D Interaction UX on Mobile (Q4):** Inside active `'3d'` matches, do you prefer **reusing the existing mobile HTML HUD (`CompactGameHeader`, `FixedNarratorStage`, `SkillDeck`, `TargetSelectionOverlay`, `VotingPanel`, `ChatBottomSheet`, `PrivateRoleOverlay`) layered over the interactive 3D viewport**, plus optional tap-player-in-3D-scene selection?
5. **Create UI Entry Point (Q5):** On `HomePage`, should desktop header's top-right `Create Room` button open a mode choice or route to `CreateRoomPage` with a mode selector, while the main Hero & mobile Play screen show explicit **`Create 2D Lobby`** and **`Create 3D Lobby`** buttons?
