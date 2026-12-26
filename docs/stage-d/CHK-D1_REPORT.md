# AFTER HOURS — Stage D Executive Report (`CHK-D1`)

> **Stage:** **Stage D — Role Architecture Audit, Gameplay Discrepancies & Design Proposals (`CHK-D1`)**  
> **Execution Mode:** **STRICTLY READ-ONLY AUDIT & PROPOSAL ONLY.** Zero source code, test, database, config, CSS, image, or audio files were modified.  
> **Approved Voting Model:** **OPTION A SELECTED** (Candidate vote totals displayed after voting resolves; voter identities remain 100% anonymous).

---

## 1. Executive Verdict

AFTER HOURS has a solid, server-authoritative phase engine, complete backend elimination-cause tracking (`night_attack` / `day_vote` / `bodyguard_sacrifice`), and strong ballot anonymity isolation in `buildClientState`. However, the Stage D audit uncovered **four critical live defects (`Executioner` completely unreachable + dead-win bug; `Silencer` burning blocked actors' limited charges/cooldowns; `Psychic` 100% redundant under default `revealRoleOnElimination: true`; and `Accomplice` passive/dead-copy drift)**, plus clear UI gaps hiding `KILLED` vs `VOTED OUT` status and discarding per-candidate totals (`countsByTarget`) that Option A requires.

**Recommendation:** **HOLD Stage E implementation until the human operator resolves the explicit Stage D approval questions in Section 12 below.**

---

## 2. Read-Only Boundary & Baseline Verification (`VERIFIED`)

- **Modified Source / Runtime Files:** **0** (`src/`, `game/`, `server/`, `server.ts`, `shared/`, `tests/`, `public/`, `supabase/`, `package.json`, `vite.config.ts` untouched).
- **Stage D Deliverables Created:** 9 audit/proposal documents under `docs/stage-d/` + synchronized `docs/coding-loop/` ledgers.
- **Verified Baseline Toolchain:** `npm test` (`118/118` test suites passing), `npm run lint` (`tsc --noEmit`: `0` errors), audio SHA-256 baseline (`32/32` MP3 files intact).
- **Real Device / Live Production Supabase Check:** **NOT RUN** (headless container, `.git/` absent).

---

## 3. Role Architecture Audit Summary (`docs/stage-d/ROLE_ARCHITECTURE_AUDIT.md`)

- **15 Total Roles (`VERIFIED`):** `4` Imposters (`assassin`, `manipulator`, `silencer`, `accomplice`), `8` Crew (`detective`, `sheriff`, `doctor`, `bodyguard`, `tracker`, `psychic`, `mayor`, `crew_member`), `3` Independents (`joker`, `survivor`, `executioner`).
- **Pre-Game Composition Reality (`VERIFIED`):** `CreateRoomPage`, `LobbyPage`, `HostSettingsDrawer`, and `server/gameManager.ts:945-948, 1426` enforce `getBalancedRoleCounts(playerCount)` (`BALANCED_ROLE_COMPOSITIONS[6..20]`) exclusively. `ROLE_PRESETS` is unused dead data.
- **Standout Findings:**
  - **Working cleanly:** `Detective`, `Tracker`, `Doctor` (minor UX polish needed), `Manipulator`, `Joker`, `Crew Member` (Instinct Card).
  - **Broken / Needing Fix or Redesign:** `Executioner` (`0%` live spawn, missing `p.isAlive` win guard, no night-death fallback), `Psychic` (redundant under default role reveal), `Accomplice` (zero ability + false promotion text + `17–20` lock), `Bodyguard` (charge wasted on miss & silence), `Silencer` (burns victim charges/cooldown), `Sheriff` (DTO omits cooldown outside `NIGHT_ACTIONS`), `Mayor` (`15, 17–20` passive `2×`), `Survivor` (`12+` passive vest play), `Assassin` (Night 1 queue friction on desktop).

---

## 4. Gameplay Discrepancies Summary (`docs/stage-d/GAMEPLAY_DISCREPANCIES.md`)

| ID | Summary (`VERIFIED`) |
| --- | --- |
| **A** | `maybePromoteAssassin` & `leadershipPriority` are dead code; `victoryChecker.ts:105-108` ends game immediately on Assassin death while `PrivateRoleCard.tsx:47-51` still tells Imposters they are eligible for promotion. |
| **B** | `buildNightQueue` queues Assassin on Night 1 (`gameManager.ts:2092`) despite `actionResolver.ts:174-181` blocking Night 1 kills (`First Night Truce`); desktop `NightActionPanel.tsx` still lets Assassin select & submit a doomed kill. |
| **C** | Doctor `lastProtectedTargetId` works server-side and in `TargetSelectionOverlay`, but `PrivateRoleCard.tsx` never names the locked player and Doctor gets no confirmation when a save blocks an attack. |
| **D** | `PrivateRolePayload` omits `cooldownRemainingNights`/`lastUsedNight`, breaking Sheriff status clarity outside `NIGHT_ACTIONS`. Silenced Sheriff ALSO erroneously gets penalized with cooldown (`gameManager.ts:2541`). |
| **E** | **Critical Bug (`gameManager.ts:2510-2546`):** Silenced players have their `usesRemaining`, `lastUsedNight`, `lastProtectedTargetId`, and `instinctCardUsed` committed even though Step 3 (`actionResolver.ts:183`) blocked their ability! Desktop `NightActionPanel` lacks Silencer ally warning; `silencedThisNight` populates *after* night (`2549`), reflecting previous night during day phases. |
| **F** | Bodyguard's `usesPerMatch: 1` burns unconditionally on any night guard — including missed guesses, Doctor overrides, and Silencer blocks. |
| **G** | Psychic (`dead_any` faction check, `usesPerMatch: 1`) reveals info that default `revealRoleOnElimination: true` already broadcasts publicly (`gameManager.ts:2559, 2676`). |
| **H** | Executioner is absent from all live compositions, can win while dead (`victoryChecker.ts:61-76`), has zero night-death fallback, and schema supports only 1 target ID. |
| **I** | `ROLE_PRESETS[15,20]` disagree with `BALANCED_ROLE_COMPOSITIONS[15,20]`; Independents count in `aliveOthers` (`victoryChecker.ts:113`); Night 1 Truce + Instant Assassin Loss heavily compress early Imposter play at `6–7` players. |
| **J** | `ClientGameState.activePrompt` (`shared/types.ts:345`, `gameManager.ts:2909`) holds max 1 prompt per phase (`nightQueue.find`). |

---

## 5. Persistent Player Elimination Status (`docs/stage-d/PLAYER_ELIMINATION_STATUS_PROPOSAL.md`)

- **Verified Backend Readiness:** `PublicPlayer.eliminationReason` (`night_attack` | `day_vote` | `bodyguard_sacrifice`) and `eliminatedDay` already exist in `shared/types.ts`, `server/gameManager.ts`, and Supabase `players` table (`002_persistence_and_archive.sql`).
- **Stage E Proposal:** Map `night_attack` & `bodyguard_sacrifice` -> **`KILLED`** (crimson badge; detail overlay distinguishes sacrifice), `day_vote` -> **`VOTED OUT`** (amber badge), alive -> **`ALIVE`**, keeping disconnect/abandonment strictly orthogonal, respecting `revealRoleOnElimination: false`, and adding cause/day to `VictorySummary.fullRoster`.

---

## 6. Anonymous Post-Voting Results — Option A (`docs/stage-d/ANONYMOUS_VOTING_RESULTS_PROPOSAL.md`)

- **Server Derivation:** Reuse `tallyVotes().countsByTarget` (`actionResolver.ts:399-464`) to emit `VoteSummaryDTO.candidateResults` (`votes >= 1`, sorted deterministically by `votes DESC, seatIndex ASC`) alongside `abstainCount`.
- **Stale Summary Fix (`VERIFIED`):** Clear `room.lastVoteSummary = null` when advancing from `VICTORY_CHECK` into `NIGHT_INTRO` (`gameManager.ts:2750-2759`).
- **Presentation:** Render directly inside existing `EXECUTION` phase (`12s` default; evaluate `12s` vs `15s`) on mobile Stage view, desktop `VotingPanel.tsx`, and Shared Display Mode — zero new state machine phase or DB migration required (`last_vote_summary` is already `jsonb`).

---

## 7. Voting Privacy & Anonymity Audit (`docs/stage-d/VOTING_PRIVACY_AUDIT.md`)

- **Current Isolation:** Zero voter-to-target exposure in WS, HTTP, Display Mode, `BotObservation`, or logs.
- **Stage E Option A Guardrails:**
  1. Compute `candidateResults` **only** when `VOTING` closes (`enterExecution()`), never mid-vote.
  2. Sort deterministically by `votes DESC, seatIndex ASC` — **never** by vote arrival / Map insertion order.
  3. **Hardening (`supabaseStore.ts`):** Purge raw `public.votes` rows for `(session_id, day_number)` immediately once `last_vote_summary` is persisted on `enterExecution()`.
  4. Document Mayor `2×` weighted sum arithmetic explicitly (`Votes` label, never `Voters`).

---

## 8. Role Expansion Verdicts (`docs/stage-d/ROLE_EXPANSION_PROPOSALS.md`)

- **Recommend (`Stage E`):**
  - **Engine/UX Fixes:** Silenced resource-burn bug, Assassin Night 1 non-queueing/clarity, Sheriff `cooldownRemainingNights` DTO, Doctor `lastProtectedTargetName` in `PrivateRoleCard` + optional save notice.
  - **Accomplice:** Add **Night Recon** (`2–3 uses/match` active check on living non-Imposter: active role vs ordinary guest) + fix stale promotion text + enter earlier (`12–14+`).
  - **Psychic:** Replace faction-only check with **Spirit Trace** (`2 uses/match`, `dead_any` -> reveals whether any Imposter visited the fallen guest before their demise; works with role reveal `On` or `Off`).
  - **Executioner Redesign (before enabling):** Add `p.isAlive` win guard + chosen night-death fallback (Joker conversion or mark reassignment / sequential marks).
- **Needs Further Design Choice (`Human Gate`):**
  - **Assassin Promotion vs Instant Crew Win** (`maybePromoteAssassin` vs instant Crew victory).
  - **Bodyguard** (consume `usesPerMatch: 1` only on actual intercept vs 2 guards/match).
  - **Executioner Target Model** (Single active mark + Joker conversion vs replacement mark vs `2`-target model requiring DB `uuid[]` migration).
  - **Mayor** (Keep passive `2×` vote at earlier counts vs add 1-use active ability) & **Silencer** (bar consecutive self-same target silence or allow).
- **Retain / Minor Polish Only (`Reject Major Changes`):** Detective, Manipulator, Tracker, Joker, Survivor (`2` vests), Crew Member (fix silence + inspect `vote_echo`).

---

## 9. Bot Compatibility Readiness (`docs/stage-d/BOT_COMPATIBILITY_AUDIT.md`)

- **Verified:** `botObservation.ts` and `botEngine.ts` have zero cheating/privacy leaks today and ignore `lastVoteSummary`.
- **Stage E Mandates:** Pass `eliminationReason` / `eliminatedDay` cleanly to `BotPublicPlayerView`; implement `botEngine` logic for Accomplice's new ability, Psychic's redesigned ability, Mayor caution, and Executioner fallback/multi-target rules; run 100+ simulated all-bot balance sweeps across `6–20` players.

---

## 10. Stage E Implementation Blueprint & Risks (`docs/stage-d/STAGE_D_IMPLEMENTATION_PLAN.md`)

- **DB Migrations:** **Zero migration** required for Elimination Status (`elimination_reason` exists), Option A (`last_vote_summary` `jsonb` exists), Accomplice/Psychic/Sheriff DTOs (`usesRemaining` / `lastUsedNight` exist). **DB Migration `004` required ONLY if Executioner switches to `executioner_target_ids uuid[]`.**
- **Audio Assets:** Zero MP3 modifications required (`32/32` preserved).
- **Timeline:** 5 clean Stage E steps (`Contracts -> Engine -> Server & Bots -> UI -> Simulation & Verification`).

---

## 11. Complete Inventory of Documentation Produced

| File | Purpose |
| --- | --- |
| `docs/stage-d/ROLE_ARCHITECTURE_AUDIT.md` | Full 15-role audit across 16 criteria + classification matrix |
| `docs/stage-d/GAMEPLAY_DISCREPANCIES.md` | Evidence-backed analysis of Discrepancies `A`–`J` + newly found bugs |
| `docs/stage-d/PLAYER_ELIMINATION_STATUS_PROPOSAL.md` | Persistent `ALIVE` / `KILLED` / `VOTED OUT` status architecture & UI spec |
| `docs/stage-d/ANONYMOUS_VOTING_RESULTS_PROPOSAL.md` | Option A candidate vote tally contract, scenarios, timing, & cleanup |
| `docs/stage-d/VOTING_PRIVACY_AUDIT.md` | End-to-end ballot anonymity audit & Stage E security guardrails |
| `docs/stage-d/ROLE_EXPANSION_PROPOSALS.md` | Concrete role verdicts (`Recommend` / `Reject` / `Further Design`) |
| `docs/stage-d/BOT_COMPATIBILITY_AUDIT.md` | Bot engine readiness & AI simulation plan for Stage E |
| `docs/stage-d/STAGE_D_IMPLEMENTATION_PLAN.md` | Concrete file-by-file Stage E execution & migration blueprint |
| `docs/stage-d/CHK-D1_REPORT.md` | Executive `CHK-D1` report & human approval gate |
| `docs/coding-loop/*` | Synchronized `STATE`, `TASK_BOARD`, `CHECKPOINTS`, `DECISION_LOG`, `REGRESSION_LEDGER`, `FILE_OWNERSHIP` |

---

## 12. Human Decisions Required Before Stage E Begins (`APPROVAL GATE`)

Please confirm or select options for each item before authorizing **Stage E**:

1. **Elimination Status UI (`ALIVE` / `KILLED` / `VOTED OUT`):** Approve showing `KILLED` (covering night kill & sacrifice with detail in overlay), `VOTED OUT`, and updating `VictorySummary.fullRoster`?
2. **Option A Voting Results Timing & Cleanup:** Approve rendering `candidateResults` directly inside the existing **`EXECUTION`** phase (`12s` current vs bump to **`15s`**?) + purging raw `public.votes` rows once `EXECUTION` starts?
3. **Critical Bug Fixes (`Silencer`, `Sheriff`, `Assassin Night 1`, `Doctor`):** Approve:
   - Preventing `Silencer` from draining silenced targets' limited charges/cooldowns/Instinct Cards?
   - Adding `cooldownRemainingNights` to `PrivateRolePayload`?
   - Removing Assassin from interactive `nightQueue` on Night 1 (`First Night Truce` clarity)?
   - Showing `lastProtectedTargetName` in Doctor's `PrivateRoleCard` *(plus optional private save confirmation if Doctor blocks a kill — Yes/No?)*?
4. **Assassin Promotion vs Instant Crew Win (`Discrepancy A`):**
   - **(Option 4A — Recommended for speed):** Keep **Instant Crew Win when Assassin dies**, and remove misleading dead promotion copy (`PrivateRoleCard` / unused `maybePromoteAssassin`).
   - **(Option 4B):** Enable **Imposter Helper Promotion** (`Manipulator → Silencer → Accomplice`) so Imposters fight on after losing Assassin.
5. **Accomplice Expansion:** Approve **Night Recon (`2–3 uses/match`, reveals whether target holds an active power vs ordinary guest)** and earlier balanced table entry (`12–14+`)?
6. **Psychic Redesign:** Approve **Spirit Trace (`2 uses/match`, `dead_any` — reveals whether an Imposter visited that fallen player before their death, working with role reveal On or Off)** and earlier entry?
7. **Bodyguard Charge & Silencer Repeat Guard:**
   - **Bodyguard:** Consume single charge **only when intercepting an attack** *(recommended)* OR grant `2` active guards/match?
   - **Silencer:** Add `noConsecutiveRepeat: true` (cannot silence same player 2 nights in a row) OR keep unrestricted?
8. **Executioner Redesign (before re-enabling into live play):**
   - Enforce **`p.isAlive === true`** (`no posthumous win`) — *Yes/No?*
   - **Mark Night-Death Fallback & Target Count:** **(8A)** Single mark + convert to **Joker** on night death *(no DB schema migration)*, **(8B)** Single mark + reassign replacement Crew mark once on night death *(no DB schema migration)*, or **(8C)** Multi-target (`2` marks, win if `1` voted out OR sequential `2/2`, requires DB migration `004`)?
9. **Mayor & Survivor:** Keep Mayor passive `2×` (available starting ~`11–14` players) + Survivor `2` vests with clearer feedback, OR add an active ability to Mayor?
10. **Authorize Stage E?** Explicitly reply with your selections and authorize **Stage E implementation**.
