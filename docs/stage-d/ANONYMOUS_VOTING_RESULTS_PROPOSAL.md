# AFTER HOURS — Anonymous Post-Voting Results Proposal (Option A Selected)

> **Human Decision Locked In:** **OPTION A SELECTED** — After voting resolves, display **each candidate's total votes received** (`Player A — 5 Votes`, `Abstain — 2`), while **strictly preserving anonymous ballots** (never expose who voted for whom).  
> **Scope:** Authoritative Stage E design across `shared/types.ts`, `game/engine/actionResolver.ts`, `server/gameManager.ts`, `src/pages/GamePage.tsx`, `src/components/voting/`, and Display Mode.

---

## 1. Current Gap & Data Reuse (`VERIFIED`)

1. `tallyVotes()` (`game/engine/actionResolver.ts:399-464`) **already computes `countsByTarget: Map<string, number>`** summing `vote.weight` (`1` normal, `2` Mayor) for every candidate receiving at least 1 vote.
2. `enterExecution()` (`server/gameManager.ts:2657-2700`) **discards `countsByTarget`** and writes only `eliminatedPlayerId`, `eliminatedPlayerName`, `revealedRoleName`, `revealedFaction`, `wasTie`, `totalVotes`, and `abstainCount` into `room.lastVoteSummary`.
3. `VotingPanel.tsx` (`93-125`) & `GamePage.tsx` show only the eliminated outcome banner during `EXECUTION` — **zero per-candidate vote totals are shown today.**
4. Also discovered (`VERIFIED`): `room.lastVoteSummary` (`gameManager.ts:2692`) is **never cleared** when transitioning to Day `N+1` (`checkVictoryAfterExecution` `2750-2759`), meaning Day 1's tally remains cached on `VoteStatusDTO.tallySummary` throughout Night 2 and Day 2 Voting!

---

## 2. Proposed Stage E Data Contract (`PROPOSED`)

### 2.1 `CandidateVoteResultDTO` & Extended `VoteSummaryDTO` (`shared/types.ts`)

```ts
export interface CandidateVoteResultDTO {
  playerId: string;
  playerName: string;
  avatar: AvatarId;        // Optional convenience for pixel emblem rendering
  seatIndex: number;       // Deterministic tie-break key (NEVER ballot timestamp)
  votes: number;           // Total weighted votes received (e.g. 5)
  isEliminated: boolean;   // True only for the single eliminated player (false on tie/no elimination)
}

export interface VoteSummaryDTO {
  dayNumber: number;       // Explicit day clarity so stale day summaries cannot misrender
  eliminatedPlayerId: string | null;
  eliminatedPlayerName: string | null;
  revealedRoleName?: string;
  revealedFaction?: Faction;
  wasTie: boolean;
  totalVotes: number;
  abstainCount: number;
  candidateResults: CandidateVoteResultDTO[]; // Strictly ordered: votes DESC, seatIndex ASC
}
```

### 2.2 Which Candidates Appear in `candidateResults`? (`Design Choice`)
- **Recommended Rule (`Votes > 0`, deterministic sort):**
  Include every living eligible candidate who received **`votes >= 1`**, sorted by **`votes DESC, seatIndex ASC`**, paired with an explicit summary row/pill for **`Abstained: X`** (`abstainCount`).
  - *Why not all 20 players including `0 Votes`?* At `15–20` players on a `320x568`–`390x844` mobile screen, listing 18 rows of `0 Votes` causes severe vertical scrolling or truncation during a timed execution window. Showing only candidates who actually drew votes (`1–5` players typically) + `Abstain: X` keeps the entire breakdown readable above the fold on every mobile viewport!
  - *(Fallback note: When everyone abstains (`candidateResults.length === 0`), show crisp empty-state `"No votes cast against any guest — Abstained: X"`.)*

### 2.3 Lifecycle & Cleanup (`Fixes Stale `lastVoteSummary` Bug`)
- Populated **only** inside `enterExecution()` (`server/gameManager.ts:2692`) once voting locks.
- Remains present during `EXECUTION`, `VICTORY_CHECK`, and `GAME_OVER` (if the game ended right after Day vote).
- Cleared cleanly (`room.lastVoteSummary = null`) inside `checkVictoryAfterExecution()` when advancing into `NIGHT_INTRO` (`gameManager.ts:2750-2759`) and on `startMatch` / `restartLobby`.

---

## 3. Comprehensive Scenario Walkthrough (All 11 Edge Cases)

