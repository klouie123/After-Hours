# AFTER HOURS — Gameplay Integration Map

> **Stage:** Read-Only Mobile Game & Role Ability Architecture Audit  
> **Date:** 2026-12-25  
> **Invariant:** Zero duplicate timers, zero duplicate game state stores, zero client-authoritative ability resolution, zero new REST/WS endpoints required for the **UI phase** alone.

---

## 1. Authoritative Data Flow (Existing & Reused `VERIFIED`)

```text
Supabase DB (persistence)
      ↕
AfterHoursGameManager (server/gameManager.ts)
  ├─ 500ms tickRoom() ─▶ phase deadlines & botEngine
  ├─ resolveNight() (game/engine/actionResolver.ts)
  ├─ tallyVotes() (game/engine/actionResolver.ts)
  ├─ evaluateVictory() (game/engine/victoryChecker.ts)
  └─ buildClientState() ─▶ per-socket ClientGameState (strict privacy filtering)
      ↕ (WS push + REST GET /api/game/state)
src/App.tsx
  ├─ applyAuthoritativeState(next, { expectedRoomCode })
  ├─ refreshAuthoritativeState() (single-flight coalesced)
  ├─ PhaseDeadlineReconciler (src/services/phaseDeadlineReconciler.ts)
  ├─ NightActionDraftKeyTracker (src/services/gameApi.ts)
  └─ subscribeToRoom() (src/services/realtime.ts)
      ↕ (props)
GamePage.tsx (future GameViewportShell)
  ├─ useServerCountdown() (src/components/shared/CountdownTimer.tsx)
  ├─ FixedNarratorStage (reuses CinematicNarrator props + audioEngine)
  ├─ PlayerRosterStage (reads state.players + eligibleTargets + ally markers)
  ├─ SkillDeck (reads state.activePrompt + state.privateRole)
  ├─ ActionConfirmDock (calls onSubmitAction / onVote)
  ├─ ChatBottomSheet (reads state.allowedChatChannels + state.chat; calls onSendChat)
  └─ PrivateRoleOverlay (reads state.privateRole; privacy re-conceal rules)
```

---

## 2. Exact Reuse Contract Table (`VERIFIED`)

