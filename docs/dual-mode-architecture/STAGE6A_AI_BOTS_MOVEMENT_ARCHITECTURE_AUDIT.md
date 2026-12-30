# AFTER HOURS — Stage 6A: AI Bots, Social Interaction & 3D Character Movement Architecture Audit

- **Stage:** 6A (Read-Only Architecture Audit)
- **Mode:** Strictly Read-Only — Zero source, dependency, migration, UI, or config modifications
- **Repository:** `https://github.com/klouie123/After-Hours` (container workspace `/app/applet`; `.git/` is absent in this environment)
- **Baseline:** Stages 1–5 Dual-Mode 2D/3D Roadmap Complete (`176/176` test suites recorded passing in `docs/coding-loop/STATE.md`)
- **Hard Stop:** Stop after this audit. Do **not** begin Stage 6B without explicit human approval.

> **Epistemic Tag Legend**
> - **`[VERIFIED FACT]`** — Directly observed in inspected repository files or command output during this audit.
> - **`[RECOMMENDATION]`** — Proposed Stage 6B–6E architecture decision, explicitly justified against alternatives.
> - **`[ASSUMPTION]`** — Reasonable operational premise pending confirmation or live telemetry.
> - **`[UNKNOWN]`** — Cannot be verified from this headless container (e.g., live Render CPU/RAM headroom, real mobile GPU FPS).

---

## 1. Executive Summary

- **`[VERIFIED FACT]` Existing bot infrastructure is substantial and already live.** AFTER HOURS already ships a server-authoritative QA bot subsystem (`server/bots/botObservation.ts`, `server/bots/botEngine.ts`), bot identity/lifecycle/auth guards in `server/gameManager.ts`, host-only HTTP endpoints in `server.ts`, JSONB persistence in `server/persistence/supabaseStore.ts` (`rooms.settings.qa_bots` and `rooms.settings.qa_bot_match`), and lobby management UI in both `LobbyPage.tsx` and `Lobby3DPage.tsx`. Stage 6 **must extend** this foundation rather than rebuild it.
- **`[VERIFIED FACT]` Three hard architectural gaps prevent Stage 6 features today:**
  1. **No social layer or difficulty/personality model:** `buildBotObservation` intentionally omits player names, chat, narrator cues, and `tallySummary`; `sendChatMessage` hard-blocks `player.isBot` (`403`); `processBots` early-returns outside `NIGHT_ACTIONS`/`VOTING`; `BotProfile` only supports `'random' | 'defensive' | 'aggressive'`.
  2. **Chair and avatar are fused in 3D:** `CouncilCharacterManager` places each chair mesh and seated silhouette inside the same `seatGroup`, and seated figures lack legs/feet. `updatePlayers` also rebuilds all groups whenever its signature changes. Moving characters independently requires decoupling static chairs from movable avatar rigs.
  3. **Full-state WebSocket broadcast cannot carry continuous 3D movement:** `server.ts` pushes the entire `ClientGameState` (`{ type: 'state', payload }`) on every `manager.emit(room)` call. Reusing `emit()` or `persistRoom()` for movement would flood bandwidth and Supabase writes. Movement **must** travel over an isolated ephemeral WebSocket event channel with zero DB writes.
- **`[RECOMMENDATION]` Preserving Vercel + Render single-instance + Supabase PostgreSQL is fully viable.** Deterministic local-first AI (zero external LLMs/APIs/keys) plus a lightweight waypoint movement ticker inside the existing 500ms server loop keeps Render CPU/RAM and Supabase I/O well within single-instance free/low-tier budgets, with **zero mandatory SQL migrations** (extend `rooms.settings.qa_bots` JSONB).
- **`[RECOMMENDATION]` Stage 6 should execute in four gated stages (6B–6E):** Schema/Memory/Observation (6B) → Public & Imposter Social Chat + Scheduler (6C) → 3D Rig Separation & Waypoint Movement + Ephemeral WS Sync (6D) → Optional Human 3D Controls, Hardening & 20-Player QA (6E).
- **Critical Human Decisions Required Before Stage 6B:** See Section 20 (match archive/stats policy, personality/difficulty visibility, EN vs. EN/FIL bot dialogue, `LOBBY`/`GAME_OVER`/`ghost` speech scope, human 3D movement input UX, phase-locked seating rules, and renaming `"QA Bot Players"`).

### Proposed Stage 6 Architecture Diagram

```text
+---------------------------------------------------------------------------------+
|                         CLIENT (2D or 3D — Vercel dist/)                        |
|                                                                                 |
|  2D Mode (LobbyPage / GamePage)         3D Mode (Lobby3DPage / Game3DPage)      |
|  - Zero Three.js bundle imports         - Lazy GothicManorCanvas + Three.js     |
|  - PlayerListPanel / ChatPanel          - Decoupled ChairRig (static) +         |
|  - Existing HTML HUD                    -   AvatarRig (seated/walk/turn/react)  |
|                                         - Client interpolation & pose blending  |
|            \                                   /                                |
|             \                                 /                                 |
|              v                               v                                  |
|       realtime.ts (WS client)         gameApi.ts (REST client)                  |
|       - state (full ClientGameState)  - /api/rooms/bots/* (host-only)           |
|       - movement:snapshot (ephemeral) - /api/chat/send (human-only)             |
|       - movement:delta    (ephemeral) - /api/action/*, /api/vote/*              |
+----------------------------+-------------------------------+--------------------+
                             | WS (ephemeral)                | HTTP + WS (auth)
                             v                               v
+---------------------------------------------------------------------------------+
|              SINGLE-INSTANCE SERVER (Render — Express + ws + Node.js)           |
|                                                                                 |
|  [GameManager]  (Authoritative Phases, Voting, Night Actions, Victory Check)    |
|     |-- 500ms tick() scheduler                                                  |
|     |     |-- processBots()           -> NIGHT_ACTIONS / VOTING decisions       |
|     |     |-- botConversationTick()   -> Public & Imposter chat scheduling      |
|     |     +-- movementTicker()        -> Ephemeral waypoint step (NO persist)   |
|     |                                                                           |
|     |-- server/bots/                                                            |
|     |     |-- botObservation.ts       -> Frozen decision allowlist (unchanged)  |
|     |     |-- botSocialObservation.ts -> NEW: Frozen public + scoped-imposter   |
|     |     |-- botMemory.ts            -> NEW: Bounded public suspicion/events   |
|     |     |-- botEngine.ts            -> Extended: Easy/Normal/Hard utility     |
|     |     |-- botPersonality.ts       -> NEW: 8 personality weight vectors      |
|     |     |-- botDialogue.ts          -> NEW: Deterministic template grammar    |
|     |     +-- botChatScheduler.ts     -> NEW: Anti-flood/silence/timer gating   |
|     |                                                                           |
|     |-- postBotChatMessage()          -> Internal-only, reuses channel auth     |
|     |-- movementManager.ts            -> NEW: Waypoint graph & ephemeral deltas |
|     |                                                                           |
|     +-- broadcastMovement()  --> WS { type: 'movement:*' } (NO ClientGameState, |
|                                  NO persistRoom(), ZERO private fields)         |
|     +-- emit(room)           --> WS { type: 'state' } + debounced persistRoom() |
+---------------------------------------------+-----------------------------------+
                                              | (Game state, chat, qa_bots JSONB)
                                              v
                               +-----------------------------+
                               | Supabase PostgreSQL         |
                               | (001–005, NO new SQL table  |
                               |  required for Stage 6B–6E)  |
                               +-----------------------------+
```

---

## 2. Verified Architecture

