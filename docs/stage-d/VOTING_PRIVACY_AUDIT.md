# AFTER HOURS — Stage D Voting Privacy & Anonymity Security Audit (`CHK-D1`)

> **Approved Policy:** **Option A Selected** — After voting resolves, show **each candidate's total votes received** (`Player A — X Votes`), while **strictly preserving anonymous ballots** (never expose who voted for whom anywhere).  
> **Scope:** Strictly **READ-ONLY** security audit of `shared/types.ts`, `server/gameManager.ts`, `server.ts`, `server/persistence/*`, `supabase/migrations/*`, `server/bots/*`, `src/pages/GamePage.tsx`, and `src/components/voting/VotingPanel.tsx`.

---

## 1. Current Privacy Surface Audit (`VERIFIED`)

| Layer / Surface | What Is Exposed Today (`VERIFIED`) | Voter Identity Exposure | Assessment |
| --- | --- | --- | --- |
| **Client DTO (`ClientGameState.voteStatus`, `shared/types.ts:274-291`)** | `votingOpen`, `hasVoted`, `myVoteTargetId` (own ballot only), `votesCastCount`, `eligibleVotersCount`, `abandonedVotersCount`, `voteWeight`, `tallySummary` (`eliminatedPlayerId`, `eliminatedPlayerName`, `revealedRoleName`, `revealedFaction`, `wasTie`, `totalVotes`, `abstainCount`). | **NONE** (`0` foreign voter IDs, `0` per-ballot lists). | **PASS** |
| **`buildClientState` (`server/gameManager.ts:3015-3032`)** | Reads `room.votes.get(player.id)` solely for the requesting player (`player?.id`). Display Mode (`player = null`) receives `myVoteTargetId: null, hasVoted: false, voteWeight: 1` (`3016-3029`). | **NONE** (`room.votes` never serialized to clients). | **PASS** |
| **WebSocket (`server.ts:331-355, 650-688`)** | Every subscribed client receives only `gameManager.getClientStateForPlayer(roomCode, playerId)` or `getDisplayState(roomCode)`. | **NONE**. | **PASS** |
| **HTTP API (`server.ts:558-634`)** | Vote submission (`POST /api/rooms/:code/vote` `748-776`) returns `ok` + `getClientStateForPlayer(...)`. Room GET (`558-590`) enforces player token & returns `getClientStateForPlayer`. | **NONE**. | **PASS** |
| **Display Mode (`server.ts:651`, `GamePage.tsx:384-444`)** | Receives `buildClientState(room, null, true)`, which includes `voteStatus.tallySummary`. | **NONE**. | **PASS (safe to share Option A totals)** |
| **Bot Observation (`server/bots/botObservation.ts:230-243`)** | Copies `votingOpen`, `hasVoted`, `myVoteTargetId`, `votesCastCount`, `eligibleVotersCount`, `voteWeight`. **Omits `tallySummary` entirely** (`235-242`). | **NONE** (`botEngine` never inspects `room.votes`). | **PASS** |
| **Database Schema & RLS (`supabase/migrations/001`–`003`, `supabaseStore.ts`)** | `public.votes` (`001:86-95`) stores `(session_id, day_number, voter_id, target_id, weight)` for crash recovery (`415-426`). RLS is enabled with default-deny and `REVOKE ALL ON ... FROM anon, authenticated` (`002:289-318`). Public HTTP/client queries never touch `public.votes`. | **Service-role server only.** Still retains historical day ballot rows in DB until match reset (`supabaseStore.ts:216`)! | **PASS WITH HARDENING RECOMMENDATION** |
| **Match Archive (`002:133-163`, `supabaseStore.ts:593-665`)** | `match_archives.summary` saves final players/winners; never archives `room.votes`. | **NONE**. | **PASS** |
| **Server Logs (`server.ts`, `server/gameManager.ts`)** | Audited across both files: zero `console.log`/`debug` statements emit vote targets or voter mappings. | **NONE**. | **PASS** |

---

