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
| **Imposter Intelligence & Friendly-Fire Protection** | Enforced living-Imposter-only server-authoritative `fellowImposters` delivery (omitted for eliminated Imposters, Crew, Independent, Lobby, and Display Mode), added Private Imposter Roster & inline ally markers in `PlayerListPanel` + non-blocking ally markers in `VotingPanel` (preserving intentional betrayal voting), added dual-layer Assassin night-attack friendly-fire rejection (`submitNightAction` + `resolveNight` + prompt `eligibleTargets`), and 7 new regression/security suites (`tests/imposterIntelligence.test.ts`) | **COMPLETE (local verification passed)** | Ready for review; NOT pushed/deployed |
| **Shared Night Timer & Flexible Night Actions** | Unified all night roles & Instinct Cards under the single `Shared Night Countdown` (`room.phaseDeadlineAt`, `nightStepDeadlineAt = null`), replaced early single-shot action locks with unlimited in-place target replacement until deadline or voluntary pass, deferred ability usage/cooldown/`lastProtectedTargetId`/`instinctCardUsed` commits strictly to `enterNightResolution`, enforced final `Skip Tonight` (`409` on subsequent submissions), hardened `hydrateRoom()` & `enterNightResolution()` to exclude stale skipped night actions keyed by `(actorId, actionType)` (`DEFECT-1`), preserved Assassin friendly-fire & Doctor consecutive-protection anti-abuse, wired `sharedRemainingMs` from `GamePage` into `NightActionPanel` with confirmed target + `Update Target` + `Night Action Passed` states, and added 8 suites covering all 22 regression scenarios (`tests/flexibleNightActions.test.ts`) | **COMPLETE (local verification passed)** | Ready for review; NOT pushed/deployed |
| **Reliability Fixes (`DEFECT-2` & `DEFECT-3`)** | Moved night-action `recordIdempotency()` strictly after full auth, deadline, prompt ownership, skip, and target/cooldown validation (with in-flight lock guard and post-validation commit across confirm/skip paths), added stable logical submission `idempotencyKey` tracking (`NightActionDraftKeyTracker` in `App.tsx`) plus bounded transient-network retries in `gameApi.submitAction()` reusing the same key (`DEFECT-2`), removed the `1000ms` artificial floor in `pauseManager.ts` `applyPause()`/`applyResume()` in favor of `Math.max(0, ...)` preserving exact sub-second & `0ms` resume timing (`DEFECT-3`), and added 3 regression suites (`23`–`25`) in `tests/flexibleNightActions.test.ts` | **COMPLETE (local verification passed)** | Ready for review; NOT pushed/deployed |

---

## Environment Facts
- **Runtime:** Google AI Studio Build (React 19 + Vite + Express + `ws` + TypeScript).
- **Local Git state:** `.git/` directory is **absent** in this container snapshot; cannot verify branch/HEAD SHA or create commits/pushes from here. Pre-existing `bun.lock` left untouched.
- **Formal skill loading:** Not supported for custom user skills in Google AI Studio Build. Use `AGENTS.md` + `docs/coding-loop/*.md`.
- **Hosting architecture:** Split Vercel (`dist/`) + Render/Railway single instance (`node server.js`) + Supabase PostgreSQL (`supabase/migrations/001`–`003`, zero new migrations).

---

