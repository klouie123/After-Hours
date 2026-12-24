# AFTER HOURS — Coding-Loop State

External, session-resumable memory for the AFTER HOURS coding-loop workflow. Update this file only at phase boundaries (never during read-only audits).

---

## Current Plan Status

| Phase | Scope | Status | Gate |
| --- | --- | --- | --- |
| **Phase 1** | Establish coding-loop workflow, compatibility assessment, reusable docs, and read-only verification | **COMPLETE (approved)** | Approved prior to Phase 2 |
| **Phase 2** | Host-Controlled Bot Players (strict allowlist observation, advancing RNG, scheduler/retry guards, QA persistence isolation, host-only API/UI, tests, `removeBot()` compensating recovery correction, audit) | **COMPLETE (local verification & audit passed)** | Ready for human push/deploy review |

---

## Environment Facts
- **Runtime:** Google AI Studio Build (React 19 + Vite + Express + `ws` + TypeScript).
- **Local Git metadata:** Absent in `/app/applet` (`git status` fails with `fatal: not a git repository`); perform `git diff` / commits / pushes in your external Git checkout.
- **Formal skill loading:** Not supported for custom user skills in Google AI Studio Build. Use `AGENTS.md` + `docs/coding-loop/*.md`.
- **Hosting architecture:** Split Vercel (`dist/`) + Render/Railway single instance (`node server.js`) + Supabase PostgreSQL (`supabase/migrations/001`–`003`).

---

## Last Verified Snapshot (Phase 2 Final Targeted Correction)
Verified locally after `removeBot()` compensating recovery fix:
- `npm test` (`tsx tests/runAllTests.ts`): **40/40 suites passed** (30 existing + 10 bot suites including the new `removeBot()` persistence consistency regression suite).
- `npm run lint` (`tsc --noEmit`): **0 errors**.
- `npm run build` (`vite build` + `esbuild server.ts` → `server.js`): **passed** (`dist/` built in 1.82s, `server.js` 221.4kb built in 56ms).
- `server.js` parity & read-only Checker inspection: **passed** (all 3 compensating recovery strings present in rebuilt `server.js`; delete-before-metadata ordering and recovery orphan scrubbing verified).
- Live production (Vercel + Render + Supabase): **not verified / not deployed**.

---

## Locked Invariants (Do Not Break)
- `game/engine/stateMachine.ts`: `EXECUTION → VICTORY_CHECK`, `MORNING_ANNOUNCEMENT → VICTORY_CHECK`, `VICTORY_CHECK → GAME_OVER | NIGHT_INTRO | DISCUSSION`.
- `server/gameManager.ts`:
  - `checkVictoryAfterMorning`, `checkVictoryAfterExecution`, and `finalizeGameOver` route synchronously through `VICTORY_CHECK` with `assertTransition(...)`.
  - `submitNightAction` enforces explicit `skip: false` for confirming no-target instinct cards and `skip: true` for Skip Tonight (no action recorded, no card/cooldown consumed, 1.2s privacy beat blocks follow-up duplicates).
  - `enterNightResolution` uses shallow-copied `rolesForResolution` without mutating `room.roles`.
  - Inclusive deadline checks (`now >= deadline`) in both `submitNightAction` and `submitVote`.
  - Voting privacy: `buildClientState` exposes only own ballot, counts, weight, and post-voting `tallySummary`.
  - Bot safety: strict allowlist `BotObservation`, advancing Mulberry32 `botRngState`, bots excluded from `authenticateToken`, `transferHost`, `checkHostGraceExpiry`, `migrateHostDeterministically`, and `sendChatMessage`; permanent `hasBotParticipants` / `qa_bot_match` latch prevents `match_history` upsert and archive/stats writes.
- `src/pages/GamePage.tsx`: per-scope `inFlightActionsRef` (`Set<string>`) and `busyScopes`; Save to Archive hidden on QA bot matches.
- `src/App.tsx`: stale night-action and closed-voting rejections call `refreshAuthoritativeState()` via `next.revision >= prev.revision` without retrying or auto-submitting.
- Security: no `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` in `src/` or `VITE_*` variables; migrations `001`–`003` unchanged; zero new npm dependencies.

---

## Known Non-Blocking Risks (Carried Forward)
1. **Pause during 1.2s post-skip privacy beat (`server/gameManager.ts`)**: `pauseGame()` clears `pendingAdvanceAfterSubmitTimer = null`.
2. **Pre-existing idempotency ordering (`server/gameManager.ts`)**: `recordIdempotency()` runs before active-actor, prompt ID, and deadline checks when an `idempotencyKey` is supplied.
3. **Unused `'archive'` scope in `src/pages/GamePage.tsx`**: Save to Archive relies on `archivedSaved` instead of calling `runAction('archive', ...)`.
4. **Non-transactional `removeBot()` DB cleanup (`server/gameManager.ts`) — mitigated by compensating recovery**: `deleteLobbyPlayerStrict()` and `persistRoomStrict()` still run sequentially without a SQL transaction (zero-migration constraint). Delete-first ordering ensures recovery never resurrects a deleted bot as a human player; if snapshot persistence fails, compensating recovery calls `persistRoomStrict(room)` to restore both `room_players` and `rooms.settings.qa_bots` with exact bot metadata (`profile`, `seed`, `rngState`). **Residual limitation:** if both snapshot persistence and compensating recovery fail, the DB retains an orphaned `qa_bots` key until the next snapshot write or server recovery scrubs it, while memory, UI, and `room_players` stay aligned on the committed deletion.
5. **Permanent `qa_bot_match` latch on reused `sessionId`**: Because `restartToLobby()` preserves `room.sessionId`, any room that starts a bot match stays permanently non-archivable; create a fresh room for archivable human matches.
6. **Crash between RNG draw and async snapshot save**: May replay one step's RNG draw on restart; gameplay duplicates remain blocked by `nightActions`/`votes` checks.
7. **Live HTTP `POST /api/archive/save` `403` for QA bots**: Verified via `inMemoryStore` test, `supabaseStore` mock test, and code inspection of `server.ts`; live HTTP auth-verified check requires a Supabase Auth JWT not configured in local tests.
8. **No local `.git` history**: Always review `git status` and `git diff` in your Git repo before pushing.

---

## Next Action (Waiting for Approval)
- Human reviews the Phase 2 final targeted correction report and decides whether to commit/push/deploy from the external Git checkout.
- No commit, push, or deployment has occurred.