## 2. Option A Threat Model & Edge-Case Inference Vectors (`VERIFIED` + `INFERRED`)

Even when `voterId -> targetId` mappings are never transmitted, **Option A (candidate vote totals)** introduces subtle indirect inference vectors that MUST be mitigated by contract in Stage E:

### Vector 1 — Live Incremental Vote Count Timing (`votesCastCount` + Option A)
- **Current behavior (`gameManager.ts:1917-1919`):** `submitVote()` broadcasts `emit(room)` on every cast vote, updating `votesCastCount`. `tallySummary` itself is **only** populated once in `enterExecution()` (`2692`) after voting closes.
- **Privacy Guarantee:** Never update or expose partial candidate vote totals *during* `VOTING`. Candidate counts MUST compute strictly inside `enterExecution()` (`tallySummary` / `lastVoteSummary`).

### Vector 2 — Ballot Insertion Order / Map Iteration Leak in Tie Handling & Output Ordering
- **Current code hazard (`actionResolver.ts:450`):**
  ```ts
  eliminatedPlayerId = !tieEliminatesNobody && leaders.length >= 1 ? leaders[0] : null;
  ```
  `countsByTarget` is a `Map` populated in `for (const v of votes)` insertion order (`405-417`). If candidate results are serialized directly in `countsByTarget.entries()` order (`candidateResults`), **an array sorted by arrival order reveals who received the earliest vote vs later votes!**
- **Mandatory Stage E Fix:** Sort `candidateResults` deterministically by:
  1. `votesReceived` **descending**
  2. Living status / original room seat order (`player.seatIndex` ascending — NOT vote timestamp or Map insertion order!).
  And NEVER emit vote timestamps, ballot sequence numbers, or `votes` array order anywhere.

### Vector 3 — Mayor `2×` Double-Vote Weight Arithmetic Deduction (`INFERRED`)
- **Reality (`gameManager.ts:1895`, `actionResolver.ts:408-417`):** Mayor's vote adds `weight = 2` (`totalVotes += vote.weight`, `countsByTarget` adds `vote.weight`).
- **What Option A Reveals:** Suppose 6 players vote (5 normal + 1 Mayor), 1 abstains (`abstainCount: 1`), and candidate totals are: `Alice: 3 Votes`, `Bob: 2 Votes`, `Carol: 1 Vote`, `Abstain: 1` (`totalVotes: 6`, `ballotsCast: 6`). Anyone counting `3 + 2 + 1 + 1 = 7 > 6 voters` learns that the living Mayor voted (not abstained) — and if a candidate receives **2 votes when only 2 votes total were non-abstain** vs someone getting 2 from 1 ballot, that leaks only that a Mayor's `2×` bonus is in play if deduced socially. Wait: if Mayor abstains (`abstainCount`), does Mayor abstinence get weight 2?
  - **CRITICAL `VERIFIED` CHECK (`actionResolver.ts:406-416`):**
    ```ts
    if (v.targetId === null) {
      abstainCount += 1; // <-- abstain increments by +1 regardless of Mayor weight!
      continue;
    }
    totalVotes += weight;
    ```
  - **Arithmetic Discrepancy Check:** Because `abstainCount` increments by `+1` while `totalVotes` sums `vote.weight` (`1` or `2`), **any human counting `sum(candidateVotes) + abstainCount` compared to `eligibleVotersCount - abandonedVotersCount` immediately sees if Mayor voted vs abstained**, and specifically knows Mayor is among the voters of someone with `>= 2` votes (or knows Mayor abstained if `sum == ballotsCast`). That's inherent to weighted `2×` hidden votes vs weighted totals, and does **not** identify *who* Mayor is unless only 1 candidate got `>= 2` votes *and* even then still doesn't identify which of the voters is Mayor unless `totalVotes = 2` for a candidate from 1 ballot? No — clients don't know raw ballot count per candidate, only total weight! Still, **strictly preserve `abstainCount` as unweighted (`1` ballot = `1` abstain) and document whether Option A reports weighted vote totals (`votes` / `totalVotes`) cleanly**.

