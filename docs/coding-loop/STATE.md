# AFTER HOURS — Coding-Loop State

External, session-resumable memory for the AFTER HOURS coding-loop workflow. Update this file only at phase boundaries (never during read-only audits).

---

## Current Plan Status

| Phase | Scope | Status | Gate |
| --- | --- | --- | --- |
| **Phase 1** | Establish coding-loop workflow, compatibility assessment, reusable docs, and read-only verification | **COMPLETE (approved)** | Approved prior to Phase 2 |
| **Phase 2** | Host-Controlled Bot Players (strict allowlist observation, advancing RNG, scheduler/retry guards, QA persistence isolation, host-only API/UI, tests, `removeBot()` compensating recovery correction, audit) | **COMPLETE (local verification & audit passed)** | Present in baseline `eb51baa` |
| **Stages 1–6** | Mobile sync & sealed role card, `ROLE_BRIEFING` phase & Imposter chat gate, simultaneous shared night timer & key crew loss teaser, untimed immutable voting & 60s abandonment grace & bot fix, hybrid EN/FIL narrator & audio architecture, regression verification | **COMPLETE (local verification passed)** | Ready for human review; NOT pushed/deployed |

---

## Environment Facts
- **Runtime:** Google AI Studio Build (React 19 + Vite + Express + `ws` + TypeScript).
- **Local Git baseline:** `main` HEAD = `eb51baad1649d601fecfef242ac3c8171a4d045f` (local changes uncommitted; nothing pushed/deployed). Pre-existing container-generated `bun.lock` left untouched.
- **Formal skill loading:** Not supported for custom user skills in Google AI Studio Build. Use `AGENTS.md` + `docs/coding-loop/*.md`.
- **Hosting architecture:** Split Vercel (`dist/`) + Render/Railway single instance (`node server.js`) + Supabase PostgreSQL (`supabase/migrations/001`–`003`, zero new migrations).

---

## Last Verified Snapshot (Final Pre-Push Audit)
Verified locally after final pre-push audit fixes (`recoverFromPersistence()` and `leaveRoom()` initializing `disconnectedAt` to prevent untimed `VOTING` deadlocks, and `ROLE_BRIEFING` enforcing pause freeze on `setReady()`):
- `npx tsc --noEmit`: **0 errors**.
- `npm test` (`tsx tests/runAllTests.ts`): **48/48 suites passed** (30 updated/existing + 10 bot suites + 8 `tests/stageUpdates.test.ts` suites).
- `npm run build` (`vite build` + `esbuild server.ts` → `server.js`): **passed** (`dist/` built in 929ms, `server.js` 229.5kb built in 21ms).
- `server.js` parity check: verified `ROLE_BRIEFING`, `DEFAULT_PLAYER_DISCONNECT_GRACE_MS`, `SIGNIFICANT_CREW_ROLES`, `votingAbandoned`, `The window for this action has expired.`, `compensating restore failed for bot`, `isImposterChatOpenInPhase`, `checkPlayerAbandonmentExpiry`, and audit fixes.
- Client secret scan: **0** occurrences of `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_SECRET`, or `VITE_SUPABASE_SERVICE_ROLE` in `src/`.
- Real browser / mobile Safari WebView / multi-client live gameplay: **NOT VERIFIED** (no Chromium/Playwright binary available in container).
- Live production (Vercel + Render + Supabase): **NOT VERIFIED / NOT DEPLOYED**.
- Audio recordings (`public/audio/{en,fil}/`): **0 bundled files**; all 23 manifest entries remain honestly marked `status: 'pending_recording'`.

---

## Locked Invariants (Do Not Break)
- `game/engine/stateMachine.ts`: `ROLE_ASSIGNMENT → ROLE_BRIEFING → NIGHT_INTRO`; `EXECUTION → VICTORY_CHECK`, `MORNING_ANNOUNCEMENT → VICTORY_CHECK`, `VICTORY_CHECK → GAME_OVER | NIGHT_INTRO | DISCUSSION`.
- `server/gameManager.ts`:
  - `ROLE_BRIEFING` uses `dayNumber = 1`, `phaseDeadlineAt = null`, bots auto-ready, self-only human readiness, no host force-ready or force-advance.
  - `isImposterChatOpenInPhase()` blocks Imposter chat (read + write) in `LOBBY`, `ROLE_ASSIGNMENT`, and `ROLE_BRIEFING`; opens starting at `NIGHT_INTRO`.
  - Simultaneous shared night timer (`room.phaseDeadlineAt`, `room.nightStepDeadlineAt = null`) stays active even when every actor submits early; `submitNightAction` preserves explicit `skip: false` vs `skip: true` and uses exact `The window for this action has expired.` message for client `isStaleNightActionError()` parity.
  - `recoverFromPersistence()` grants a 10s shared grace window for overdue non-paused `NIGHT_ACTIONS` rooms.
  - `enterNightResolution` uses shallow-copied `rolesForResolution` without mutating `room.roles`; `keyCrewLoss` triggers strictly on `d.reason === 'night_attack' && isSignificantCrewRole(rec?.roleId)`.
  - Untimed immutable voting (`phaseDeadlineAt = null`, `409 Conflict` on change, manual `Abstain` preserved, `DEFAULT_PLAYER_DISCONNECT_GRACE_MS = 60_000` formal abandonment with no auto-abstain, bots vote cleanly when `phaseDeadlineAt === null`).
  - Bot safety: strict allowlist `BotObservation`, advancing Mulberry32 `botRngState`, bots excluded from auth/host/chat; permanent `hasBotParticipants` / `qa_bot_match` latch persists across `restartToLobby()`.
- `src/components/roles/PrivateRoleCard.tsx`: WebKit-safe 3D card (`overflow-hidden`/`overflow-y-auto` moved onto inner children off `.backface-hidden`, `visibility`/`pointerEvents`/`aria-hidden` gating, secret content unmounted when concealed, `inlineMode` on desktop `ROLE_BRIEFING`).
- `src/services/audio.ts`: silent graceful fallback for pending assets, event-ID deduplication (`seedPlayedEvents`), no live AI voice generation, no robotic browser TTS.
- Security: no privileged Supabase keys in `src/` or `VITE_*`; migrations `001`–`003` unchanged; zero new npm dependencies.

---

## Known Non-Blocking Risks & Open Items
1. **Unrecorded narrator audio assets:** Record/commission and encode EN + FIL clips listed in `docs/audio/AUDIO_MANIFEST.md`, place under `public/audio/{en,fil}/`, and flip manifest entries to `status: 'ready'` after listening QA.
2. **Real-browser & multi-client verification pending:** Run manual iOS Safari, Android Chrome, desktop, and 6+ client walkthroughs (including role-card flip bleed, background/foreground reconnect, shared night timer, untimed voting abandonment grace, and EN/FIL captions) before release.
3. **Carried-forward items:** non-transactional `removeBot()` DB cleanup (mitigated by delete-first + compensating recovery), permanent `qa_bot_match` latch on reused `sessionId`, pre-existing `recordIdempotency()` ordering, unused `'archive'` scope in `src/pages/GamePage.tsx`, and live HTTP `POST /api/archive/save` `403` check requiring a Supabase Auth JWT.

---

## Next Action (Waiting for Human Review)
- Human reviews uncommitted local diff (leave pre-existing `bun.lock` untouched), runs live browser/mobile QA on preview or staging, supplies EN/FIL audio assets when ready, and decides when to commit/push/deploy.
- Nothing has been pushed, deployed, or modified in production.
