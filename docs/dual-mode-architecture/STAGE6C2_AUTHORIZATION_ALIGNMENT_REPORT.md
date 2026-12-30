# AFTER HOURS — Stage 6C.2: Bot Social Message Authorization Alignment Report

**Mode:** IMPLEMENTATION — MINIMAL CORRECTION  
**Status:** COMPLETE (verified locally)  
**Hard Stop:** **STOP AFTER STAGE 6C.2.** Stage 6D has NOT been started.

---

## 1. Objective
Align `isAuthorizedHumanMessageForChannel()` in `server/gameManager.ts` directly with the authoritative `getWritableChatChannels()` rules so a human message can reset a bot conversation chain **only** when that human is actually authorized to write to that channel — eliminating the duplicated, looser authorization policy introduced in Stage 6C.1.

---

## 2. Exact Files Changed
- `server/gameManager.ts` — Updated `isAuthorizedHumanMessageForChannel()` to delegate directly to `this.getWritableChatChannels(room, sender).includes(channel)` (guarded by `if (sender.isBot || room.pause.isPaused) return false;`).
- `tests/stage6cBotIntelligence.test.ts` — Added 4 focused Stage 6C.2 behavioral regression tests (`Stage 6C.2 (1)`–`(4)`) exercising `sendChatMessage()` and `processBotSocial()`.
- `docs/dual-mode-architecture/STAGE6C2_AUTHORIZATION_ALIGNMENT_REPORT.md` — This report.
- `docs/coding-loop/STATE.md` — Updated status table and last verified snapshot.
- `docs/coding-loop/REGRESSION_LEDGER.md` — Added Stage 6C.2 verification ledger row.

No other source files were modified (`server/bots/*`, `server.ts`, `src/*`, `game/*`, `supabase/migrations/*`, `package.json`, audio assets, and hosting/deployment config untouched).

---

## 3. Before / After Authorization Behavior

| Channel | Before (`isAuthorizedHumanMessageForChannel` duplicated policy) | After (delegates to `getWritableChatChannels`) |
| --- | --- | --- |
| **Bot / System / Paused** | Rejected `sender.isBot` (and `msg.isSystem` in `processBotSocial`) | Rejected `sender.isBot \|\| room.pause.isPaused` (and `msg.isSystem` in `processBotSocial`) |
| **Lobby** | `room.phase === 'LOBBY' \|\| room.phase === 'GAME_OVER'` | Matches `getWritableChatChannels`: `'lobby'` only in `LOBBY` and `GAME_OVER` |
| **Public** | `room.phase === 'GAME_OVER' \|\| sender.isAlive` (**BUG:** allowed living humans during `ROLE_ASSIGNMENT`, `ROLE_BRIEFING`, `NIGHT_INTRO`, and `NIGHT_ACTIONS`) | Matches `getWritableChatChannels`: `'public'` only in `GAME_OVER`, or active (unpaused) `DISCUSSION \| VOTING \| MORNING_ANNOUNCEMENT \| EXECUTION` for living humans |
| **Imposter** | Duplicated role/living/setting/phase checks | Matches `getWritableChatChannels`: living human sender, Imposter faction role, `room.settings.imposterChatEnabled`, `isImposterChatOpenInPhase(room.phase)` |
| **Ghost** | `!sender.isAlive && room.phase !== 'LOBBY'` (**BUG:** allowed eliminated humans during `GAME_OVER`) | Matches `getWritableChatChannels`: eliminated human sender, disallowed in both `LOBBY` and `GAME_OVER` |

---

## 4. Regression Tests Added (`tests/stage6cBotIntelligence.test.ts`)
1. **`Stage 6C.2 (1)`** — Injected `public` message from living human during `NIGHT_ACTIONS` and `NIGHT_INTRO` cannot reset `public` chain (nor update `lastObservedHumanMessageIdByChannel.public`); `sendChatMessage` also returns `403`.
2. **`Stage 6C.2 (2)`** — Injected `public` message from living human during `ROLE_BRIEFING` (after seeding `public` chain to `2` in `DISCUSSION`) cannot reset `public` chain (nor update `lastObservedHumanMessageIdByChannel.public`); `sendChatMessage` also returns `403`.
3. **`Stage 6C.2 (3)`** — Injected `ghost` message from eliminated human during `GAME_OVER` cannot reset `ghost` chain (nor update `lastObservedHumanMessageIdByChannel.ghost`); `sendChatMessage` also returns `403`.
4. **`Stage 6C.2 (4)`** — Legitimate `public` (`DISCUSSION`), `ghost` (active game), and `imposter` (`NIGHT_ACTIONS`) human messages each reset **only** their own channel while leaving all other channels at `2`; bot and `isSystem: true` senders are rejected across `public` and `imposter`.

---

## 5. Verification Results (Freshly Executed)
- `npm run lint` (`tsc --noEmit`): **0 errors**
- `lint_applet`: **0 errors**
- `npm test` (`tsx tests/runAllTests.ts`): **All 196 test suites passed** (`192` prior + `4` Stage 6C.2 suites; 0 failed, 0 skipped)
- `npm run build`: **Passed** (`dist/` `1.36s`, `server.js` `337.2kb`, down `0.5kb` from `337.7kb`)
  - Lazy chunks unchanged: `Lobby3DPage-C19Fktab.js` (`21.86 kB`), `Game3DPage-hmP_RWwC.js` (`39.00 kB`), `GothicManorCanvas-Db1n0ed4.js` (`592.68 kB`); 2D entry `index-hv0k8Gav.js` (`1,098.61 kB`).
- `compile_applet`: **Build succeeded**
- 2D entry bundle isolation grep: **`CLEAN_2D_BUNDLE`** (0 matches for `WebGLRenderer`, `PerspectiveCamera`, `lightingChoreography`)
- Pre-existing non-blocking warnings (unchanged): `attachEvent` in `Stage 4 Privacy (2)` (React 19 + `jsdom`), `__dirname` in `vite.config.ts:81:40`, mock `.delete is not a function` in `Stage 6B (4)`.
- Live browser / mobile / live Supabase QA: **NOT RUN** (headless container only).

---

## 6. Confirmations & Hard Stop
- Existing social scheduler limits preserved unchanged (`MAX_BOT_CHAIN_LENGTH = 2`, `ROOM_BOT_MIN_GAP_MS = 1800`, per-bot/phase caps, dedup, pause freeze, phase cancellation, bot-removal cleanup).
- Zero Stage 6D code, zero external AI APIs, zero DB migrations, zero GitHub pushes, zero deployments.
- **HARD STOP:** Awaiting explicit human approval before starting Stage 6D.
