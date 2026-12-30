# AFTER HOURS — Stage 6B Implementation Report: AI Bot Player System, Lobby Management & Identity

**Stage:** 6B (AI Bot Player System, Lobby Management & Identity)  
**Mode:** Implementation — Controlled Scope  
**Status:** **COMPLETE (verified locally) — HARD STOP before Stage 6C**  
**Date:** 2026-12-29  

---

## 1. Executive Summary

Stage 6B extends the existing AFTER HOURS QA bot foundation (`server/bots/`, `server/gameManager.ts`, `server/persistence/supabaseStore.ts`, `server.ts`, and lobby UI) into a structured, host-configurable **Bot Guests** system across both **2D** and **3D** rooms, with **zero parallel bot systems**, **zero SQL migrations**, **zero new npm dependencies**, and **zero Stage 6C/6D scope creep**.

Every bot uses an atmospheric manor character name from a controlled 20-name pool, carries a persistent visible `BOT` badge to all players, and uses strictly server-assigned `isBot: true` identity. Host-only settings (`difficulty`, `personality`, and room-level conversation `language`) are enforced server-side, persisted inside existing `rooms.settings` JSONB, and completely concealed from non-host players, bots, and Shared Display Mode.

---

## 2. Approved Product Decisions Implemented

| # | Decision | Implementation Status |
| --- | --- | --- |
| 1 | Preserve existing `isQaBotMatch` archive and match-history exclusions | **VERIFIED** — `hasBotParticipants` / `isQaBotMatch` remains permanently latched across `restartToLobby` and continues blocking archive/match-history saves (`qa_bot_forbidden`). |
| 2 | Difficulty and personality settings are host-only | **VERIFIED** — Server rejects non-host, bot, and Display Mode mutations; UI mounts controls only for host in `LOBBY`. |
| 3 | Other players see bot names and a visible `BOT` badge, never difficulty, personality, or `botProfile` | **VERIFIED** — `botProfile` removed from `PublicPlayer`; `toPublicPlayer()` emits only `isBot: true`; `hostBotConfig` omitted entirely for non-host, bot, and Display Mode clients. |
| 4 | Atmospheric manor character names | **VERIFIED** — Controlled 20-name `BOT_NAME_POOL` (`Victor`, `Elena`, `Marcus`, `Isabella`, `Adrian`, `Evelyn`, `Lucian`, `Clara`, `Sebastian`, `Amelia`, …) with case-insensitive collision safety. |
| 5 | Every bot has a persistent visible `BOT` badge | **VERIFIED** — `PlayerListPanel.tsx` and `PlayerDetailOverlay.tsx` display an unmistakable `BOT` badge for all viewers (no profile label leak). |
| 6 | Support `ENGLISH` and `FILIPINO` conversation language preferences (default `ENGLISH`) | **VERIFIED** — `BOT_LANGUAGES = ['ENGLISH', 'FILIPINO']`, `DEFAULT_BOT_LANGUAGE = 'ENGLISH'`. |
| 7 | Host can configure preferred bot conversation language | **VERIFIED** — `POST /api/rooms/bots/language` + language selector in shared `BotGuestsPanel.tsx`. |
| 8 | Expose language preference via safe server-side interface for future Stage 6C | **VERIFIED** — `AfterHoursGameManager.getRoomBotConfig(room): HostBotConfigView` provides a read-only server interface without implementing conversation logic. |
| 9 | Rename `"QA Bot Players"` → `"Bot Guests"` | **VERIFIED** — Applied in shared `BotGuestsPanel.tsx` used by both 2D and 3D lobbies; tests updated. |
| 10 | Support both 2D and 3D rooms via shared logic and UI | **VERIFIED** — Shared `shared/botConfig.ts`, shared server endpoints, and shared `src/components/lobby/BotGuestsPanel.tsx` wired into both `LobbyPage.tsx` and `Lobby3DPage.tsx`. |
| 11 | Zero human-controlled 3D movement | **VERIFIED** — `src/3d/*` untouched. |
| 12 | Preserve existing gameplay, Stage 4 privacy, Stage 5 audio/lighting, and Three.js lazy loading | **VERIFIED** — 2D entry bundle verified clean of Three.js symbols; `GamePage.tsx`, `Game3DPage.tsx`, `src/3d/*`, `server/bots/*` untouched; all 182 test suites pass. |

