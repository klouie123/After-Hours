# AFTER HOURS — Stage 6C Implementation Report: Bot Intelligence, Conversation & Social Behaviour

**Stage:** 6C (Bot Intelligence, Conversation & Social Behaviour)  
**Mode:** Implementation — Controlled Scope  
**Status:** **COMPLETE (verified locally) — HARD STOP before Stage 6D**  
**Date:** 2026-12-29  

---

## 1. Executive Summary

Stage 6C gives AFTER HOURS bots deterministic, local, server-side social intelligence and natural conversation in both **2D** and **3D** game modes — with **zero external AI APIs**, **zero paid secrets**, **zero Three.js dependencies**, **zero database migrations**, and **zero new HTTP/WS endpoints**.

Bots now observe strictly authorized channel/role state through a new deeply frozen `BotSocialObservation`, speak naturally in **English** or **Filipino** according to the host's room language setting, exhibit measurably distinct behaviour across all **8 personalities** and **3 difficulties**, coordinate in private Imposter chat when authorized, chat in ghost chat once eliminated, post via a server-only internal path (`postInternalBotChat`), and run inside a bounded, pause-safe scheduler attached to the existing 500ms server tick.

---

## 2. New Architecture

- **`server/bots/botSocialObservation.ts`** (*VERIFIED IN SOURCE*, *TESTED AUTOMATICALLY*):
  - Strictly field-by-field allowlisted and deeply frozen `BotSocialObservation` built independently for one bot at a time.
  - Never accepts `ServerRoom` or spreads `ClientGameState`.
  - Strips unknown/canary fields (`hostBotConfig`, `tokenHash`, `rawVotes`, `secretRoleMap`, other players' private roles/events).
  - Returns `null` in Display Mode or when `self` identity is missing.
  - Leaves existing `server/bots/botObservation.ts` (`BotObservation`) privacy contract untouched.
- **`server/bots/botConversationEngine.ts`** (*VERIFIED IN SOURCE*, *TESTED AUTOMATICALLY*):
  - Pure, deterministic, local conversational engine driven strictly by `BotSocialObservation`, bounded `BotSocialMemorySnapshot`, and advancing Mulberry32 RNG (`nextRng`).
  - Returns structured `speak`, `wait`, or `remain_silent` decisions.
  - Exports `PERSONALITY_BEHAVIOR_TABLE` (8 distinct profiles) and `extractLegitimateEvidence(obs)` (parses only authorized public chat + own `privateEvents` + public post-voting tally summaries).
- **`server/bots/botEngine.ts`** (*VERIFIED IN SOURCE*, *TESTED AUTOMATICALLY*):
  - Extended with backward-compatible optional `BotReasoningContext` (`difficulty`, `personality`, `suspicionByPlayerId`, `ownSuspectIds`, `ownClearedIds`).
  - Preserves existing 4-argument callers, First Night Truce, self/dead prohibitions, and strict purity (zero `gameManager`, `sendChatMessage`, `room.roles`, `room.votes`, `nightActions`, or `nightQueue` references).
- **`server/gameManager.ts`** (*VERIFIED IN SOURCE*, *TESTED AUTOMATICALLY*):
  - Preserves `sendChatMessage()` rejecting `player.isBot === true`.
  - Adds server-only `postInternalBotChat(room, botId, channel, body, now)` enforcing real `isBot` identity, pause freeze, length clamp (`<= 400`), and authoritative `getWritableChatChannels()`.
  - Adds ephemeral `botSocialStates` scheduler inside `tickRoom()` with staggering (`ROOM_BOT_MIN_GAP_MS = 1800ms`), bot-to-bot chain cap (`MAX_BOT_CHAIN_LENGTH = 2`), rolling anti-repetition window (`12`), per-phase bot and room caps, pause freeze, and cancellation on phase transitions, pause, match start, restart, and bot removal.
  - Passes per-bot `BotReasoningContext` derived via `getRoomBotConfig(room)` and `buildBotSocialObservation()` into `decideBotAction()`.

---

## 3. Observation & Privacy Boundaries

- *VERIFIED IN SOURCE* & *TESTED AUTOMATICALLY*:
  - Non-Imposter bots never receive `fellowImposters` or `imposterMessages`.
  - Imposter bots receive `fellowImposters` (strictly `{ id, name, isAlive }`) and `imposterMessages` only when authorized (`faction === 'imposter'` and channel in `allowedReadChannels`).
  - Living bots never receive `ghostMessages` or ghost write access.
  - Eliminated crew bots receive `ghostMessages` only, never `imposterMessages`.
  - Bots never receive another bot's private config or `hostBotConfig`.
  - Outgoing safety guard blocks secret faction/role-reveal phrases (`fellow imposter`, `i am the assassin`, `ako ang impostor`, etc.) outside `imposter` / `GAME_OVER`.
  - Display Mode returns `null` from `buildBotSocialObservation()`.

---

## 4. Conversation Scheduler & Phase Behaviours

- *VERIFIED IN SOURCE* & *TESTED AUTOMATICALLY*:
  - **Lobby:** Staggered greetings, replies to human greetings, occasional light banter; never fires simultaneously on join/tick 0.
  - **Discussion:** Initiates questions/observations, reacts to public eliminations, defends against direct accusations targeting itself, agrees/disagrees with humans or bots, uses legitimate own clues without claiming secret roles.
  - **Voting:** Brief neutral contextual notes only; never discloses private ballots or others' secret votes.
  - **Imposter chat:** Only authorized living Imposter faction members; coordinates pressure around non-fellow living players by name; never leaks into public chat.
  - **Ghost chat:** Only eliminated bots; reacts to elimination and watches from afar without reaching living players.
  - **Game over:** Single short win/loss/tie reaction in `public`.
  - **Pause freeze:** `pauseGame()` clears pending speech and `processBotSocial()` exits immediately while `room.pause.isPaused === true`.
  - **Anti-spam & anti-loop:** `ROOM_BOT_MIN_GAP_MS = 1800ms`, `MAX_BOT_CHAIN_LENGTH = 2`, per-phase bot cap (`QUIET`: 1, `TALKATIVE`: 3, others: 2), scaled room phase caps, rolling 12-message deduplication.

---

## 5. Personality & Language Handling

- **8 Distinct Personalities** (*VERIFIED IN SOURCE*, *TESTED AUTOMATICALLY*):
  - `QUIET`, `TALKATIVE`, `SUSPICIOUS`, `DEFENSIVE`, `ANALYTICAL`, `MANIPULATIVE`, `FRIENDLY`, `UNPREDICTABLE` — all 8 have distinct `PERSONALITY_BEHAVIOR_TABLE` signatures, distinct phrasing overlays, and measurable differences (`QUIET` verified strictly lower speaking count and shorter average length than `TALKATIVE`).
- **Strict Language Separation** (*VERIFIED IN SOURCE*, *TESTED AUTOMATICALLY*):
  - `ENGLISH` uses natural conversational English only.
  - `FILIPINO` uses natural conversational Filipino/Tagalog only.
  - Never mixes languages randomly; honors the host's Stage 6B `botLanguage` room setting read via `getRoomBotConfig(room)`.

---

## 6. Voting & Night-Action Reasoning

- *VERIFIED IN SOURCE* & *TESTED AUTOMATICALLY*:
  - `extractLegitimateEvidence()` reads only the bot's own `BotSocialObservation` (own Detective/Sheriff/Tracker `privateEvents`, public post-voting tally summaries, and public chat accuse/defend mentions).
  - **EASY:** Higher abstain noise and random target draws (still avoids fellow Imposters and obeys all rules).
  - **NORMAL:** Weighted toward legitimate public suspicion and own clues with natural variance.
  - **HARD:** Strongly acts on legitimate own clues and high public suspicion while avoiding own cleared players; Executioner strongly prioritizes living targets; investigative roles avoid re-checking already flagged/cleared targets; protective roles favor non-suspect living players; Imposters avoid fellow Imposters and pressure vocal non-fellows.
  - All actions continue submitting exclusively through existing authoritative `submitNightAction()` and `submitVote()`.

---

## 7. Files Created & Modified

### Created
- `server/bots/botSocialObservation.ts`
- `server/bots/botConversationEngine.ts`
- `tests/stage6cBotIntelligence.test.ts`
- `docs/dual-mode-architecture/STAGE6C_BOT_INTELLIGENCE_CONVERSATION_REPORT.md`

### Modified
- `server/bots/botEngine.ts`
- `server/gameManager.ts`
- `tests/botPlayers.test.ts` *(lines 449–466 updated: superseded zero-bot-chat assertion replaced with authorized-channel & identity invariant checks; `sendChatMessage` rejection at line 257 and `botEngine` isolation checks at lines 744–750 preserved intact)*
- `tests/runAllTests.ts` *(registered `registerStage6cBotIntelligenceTests`)*
- `docs/coding-loop/STATE.md`
- `docs/coding-loop/REGRESSION_LEDGER.md`
- `docs/coding-loop/DECISION_LOG.md`

### Untouched / Forbidden Scope Confirmed Clean
- `src/*` (zero UI redesign, zero Three.js edits, zero movement controls)
- `server.ts` (zero new HTTP or WS endpoints; confirmed `postInternalBotChat` never referenced in `server.ts`)
- `game/engine/stateMachine.ts` (`VICTORY_CHECK` untouched)
- `supabase/migrations/*` (zero SQL migrations)
- `package.json` / `package-lock.json` (zero dependencies added)
- Audio assets (`public/audio/*`, `public/audio-ai/*`, `archive/narrator/ai-charon/*`)

---

## 8. Verification Results

- **`npm run lint` (`tsc --noEmit`):** **0 errors** (*TESTED AUTOMATICALLY*)
- **`lint_applet`:** **0 errors** (*TESTED AUTOMATICALLY*)
- **`npm test` (`tsx tests/runAllTests.ts`):** **All 188 test suites passed** (0 failed, 0 skipped; 182 prior + 6 new Stage 6C suites) (*TESTED AUTOMATICALLY*)
- **`npm run build` (`vite build` + `esbuild server.ts` → `server.js`):** **Succeeded** (`dist/` `1.33s`; `index-hv0k8Gav.js` `1,098.61 kB`; lazy `Lobby3DPage-C19Fktab.js` `21.86 kB`, `Game3DPage-hmP_RWwC.js` `39.00 kB`, `GothicManorCanvas-Db1n0ed4.js` `592.68 kB`; `server.js` `335.8kb`) (*TESTED AUTOMATICALLY*)
- **`compile_applet`:** **Succeeded** (*TESTED AUTOMATICALLY*)
- **2D Bundle Isolation Check:** `CLEAN_2D_BUNDLE` (0 matches for `WebGLRenderer`, `PerspectiveCamera`, or `lightingChoreography` in `dist/assets/index-*.js`) (*TESTED AUTOMATICALLY*)

---

## 9. Manual QA Not Run, Assumptions & Known Limitations

- **MANUAL QA NOT RUN:**
  - Live browser visual/chat feel QA (both 2D and 3D modes, EN & FIL).
  - Real mobile device keyboard/scrolling QA during active bot conversation.
  - Live Supabase PostgreSQL persistence/recovery smoke test.
  - Real multi-human + multi-bot pacing feel check (delay tuning, naturalness of Filipino phrasing with native speakers).
- **ASSUMPTIONS:**
  - Existing 500ms server tick (`startScheduler()`) runs continuously in production single-instance Render deployment.
  - Social scheduler state is intentionally ephemeral in memory; after a server crash/restart, bots resume cleanly with fresh per-phase counters without requiring database migrations.
- **KNOWN LIMITATIONS:**
  - Deterministic template-based social engine uses keyword/name extraction rather than free-form NLP, so nuanced sarcasm, typos, or slang outside `ACCUSE_KEYWORDS`/`DEFEND_KEYWORDS`/`GREETING_KEYWORDS` may trigger generic replies instead of targeted responses.
  - Non-blocking pre-existing warnings remain unchanged: `attachEvent` in `Stage 4 Privacy (2)` under React 19 + `jsdom`, `__dirname` in `vite.config.ts:81:40`, and mock `.delete is not a function` log line in `Stage 6B (4)` (caught safely; all tests pass).
  - `.git/` is absent in this container; no commits, branch pushes, or deployments were performed.

---

## 10. Hard Stop Before Stage 6D

- **Stage 6D (3D character movement, waypoint navigation, character animation, movement synchronization):** **NOT STARTED.**
- **GitHub push / production deploy / DB migrations:** **NOT PERFORMED.**

**HARD STOP — Stage 6C is complete locally. Awaiting explicit human source review, regression review, and approval before beginning Stage 6D.**