- **`[VERIFIED FACT]` Runtime Stack (`package.json`):** React 19, TypeScript, Vite frontend (`dist/`), Express + `ws` Node.js backend (`server.ts` → `server.js` via `esbuild`), Supabase PostgreSQL persistence (`@supabase/supabase-js`), direct `three` (`^0.188.0`) isolated to lazy-loaded 3D chunks.
- **`[VERIFIED FACT]` Hosting Topology (`docs/coding-loop/STATE.md`):** Split Vercel frontend (`dist/`), Render single-instance backend (`node server.js`), and Supabase PostgreSQL (`supabase/migrations/001`–`005`).
- **`[VERIFIED FACT]` Dual-Mode Isolation:** `GameMode = '2d' | '3d'` is immutable after room creation; `index-qkaaOq9W.js` (2D bundle) contains `0` `WebGLRenderer`, `PerspectiveCamera`, or `lightingChoreography` symbols.
- **`[VERIFIED FACT]` Server-Authoritative Loop (`server/gameManager.ts:651`):** `startScheduler()` runs a single `setInterval(..., 500)` loop driving `this.tick(Date.now())`, which handles deadlines, grace expiries, abandonment, and `this.processBots(room, now)`.
- **`[VERIFIED FACT]` Transport Model (`server.ts:455–461, 1129`, `src/services/realtime.ts`):**
  - Mutations go over HTTP REST (`/api/*`) with Zod validation and rate limits (`server/rateLimiter.ts`).
  - WebSocket (`/ws`) validates `Origin` via `verifyClient`, runs 25s ping/pong heartbeat with 75s stale timeout, accepts only `{ type: 'auth' }` and `{ type: 'ping' }` from clients, and pushes full `{ type: 'state', payload: ClientGameState }` whenever `manager.emit(room)` fires.
- **`[VERIFIED FACT]` Persistence Model (`server/persistence/supabaseStore.ts`, `001_after_hours_schema.sql`):**
  - `room_players` has **no** `is_bot` column. Bot identity and state (`profile`, `seed`, `rngState`) are serialized into `rooms.settings.qa_bots` JSONB keyed by `player.id`.
  - `rooms.settings.qa_bot_match` permanently records whether a room ever started a match with bot participants.
  - `chat_messages` persists all 4 channels (`lobby`, `public`, `imposter`, `ghost`) with nullable `sender_id` FK (`on delete set null`) and unique `message_uid` per room (migration `002`), RLS deny-all for anon.
  - `buildClientState` and recovery (`loadActiveRoomSnapshots`) strip `qa_bots` and `qa_bot_match` before exposing `settings` to clients.
- **`[VERIFIED FACT]` 3D Architecture (`src/3d/`):**
  - `GothicManorCanvas.tsx` mounts `ManorEngine` on a `pointer-events-none` background layer behind HTML HUD overlays.
  - `proceduralManor.ts` builds a chamber with main floor radius `14.5`, raised octagonal dais radius `5.65/5.95` (`y = 0.08`), crimson rug radius `4.55` (`y = 0.095`), outer wall radius `10.6` (south panel `i = 0` omitted for camera), 8 pillars at radius `8.3` (plinth `0.96 × 0.96`), central table pedestal radius `0.96`, tabletop radius `seatRadius - 0.72` (`2.53`–`3.20` for `6–20` players), `tableGroup.position.y = 0.1`.
  - `manorEngine.ts` defaults camera at `(0, 4.7, 7.8)` targeting `(0, 1.05, -0.3)`.
  - `councilCharacters.ts` seats `6–20` players around `seatRadius = clamp(3.25 + max(0, count - 6) * 0.048, 3.25, 3.92)`, `y = 0.08`, facing inward (`atan2(-x, -z)`). Each `CouncilCharacterRig` wraps chair + seated torso/lap/mantle/arms/head inside the same `group`.
- **`[VERIFIED FACT]` Stage 4 & Stage 5 Invariants (`docs/coding-loop/STATE.md`):**
  - Stage 4 privacy reset always clears `isRoleRevealed`, closes private role/chat overlays, clears selected player, and returns mobile focus to `story` on `VOTING`/`ROLE_BRIEFING` regardless of `isTyping`.
  - Stage 5 choreography drives 5 lights, window haze, candle flames, fog damping, and neutral public-only `audioEngine.playPhaseCue`, with hidden-tab silence/restore.

---

## 3. Relevant Files and Exact Symbols

| File | Key Verified Symbols / Lines | Stage 6 Relevance |
| --- | --- | --- |
| `shared/types.ts` | `BotProfile` (L52), `PublicPlayer.isBot` / `botProfile` (L150–151), `ClientGameState.isQaBotMatch` (L383) | Extend with `BotDifficulty`, `BotPersonality`, optional WS movement frame types |
| `server/bots/botObservation.ts` | `BotObservationPlayer`, `BotObservationFellowImposter`, `BotObservationPrivateRole`, `BotObservationPrompt`, `BotObservationPrivateEvent`, `BotObservationVoteStatus`, `BotObservation`, `buildBotObservation` (L91) | Keep pure & frozen; add separate `botSocialObservation.ts` |
| `server/bots/botEngine.ts` | `BotDecision`, `BotDecisionResult`, `nextRng` (L54), `decideBotAction` (L434), `drawBotThinkDelayMs` (L472) | Extend decision scoring for `Easy`/`Normal`/`Hard` and personality biases |
| `server/gameManager.ts` | `createBotPlayer` (L1066), `addBots` (L1102), `fillBotsToMin` (L1147), `updateBotProfile` (L1166), `removeBot` (L1199), `authenticateToken` (L707), `transferHost` (L1046), `checkHostGraceExpiry` (L1349), `migrateHostDeterministically` (L1422), `startMatch` (L1485), `restartToLobby` (L1563), `checkPlayerAbandonmentExpiry` (L2002), `sendChatMessage` (L2032), `isImposterChatOpenInPhase` (L2081), `getAllowedReadChatChannels` (L2086), `getWritableChatChannels` (L2111), `processBots` (L2276–2430), `buildClientState` (L2962–2967, L3268), `startScheduler` (L651) | Core integration point for social ticks, `postBotChatMessage`, difficulty/personality lifecycle, and movement ticks |
| `server.ts` | `botProfileSchema` (L779), `POST /api/rooms/bots/add` (L781), `/fill` (L812), `/update` (L838), `/remove` (L866), `POST /api/chat/send` (L1088), WS `/ws` (L1129), archive guard (L391), `emit` hook (L455–461) | Add Zod schemas for difficulty/personality; add ephemeral WS `movement:*` transport |
| `server/rateLimiter.ts` | `rateLimits.gameMutation` (30/30s), `rateLimits.chatPerPlayer` (10/10s), `rateLimits.chatPerRoom` (80/10s) | Add rate limit for optional human movement intent messages |
| `server/persistence/supabaseStore.ts` | `qa_bots` serialization (L78–95), `match_history` block (L414), recovery hydration (L486–523, L596), archive lookup block (L728–750) | Extend `qa_bots` JSONB schema backward-compatibly; zero SQL migrations |
| `supabase/migrations/001_after_hours_schema.sql` | `rooms`, `room_players`, `chat_messages` (nullable `sender_id` FK) | Reference only — confirm no DDL needed |
| `src/services/realtime.ts` | WS message dispatcher (`state`, `pong`), reconnect logic | Add ephemeral `movement:snapshot` / `movement:delta` listener without touching `revision` |
| `src/3d/types.ts` | `ManorScenePlayer` (L33), `ManorSceneInput` (L47), `SeatTransform` (L56) | Keep `ManorScenePlayer` strictly public; add ephemeral `ManorActorMovementState` |
| `src/3d/sceneInput.ts` | `buildPublicManorSceneInput` (L9) | Confirm zero private role/faction/AI metadata crosses boundary |
| `src/3d/proceduralManor.ts` | `buildProceduralGothicManor` (L133), chamber geometry constants | Authoritative obstacle coordinates for shared waypoint graph |
| `src/3d/councilCharacters.ts` | `computeCouncilSeatTransforms` (L56), `CouncilCharacterRig` (L92), `CouncilCharacterManager` (L100) | Split `ChairRig` (static) from `AvatarRig` (movable + standing/walking/reacting poses) |
| `src/3d/manorEngine.ts` | `ManorEngine` (L106), `_camTarget` / `_camDesired` (L51–52), render loop | Feed interpolated movement frames without triggering geometry rebuilds |
| `src/components/three/GothicManorCanvas.tsx` | `pointer-events-none` canvas wrapper | Must remain non-blocking unless explicit opt-in human movement control is enabled |
| `src/components/player/PlayerListPanel.tsx` | Bot badge (L136–138), inline profile `<select>` (L190–194), `Remove` (L203), host transfer exclusion (L215) | Extend minimal badge/controls for difficulty/personality if visible |
| `src/pages/LobbyPage.tsx` | Host-only `QA Bot Players` panel (L436–508) | Extract shared `BotLobbyControls` to avoid duplicating with `Lobby3DPage.tsx` |
| `src/pages/Lobby3DPage.tsx` | Host-only `QA Bot Players` panel (L498–569) | Reuse shared `BotLobbyControls` |
| `src/pages/GamePage.tsx` & `Game3DPage.tsx` | `eligibleHumans = state.players.filter((p) => p.isAlive && !p.isBot)` (`GamePage.tsx:515,988`; `Game3DPage.tsx:553,1035`), `state.isQaBotMatch` archive badge (`GamePage.tsx:711`; `Game3DPage.tsx:748`) | Confirm `ROLE_BRIEFING` ready check correctly excludes bots; reflect archive policy decision |