---

## 3. Architecture & Shared Foundation

- **Single Bot Foundation:** Built directly on the existing `ServerPlayer`, `rooms.settings.qa_bots`, `AfterHoursGameManager`, and `server.ts` bot endpoints. `server/bots/botObservation.ts` and `server/bots/botEngine.ts` were left untouched (no conversational AI or role-reasoning changes in Stage 6B).
- **Shared Module (`/shared/botConfig.ts`):**
  - `BOT_NAME_POOL` (20 atmospheric manor character names).
  - `BOT_DIFFICULTIES`: `'EASY' | 'NORMAL' | 'HARD'` (default: `'NORMAL'`).
  - `BOT_PERSONALITIES`: 8 supported values (default: `'UNPREDICTABLE'`).
  - `BOT_LANGUAGES`: `'ENGLISH' | 'FILIPINO'` (default: `'ENGLISH'`).
  - Label maps, runtime type guards (`isValidBotDifficulty`, `isValidBotPersonality`, `isValidBotLanguage`), normalizers, legacy mappings (`defaultPersonalityForProfile`, `deriveProfileFromPersonality`), and collision-safe `pickNextBotName`.
- **Shared Types (`/shared/types.ts`):**
  - Added `BotDifficulty`, `BotPersonality`, `BotLanguage`, `HostBotGuestConfig`, `HostBotConfigView`, and optional `ClientGameState.hostBotConfig`.
  - Removed `botProfile` from `PublicPlayer`, keeping only explicit `isBot?: boolean`.

---

## 4. Backend, Validation & Security Boundaries

- **Identity Authority (`/server/gameManager.ts`):**
  - Bot identity is driven strictly by server-assigned `isBot: true` (and `rooms.settings.qa_bots[playerId]` on recovery). A human choosing a pool name such as `"Elena"` remains a human player; humans cannot join with an active bot's name (case-insensitive HTTP `409`).
  - `createBotPlayer` enforces duplicate UUID loop guards, explicit `isBot: true`, `botDifficulty`, `botPersonality`, and unrecoverable `tokenHash`.
  - `leaveRoom` never promotes a bot to host (`migratedToHostId: null` when no humans remain).
- **Host-Only Management & Safe Interface:**
  - `addBots`, `fillBotsToMin`, `updateBotConfig` (with `updateBotProfile` delegating to it for backward compatibility), and `updateBotLanguage` are all host-only, non-display, non-bot, `LOBBY`-only, with strict HTTP `400` validation and `persistRoomStrict` + rollback on failure.
  - `getRoomBotConfig(room): HostBotConfigView` exposes the room's bot language and per-bot config safely on the server for future Stage 6C integration.
  - `buildClientState` attaches `hostBotConfig` **strictly** when `player && !isDisplayMode && !player.isBot && player.isHost`. For guests, bots, and Display Mode, the `hostBotConfig` property is omitted completely.
  - `toPublicPlayer` omits `botProfile` and emits only `isBot = true`.
- **HTTP Endpoints (`/server.ts`):**
  - Added Zod schemas `botDifficultySchema`, `botPersonalitySchema`, and `botLanguageSchema`.
  - Extended `/api/rooms/bots/add`, `/api/rooms/bots/fill`, and `/api/rooms/bots/update` (backward-compatible with legacy `{ playerId, profile }`).
  - Added rate-limited `POST /api/rooms/bots/language` (host-only, non-display, non-bot).

---

## 5. Persistence & Legacy Hydration (Zero SQL Migrations)

