# AFTER HOURS — Coding-Loop State

External, session-resumable memory for the AFTER HOURS coding-loop workflow. Update this file only at phase boundaries (never during read-only audits).

---

## Current Plan Status

| Phase | Scope | Status | Gate |
| --- | --- | --- | --- |
| **Phase 1** | Establish coding-loop workflow, compatibility assessment, reusable docs, and read-only verification | **COMPLETE (approved)** | Approved prior to Phase 2 |
| **Phase 2** | Host-Controlled Bot Players (strict allowlist observation, advancing RNG, scheduler/retry guards, QA persistence isolation, host-only API/UI, tests, `removeBot()` compensating recovery correction, audit) | **COMPLETE (local verification & audit passed)** | Present in baseline `eb51baa` |
| **Stages 1–6** | Mobile sync & sealed role card, `ROLE_BRIEFING` phase & Imposter chat gate, simultaneous shared night timer & key crew loss teaser, untimed immutable voting & 60s abandonment grace & bot fix, hybrid EN/FIL narrator & audio architecture, regression verification | **COMPLETE (local verification passed)** | Ready for human review; NOT pushed/deployed |
| **Auto-Balancing & Audio** | Replaced fixed player presets with validated Min/Max player bounds (6–20), deterministic `getBalancedRoleCounts(6..20)` server-authoritative assignment from actual roster, 3-bus Web Audio mixer with master limiter & phone-speaker harmonic drone & narrator ducking, autoplay-block retry, complete EN/FIL recording script checklist | **COMPLETE (local verification passed)** | Ready for human review; NOT pushed/deployed |
| **Partial Narrator Release (8/46)** | Hardened strict locale isolation, runtime failure caching, manifest-driven progress & locale-aware Test Voice UI, zero-based `getNightIntroVariantIndex()` (Night 1 → `night_intro_0`), `seedNarratorHistorySafely()` across both `startWakeRetryLoop()` and `attemptReconnect()`, automatic `lobby_welcome` playback in `LobbyPage.tsx`, `audio/` excluded from `vercel.json` SPA rewrite, and comprehensive regression tests (8 ready / 38 pending MP3 assets) | **COMPLETE (local verification passed)** | Ready for final deployment review; NOT pushed/deployed |
| **Voting Elimination & Impostor Victory** | Enforced plurality/tie-no-elimination/all-abstain voting rules, server-enforced `tieEliminatesNobody: true`, Assassin-elimination immediate Crew victory (`EXECUTION → VICTORY_CHECK → GAME_OVER`) with helper promotion removed, Filipino execution reveal prefix localization, aligned Assassin/Accomplice role card text, and 8 new regression test suites (`tests/votingVictory.test.ts`) | **COMPLETE (local verification passed)** | Ready for review; NOT pushed/deployed |

---

## Environment Facts
- **Runtime:** Google AI Studio Build (React 19 + Vite + Express + `ws` + TypeScript).
- **Local Git state:** `.git/` directory is **absent** in this container snapshot; cannot verify branch/HEAD SHA or create commits/pushes from here. Pre-existing `bun.lock` left untouched.
- **Formal skill loading:** Not supported for custom user skills in Google AI Studio Build. Use `AGENTS.md` + `docs/coding-loop/*.md`.
- **Hosting architecture:** Split Vercel (`dist/`) + Render/Railway single instance (`node server.js`) + Supabase PostgreSQL (`supabase/migrations/001`–`003`, zero new migrations).

---

## Last Verified Snapshot (Voting Elimination & Impostor Faction Victory System)
Verified locally after implementing server-authoritative voting elimination, Assassin-elimination Crew victory, helper-survival continuation, Filipino reveal prefix localization, and `tests/votingVictory.test.ts`:
- `npx tsc --noEmit`: **0 errors**.
- `npm test` (`tsx tests/runAllTests.ts`): **67/67 suites passed** (59 prior suites + 8 new voting/victory regression suites).
- `npm run build` (`vite build` + `esbuild server.ts` → `server.js`): **passed** (`dist/` built in 889ms, `server.js` 232.6kb built in 19ms).
- `dist/audio/{en,fil}/`: **8 of 8 MP3 files present**, all SHA-256 checksums match `public/audio/{en,fil}/` byte-for-byte.
- Real browser / mobile Safari WebView / live multi-device gameplay: **NOT VERIFIED** (no physical devices / Chromium binary available in container).
- Live production (Vercel + Render + Supabase): **NOT VERIFIED / NOT DEPLOYED**.
- Audio recordings (`public/audio/{en,fil}/`): **8 of 46 bundled MP3 files ready** (EN: 4/23, FIL: 4/23); **38 pending** (`pending_recording` / `readyLanguages[lang] = false`).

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
  - Tie rule & Assassin victory: `tieEliminatesNobody` is server-enforced `true` (ties eliminate nobody, narrate tie once, no random elimination/revote). Eliminating the Assassin immediately routes `EXECUTION → VICTORY_CHECK → GAME_OVER` with Crew victory even if Imposter helpers survive (no `maybePromoteAssassin()` calls); Assassin role reveal narration is emitted during `EXECUTION` before the `GAME_OVER` victory narration.
  - Bot safety: strict allowlist `BotObservation`, advancing Mulberry32 `botRngState`, bots excluded from auth/host/chat; permanent `hasBotParticipants` / `qa_bot_match` latch persists across `restartToLobby()`.
- `src/components/roles/PrivateRoleCard.tsx`: WebKit-safe 3D card (`overflow-hidden`/`overflow-y-auto` moved onto inner children off `.backface-hidden`, `visibility`/`pointerEvents`/`aria-hidden` gating, secret content unmounted when concealed, `inlineMode` on desktop `ROLE_BRIEFING`).
- `src/services/audio.ts`: silent graceful fallback for pending assets, event-ID deduplication (`seedPlayedEvents`), no live AI voice generation, no robotic browser TTS.
- Security: no privileged Supabase keys in `src/` or `VITE_*`; migrations `001`–`003` unchanged; zero new npm dependencies.

---

## Known Non-Blocking Risks & Open Items
1. **Remaining narrator audio assets (38 pending):** Continue generating remaining EN/FIL clips with `npx tsx scripts/generateNarratorAudio.ts` (never `--force`) when daily TTS quota resets, verify each file, and update `src/services/audioRegistry.ts`.
2. **Real-browser & multi-client verification pending:** Run manual iOS Safari, Android Chrome, desktop, and 6+ client walkthroughs (including role-card flip bleed, background/foreground reconnect, shared night timer, untimed voting abandonment grace, and EN/FIL captions) before release.
3. **Carried-forward items:** non-transactional `removeBot()` DB cleanup (mitigated by delete-first + compensating recovery), permanent `qa_bot_match` latch on reused `sessionId`, pre-existing `recordIdempotency()` ordering, unused `'archive'` scope in `src/pages/GamePage.tsx`, and live HTTP `POST /api/archive/save` `403` check requiring a Supabase Auth JWT.

---

## Next Action (Waiting for Human Review)
- Human reviews uncommitted local diff (leave pre-existing `bun.lock` untouched), runs live browser/mobile QA on preview or staging, supplies EN/FIL audio assets when ready, and decides when to commit/push/deploy.
- Nothing has been pushed, deployed, or modified in production.