---

## 4. Existing Reusable Systems

`[VERIFIED FACT]` Stage 6 can reuse the following intact systems directly:

1. **Pure advancing Mulberry32 PRNG (`server/bots/botEngine.ts:54`)** — `nextRng` + `drawIndex` give deterministic, reproducible, per-bot replayable randomness persisted in `qa_bots.rngState`.
2. **Frozen allowlist observation pattern (`server/bots/botObservation.ts:91`)** — `Object.freeze` allowlist construction guarantees bots only receive authorized views and never inspect `room` internals.
3. **Host-only bot management lifecycle (`server/gameManager.ts:1066–1256`)** — Capacity checks, host-only/non-display/lobby-only gates, delete-row-first DB removal with compensating restore, and `isHost: false` invariants already exist.
4. **Auth & abandonment guards (`server/gameManager.ts:707, 1046, 1349, 1422, 2002`)** — Bots already cannot authenticate, receive host transfer, become host on grace expiry, or trigger abandonment.
5. **Single 500ms server tick loop (`server/gameManager.ts:651`)** — Avoids creating per-bot `setInterval`/`setTimeout` timers that leak or drift.
6. **Chat channel authorization & ring buffer (`server/gameManager.ts:2053, 2081–2119`)** — `isImposterChatOpenInPhase`, `getAllowedReadChatChannels`, `getWritableChatChannels`, 400-char clamp, and 200-message cap per channel are ready to reuse inside an internal bot-chat path.
7. **JSONB metadata storage (`server/persistence/supabaseStore.ts:78–95, 486–523`)** — Zero-migration slot for `difficulty`, `personality`, and compact persisted state.
8. **3D public-only scene boundary (`src/3d/sceneInput.ts`) & Stage 3/5 `ManorEngine`** — Lighting choreography, quality tiers (`desktop` / `mobile_conservative` / `software_safe`), and WebGL context-loss fallback remain untouched.
9. **Existing tests (`tests/botPlayers.test.ts`, `tests/stage4PrivacyLifecycle.test.ts`, `tests/stage5AudioLightingChoreography.test.ts`)** — Provide regression anchors for Stages 6B–6E.

---

## 5. Bot Identity and Lifecycle Design

### Verified Existing Behavior `[VERIFIED FACT]`
- `createBotPlayer` (`server/gameManager.ts:1066`) creates a UUID `id`, name `Bot N` (`getNextBotName` L1059), rotating avatar, unrecoverable random `tokenHash`, `isHost: false`, `isReady: true`, `isConnected: true`, `isBot: true`, `botProfile`, `botSeed`, `botRngState`.
- `startMatch` (`server/gameManager.ts:1485`) latches `room.hasBotParticipants = true`; `restartToLobby` (`server/gameManager.ts:1563`) intentionally preserves that latch because `room.sessionId` is reused.
- `isQaBotMatch` currently blocks `match_history` writes (`supabaseStore.ts:414`), archive lookups (`supabaseStore.ts:732`), and displays `"QA bot match · excluded from archives"` (`GamePage.tsx:711`, `Game3DPage.tsx:748`).
- `ROLE_BRIEFING` ready check (`GamePage.tsx:515`, `Game3DPage.tsx:553`) already excludes bots (`eligibleHumans`) so bots never stall match start.

### Proposed Stage 6 Extensions `[RECOMMENDATION]`
- **Human-like names (optional, decision needed):** Keep unique deterministic seat/name generator (avoiding collisions with human names and reserved strings), while preserving `isBot: true` truth internally and in UI badges so bots never falsely claim to be humans.
- **Extended identity fields (stored in `rooms.settings.qa_bots[botId]`):**
  - `profile: BotProfile` (`'random' | 'defensive' | 'aggressive'` — retained for backward compatibility)
  - `difficulty: BotDifficulty` (`'easy' | 'normal' | 'hard'`, default `'normal'`)
  - `personality: BotPersonality` (`'quiet' | 'talkative' | 'suspicious' | 'defensive' | 'analytical' | 'manipulative' | 'friendly' | 'unpredictable'`)
  - `seed: number`, `rngState: number` (existing)
  - Legacy hydration mapping: old `qa_bots` rows lacking `difficulty`/`personality` default safely (`difficulty: 'normal'`, `defensive → 'defensive'`, `aggressive → 'suspicious'`, `random → deterministic pick from seed`).
- **Lifecycle rules:**
  - Bots are added/updated/removed **only in `LOBBY` by the live non-display host**.
  - Bots **never** win host migration, open WebSockets, obtain valid session tokens, or execute human REST endpoints.
  - On `restartToLobby`, bots clear per-match social memory/suspicion tables and reset 3D position to their assigned seat while preserving `seed`, `difficulty`, `personality`, and advancing `rngState`.
  - Eliminated bots cease public discussion, cease living-Imposter chat, and cease night/vote decisions (unless an explicit future `ghost` chat policy is approved — see Section 20).

### Alternative Comparison: Identity & Archive Latch
| Option | Trade-off | Recommendation |
| --- | --- | --- |
| Keep `qa_bot_match` blocking archives | Preserves pure human competitive archives; zero schema change | Safe default until human decides |
| Separate `isQaBotMatch` vs `hasAiBots` (`match_type: 'casual_bot'`) | Lets casual friends save bot-match histories separately from ranked human stats | **Human decision required** (Section 20) |

---

## 6. Bot AI Information Boundaries

### `[VERIFIED FACT]` Existing Guarantee
`buildBotObservation(state: ClientGameState)` (`server/bots/botObservation.ts:91`) enforces a strict `Object.freeze` allowlist derived from the bot's own `buildClientState()` view. It **never** reads raw `room.players`, another player's `role`, `voteTargetId`, `nightAction`, or server secrets. It currently strips `name`, `chat`, `narrator`/`narratorHistory`, `voteStatus.tallySummary`, `settings`, tokens, and pause metadata.

### `[RECOMMENDATION]` Separate Frozen `BotSocialObservation`
**Alternative considered:**
- *Option A:* Add `chat`, `name`, and `tallySummary` directly onto `BotObservation`. Risk: weakens existing `botObservation.test` guarantees and couples pure night/vote action logic to raw chat strings.
- *Option B (Recommended):* Keep `BotObservation` untouched and introduce `server/bots/botSocialObservation.ts` exporting `buildBotSocialObservation(state: ClientGameState): BotSocialObservation | null` derived **exclusively** from the same bot's own `buildClientState()` output.