| Mobile Game Feature | Existing Authoritative Source | Exact Props / Functions / Fields | Rule / Invariant Preserved |
| --- | --- | --- | --- |
| Phase state & day counter | `ClientGameState` (`shared/types.ts:326-354`) | `state.phase`, `state.dayNumber`, `state.revision` | Monotonic revision guard in `App.tsx:applyAuthoritativeState` |
| Shared authoritative countdown | `useServerCountdown` (`src/components/shared/CountdownTimer.tsx:4-58`) | `state.phaseDeadlineAt`, `state.serverTime`, `state.pause.isPaused`, `state.pause.pausedRemainingMs` | Called **once** in `GamePage.tsx:124-133`; passed down as `remainingMs` (no duplicate intervals) |
| Expired-deadline recovery (D-01) | `PhaseDeadlineReconciler` (`src/services/phaseDeadlineReconciler.ts`) | `onPhaseDeadlineExpired(expiredAt, state.phase)` wired in `App.tsx:371` | Bounded polling up to 90s / 18 attempts; local `00:00` never advances phase |
| Player roster & alive status | `ClientGameState.players` (`shared/types.ts:127-149`) | `id`, `name`, `avatar`, `isHost`, `isReady`, `isAlive`, `isConnected`, `seatIndex`, `revealedRole`, `revealedFaction`, `eliminationReason`, `isBot`, `botProfile`, `votingAbandoned`, `briefingReady` | Sorted by `seatIndex` on server; zero secret roles leaked while alive |
| Living Imposter ally markers | `ClientGameState.privateRole.fellowImposters` (`server/gameManager.ts:2876-2896`) | Populated strictly when `def.faction === 'imposter' && player.isAlive` | Never shown to Crew, Independent, dead Imposters, or Shared Display |
| Private role & ability state | `ClientGameState.privateRole` (`shared/types.ts:151-184`) | `roleId`, `roleName`, `faction`, `abilityName`, `abilityDescription`, `winCondition`, `specialInstructions`, `instinctCard`, `executionerTargetId/Name`, `usesRemaining`, `lastProtectedTargetId`, `silencedThisNight`, `promotedToAssassin` | Strictly `null` on Display Mode, in Lobby, or when unauthorized |
| Night action prompt & eligible targets | `ClientGameState.activePrompt` (`shared/types.ts:186-203`) | `promptId`, `nightNumber`, `actionType`, `roleId`, `instinctCardId`, `eligibleTargets`, `requiresTarget`, `allowsSkip`, `allowMessage`, `submitted`, `skipped`, `submittedTargetId`, `submittedMessage` | Server computes `eligibleTargets` including Doctor repeat lock, Assassin friendly-fire lock, and Psychic dead-only filter |
| Night action submission (both drag & tap!) | `App.tsx:671-697` → `gameApi.submitAction` → `server/gameManager.ts:1661` | `(promptId, targetId, message, skip, idempotencyKey)` | `NightActionDraftKeyTracker` guarantees idempotent retries; validation precedes key commit; `skip: true` is final; latest valid choice replaces prior pending action |
| Private results / clue notes | `ClientGameState.privateEvents` (`shared/types.ts:231-248`) | `id`, `type`, `title`, `message`, `nightNumber`, `timestamp` | Delivered strictly to recipient (`[]` on Display Mode) |
| Secret voting & abstention | `ClientGameState.voteStatus` + `App.tsx:698-708` → `gameApi.submitVote` → `server/gameManager.ts:1873` | `votingOpen`, `myVoteTargetId`, `hasVoted`, `votesCastCount`, `eligibleVotersCount`, `abandonedVotersCount`, `voteWeight`, `tallySummary` | Immutable once cast (`409`); manual `Abstain` sends `targetId = null`; live sealed count hidden once `tallySummary` exists |
| Role Briefing ready | `App.tsx:709-712` → `gameApi.setReady(true)` | `self.briefingReady`, `player.briefingReady` | Living human players only; bots auto-ready |
| Chat read/write permissions | `ClientGameState.allowedChatChannels` + `state.chat` → `App.tsx:713` → `gameApi.sendChat` | Channels: `lobby`, `public`, `imposter`, `ghost` | Server enforces phase & role gates (`isImposterChatOpenInPhase` starts at `NIGHT_INTRO`; public writable in Discussion/Voting/Morning/Execution/Paused) |
| Pause & resume | `ClientGameState.pause` + `App.tsx:663-670` → `gameApi.pauseGame` / `resumeGame` | `isPaused`, `pausedByName`, `pausedRemainingMs`, `pauseVersion`, `canResume` | Exact millisecond preservation via `applyPause`/`applyResume`; `expectedPauseVersion` concurrency guard |
| Reconnection & wake recovery | `src/services/realtime.ts` + `src/services/gameApi.ts` + `src/App.tsx` | `subscribeToRoom`, `reconnectWithWakeRetry`, `handleManualRetry`, `connectionStatus` | Cold-start wake retry, revision pong mismatch refresh, history audio suppression |
| Narrator & Audio | `src/services/audio.ts` + `audioRegistry.ts` + `narrationLocalization.ts` | `state.narrator`, `state.narratorHistory`, `audioEngine.playNarratorEvent`, `localizeNarratorEvent` | Single-play per `event.id`, EN/FIL live swap, zero replay on reconnect |
| Shared Display Mode | `GamePage.tsx:241-301` | `state.isDisplayMode === true` | Strictly public; completely bypasses `SkillDeck`, `PrivateRoleOverlay`, private notes, and non-public chat |

---

## 3. Existing Code Coupling Risks to Watch During Implementation
1. **`tests/runAllTests.ts` source-string contracts (`VERIFIED`):** Several existing regression tests read `src/App.tsx`, `src/components/shared/CountdownTimer.tsx`, `src/components/voting/VotingPanel.tsx`, and `src/components/player/NightActionPanel.tsx` directly (e.g., `next.revision >= prev.revision`, `firedDeadlineRef`, `isVotingClosedError(err)`, `const ok = await onVote(null);`, `Update Target`, `Night Action Passed`, `Shared Night Countdown`). Keep those contracts intact or update tests explicitly only with approval.
2. **Stale `activePrompt` after phase/deadline expiry (`VERIFIED`):** Both drag-and-drop and tap-to-select must pass through `isStaleNightActionError(err)` in `App.tsx:689` and clear any in-progress drag state when `activePrompt` becomes `null` or `prompt.skipped === true` or `isPaused === true`.
3. **One-way transit delay on `offset = serverTime - Date.now()` (`VERIFIED`, logged in D-01):** Still safe because `PhaseDeadlineReconciler` recovers from early local `00:00`.
4. **Future Role Ability Expansion (`PROPOSED`):** Any **new** active ability beyond the existing 1-prompt-per-player model (`room.nightQueue.find(q => q.actorId === player.id)` in `server/gameManager.ts:2909`) will require upgrading `activePrompt` → optional `activePrompts: PrivateActionPrompt[]` (preserving backward compatibility) in a **separate server implementation stage**, NOT during the mobile UI shell refactor.
