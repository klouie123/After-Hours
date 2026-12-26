# AFTER HOURS — Stage D Implementation Plan (Blueprint for Stage E)

> **Status:** `PROPOSED` — **NOT AUTHORIZED FOR IMPLEMENTATION YET.**  
> **Trigger:** Only begin Stage E once `CHK-D1` human gate decisions (see `CHK-D1_REPORT.md` Section 12) are explicitly approved.

---

## 1. Proposed Scope for Stage E (Grouped by Feature)

### Track 1 — Foundational Fixes & UI Clarity (Always Recommended)
1. **Persistent Elimination Status (`ALIVE` / `KILLED` / `VOTED OUT`):**
   - Reuses existing `PublicPlayer.eliminationReason` & `eliminatedDay` (`shared/types.ts`, `supabaseStore.ts`).
   - Add `eliminationReason` & `eliminatedDay` to `VictorySummary.fullRoster[]` (`shared/types.ts`, `game/engine/victoryChecker.ts`).
   - Create helper `formatPlayerEliminationStatus(player, revealRoleOnElimination)` and update `PlayerRosterStage.tsx`, `PlayerListPanel.tsx`, `PlayerDetailOverlay.tsx`, `TargetSelectionOverlay.tsx`, and `GamePage.tsx` (`GAME_OVER` roster).
2. **Anonymous Post-Voting Results (Option A):**
   - Extend `VoteSummaryDTO` (`shared/types.ts`) with `dayNumber` and `candidateResults: CandidateVoteResultDTO[]` (`{ playerId, playerName, avatar, seatIndex, votes, isEliminated }`).
   - Update `enterExecution()` (`server/gameManager.ts`) to serialize `tally.countsByTarget` sorted deterministically by `votes DESC, seatIndex ASC`.
   - Clear `room.lastVoteSummary = null` when advancing into `NIGHT_INTRO` (`checkVictoryAfterExecution`).
   - Purge raw `public.votes` rows for `(session_id, day_number)` once `last_vote_summary` is persisted in `enterExecution()` (`supabaseStore.ts` + `repository.ts`) for maximum post-vote anonymity hardening.
   - Render Option A tally card in mobile `EXECUTION` stage (`GamePage.tsx` / `ExecutionResultCard.tsx`), desktop `VotingPanel.tsx`, and Shared Display Mode (`GamePage.tsx`).
3. **Engine & DTO Correctness Fixes (`Discrepancies B, C, D, E`):**
   - Fix Silencer resource-burn bug (`server/gameManager.ts:2510-2546`): skip committing `usesRemaining`, `lastUsedNight`, `lastProtectedTargetId`, and `instinctCardUsed` when `resolution.silencedPlayerIds.has(action.actorId)`.
   - Exclude Assassin from interactive `nightQueue` on Night 1 (`nightNumber === 1` -> automatic `"First Night Truce"` private event or non-actionable standby note across mobile & desktop `NightActionPanel`).
   - Add `cooldownRemainingNights?: number` to `PrivateRolePayload` (`shared/types.ts`, `server/gameManager.ts:buildClientState`) and consume cleanly in `roleUx.ts` & `PrivateRoleCard.tsx`.
   - Render `lastProtectedTargetName` inside `PrivateRoleCard.tsx` for Doctor; add ally caution awareness to desktop `NightActionPanel.tsx` for Silencer.

### Track 2 — Approved Role Expansions (Contingent on `CHK-D1` Gate Choices)
4. **Accomplice Expansion** (pending choice: *Night Recon* vs alternate power + table entry shift).
5. **Psychic Redesign** (pending choice: *Spirit Trace* `dead_any` vs living aura).
6. **Bodyguard Charge Rule & Survivor/Mayor Polish** (pending conditional-vs-1-use & optional Mayor active choices).
7. **Executioner Redesign & Enablement** (fix `p.isAlive`, night-death fallback/conversion OR multi-target `executionerTargetIds[]`, rebalance into `BALANCED_ROLE_COMPOSITIONS`).
8. **Assassin Promotion vs Instant-Crew-Win Alignment** (clean dead code/copy vs enabling `maybePromoteAssassin`).
9. **Bot Engine Parity (`server/bots/botObservation.ts`, `botEngine.ts`):** Update observation & AI heuristics for every changed role, `eliminationReason`, and optional sanitized `candidateResults`.

---

## 2. Exact File Impact Assessment (`Stage E`)