| Allowed in `BotSocialObservation` | Explicitly Forbidden |
| --- | --- |
| Bot's own `id`, `name`, `isAlive`, `privateRole`, `fellowImposters` (living Imposters only) | Any other player's `role`, `faction`, `team`, or `nightAction` |
| Public roster: `{ id, name, isAlive, eliminationCause, isBot }` (neutral only) | Other players' `voteTargetId` or secret ballots |
| `phase`, `dayNumber`, `phaseDeadlineAt`, `pause.isPaused` | Other players' `botProfile`, `personality`, `difficulty`, or `memory` |
| Public events (`morning_report`, `vote_outcome`, `elimination`, anonymous `tallySummary.candidateResults`) | `room.settings`, session tokens, `tokenHash`, `ip`, `userId`, WS state |
| Recent `public` chat messages (last `N = 20`, structured parsed intent tags + text) | `imposter` chat for non-Imposters or dead bots |
| Recent `imposter` chat messages (last `N = 15`) **ONLY** when `isAlive && faction === 'imposter' && isImposterChatOpenInPhase(phase)` | `ghost` chat for living players; private role cards of others |

**Hard Difficulty Boundary:** `difficulty` (`Easy` / `Normal` / `Hard`) **never** widens `BotObservation` or `BotSocialObservation`. Hard bots win through better memory tracking, vote-history correlation, and bluffing — never omniscience.

---

## 7. Decision Engine Architecture

### `[VERIFIED FACT]` Existing Decision Engine
`server/bots/botEngine.ts` (`decideBotAction`, L434) already handles `NIGHT_ACTIONS` (role abilities + instinct cards, Assassin Night 1 Truce, Doctor repeat avoidance, Executioner mark priority, Imposter ally avoidance) and `VOTING` (including untimed `phaseDeadlineAt === null`). Think delay uses `drawBotThinkDelayMs` (L472).

### `[RECOMMENDATION]` Layered Deterministic Local-First Engine (No LLMs)
```text
BotObservation + BotSocialObservation + BotMemory
            |
            v
   [1. Suspicion / Trust Model]  (server/bots/botMemory.ts)
       - Tracks per-player public score in [-100, +100]
       - Updates from: public claims, contradictions, morning deaths,
         anonymous vote tallies, accusations received/given, eliminations
       - Decays gently each round (prevents stale tunneling)
            |
            v
   [2. Utility Scorer]  (extended server/bots/botEngine.ts)
       - Hard-filters illegal targets (dead, self where illegal, fellow Imposter)
       - Computes base tactical utility per candidate target + skip option
       - Applies Difficulty modifier (noise, memory depth, bluff discipline)
       - Applies Personality bias (e.g., Suspicious leans accuse; Friendly defends)
            |
            v
   [3. Deterministic PRNG Selection]  (existing nextRng / drawIndex)
       - Weighted softmax / top-K draw using bot.rngState
       - Zero Math.random(), zero external APIs, 100% replayable
```

### Bounded Memory Schema (`BotMemory` — per bot, in-memory; reset on `restartToLobby`)
- `suspicionByPlayerId: Record<string, number>` (capped entries = `room.players.size ≤ 20`, clamped `[-100, 100]`)
- `defendedPlayerIds: Record<string, number>` (count of public defenses)
- `accusedByPlayerId: Record<string, number>` (retaliation/defensiveness signal)
- `seenEvents: string[]` (ring buffer max `24` event IDs: `death:d2:p3`, `vote_out:d2:p5`, `tie:d3`)
- `recentUtteranceKeys: string[]` (ring buffer max `10` template keys for anti-repetition)
- `lastSpokeAtMs: number`, `messagesThisPhase: number`, `imposterMessagesThisPhase: number`
- `currentPublicClaim?: string | null` (optional consistent public stance for `Normal`/`Hard` bots)
- **Total memory per bot:** `< 4 KB` (`20` bots × `4 KB` = `< 80 KB` per room).

---

## 8. Public Discussion Architecture

### `[VERIFIED FACT]` Existing Chat Rules (`server/gameManager.ts:2032–2120`)
- `sendChatMessage` **currently rejects all bots** (`if (player.isBot) return { ok: false, status: 403, error: 'Bot players cannot send chat messages.' }`, L2032).
- Public chat is writable in `MORNING_ANNOUNCEMENT`, `DISCUSSION`, `VOTING`, `EXECUTION`, and whenever `room.pause.isPaused` is `true` (L2119). **Stage 6 note:** Bots **must stay silent** when `room.pause.isPaused === true`.
- Messages are clamped to `400` chars and stored in a `200`-message ring buffer per channel.

### `[RECOMMENDATION]` Internal Server-Only `postBotChatMessage`
**Alternative considered:**
- *Option A:* Loosen `sendChatMessage` to accept `isBot`. Rejected — weakens the HTTP boundary against forged bot actions.
- *Option B (Recommended):* Keep `sendChatMessage` rejecting `player.isBot` (`403`) permanently. Add a **server-only** method `postBotChatMessage(room, bot, channel, body, now)` that:
  1. Verifies `bot.isBot === true`, `room.players.get(bot.id) === bot`, and `!room.pause.isPaused`.
  2. Runs the exact same `getWritableChatChannels(room, bot).includes(channel)` authorization check.
  3. Rejects any caller-supplied sender ID — sender is always `bot.id` / `bot.name`.
  4. Sanitizes text (`trim().slice(0, 400)`), enforces non-empty length, assigns `message_uid`, appends to the 200-message ring buffer, marks room dirty for existing chat persistence, and triggers `emit(room)` (throttled naturally by the scheduler).

### Contextual Speech Act Taxonomy (Deterministic Template Grammar)
Instead of flat canned lines, `server/bots/botDialogue.ts` builds natural utterances from `(speechAct, personality, difficulty, context)` slots (`{target}`, `{victim}`, `{day}`, `{count}`, `{speaker}`):
1. **`phase_reaction`** — reacts to morning deaths, survivals, ties, or executions.
2. **`open_question`** — prompts quiet players or asks for reads without fabricating evidence.
3. **`accusation`** — cites a real public signal (silence, morning event, public vote swing, accusation chain).
4. **`defense`** — responds directly when accused by a human or another bot.
5. **`agree` / `disagree`** — replies to a recent public message within the last `15–25s` (supports **bot-to-bot** and **human-to-bot** threads).
6. **`challenge`** — pushes back on vague claims or contradictions (primarily `Analytical` / `Suspicious` / `Normal+`).
7. **`hedge` / `defer`** — avoids premature accusations (`Quiet`, `Friendly`, `Easy`).
8. **`vote_intent`** — states intended vote near the end of `DISCUSSION` or during `VOTING` (consistent with `decideBotAction` so words match behavior on `Normal`/`Hard`, optionally deceptive for Imposters!).

**Lightweight Human Chat Keyword/Intent Parser (local regex/token matcher, zero AI calls):**
- Detects player name/partial name mentions (`"@Bot 2"`, `"Bot 2"`, `"accuse"`, `"sus"`, `"vote"`, `"skip"`, `"trust"`, `"safe"`, `"why"`, `"proof"`, `"quiet"`).
- Updates `BotSocialObservation` intent tags (`{ speakerId, mentions: string[], stance: 'accuse' | 'defend' | 'question' | 'agree' | 'disagree' | 'neutral' }`) so bots react contextually to humans without hallucinating.

---

## 9. Private Imposter Chat Architecture

### `[VERIFIED FACT]` Existing Imposter Channel Isolation
- `isImposterChatOpenInPhase` (`server/gameManager.ts:2081`): open from `NIGHT_INTRO` onward (closed in `LOBBY`, `ROLE_ASSIGNMENT`, `ROLE_BRIEFING`).
- `getWritableChatChannels` / `getAllowedReadChatChannels`: restrict `imposter` channel strictly to living Imposters (plus read rules for eligible spectators/ghosts where already implemented).
- **Important nuance:** Living Imposters can write to `imposter` chat during `NIGHT_INTRO`, `NIGHT_ACTIONS`, `MORNING_ANNOUNCEMENT`, `DISCUSSION`, `VOTING`, `EXECUTION`, and `GAME_OVER`.