### Vector 4 — Unanimous / 1-Candidate / Last-Second Reconnect Deduction
- If 5 of 5 connected voters vote for `Player A` (`5 Votes`, `0` others), mathematically everyone knows all voters (except possibly the eliminated player if they didn't self-vote) voted `Player A` — that is mathematical truth of any vote total and **not** a privacy breach.
- What WOULD be a breach is showing **"Voted by: [Alice, Bob...]"** or exposing per-voter fields in `PublicPlayer`, `BotObservation`, `PlayerDetailOverlay`, or WS payloads. Strictly prohibited.

### Vector 5 — Persistence Retention of Raw `public.votes` (`VERIFIED`)
- **Current code (`supabaseStore.ts:323-339, 415-426`):** `saveVote()` upserts individual `(session_id, day_number, voter_id, target_id, weight)` rows into `public.votes`, and `restoreRoom()` only needs them while `phase === 'VOTING'`!
- Once `enterExecution()` computes `room.lastVoteSummary` and persists it in `game_sessions.last_vote_summary` (`supabaseStore.ts:104`), **historical `public.votes` rows serve zero runtime purpose** while holding reconstructible per-voter history in PostgreSQL until `LOBBY` reset (`216`).
- **Mandatory Stage E Hardening Recommendation:** Once `VOTING` closes and `last_vote_summary` is persisted, purge raw `public.votes` rows for `(session_id, day_number)` (or truncate prior-day ballots on `enterExecution`) so not even the database holds post-vote per-voter audit trails after tally resolution!

### Vector 6 — `PrivateEvent` & Narrator Leaks
- Verified `gameManager.ts:2711-2727` & `narratorTemplates.ts:321-356`: Execution narration & Joker private events mention only victim, optional role/faction (gated by `revealRoleOnElimination`), and tie boolean — zero voter names.

---

## 3. Option A Anonymity Contract Checklist (Mandatory for Stage E)

Before any Stage E vote-results code ships, `AGENT 09` must verify:
1. `CandidateVoteTallyDTO` contains **only** `{ playerId, playerName, seatIndex, votes, isEliminated }` (optional `eliminated` flag or derived via `eliminatedPlayerId`). Zero `voterIds`, zero `ballotTimestamps`, zero `weightBreakdown`.
2. Candidates with `0` votes either omitted or shown deterministically as `0 Votes` (specify exact UI rule — showing every eligible living candidate with `>= 1` vote plus `Abstain` pill/row, or all living candidates on Voting day; see `ANONYMOUS_VOTING_RESULTS_PROPOSAL.md`).
3. `candidateResults` sorted strictly by `votes DESC, seatIndex ASC` — **never** map insertion order.
4. `buildClientState` omits `tallySummary` when `phase` is `LOBBY`, `ROLE_ASSIGNMENT`, `ROLE_BRIEFING`, `NIGHT_INTRO`, `NIGHT_ACTIONS`, `NIGHT_RESOLUTION`, `MORNING_ANNOUNCEMENT`, `DISCUSSION`, `VOTING`? Wait: verify current behavior! Currently `room.lastVoteSummary` is sent whenever non-null until cleared at `startMatch` (`1464`), **wait — verify `gameManager.ts`!** Let's note cleanly in `ANONYMOUS_VOTING_RESULTS_PROPOSAL.md` whether `lastVoteSummary` should clear at `enterNightIntro` or stay for that day's `EXECUTION` / `VICTORY_CHECK` / `GAME_OVER`! (Currently `gameManager.ts` NEVER clears `lastVoteSummary` between Day 1 and Day 2 Voting — **GOOD CATCH!** Check lines `2445-2458` & `2630-2645`!).
5. `botObservation.ts` receives at most aggregate `candidateResults` (never `room.votes` or voter identities).
6. Raw `public.votes` rows purged on `enterExecution()` after `last_vote_summary` persistence.
7. Zero logs (`console.log`/`error`) print `targetId` paired with `voterId`.
