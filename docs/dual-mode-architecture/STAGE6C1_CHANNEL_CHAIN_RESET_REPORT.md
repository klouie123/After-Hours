# AFTER HOURS — Stage 6C.1 Correction Report: Channel-Aware Bot Conversation Chain Reset

**Stage:** 6C.1 (Narrow Correction)  
**Mode:** Implementation — Narrow Correction  
**Status:** **COMPLETE (verified locally) — HARD STOP before Stage 6D**  
**Date:** 2026-12-29  

---

## 1. Issue Fixed

In Stage 6C, `processBotSocial()` in `server/gameManager.ts` tracked a single room-wide `botChainLength` and `lastObservedHumanMsgId`, reading only `lobby` (in `LOBBY`) or `public` (in all other phases). As a result, a new authorized human message in `imposter` or `ghost` chat could not reset the bot-to-bot conversation chain, and bot messages on one channel incremented the shared counter used by other channels.

---

## 2. Minimal Architecture Change (`server/gameManager.ts`)

- Replaced shared `botChainLength` and `lastObservedHumanMsgId` on `RoomBotSocialState` with:
  - `botChainLengthByChannel: Record<ChatChannel, number>` (`{ lobby, public, imposter, ghost }`)
  - `lastObservedHumanMessageIdByChannel: Record<ChatChannel, string | null>`
- Added two small private helpers:
  - `isAuthorizedHumanMessageForChannel(room, sender, channel)`: Verifies that a sender is non-bot and actually authorized for that channel (`imposter`: living Imposter faction + `imposterChatEnabled` + Imposter-chat-open phase; `ghost`: eliminated + non-LOBBY; `lobby`: `LOBBY`/`GAME_OVER`; `public`: living or `GAME_OVER`). Even an injected spoofed message cannot reset another channel's chain.
  - `getBotActiveSocialChannel(room, bot)`: Matches `decideBotConversation`'s exact channel selection order so each bot reads only its own active channel's chain length.
- Scans `['lobby', 'public', 'imposter', 'ghost']` backward for the latest authorized non-bot, non-system message and resets **only** `botChainLengthByChannel[channel]` when that message ID differs from `lastObservedHumanMessageIdByChannel[channel]`.
- Increments **only** `botChainLengthByChannel[pending.channel]` when a bot message is posted.
- Preserves all existing safety guards unchanged: `MAX_BOT_CHAIN_LENGTH = 2`, `ROOM_BOT_MIN_GAP_MS = 1800`, per-bot and per-phase room message caps, 12-message rolling deduplication, pause freeze & pending cancellation, phase-transition reset/cancellation, bot-removal cleanup, and Display Mode exclusion.

---

## 3. Files Changed

### Code
- `server/gameManager.ts` *(per-channel chain tracking & sender authorization guards)*

### Tests
- `tests/stage6cBotIntelligence.test.ts`
  - Added 4 behavioral regression tests (`Stage 6C.1 (1)`–`(4)`):
    1. Public channel cap (2), human reset, bot non-reset, cross-channel isolation.
    2. Imposter channel cap (2), authorized human Imposter reset, ordinary player message (HTTP-rejected & injected spoof) non-reset, Imposter message does not reset public, bot Imposter non-reset.
    3. Ghost channel cap (2), eligible eliminated human Ghost reset, living player message (HTTP-rejected & injected spoof) non-reset, Ghost message does not reset public, bot Ghost non-reset.
    4. Room-wide `1,800ms` gap, pause pending cancellation, phase-transition reset of all channels, Display Mode rejection.
  - Made 2 existing Stage 6C tests deterministic (explicitly disclosed):
    - `Stage 6C (1)`: Swaps sole Imposter onto a bot when random 6-player deal assigns the only Imposter to the human host (eliminating a ~1/6 flake).
    - `Stage 6C (4)`: Uses fixed `seeds: [101..105]` via `addBots` and breaks lobby wait loop once greeting + stagger occur so `roomCap` (5) is not exhausted before the human greeting assertion runs.

### Documentation
- `docs/dual-mode-architecture/STAGE6C1_CHANNEL_CHAIN_RESET_REPORT.md` *(new)*
- `docs/coding-loop/STATE.md`
- `docs/coding-loop/REGRESSION_LEDGER.md`
- `docs/coding-loop/DECISION_LOG.md`

### Explicitly Untouched
- `server/bots/botSocialObservation.ts`
- `server/bots/botConversationEngine.ts`
- `server/bots/botObservation.ts`
- `server/bots/botEngine.ts`
- `sendChatMessage()` authorization logic
- `server.ts` (zero new HTTP/WS endpoints)
- `src/*` (zero UI or 3D changes)
- `supabase/migrations/*` (zero migrations/schema changes)
- `package.json` / `package-lock.json`
- Audio assets

---

## 4. Verification Results

- **`npm run lint` (`tsc --noEmit`) & `lint_applet`:** **0 errors**
- **`npm test` (`tsx tests/runAllTests.ts`):** **All 192 test suites passed** (0 failed, 0 skipped; 188 prior + 4 new Stage 6C.1 suites)
- **`npm run build` & `compile_applet`:** **Succeeded** (`dist/` `1.43s`; `index-hv0k8Gav.js` `1,098.61 kB`; lazy `Lobby3DPage-C19Fktab.js` `21.86 kB`, `Game3DPage-hmP_RWwC.js` `39.00 kB`, `GothicManorCanvas-Db1n0ed4.js` `592.68 kB`; `server.js` `337.7kb`)
- **2D Bundle Isolation Check:** **`CLEAN_2D_BUNDLE`** (0 matches for `WebGLRenderer`, `PerspectiveCamera`, or `lightingChoreography`)
- **Pre-existing non-blocking warnings:** `attachEvent` in `Stage 4 Privacy (2)` (React 19 + `jsdom`), `__dirname` in `vite.config.ts:81:40`, mock `.delete is not a function` in `Stage 6B (4)` (caught safely; passing).

---

## 5. Confirmations & Hard Stop

- **Stage 6D code added:** **NO**
- **Deployment performed:** **NO**
- **Database migration / schema change:** **NO**
- **Manual live-browser / real-device / live-Supabase QA:** **NOT RUN** (headless container only)

**HARD STOP — Stage 6C.1 is complete locally. Awaiting explicit human source review and approval before beginning Stage 6D.**