## Last Verified Snapshot (Reliability Fixes: DEFECT-2 & DEFECT-3)
Verified locally after fixing `submitNightAction()` idempotency ordering & client key lifecycle (`DEFECT-2`) and exact sub-second pause/resume millisecond preservation (`DEFECT-3`):
- `npx tsc --noEmit` & `npm run lint`: **0 errors**.
- `npm test` (`tsx tests/runAllTests.ts`): **85/85 suites passed** (82 prior suites including untouched `DEFECT-1` tests 21–22 + 3 new behavioral regression suites covering all `DEFECT-2` and `DEFECT-3` scenarios).
- `npm run build` (`vite build` + `esbuild server.ts` → `server.js`): **passed** (`dist/` built cleanly in ~948ms, `server.js` 239.2kb built cleanly).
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
  - Simultaneous shared night timer (`room.phaseDeadlineAt`, `room.nightStepDeadlineAt = null`) stays active even when every actor submits or skips early; no role or Instinct Card has a separate individual countdown or auto-submit; `submitNightAction` validates role uses/cooldowns/targets BEFORE modifying `room.nightActions`, commits `recordIdempotency()` strictly AFTER all auth/deadline/prompt/skip/target validation succeeds (preserving raw keys in `room.idempotencyKeys` and preventing rejected requests from consuming keys, while replaying already-accepted keys idempotently), replaces pending choices in-place for the current `(nightNumber, actorId, actionType)`, defers `usesRemaining`/`lastUsedNight`/`lastProtectedTargetId`/`instinctCardUsed` mutations strictly to `enterNightResolution`, and treats voluntary Skip (`skipped: true`, persisted in `night_queue`) as final for that night (`409` on later new submissions while duplicate Skip Tonight replays with the same key return `{ ok: true }`). Preserves explicit `skip: false` vs `skip: true` and uses exact `The window for this action has expired.` message for client `isStaleNightActionError()` parity.
  - `src/services/gameApi.ts` & `src/App.tsx`: `NightActionDraftKeyTracker` assigns a fresh `idempotencyKey` per logical submission (new target, message edit, Skip Tonight, post-success action, or prompt change) and preserves the same key across failed manual or transient-network retries (`gameApi.submitAction()` retries bounded transient failures with the same key and never retries `4xx` or `NIGHT_ACTION_EXPIRED_ERROR`).
  - `game/engine/pauseManager.ts`: `applyPause()` and `applyResume()` preserve exact sub-second and `0ms` remaining durations via `Math.max(0, ...)` without padding to `1000ms`; resuming with `0ms` remaining progresses cleanly on the next `tick()`.
  - `GamePage.tsx` supplies `sharedRemainingMs={remainingMs}` from the single `useServerCountdown(state.phaseDeadlineAt, ...)` into `NightActionPanel` (`Decision Sealed` lock removed while `!prompt.skipped`; displays `Shared Night Countdown`, current confirmed target, `Update Target`, and locked `Night Action Passed` after Skip).
  - `recoverFromPersistence()` grants a 10s shared grace window for overdue non-paused `NIGHT_ACTIONS` rooms.
  - `enterNightResolution` and `hydrateRoom` exclude any `nightActions` entry matching `(actorId, actionType)` of a skipped queue item (`q.skipped`) or `room.nightSkippedPromptIds` (plus `a.skipped`) before `resolveNight()` runs; `enterNightResolution` uses shallow-copied `rolesForResolution` without mutating `room.roles`, applies latest-valid-action-wins semantics in `resolveNight`, and commits single-resolution usage/protection state; `keyCrewLoss` triggers strictly on `d.reason === 'night_attack' && isSignificantCrewRole(rec?.roleId)`.
  - Untimed immutable voting (`phaseDeadlineAt = null`, `409 Conflict` on change, manual `Abstain` preserved, `DEFAULT_PLAYER_DISCONNECT_GRACE_MS = 60_000` formal abandonment with no auto-abstain, bots vote cleanly when `phaseDeadlineAt === null`).
  - Tie rule & Assassin victory: `tieEliminatesNobody` is server-enforced `true` (ties eliminate nobody, narrate tie once, no random elimination/revote). Eliminating the Assassin immediately routes `EXECUTION → VICTORY_CHECK → GAME_OVER` with Crew victory even if Imposter helpers survive (no `maybePromoteAssassin()` calls); Assassin role reveal narration is emitted during `EXECUTION` before the `GAME_OVER` victory narration.
  - Imposter intelligence & friendly-fire protection: `buildClientState()` delivers `privateRole.fellowImposters` strictly to living Imposters (`def.faction === 'imposter' && player.isAlive`, sorted by `seatIndex`), stripping it immediately upon elimination, on dead reconnects, in Lobby, and in Shared Display Mode. `VotingPanel` and `PlayerListPanel` display ally markers only for living non-display Imposters without blocking intentional betrayal voting. Assassin night attacks targeting any Imposter-faction player (`assassin`, `manipulator`, `silencer`, `accomplice`) are filtered from `activePrompt.eligibleTargets`, rejected in `submitNightAction()` (`400`: `'You cannot target a member of your own faction.'`) without consuming usage or mutating state, and independently skipped in `resolveNight()`.
  - Bot safety: strict allowlist `BotObservation`, advancing Mulberry32 `botRngState`, bots excluded from auth/host/chat; permanent `hasBotParticipants` / `qa_bot_match` latch persists across `restartToLobby()`.
- `src/components/roles/PrivateRoleCard.tsx`: WebKit-safe 3D card (`overflow-hidden`/`overflow-y-auto` moved onto inner children off `.backface-hidden`, `visibility`/`pointerEvents`/`aria-hidden` gating, secret content unmounted when concealed, `inlineMode` on desktop `ROLE_BRIEFING`).
- `src/services/audio.ts`: silent graceful fallback for pending assets, event-ID deduplication (`seedPlayedEvents`), no live AI voice generation, no robotic browser TTS.
- Security: no privileged Supabase keys in `src/` or `VITE_*`; migrations `001`–`003` unchanged; zero new npm dependencies.

---

## Known Non-Blocking Risks & Open Items
1. **Remaining narrator audio assets (38 pending):** Continue generating remaining EN/FIL clips with `npx tsx scripts/generateNarratorAudio.ts` (never `--force`) when daily TTS quota resets, verify each file, and update `src/services/audioRegistry.ts`.
2. **Real-browser & multi-client verification pending:** Run manual iOS Safari, Android Chrome, desktop, and 6+ client walkthroughs (including role-card flip bleed, background/foreground reconnect, shared night timer, untimed voting abandonment grace, and EN/FIL captions) before release.
3. **Carried-forward items:** non-transactional `removeBot()` DB cleanup (mitigated by delete-first + compensating recovery), permanent `qa_bot_match` latch on reused `sessionId`, unused `'archive'` scope in `src/pages/GamePage.tsx`, and live HTTP `POST /api/archive/save` `403` check requiring a Supabase Auth JWT.

---

## Next Action (Waiting for Human Review)
- Human reviews uncommitted local diff (leave pre-existing `bun.lock` untouched), runs live browser/mobile QA on preview or staging, supplies EN/FIL audio assets when ready, and decides when to commit/push/deploy.
- Nothing has been pushed, deployed, or modified in production.