| Layer | Files Likely Touched | DB / Migration Needed? |
| --- | --- | --- |
| **Shared Contracts** | `shared/types.ts` | — |
| **Game Engine** | `game/roles/roleRegistry.ts`, `game/engine/roleDistributor.ts`, `game/engine/actionResolver.ts`, `game/engine/victoryChecker.ts`, `game/narration/narratorTemplates.ts` | — |
| **Server & Bots** | `server/gameManager.ts`, `server/bots/botObservation.ts`, `server/bots/botEngine.ts` | — |
| **Persistence** | `server/persistence/repository.ts`, `server/persistence/inMemoryStore.ts`, `server/persistence/supabaseStore.ts` | **No migration** for Option A (`last_vote_summary` & `victory_summary` are `jsonb`!) or Elimination Status (`elimination_reason` exists!). **Only need `004` migration IF multi-target `executioner_target_ids uuid[]` is chosen over single active target + fallback!** |
| **Frontend UI** | `src/components/game/playerStatus.ts` (new), `src/components/game/ExecutionTallyCard.tsx` (new), `src/components/game/roleUx.ts`, `src/components/game/PlayerRosterStage.tsx`, `src/components/game/PlayerDetailOverlay.tsx`, `src/components/game/TargetSelectionOverlay.tsx`, `src/components/player/PlayerListPanel.tsx`, `src/components/player/NightActionPanel.tsx`, `src/components/voting/VotingPanel.tsx`, `src/components/roles/PrivateRoleCard.tsx`, `src/pages/GamePage.tsx` | — |
| **Tests** | Expand existing suites + add `tests/stageERoleAndVoting.test.ts`, update `tests/runAllTests.ts` | — |

---

## 3. Recommended Sequential Execution Order (`Stage E`)

1. **Step E1 — Shared Contracts & Persistence Cleanup:** `shared/types.ts` (`VoteSummaryDTO.candidateResults`, `cooldownRemainingNights`, `VictorySummary.fullRoster` cause/day, optional `executionerTargetIds`), `repository.ts` / `supabaseStore.ts` / `inMemoryStore.ts` (`deleteVotesForDay` after `EXECUTION` persistence).
2. **Step E2 — Pure Engine Fixes & Approved Role Updates:** `roleRegistry.ts`, `roleDistributor.ts`, `actionResolver.ts`, `victoryChecker.ts`, `narratorTemplates.ts` + pure engine unit tests first.
3. **Step E3 — Server State & Bot Compatibility:** `server/gameManager.ts` (fix silenced resource burn, Night 1 Truce queue, `candidateResults` construction & `lastVoteSummary` reset, `PrivateRolePayload` cooldown, `deleteVotesForDay`), `botObservation.ts`, `botEngine.ts`.
4. **Step E4 — Frontend UI (`< md` Mobile, `md+` Desktop, Shared Display):** Elimination badges (`ALIVE` / `KILLED` / `VOTED OUT`), Option A Tally card (`EXECUTION`), updated `roleUx.ts` & `PrivateRoleCard.tsx` & desktop `NightActionPanel.tsx`.
5. **Step E5 — Full Automated Simulation & Security Gate:** Full 6–20 bot simulation sweeps, Option A privacy assertions (`zero` `voterId` leaks anywhere in WS/HTTP/UI/bots/logs), audio SHA-256 checksums, `npm test`, `tsc --noEmit`, `npm run build` (`CHK-E1`).

---

## 4. Key Risks & Mitigations

| Risk | Mitigation |
| --- | --- |
| **Breaking existing `118` tests (`tests/runAllTests.ts`)** | Preserve `game/engine/stateMachine.ts` transitions; keep Option A UI strictly inside `EXECUTION` phase (`lastVoteSummary`). |
| **Audio asset mismatch (`public/audio/` `32/46` clips)** | **Do NOT add new audio keys** or modify existing MP3/audio files unless explicitly scoped separately (`AGENT 03` protected). Text narration templates handle role/vote copy cleanly using existing phase audio keys. |
| **Privacy leak via Option A sorting / weights / `public.votes`** | Enforce deterministic `votes DESC, seatIndex ASC` sort, purge `public.votes` per day after `last_vote_summary` persistence, and add explicit privacy assertions in `tests/`. |
| **Supabase production schema drift** | Zero schema migration needed if Executioner keeps `executioner_target_id` (replacement/conversion fallback). Flag clearly if human picks multi-target `uuid[]` array (`004_*.sql` migration required!). |