- **Repository Types (`/server/persistence/repository.ts`):** Added optional `botDifficulty`, `botPersonality` on `PersistedPlayer` and optional `botLanguage` on `PersistedRoomSnapshot`.
- **Supabase Store (`/server/persistence/supabaseStore.ts`):**
  - Extended existing `rooms.settings.qa_bots` JSONB entries with `{ profile, difficulty, personality, seed, rngState }`.
  - Added `rooms.settings.qa_bot_language` inside the existing `rooms.settings` JSONB column (**zero SQL migrations**).
  - Strips `qa_bots`, `qa_bot_match`, and `qa_bot_language` from `cleanSettings` so internal metadata never leaks into `ClientGameState.settings`.
  - Deduplicates `room_players` rows by ID during hydration, normalizes missing/invalid legacy fields safely to defaults, and enforces `isHost: false`, `isReady: true`, and `isConnected: true` for bots.
- **GameManager Hydration (`/server/gameManager.ts`):** Hydrates human players first so humans win any legacy name collision; renames colliding bots safely via `pickNextBotName`; normalizes legacy profiles/difficulties/personalities/language; enforces bot invariants.

---

## 6. 2D & 3D Lobby UI Parity

- **Shared Component (`/src/components/lobby/BotGuestsPanel.tsx`):**
  - Displays `"Bot Guests"` with difficulty, personality, and language selects, plus `Add Bot Guest` and `Fill to N` actions.
  - Accepts optional `panelClassName` so `Lobby3DPage.tsx` applies `bg-[#17191F]/88` with **zero `backdrop-blur`**, matching Stage 3–5 3D performance rules.
- **2D & 3D Lobbies (`/src/pages/LobbyPage.tsx`, `/src/pages/Lobby3DPage.tsx`):**
  - Both lobbies reuse `<BotGuestsPanel />` and pass `botDifficulty`, `botPersonality`, `botLanguage`, `hostBotConfig`, `onUpdateBotConfig`, and `onUpdateBotLanguage` wired through `/src/App.tsx` and `/src/services/gameApi.ts`.
  - Removed unused `Bot` and `UserPlus` lucide imports from both lobby pages.
- **Public Player Displays:**
  - `/src/components/player/PlayerListPanel.tsx`: Shows unmistakable `BOT` badge to all viewers (replacing `{BOT_PROFILE_LABELS[...]} Bot`); renders inline `difficulty` and `personality` selects strictly when `isLobby && canManageBots && isBot && onUpdateBotConfig && hostBotConfig?.bots[p.id]` (preserving fallback `onUpdateBotProfile` branch).
  - `/src/components/game/PlayerDetailOverlay.tsx`: Changed `Bot ({player.botProfile ?? 'random'})` → `BOT`.

---

## 7. Files Created & Modified

### Created
- `shared/botConfig.ts`
- `src/components/lobby/BotGuestsPanel.tsx`
- `tests/stage6bBotPlayerSystem.test.ts`
- `docs/dual-mode-architecture/STAGE6B_BOT_PLAYER_SYSTEM_REPORT.md`

### Modified
- `shared/types.ts`
- `server/persistence/repository.ts`
- `server/persistence/supabaseStore.ts`
- `server/gameManager.ts`
- `server.ts`
- `src/services/gameApi.ts`
- `src/components/player/PlayerListPanel.tsx`
- `src/components/game/PlayerDetailOverlay.tsx`
- `src/pages/LobbyPage.tsx`
- `src/pages/Lobby3DPage.tsx`
- `src/App.tsx`
- `tests/botPlayers.test.ts`
- `tests/stageBMobileSkillDeck.test.ts`
- `tests/stage4ThreeGameplayHud.test.ts`
- `tests/runAllTests.ts`

### Protected / Explicitly Untouched
- `src/3d/*` (Three.js engine, procedural manor, lighting choreography)
- `src/pages/GamePage.tsx` and `src/pages/Game3DPage.tsx`
- `server/bots/botObservation.ts` and `server/bots/botEngine.ts`
- `game/engine/stateMachine.ts` (`VICTORY_CHECK` invariants)
- `supabase/migrations/*` (zero migrations added)
- `package.json` / `package-lock.json` (zero dependencies added)
- Audio assets (`public/audio/*`, `public/audio-ai/*`, `archive/narrator/ai-charon/*`)