### `[RECOMMENDATION]` Strict Imposter Coordination Rules
- **Eligibility guard:** Only bots with `bot.isAlive && faction === 'imposter'` ever construct an Imposter-channel observation or invoke `postBotChatMessage(..., 'imposter', ...)`.
- **Single-purpose topics:**
  1. Target proposal / soft-coordination during `NIGHT_INTRO` / early `NIGHT_ACTIONS` (aligned with `decideBotAction` kill candidate so bots don't contradict their own vote/kill!).
  2. Reaction to fellow Imposter night suggestion or human Imposter message.
  3. Subtle cover-story reminder during `DISCUSSION` ("I'll push on {publicSuspect}", "Stay quiet on {ally}").
  4. Never leak Imposter chat content verbatim into `public` chat; never leak teammate identities in `public` chat (unless a deliberate rare `Hard` busing move is explicitly permitted — keep off by default).
- **Hard privacy invariant:** Zero Imposter bot utterances may ever be routed to `public`, `lobby`, or `ghost` channels. Add unit assertions enforcing `channel === 'imposter'` matches `isAlive && faction === 'imposter'` on every single bot message.
- **No impersonation:** Bots always post with their own `senderId`, `senderName`, and `isBot: true` metadata.

---

## 10. Personality and Difficulty Design

### 8 Required Personalities `[RECOMMENDATION]`
Each personality in `server/bots/botPersonality.ts` is a compact immutable weight vector (no branching spaghetti):

| Personality | Talk Rate | Init Chance | Accuse Bias | Defend Bias | Ask/Challenge | Silence Weight | Tone / Grammar Pool |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `Quiet` | Low (`0.25`) | `0.15` | `0.35` | `0.60` | `0.25` | Very High | Terse, reluctant, observant |
| `Talkative` | High (`0.90`) | `0.85` | `0.55` | `0.55` | `0.70` | Low | Chatty, quick reactions, fills lulls |
| `Suspicious` | Med-High (`0.70`) | `0.70` | `0.90` | `0.40` | `0.85` | Low-Med | Skeptical, presses alibis, early reads |
| `Defensive` | Med (`0.55`) | `0.30` | `0.45` | `0.95` | `0.45` | Med | Self-protective, pushes back on mentions |
| `Analytical` | Med (`0.60`) | `0.50` | `0.60` | `0.50` | `0.95` | Med | Cites public tallies, timelines, patterns |
| `Manipulative` | Med-High (`0.65`) | `0.65` | `0.70` | `0.60` | `0.75` | Med | Frames narratives, subtly redirects blame |
| `Friendly` | Med-High (`0.70`) | `0.60` | `0.25` | `0.85` | `0.40` | Med | Reassuring, consensus-seeking, forgiving |
| `Unpredictable` | Variable (`0.2–0.9`) | `0.50` | Variable | Variable | Variable | Variable | Swings between calm & bold via PRNG |

*(All personalities also apply deterministic role-aware overrides for Imposters so a `Friendly` Imposter still plays convincingly without outing allies.)*

### 3 Required Difficulty Levels `[RECOMMENDATION]`
Difficulty strictly alters **decision quality and memory**, **never** access to hidden data:

| Dimension | `Easy` | `Normal` | `Hard` |
| --- | --- | --- | --- |
| Suspicion memory depth | Current day only | Current + prior 2 days | Full match history |
| Contradiction / tally tracking | Off | Basic (mentions + vote outs) | Full public vote-swing & silence correlation |
| Vote decision noise | Higher (top-4 weighted draw) | Moderate (top-2/3 weighted) | Sharp (best utility + small variance) |
| Imposter bluff coherence | Occasionally inconsistent | Matches public stance | Consistent alibi, avoids easy self-tells, coordinates night target |
| Public/Imposter chat alignment | Loose | High | Tight (claims match votes/actions unless bluffing) |
| Reaction timing | Slower / slightly uneven | Natural (`2.5–7s`) | Crisp (`1.8–5.5s`) |

**Backward Compatibility:** Legacy `BotProfile`: `'defensive' → { personality: 'defensive', difficulty: 'normal' }`, `'aggressive' → { personality: 'suspicious', difficulty: 'normal' }`, `'random' → { personality: seeded pick, difficulty: 'normal' }`.

---

## 11. Conversation Scheduling Design

### `[RECOMMENDATION]` `server/bots/botChatScheduler.ts` (Driven by existing 500ms `tick()`)
No extra timers or intervals are spawned. Inside `tick(now)`, a lightweight per-room scheduler evaluates **at most 1 public candidate and 1 Imposter candidate per tick**:

1. **Global Gate:** Skip if `room.pause.isPaused === true`, no living bots exist, or channel is not writable in `room.phase`.
2. **Timer-Aware Pacing:**
   - Read remaining phase time (`phaseDeadlineAt - now`, or treat as untimed if `null`).
   - Suppress new conversation starters in the final `3s` of `DISCUSSION` or `VOTING` (only allow crisp `vote_intent` earlier or silence at buzzer).
   - Scale cadence down smoothly when room has many bots (`6` bots vs `18` bots) so **room-wide** chat rate stays human-paced regardless of bot count!
3. **Anti-Simultaneity & Global Cooldown:**
   - Per-room **public** cooldown: `2.5s–6.5s` (jittered via PRNG) after *any* bot speaks, and `1.8s–3.5s` after a human speaks (bots don't talk over humans instantaneously).
   - Per-room **Imposter** cooldown: `3.0s–7.5s`.
   - Per-bot cooldown: `9s–22s` (scaled by personality `talkRate`).
4. **Hard Phase Caps (Anti-Flood):**
   - Public channel cap per bot per phase: `Quiet: 1–2`, standard: `2–3`, `Talkative: 3–4`.
   - Room-wide public bot messages per `DISCUSSION` phase: soft cap `max(4, min(14, round(aliveBots * 1.4)))`.
   - Imposter channel cap per phase: `2` per bot, `6` room-wide.
5. **Natural Silence:**
   - Each eligible turn rolls a PRNG silence probability weighted by personality `silenceWeight` and whether anything actually happened. Quiet stretches of `5–12s` are intentional and desirable.
6. **Priority Queue (Single Winner per Tick):**
   - Priority 1: Direct reply when a living bot was directly accused/mentioned by a human (within last `15s`).
   - Priority 2: Reaction to a newly observed public event (death, vote out, tie).
   - Priority 3: Bot-to-bot follow-up (replying to another bot's accusation/question).
   - Priority 4: Bot-initiated conversation starter (only if silence exceeds `8–14s` and phase timer allows).
7. **Anti-Repetition:**
   - Track last `10` template keys per bot AND last `6` template keys room-wide; reject duplicates before formatting.
8. **Zero DB Contention:**
   - Maximum worst-case throughput: `~1` bot chat message every `3–5s` per room — orders of magnitude below `rateLimits.chatPerRoom` (`80/10s`).

---

## 12. 3D Movement Architecture

### Verified Current 3D Constraints `[VERIFIED FACT]`
- `src/3d/councilCharacters.ts:92–100`: `CouncilCharacterRig` places chair mesh + seated avatar inside a single `group`.
- `src/3d/councilCharacters.ts:205`: `updatePlayers` rebuilds all character groups when its signature changes.
- Seated characters use static `lapGeo`, `torsoGeo`, `mantleGeo`, `armGeo` — no legs/feet yet.
- `src/3d/proceduralManor.ts`:
  - Raised dais radius `5.65` (rim `5.95`, `y = 0.08`)
  - Crimson rug radius `4.55` (`y = 0.095`)
  - Chamber outer walls radius `10.6` (south panel `i = 0` omitted for camera at `(0, 4.7, 7.8)`)
  - 8 pillars at radius `8.3` (plinth `0.96 × 0.96`)
  - Table radius `seatRadius - 0.72` (`2.53`–`3.20` for `6–20` players); seat ring radius `3.25`–`3.92`.

### `[RECOMMENDATION]` Chair/Avatar Separation + Shared Waypoint Graph
1. **Decouple `ChairRig` from `AvatarRig`:**
   - `ChairRig` remains permanently anchored at `seatTransform` (position + inward rotation).
   - `AvatarRig` is a sibling under the room root (never a child of `chairGroup`), keyed by `playerId`, with **two reusable pose groups** sharing geometries across all `20` actors:
     - `seatedPose` (existing torso/lap/mantle/arms/head)
     - `standingPose` (torso/mantle/arms/head + low-poly left/right leg pivots for subtle sinusoidal walk stride)
   - `updatePlayers()` signature only rebuilds when roster membership/avatar color/seat count changes — **never** on position, rotation, or pose updates.
2. **Authoritative Waypoint Graph (`shared/manorWaypoints.ts` — pure data, zero Three.js import):**
   - Because `shared/` contains zero Three.js code, the **server** can validate movement and stay 2D-bundle-safe!
   - Nodes (all derived parametrically from `seatRadius` and chamber geometry):
     - `seat_0 .. seat_{N-1}`: each player's exact chair position (`r = seatRadius`, `y = 0.08`).
     - `stand_0 .. stand_{N-1}`: behind-chair clearance point (`r = seatRadius + 0.82`, safe from table and wall).
     - `ring_0 .. ring_15`: 16 outer promenade waypoints around `r = 5.05` (inside dais rim `5.65`, well clear of pillars at `8.3` and seats at `≤ 3.92`, keeps characters visible inside camera frustum `(0, 4.7, 7.8)`).
     - `alcove_k` (optional 4–6 standing huddle points at `r = 6.2`–`6.9` between pillars, avoiding south camera lane `i = 0`!).
   - Edges connect `seat_i ↔ stand_i ↔ nearest ring_j`, adjacent `ring_j ↔ ring_{j±1}`, and `ring_j ↔ alcove_k`.
   - **Guaranteed collision-free:** Shortest-path BFS over `~42` nodes takes microseconds; paths never clip the central table, pedestal, pillars, walls, or camera sightline.
3. **Phase-Aware Movement Rules (Recommended Defaults — see Section 20):**
   - `LOBBY`: gentle wandering between seat, promenade ring, and alcoves (creates a living gathering).
   - `DISCUSSION`: active standing/pacing/approaching another player's `stand_i` or `ring_j` node when accusing/replying (physical social presence!).
   - `MORNING_ANNOUNCEMENT` / `EXECUTION`: brief return to seat or solemn pause/turn toward center or executed player.
   - `ROLE_ASSIGNMENT` / `ROLE_BRIEFING` / `NIGHT_INTRO` / `NIGHT_ACTIONS` / `VOTING`: **seated & stationary** (preserves dramatic council silhouette, ensures Stage 5 lighting reads clearly, and **zero chance** movement leaks who is performing a night action!).
   - `paused`: **freeze all movement immediately** in place.
   - **Dead / Eliminated players:** remain seated slumped/dimmed (consistent with Stage 3 silhouette) or invisible per existing `isAlive` visual.
4. **Visible Pose & Reaction States (Public-Only):**
   - `seated`, `standing`, `walking`, `turning`, `speaking_react` (subtle head nod/turn toward current public speaker — strictly tied to **public** chat messages, NEVER Imposter chat!).
   - **Strict privacy invariant:** Night actions, role selection, target selection, secret ballots, and Imposter chat **NEVER** trigger head turns, walking, or posture changes visible to other players.
5. **Non-Conflicting Human Movement Controls (Defer to Stage 6E if approved):**
   - `GothicManorCanvas.tsx` stays `pointer-events-none` by default so HUD drag cards (`useCardDrag`, `SkillDeck`, `TargetSelectionOverlay`, `ChatBottomSheet`) are never interrupted.
   - Optional opt-in `"Walk"` toggle (bottom corner) reveals a lightweight click-waypoint / virtual D-pad strictly in `LOBBY` and `DISCUSSION`.

---

## 13. Synchronization and Networking

### `[VERIFIED FACT]` Current Broadcast Bottleneck
`server.ts:455–461` broadcasts the **full `ClientGameState`** on every `manager.emit(room)`. Using `emit()` for movement would serialize roles/players/chat/history to all 20 sockets multiple times per second and trigger Supabase writes.

### `[RECOMMENDATION]` Ephemeral Movement Channel (Zero `emit()`, Zero DB Writes)

| Message Type | Direction | Payload | Frequency | Persisted? |
| --- | --- | --- | --- | --- |
| `movement:snapshot` | Server → Client | `{ roomId, ts, actors: Record<playerId, { nodeId, targetNodeId?, x, z, yaw, pose, updatedAt }> }` | On WS auth attach, phase transition, and `restartToLobby` | **No** |
| `movement:delta` | Server → Client | `{ roomId, ts, updates: Array<{ id, x, z, yaw, pose, targetNodeId? }> }` | Only dirty/moving actors, throttled to **max `2–4 Hz` (`250–500ms`)** | **No** |
| `movement:intent` *(Stage 6E optional)* | Client → Server | `{ targetNodeId: string }` (Zod validated, human-only, phase-gated, rate-limited `3/sec`) | On human tap/input | **No** |

- **Server authority:** Only the server computes bot destinations, validates human `targetNodeId` against `shared/manorWaypoints.ts` (and legal phase/alive state), advances waypoint interpolation inside the existing `500ms` `tick()`, and emits compact `movement:delta` frames (~`60–90` bytes per moving actor).
- **Client interpolation:** `ManorEngine` linearly interpolates `(x, z)` and damp-rotates `yaw` at display refresh rate (`30–60 fps`) using the existing frame loop (`dtSec`). If a `movement:delta` packet is late or dropped, actors settle cleanly at their target node without teleport jitter.
- **2D isolation:** Server only broadcasts `movement:*` frames to sockets registered in **`room.mode === '3d'`** rooms (0 bytes overhead for 2D rooms!). `src/services/realtime.ts` passes `movement:*` to an optional callback without touching `revision` or triggering React state re-renders (`ManorEngine` consumes them directly via ref/handler!).
- **Reconnect safety:** Re-attaching WS socket immediately receives `movement:snapshot` alongside the existing `state` snapshot.

### Alternative Comparison: Movement Synchronization
| Option | Bandwidth / Server Cost | Consistency | Recommendation |
| --- | --- | --- | --- |
| Reuse `emit(room)` (`ClientGameState`) | Very high (full JSON + DB risk) | Strong | **Reject** |
| Pure client-side cosmetic bot wandering | Zero WS | Different players see different positions | **Reject** (violates human-synced direction) |
| Server-validated waypoint deltas at `2–4 Hz` + client interp | Very low (`< 2 KB/s` for 20 players) | Synchronized across all humans | **Recommended** |
| Physics/free-roam 20–60 Hz server loop | High CPU & WS egress | Overkill for council chamber | **Reject** |

---

## 14. Persistence Strategy

### `[VERIFIED FACT]` Zero-Migration Opportunity
`supabase/migrations/001_after_hours_schema.sql` and `server/persistence/supabaseStore.ts:78–95, 486–523` store bot state in `rooms.settings.qa_bots` JSONB and persist chat in `chat_messages`.

### `[RECOMMENDATION]` Extend JSONB, Persist Zero Movement
| Data Item | Persisted? | Location | Rationale |
| --- | --- | --- | --- |
| Bot identity (`id`, `name`, `avatar`) | Yes (existing) | `room_players` | Reuses existing schema |
| Bot metadata (`profile`, `difficulty`, `personality`, `seed`, `rngState`) | Yes (extended) | `rooms.settings.qa_bots[botId]` JSONB | **Zero SQL migration**; stripped from client `settings` |
| Bot chat messages | Yes (existing) | `chat_messages` (`public`, `imposter`) | Reuses ring buffer, `message_uid`, and recovery |
| Bot suspicion memory (`BotMemory`) | **No** (default) | Server RAM (`< 80 KB`/room) | Recomputable from public state + chat; resets cleanly on `restartToLobby` |
| 3D movement coordinates / poses | **No** | Server RAM (ephemeral) | Reconstructs cleanly at assigned seats on server restart |

- **Recovery behavior:** On server restart, `loadActiveRoomSnapshots` hydrates bot `difficulty`/`personality`/`seed`/`rngState` with legacy fallback defaults, recovers persisted `chat_messages`, and initializes all living actors cleanly at their seats.
- **Migration policy:** **No new SQL migration files** needed for Stages 6B–6E. Optional future migration only if cross-match persistent named bot profiles or ranked-vs-casual `match_history` column is explicitly requested.

---

## 15. UI Integration Proposal

### Existing UI Verified `[VERIFIED FACT]`
- `LobbyPage.tsx:436–508` and `Lobby3DPage.tsx:498–569` duplicate the host-only `"QA Bot Players"` panel (`botProfile` `<select>`, `Add Bot`, `Fill to N`).
- `PlayerListPanel.tsx:136–138, 190–215` already displays bot badges, inline profile `<select>`, `Remove`, and hides `Make Host` on bots.
- `ChatPanel.tsx` displays public/imposter/ghost/lobby messages identically by sender name.

### Minimal, Consistent Stage 6 Proposal `[RECOMMENDATION]`
1. **Extract shared `BotLobbyControls` component** used by both `LobbyPage.tsx` and `Lobby3DPage.tsx` (single source of truth; preserves existing Midnight Pixel visual style and Stage 4 3D HUD transparency).
2. **Host-only Lobby Controls:** Add compact selectors for `Difficulty` (`Easy` / `Normal` / `Hard`) and `Personality` (`Auto/Random` + 8 personalities), keeping `Add Bot` and `Fill to N` ergonomic on mobile viewports.
3. **In-Match Display:**
   - Keep `isBot` badge visible so players never mistake bots for humans.
   - Keep `PlayerDetailOverlay` hiding `Make Host` for bots.
   - Decide in Section 20 whether `difficulty` and `personality` are shown publicly in-match or restricted to host in Lobby only.
4. **3D-Specific UI:** Zero new permanent floating panels cluttering `Game3DPage.tsx`; if human movement is enabled in Stage 6E, use a single compact opt-in toggle button that stays tucked clear of `SkillDeck` and `ChatBottomSheet`.
5. **2D Bundle Guarantee:** Neither `BotLobbyControls` nor `shared/manorWaypoints.ts` imports `three`.

---

## 16. Security Analysis

| Threat / Boundary | Mitigation in Stage 6 Design |
| --- | --- |
| **Bot AI reading hidden roles / ballots / other players' actions** | Separate frozen `BotSocialObservation` built solely from the bot's own `buildClientState()`. `Hard` difficulty never expands observation fields. |
| **Imposter chat leaking into public channel** | `postBotChatMessage` reuses `getWritableChatChannels(room, bot)`; Imposter observation is only built when `isAlive && faction === 'imposter' && isImposterChatOpenInPhase(phase)`; unit tests assert zero cross-channel bleed. |
| **Movement leaking hidden actions (e.g., head-turning during night/Imposter chat)** | Zero movement or head-turns during `NIGHT_INTRO`/`NIGHT_ACTIONS`/`VOTING`; `speaking_react` only reacts to `public` chat. Movement payloads contain strictly `{ id, x, z, yaw, pose, targetNodeId? }`. |
| **Clients forging bot chat or bot movement** | `sendChatMessage` continues rejecting `player.isBot` (`403`). WS `movement:intent` checks socket auth, `!isDisplayMode`, `!player.isBot`, `player.isAlive`, legal phase, graph node allowlist, and rate limit (`3/s`). |
| **Prompt injection / XSS via human chat parsed by bots** | Bots never execute instructions, never run LLMs, and never echo raw human strings into templates. Chat rendering continues using React text binding (zero `dangerouslySetInnerHTML`). |
| **Chat spam / WS DoS / resource exhaustion** | Strict scheduler global + per-bot + per-phase caps, anti-repetition ring buffers, room-wide scaling for 20 players, `movement:delta` rate cap (`2–4 Hz`), and `room.mode === '3d'` broadcast filtering. |
| **Privileged data exposure in `rooms.settings` / WS** | `qa_bots` remains stripped from `cleanSettings` on hydration and absent from `ClientGameState.settings`; zero Supabase secret keys touch client code. |
| **Host takeover / token reuse by bots** | Existing `authenticateToken`, `transferHost`, `checkHostGraceExpiry`, `migrateHostDeterministically` guards remain strictly enforced. |
| **Stage 4 privacy regression** | Movement listeners bypass React state resets and never touch `isRoleRevealed`, overlays, or `isTyping` lifecycle. |

---

## 17. Performance Analysis

*(Note: Live Render/mobile GPU FPS measurements are `[UNKNOWN]` inside this headless container; figures below are grounded structural estimates.)*

- **Server CPU (Render single-instance):**
  - `processBots` + `botChatScheduler` + `movementTicker` all piggyback on the existing `500ms` `setInterval`.
  - Worst case `20` bots in `1` room: `< 1 ms` per tick (bounded loops over `≤ 20` players, `≤ 20` recent chat items, `≤ 42`-node BFS cached per path).
  - Even with `50` concurrent 20-player rooms, estimated CPU stays well under single-core capacity.
- **Server RAM:**
  - `BotMemory`: `< 4 KB` per bot (`< 80 KB` per 20-bot room).
  - `MovementState`: `< 200 B` per actor (`< 4 KB` per 20-actor room).
- **WebSocket Egress:**
  - `movement:delta` sent **only** to `3d` rooms, **only** for moving actors, capped at `2–4 Hz` (`< 2 KB/s` typical per client even with 10 simultaneous walkers).
  - `2d` rooms incur **0 bytes** of movement traffic.
- **Supabase I/O:**
  - Zero writes for movement.
  - Zero writes for `BotMemory`.
  - Chat writes bounded by scheduler caps (`~12–20` bot messages per full match vs. hundreds for spammy bots).
- **3D Mobile GPU / Draw Calls:**
  - Split `ChairRig` + `AvatarRig` uses **shared geometries and materials** across all `20` characters; seated vs. standing swaps visibility instead of allocating/disposing meshes.
  - No shadows added per limb; zero `updatePlayers()` rebuilds during movement; respects existing `mobile_conservative` and `software_safe` quality tiers and Stage 5 reduced-motion preference (instant/minimal sway when `prefers-reduced-motion` is set).
- **2D Bundle Size:**
  - `three` stays strictly inside lazy 3D chunks; `shared/manorWaypoints.ts` adds `< 2 KB` pure TS with zero Three.js dependency.

---

## 18. Detailed Testing Strategy

1. **Bot Identity & Legacy Persistence (`tests/botIdentityStage6.test.ts`):**
   - Legacy `qa_bots` JSONB without `difficulty`/`personality` hydrates cleanly with defaults.
   - `difficulty`/`personality` persist & round-trip in `qa_bots` and remain stripped from client `settings`.
   - Bots still cannot authenticate, become host, or survive `removeBot` as orphans.
   - `restartToLobby` clears `BotMemory` and resets movement to seat while preserving personality/difficulty.
2. **Information Boundary & Privacy (`tests/botSocialBoundary.test.ts`):**
   - `BotSocialObservation` is deeply frozen and never contains other players' roles, factions, ballots, night actions, `botProfile`, `personality`, or tokens.
   - `Hard` difficulty receives the exact same observation fields as `Easy`.
   - Non-Imposter and dead bots never see `imposter` chat; living Imposters see it only in `isImposterChatOpenInPhase`.
   - `sendChatMessage` still rejects `player.isBot` with `403`.
   - `postBotChatMessage` rejects impersonation, paused rooms, dead bots, and unauthorized channels.
3. **Social Interaction & Scheduler (`tests/botConversationScheduler.test.ts`):**
   - Deterministic replay with same `seed` yields identical dialogue sequence.
   - Anti-simultaneity cooldowns, per-bot/per-phase caps, and room-wide 20-bot throttling hold.
   - Anti-repetition prevents duplicate template keys inside window.
   - Timer-aware pacing suppresses starters near deadline and silences when paused.
   - Human mention/accusation triggers contextual reply; bot-to-bot reply works without infinite loop.
   - Imposter bots coordinate privately without leaking teammate identities publicly.
   - All 8 personalities produce measurably distinct talk-rate/accusation/defense distributions.
4. **3D Rig & Waypoint Movement (`tests/botMovement3d.test.ts`):**
   - `ChairRig` stays anchored at seat transform while `AvatarRig` moves.
   - All waypoint paths avoid table radius, pillar plinths, walls, and south camera corridor (`i = 0`).
   - Movement freezes on `pause`, returns seated in `NIGHT_INTRO`/`NIGHT_ACTIONS`/`VOTING`, and never changes `updatePlayers` rebuild count.
   - Movement payloads contain zero private fields and are never pushed to `2d` rooms or `persistRoom()`.
   - `movement:delta` rate cap holds and client `ManorEngine` cleanly handles reconnect `movement:snapshot`.
5. **Regression & Build Gates (every stage 6B–6E):**
   - Full `npm test` (`176` baseline + new Stage 6 suites).
   - `npm run lint` (`tsc --noEmit`) + `lint_applet`.
   - `compile_applet` + `npm run build`, asserting `index-*.js` contains `0` `three` / `WebGLRenderer` / `lightingChoreography` symbols.
   - Stage 4 privacy lifecycle suite (`tests/stage4PrivacyLifecycle.test.ts`) and Stage 5 choreography suite (`tests/stage5AudioLightingChoreography.test.ts`) stay green.
   - **Manual/Device QA (`Stage 6E`):** 6-player and 20-player rooms in both 2D and 3D on desktop and mid-tier mobile (fps, WebGL context loss, chat scroll, card drag vs movement toggle, audio cues).

---

## 19. Implementation Order for Stages 6B–6E

| Stage | Scope | Entry Gate | Exit Criteria |
| --- | --- | --- | --- |
| **Stage 6B** | Bot identity schema (`BotDifficulty`, 8 `BotPersonality`), legacy `qa_bots` backward-compatible hydration, `BotSocialObservation` + `BotMemory`, difficulty/personality-aware `botEngine.ts`, shared `BotLobbyControls` UI (no chat emitted yet or feature-gated) | Human answers Section 20 decisions & approves Stage 6B | Unit tests pass, `2D` bundle untouched by Three.js, lobby controls match in 2D/3D, **human gate** |
| **Stage 6C** | Deterministic template grammar (`botDialogue.ts`), lightweight human intent parser, `botChatScheduler.ts`, internal server-only `postBotChatMessage`, public discussion + private Imposter chat | Stage 6B approved | Privacy/isolation/anti-flood/replay tests pass, zero `403` bypasses, **human gate** |
| **Stage 6D** | `shared/manorWaypoints.ts`, split `ChairRig` vs `AvatarRig` + shared-geo standing/walking/react poses in `councilCharacters.ts`, server waypoint ticker, ephemeral WS `movement:snapshot`/`movement:delta` (`3d` rooms only), `realtime.ts` & `ManorEngine` interpolation | Stage 6C approved | Zero chair sliding, zero `persistRoom()` from movement, zero private fields, zero 2D traffic, **human gate** |
| **Stage 6E** | Optional opt-in human 3D movement controls (if approved), EN/FIL dialogue polish (if approved), 20-player stress tests, Stage 4/5 full regression check, live desktop/mobile device QA checklist | Stage 6D approved | All automated gates + physical device QA sign-off |

---

## 20. Risks and Unresolved Questions

### Technical Risks
| Risk | Severity | Mitigation |
| --- | --- | --- |
| Repetitive or robotic bot phrasing over long matches | Medium | 8 personalities × 8 speech acts × slot variation + 10-key per-bot & 6-key room anti-repetition + natural silence |
| Bot discussion accidentally contradicting its own vote/kill | Medium | Tie `vote_intent` and Imposter proposals directly to `decideBotAction` utility output |
| Imposter bot chat leaking timing/tell via 3D head-turn | High | Hard rule: `speaking_react` listens strictly to `public` chat; no movement in night/voting phases |
| Geometry rebuild jank or FPS drop on mobile with 20 walking rigs | Medium | Shared geometries/materials, visibility toggle between seated/standing, zero `updatePlayers()` rebuilds during motion |
| accidental HUD touch conflict from 3D movement | Medium | Keep `GothicManorCanvas` `pointer-events-none` by default; optional Stage 6E opt-in toggle only |
| Unbounded WS fan-out on busy Render instance | Low–Med | Ephemeral `movement:delta` only to `3d` rooms at `2–4 Hz`, dirty actors only |
| Legacy `qa_bots` snapshots failing hydration after deploy | Low | Purely additive JSONB fields with safe defaults; tested directly in Stage 6B |

### Human Decisions Required Before Stage 6B
1. **Archive & stats policy for AI bot matches:** Keep existing `isQaBotMatch` blocking `match_history` & archives, OR introduce a separate casual bot-match archive category while keeping ranked/human archives separate?
2. **Bot identity visibility in-match:** Should `difficulty` and `personality` be visible to all players, visible only to the host in `LOBBY`, or hidden during gameplay (showing only the neutral `Bot` badge)?
3. **Bot naming style:** Keep `Bot 1, Bot 2, ...` OR switch to atmospheric manor guest names (while still keeping an explicit `Bot` badge)?
4. **Bot chat language:** Launch Stage 6C in **English only**, OR both **English and Filipino** matching the narrator's bilingual support?
5. **Channel scope outside core play:** Should bots speak lightly in **`LOBBY`**, react in **`GAME_OVER`**, and/or chat in **`ghost`** channel when eliminated — or stay strictly limited to `MORNING_ANNOUNCEMENT`–`EXECUTION` + living `imposter` chat?
6. **3D seating rules by phase:** Confirm default proposal (free/gentle movement in `LOBBY` and `DISCUSSION`, seated & stationary during `ROLE_ASSIGNMENT`, `ROLE_BRIEFING`, `NIGHT_INTRO`, `NIGHT_ACTIONS`, `VOTING`, and `paused`).
7. **Human 3D movement in Stage 6:** Ship **bot-only 3D movement first** (Stage 6D) and evaluate opt-in human movement in Stage 6E, OR commit to human click-waypoint / virtual D-pad immediately?
8. **Lobby panel label:** Rename `"QA Bot Players"` to `"AI Bots"` / `"Bot Guests"` (keeping `isQaBotMatch` internal compatibility if desired)?

---

## Appendix A: Files Inspected (Read-Only)

- **Bot & Core Engine:** `server/bots/botObservation.ts` (full), `server/bots/botEngine.ts` (full), `shared/types.ts` (full), `server/gameManager.ts` (bot, chat, lifecycle, tick, broadcast, and `buildClientState` sections), `server.ts` (bot routes, chat route, WS server, archive guard, `emit` hook), `server/rateLimiter.ts` (full).
- **Persistence:** `server/persistence/repository.ts` (full), `server/persistence/supabaseStore.ts` (`qa_bots`, `match_history`, recovery hydration, archive lookup lines 720–765), `supabase/migrations/001_after_hours_schema.sql` (full), `supabase/migrations/002_persistence_and_archive.sql` (grep verified).
- **3D Engine & Transport:** `src/3d/councilCharacters.ts` (full), `src/3d/proceduralManor.ts` (lines 1–420 of 516), `src/3d/manorEngine.ts` (lines 1–120 of 808), `src/3d/types.ts` (full), `src/3d/sceneInput.ts` (full), `src/components/three/GothicManorCanvas.tsx` (full), `src/services/realtime.ts` (full).
- **UI & Pages:** `src/components/chat/ChatPanel.tsx` (lines 1–140 of 273), `src/components/player/PlayerListPanel.tsx` (lines 1–230 of 234), `src/pages/LobbyPage.tsx` (lines 430–510 of 574), `src/pages/Lobby3DPage.tsx` (lines 495–570 of 635), `src/pages/GamePage.tsx` (lines 510–535, 705–730 + `isBot`/`isQaBotMatch` grep), `src/pages/Game3DPage.tsx` (`isBot`/`isQaBotMatch` grep).
- **Config, Docs & Tests:** `package.json` (full), `docs/coding-loop/STATE.md` (full), directory listings of `docs/dual-mode-architecture/`, `docs/coding-loop/`, `tests/`, and exported-symbol scan across `server/bots/` and `src/3d/`.