| Scenario | Server Output (`candidateResults` & Outcome) | Presented UI (`EXECUTION` Card) |
| --- | --- | --- |
| **1. Normal Elimination (Clear Winner)** | e.g., `[Alice: 5 (eliminated), Bob: 2, Carol: 1]`, `abstainCount: 1`, `wasTie: false` | Headline: `Alice Voted Out` (plus role if revealed) · Sorted tally list: `Alice — 5 Votes` (highlighted), `Bob — 2 Votes`, `Carol — 1 Vote` + `Abstain — 1` |
| **2. Tie Vote (`wasTie: true`, `tieEliminatesNobody: true`)** | e.g., `[Alice: 3 (isEliminated: false), Bob: 3 (false), Carol: 1 (false)]`, `eliminatedPlayerId: null` | Headline: `Tie Vote — Nobody Eliminated` · Sorted tally clearly explains *why* it tied (`Alice — 3 Votes`, `Bob — 3 Votes`, `Carol — 1 Vote`) |
| **3. Tie Eliminates Nobody (`0` vs `Abstain` plurality)** | Suppose `Alice: 2`, `Abstain: 5` (`abstainCount: 5 > totalVotes: 2`? Wait: **CHECK CURRENT RULE!** In `actionResolver.ts:435-456`, abstains are ignored for elimination threshold unless everyone abstains! `Alice` IS eliminated with `2` votes even if `5` abstain!). | Tally transparently shows `Alice — 2 Votes (Voted Out)` alongside `Abstained — 5`, eliminating player confusion about why 2 votes still executed someone! *(Wait: check in Stage D/E if hosts want plurality-over-abstain — document separately as optional rule check!)* |
| **4. Unanimous Abstain (`totalVotes === 0`)** | `candidateResults: []`, `eliminatedPlayerId: null`, `wasTie: false`, `abstainCount: 8` | `Council Abstained — Nobody Voted Out` · `Abstain — 8` |
| **5. Joker Wins via Day Vote** | `Alice (Joker) — 4 Votes (isEliminated: true)`; `independentWinners` updated in `enterExecution` (`2703`) | Shows normal candidate vote counts + Joker's private `Last Laugh Achieved` toast; zero leaked roles if hidden (`revealRoleOnElimination: false`) unless Joker wins at `GAME_OVER` |
| **6. Assassin Voted Out (Immediate Crew Win)** | `enterExecution()` populates `lastVoteSummary` (`candidateResults` incl. Assassin) -> **12s `EXECUTION` phase runs BEFORE `VICTORY_CHECK -> GAME_OVER`** (`gameManager.ts:2648-2748`) | Option A tally screen IS seen for the full `EXECUTION` window before `GAME_OVER` triggers! |
| **7. Survivor Voted Out** | `victim.isAlive = false`, `eliminationReason = 'day_vote'`, `candidateResults` records exact votes | Listed as `Voted Out`; `Survivor` cannot win at `GAME_OVER` |
| **8. Executioner Mark Voted Out** | `victim` receives majority votes, `executionerTargetId` matches | Option A shows vote totals; Executioner (if alive!) scores win; if **tie** spares the mark, tally shows how close Executioner came! |
| **9. Disconnected / Abandoned Voters** | `abandonedVoterIds` excluded (`gameManager.ts:1942-1969`), `eligibleVotersCount` reflects living eligible players | Vote tally sums cast votes (`candidateResults` + `abstainCount`) honestly; abandoned players never contribute fake votes |
| **10. Bots in Match** | Bots submit normal votes (`botEngine.ts:243-347`) recorded in `room.votes` and aggregated identically to humans | Identical anonymous Option A breakdown; zero special tagging of bot votes |
| **11. Reconnect / Page Refresh During `EXECUTION`** | `last_vote_summary` jsonb in Supabase `game_sessions` stores full `VoteSummaryDTO` including `candidateResults` (`supabaseStore.ts:104, 520`) | Reconnecting player or reloaded server immediately receives identical `candidateResults`! (Zero schema migration needed — `last_vote_summary` is `jsonb`!) |

---

## 4. Mayor `2×` Weight Display Policy (`PROPOSED`)

- Because `tallyVotes()` already adds `vote.weight` (`1` or `2`) into `countsByTarget` and `totalVotes`, Option A totals **must reflect actual decisive ballot counts** (`Player A — 5 Votes` when 4 regular + 1 Mayor vote against Player A), otherwise showing `"4"` while `Player A (4)` loses to `Player B (2 regular + 1 Mayor = 3 regular? 4 actual)` would contradict who was eliminated!
- **Copy clarity:** Render `"Votes"` (never `"Voters"`), e.g., `5 Votes`, so weighted totals remain truthful without exposing who holds the Mayor seat.

---

## 5. Presentation Timing & UI Integration (`PROPOSED`)

1. **Where It Lives — Inside Existing `EXECUTION` Phase (`12s` default, `roleRegistry.ts:716`):**
   - **Recommendation:** Do **NOT** invent a new state-machine phase between `VOTING` and `EXECUTION` (`game/engine/stateMachine.ts` invariants stay untouched!). Instead, render the **Post-Voting Tally Card** directly during `EXECUTION` on **mobile Stage view**, **desktop `VotingPanel`/Execution panel**, and **Shared Display Mode (`isDisplayMode`)**.
   - **Duration Check:** Currently `executionDurationSec` is `12` seconds (`roleRegistry.ts:716`). With `12s` to read both narrator announcement and `candidateResults` (especially in `15–20` player games), **`12s`–`15s` is ideal** (recommend testing `12s` vs bumping `executionDurationSec: 12 -> 15` as a clean Stage E config consideration).
   - **Pause / Reconnect:** Uses existing `state.phaseDeadlineAt` and `useServerCountdown` — automatically pauses, resumes, and reconciles cleanly via `D-01`.
2. **Mobile Layout Integration (`Stage E`):**
   - During `EXECUTION` on `< md`, `SkillDeck` has no active cards (`phase !== 'NIGHT_ACTIONS' && phase !== 'VOTING'`), leaving clean stage room inside the `h-[100dvh]` Story pane right below `FixedNarratorStage` to display the **Midnight Pixel Vote Tally Card** (`scroll-safe` internally if `> 6` candidates received votes, zero document scroll!).
   - `VotingPanel.tsx` (`md+` desktop) already renders a `tallySummary` card when `phase === 'EXECUTION'` (`93-125`) — upgrade that exact block to render `candidateResults` rows cleanly!
   - `GamePage.tsx` Shared Display Mode (`384-444`): add a clean `EXECUTION` Vote Tally panel when `state.phase === 'EXECUTION' && state.voteStatus.tallySummary` so everyone watching a TV/shared screen sees Option A vote counts cleanly!