---

## 8. Verification Results (`VERIFIED FACT`)

- **`npm run lint` (`tsc --noEmit`):** **0 errors**.
- **`npm test` (`tsx tests/runAllTests.ts`):** **All 182 test suites passed** (`176` prior + `6` new Stage 6B suites in `tests/stage6bBotPlayerSystem.test.ts`).
  - Suite 1: Identity, 20-player atmospheric pool, and case-insensitive collision safety.
  - Suite 2: Host-only visibility, `BOT` badge display, and `hostBotConfig` / `botProfile` leakage prevention.
  - Suite 3: All 3 difficulties, 8 personalities, language config, match lock, restart retention, and cleanup.
  - Suite 4: Supabase legacy snapshot hydration, deduplication, invalid field normalization, and `cleanSettings` stripping.
  - Suite 5: 2D/3D SSR UI parity, `BOT` badge rendering, zero `backdrop-blur` on 3D `BotGuestsPanel`, and Three.js isolation.
  - Suite 6: Live HTTP endpoint validation, auth/host/display/bot rejection, and impersonation guards.
- **`npm run build` (`vite build` + `esbuild server.ts` → `server.js`):** **Succeeded** (`dist/` `1.29s`).
  - `dist/assets/index-hv0k8Gav.js`: `1,098.61 kB`
  - `dist/assets/Lobby3DPage-C19Fktab.js`: `21.86 kB` (lazy)
  - `dist/assets/Game3DPage-hmP_RWwC.js`: `39.00 kB` (lazy)
  - `dist/assets/GothicManorCanvas-Db1n0ed4.js`: `592.68 kB` (lazy)
  - `server.js`: `270.6kb`
- **2D Bundle Isolation Check:** `grep -lE 'WebGLRenderer|PerspectiveCamera|lightingChoreography' dist/assets/index-*.js` → **`CLEAN_2D_BUNDLE`** (0 matches).
- **Platform Tools (`compile_applet` & `lint_applet`):** Both passed earlier in the session prior to the final test-only assertion cleanup in `tests/stage6bBotPlayerSystem.test.ts` (final code verified via `npm run lint`, `npm test`, and `npm run build`).

---

## 9. Assumptions, Limitations & Non-Blocking Warnings

- **No Live Browser / Physical Device / Live Supabase QA:** Verification ran inside a headless container without a real GPU browser, mobile device, or live Supabase PostgreSQL instance (`UNKNOWN` / `NOT RUN`).
- **Minor Non-Fatal Test Mock Log:** During `Stage 6B (4)` recovery test, the mock Supabase query builder logged `[Persistence] Failed saving room LEG6BC: this.client.from(...).delete is not a function` because the mock stubbed `upsert` but not `delete`. Caught safely inside `persistRoom`; all assertions passed.
- **Pre-Existing Non-Blocking Warnings:**
  - React 19 + `jsdom` warning in `Stage 4 Privacy (2)`: `TypeError: activeElement$1.attachEvent is not a function` (pre-existing, passing).
  - Vite config warning: `__dirname` in `vite.config.ts:81:40` (pre-existing).
- **Git Unavailable:** `.git/` is absent in this container; no commits, branch pushes, or deployments were performed.

---

## 10. Stage 6C & 6D Status & Hard Stop

- **Stage 6C (Conversational AI, Bot Chat, Imposter/Ghost Dialogue, Role-Specific Reasoning):** **NOT STARTED.**
- **Stage 6D (3D Walking, Waypoints, Character Animations, Movement WS Channels):** **NOT STARTED.**
- **Deployment / GitHub Push:** **NOT PERFORMED.**

**HARD STOP — Stage 6B is complete. Awaiting explicit human review and approval before beginning Stage 6C.**
