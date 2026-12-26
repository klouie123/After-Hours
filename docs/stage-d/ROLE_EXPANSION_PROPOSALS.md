# AFTER HOURS — Stage D Role Expansion & Balance Proposals (`CHK-D1`)

> **Human Decision Gate:** Stage D makes **recommendations only** — zero role mechanics have been altered. Each proposal is labeled **Recommend for Stage E**, **Reject**, or **Needs Further Design**, and cross-references `docs/mobile-game-ui/ROLE_ABILITY_AUDIT.md`, `ROLE_ABILITY_PROPOSALS.md`, verified server engine (`game/`, `server/`), and Stage D Discrepancies `A`–`J`.

---

## 1. Priority Proposals Requested for Stage D

### 1.1 Accomplice (`accomplice` — Imposter, currently `17–20` players passive helper)
- **Current Problem (`VERIFIED`):** Passive zero-ability role (`actsAtNight: false`, `skillCardSpec.maxPhaseActions: 0`), omitted below `17` players, paired with stale `PrivateRoleCard.tsx:47-51` text falsely claiming Assassin promotion eligibility.
- **Evaluated Options:**
  1. *Night Scout / Intel Check (`2–3` uses/match or `cooldownNights: 1`):* Accomplice inspects a living non-Imposter (`alive_other`) at night to learn whether that guest holds a protective/investigative power (`Key Role` vs `Ordinary Guest` — or exact role) to help Assassin pick targets instead of blind guesses or hitting Doctor/Bodyguard traps.
  2. *Sabotage / Frame (`2` uses):* Duplicate Manipulator? (Redundant with `manipulator`).
  3. *False Alibi (`self`/`ally` passive mask):* Appears Innocent to Sheriff/Detective? (Steals Manipulator's counterplay niche and removes deduction counterplay).
- **Verdict: `RECOMMEND FOR STAGE E` — Active Night Ability: *Intel Scout / Sabotage Recon* (`2 uses/match`, `cooldownNights: 0` or `unlimited`? `2 uses` or `cooldownNights: 1`):**
  - Specifically, **"Night Recon" (`2–3` uses/match, non-visiting or visiting):** Inspect a living non-Imposter at night to discover whether they carry an **Active Night Power** (Investigator/Protector/Tracker) or **No Active Night Power** (or exact role, shared privately with Accomplice — who coordinates via Imposter chat).
  - **Also (`Discrepancy A`):** Remove dead *"Promotion: Eligible to succeed the Assassin"* copy unless promotion is explicitly re-enabled, AND consider introducing Accomplice at **`12–20` or `14–20` players** (e.g., swapping into selected 3–4 Imposter compositions) so players actually experience the role!

### 1.2 Psychic (`psychic` — Crew, currently `16–20` players 1-use `dead_any` faction check)
- **Current Problem (`VERIFIED`):** Strictly useless (`Discrepancy G`) in default lobbies (`revealRoleOnElimination: true`) because eliminated players' roles & factions are already announced publicly. Only enters at `16–20` players.
- **Evaluated Options:**
  1. *Seance / Last Visitor Echo (on `dead_any` OR living):* Learn how many active night visitors targeted a dead player on their final night / or whether an eliminated Crew ally was visited by an Imposter (`Shadow Echo`).
  2. *Post-Mortem Whisper / Alignment + Visitor Faction Check (`usesPerMatch: 2`, `dead_any` or `alive_other`):* Inspect an eliminated player to learn **1 living player's clue** (e.g., *"An Imposter visited them the night they fell"* — or pick one of the dead player's final night visitors/non-visitors, OR *"Murdered by Imposter strike vs Execution"* when hidden).
  3. *Aura Resonance on Living Guests (`cooldownNights: 1`, `alive_other`, `usesPerMatch: 2`):* Sense whether a living guest's aura leans **Faction-Aligned (Crew)** vs **Deceptive/Independent (`Imposter` or `Independent`)** — or *"Had contact with an Imposter tonight"* (`Seance`), **OR** upgrade `dead_any` into **Spirit Trace (`2 uses/match`)**: Target any eliminated player to reveal **one factual trace from the night they died** (e.g., *"Someone from the Imposter faction visited <DeadName> on Night X"* OR *"No Imposter visited <DeadName> at night"* — works **100% identically whether `revealRoleOnElimination` is `true` OR `false`**!).
- **Verdict: `RECOMMEND FOR STAGE E` — Spirit Trace (`usesPerMatch: 2`, `dead_any`):**
  - Wait until at least 1 night/day death has occurred, then target any dead guest to learn whether any Imposter visited them on their final night (or for Day-voted guests, whether an Imposter visited them the night before). Gives Psychic genuine deductive utility in **both** `revealRoleOnElimination: true` and `false` games without duplicating Detective/Tracker! Plus enter Psychic earlier (e.g., `11–13+` or `13–20`).

### 1.3 Survivor (`survivor` — Independent, currently `12–13, 15–20` with `2` Bulletproof Vests)
- **Current Problem (`INFERRED`):** Very low interaction once vests are spent or hoarded; passive "hide and abstain" optimal loop creates unengaging play.
- **Evaluated Options:**
  1. Keep `2` vests + add small social/night flexibility (e.g., `2` vests + **1× Quiet Vigil (`self_only` or passive vest feedback)**: notifies Survivor if a vest actually blocked an Assassin strike — already emits `'A Narrow Escape'` in `actionResolver.ts:230`!).
  2. Add a 2nd card? Overloads an already fair Independent role (`victoryChecker.ts:79-85`). Note that **Option A voting results** + **`KILLED` / `VOTED OUT`** badges already give Survivor sharper tactical cues on *when* to spend their 2nd vest!
  3. Revisit vest count (`2` vests in a 3–5 night game covers 40–66% of nights, which is well-balanced; `3` vests makes Survivor nearly unkillable at night).
- **Verdict: `NEEDS ONLY LIGHT POLISH (Keep Core Vests)` (`Recommend Minor Adjustment`):** Retain `usesPerMatch: 2` vests, keep `actsAtNight: true`, fix `PrivateRoleCard` & `roleUx` to show clear remaining-vest count (`2 -> 1 -> 0`) + confirmation history if a vest deflected a kill (`PrivateEvent`), and ensure `BALANCED_ROLE_COMPOSITIONS` avoids giving Survivor unfair late-game stalemate bias.

### 1.4 Mayor (`mayor` — Crew, currently `15, 17–20` passive `2×` vote weight)
- **Current Problem (`VERIFIED` + Option A Interaction):** Zero active ability; hidden `2×` vote interacts cleanly *except* Option A weighted totals subtly signal when a living Mayor voted (`totalVotes > ballotsCast`).
- **Evaluated Options:**
  1. **Option M1 — Keep Passive Hidden `2×` + Add 1-Use *"Executive Veto / Pardon"* or *"Call Tie / Reveal"**:*Wait — *"Pardon / Veto"* during `EXECUTION` requires an extra sub-phase or live interruption inside `12s EXECUTION`, complicating `stateMachine.ts` invariants!
  2. **Option M2 — 1-Use *"Campaign / Double Ballot"* vs *"Public Decree"* (`VOTING` or `NIGHT_ACTIONS`):** Instead of passive every-day `2×` leaking Mayor's presence via arithmetic on Day 1, OR keeping hidden `2×` and adding a **1-Use *"Civic Immunity / Safe Conduct"***? No, Doctor protects. What about **1-Use *"Reveal Mayoral Seal"* (During `DISCUSSION` or `VOTING`)** which publicly reveals Mayor to gain **`3×` Vote Weight** once, OR keep **`2×` Passive Vote Weight** cleanly as designed in `gameManager.ts:1895`?
  3. Check current codebase simplicity: passive `2×` vote works cleanly, zero state machine risk, `VotingPanel` & `SkillDeck` already display `"2x Vote Weight"`. Only pain point is entering exclusively at `15, 17–20`.
- **Verdict: `NEEDS FURTHER DESIGN / OPTIONAL LOW-RISK ENHANCEMENT`:**
  - **Baseline Safe Path:** Keep `2×` passive vote weight (works seamlessly with Option A when labeled `"Votes"`), expand availability into **`11–14+`** player rooms so players actually see Mayor outside huge lobbies, and tune Mayor **bot** caution.
  - **Optional Active Card (only if desired):** 1-use Daytime **"Call Decree / Pardon Tie"** or keep Mayor intentionally simple as the pure Daytime Voting anchor alongside Detective/Doctor/Tracker night anchors.

### 1.5 Executioner (`executioner` — Independent, currently **0% spawn rate**, broken dead-win & single-target only)
- **Current Problem (`VERIFIED` Discrepancy H):**
  - Spawn rate `0%` in all presets & balanced compositions.
  - Missing `p.isAlive` check (`victoryChecker.ts:61-76`) lets dead Executioner still win.
  - Zero fallback if mark dies at night (`victim` dies to Assassin/Bodyguard -> Executioner permanently helpless).
  - User specifically asked Stage D to evaluate **multi-target objectives & clear lifecycle rules**.
- **Evaluated Proposals for Stage E:**
  1. **Target Structure — Option E1 (Multi-Target Contract, e.g., `2` Assigned Marks, Win if `1` (OR `2`?) Eliminated) vs Option E2 (1 Active Mark + Automatic Backup/Replacement or Conversion on Night Death):**
     - **Option E1a (`2` Targets, Vote Out `1` of `2`):** Too easy! Convincing the table to vote out either of 2 people (especially in Option A where players watch bandwagons) gives Executioner ~2× Joker's odds without Joker's personal risk.
     - **Option E1b (`2` Targets, Must Vote Out BOTH `2/2`):** Extremely hard in 6–10 player matches that end in 2–4 days! Target 2 may die at night before Day 3!
     - **Option E2 (Recommended — Single Active Primary Target + Replacement Mark Fallback OR Joker Conversion):**
       - Start with **1 primary target** (non-self, preferring non-Assassin Crew `roleDistributor.ts:75`).
       - **Bug Fix:** Require **`p.isAlive === true`** when target is voted out (`victoryChecker.ts:61-76`) — dead Executioners do not collect contracts!
       - **Night-Death Fallback (Choose A or B for Human Approval):**
         - **Sub-option E2-A (Contract Reassignment):** If Executioner's living target is killed at night (`night_attack`/`bodyguard_sacrifice`), reassign to another living eligible non-Assassin Crew (or any non-self living guest) with a **Private Event `"Contract Reassigned"`**; if `< 2` eligible targets remain or no safe target exists, convert to **Joker** (`roleId: 'joker'`)!
         - **Sub-option E2-B (Classic Fallen-Mark Conversion):** If target is killed at night, Executioner immediately converts into **Joker** (`roleId = 'joker'`, Private Event `"Target Fallen — Objective Shifted: Now win by getting yourself voted out"`). Zero multi-target DB migrations needed, zero unfair snowball, proven social deduction classic!
  2. **Should Multi-Target Objectives (`executionerTargetIds[]`) Be Implemented?**
     - If human specifically wants **multi-target** (e.g., *"Eliminate Target A, OR survive until Target B is voted out"* / *"1 target at 6–11 players, 2 targets (any 1? or sequential contract?) at 12–20 players"*): **Sequential Contract (1 active mark -> backup mark on night death, up to max 1–2 shifts)** is far cleaner and requires minimal UI overload compared to juggling 2–3 simultaneous marks in a fast 120s discussion! Wait — what if human specifically wants **2 visible targets where getting at least 1 (or N) voted out wins**? Document both clearly in the Decision Gate so human can pick cleanly!
- **Verdict: `RECOMMEND REDESIGN BEFORE ENABLING`** (Do NOT add to `BALANCED_ROLE_COMPOSITIONS` until `p.isAlive` guard + night-death fallback + DB/UI alignment are approved for Stage E!).

---

## 2. Other 10 Roles — Stage D Verdicts

| Role | Verdict | Rationale & Proposed Tweaks (`Stage E`) |
| --- | --- | --- |
| **Assassin** (`Imposter`) | **Keep Core · Fix UI/Truce (`Recommend`)** | Remove Assassin from Night 1 `nightQueue` (`nightNumber === 1` server truce notice only, no wasted targeting loop on desktop/mobile); settle Dead Promotion vs Instant Crew Win copy (`PrivateRoleCard.tsx:47-51`). |
| **Manipulator** (`Imposter`) | **Keep Core (`No Major Change`)** | Distinct counterplay vs Detective & Sheriff. Ensure copy notes Tracker/Psychic immunity honestly. |
| **Silencer** (`Imposter`) | **Fix Engine Bug + Polish (`Recommend`)** | Fix `gameManager.ts:2510-2546` so silenced targets do **NOT** lose `usesRemaining`, `cooldownNights`, `lastProtectedTargetId`, or `instinctCardUsed`. Decide whether consecutive-night same-target silence lock should be barred (`noConsecutiveRepeat: true`?) to prevent perma-stunlocking Doctor/Detective in endgame. Add ally caution to desktop `NightActionPanel`. |
| **Detective** (`Crew`) | **Keep Core (`Reject Changes`)** | Balanced flagship investigator. |
| **Sheriff** (`Crew`) | **Expose Cooldown DTO (`Recommend`)** | Keep mechanics intact; add `cooldownRemainingNights` to `PrivateRolePayload` (`shared/types.ts`) so UI displays accurate recharge state in every phase (`Discrepancy D`). |
| **Doctor** (`Crew`) | **Keep Core · Minor UX Polish (`Recommend`)** | Show `lastProtectedTargetName` inside `PrivateRoleCard`; optionally notify Doctor with a private `"Shield Held"` event when protection blocks an attack? *(Wait: careful — does Doctor knowing an attack hit confirm target isn't Assassin? Actually Doctor only protects living allies/self; knowing a save happened confirms who Assassin tried to kill was non-Imposter! Ask human gate!)* |
| **Bodyguard** (`Crew`) | **Needs Design Choice (`Conditional vs Unconditional Charge`)** | Fix silence burn first! Ask human whether Bodyguard should consume their 1 charge **only when an attack is actually intercepted** (or receive `usesPerMatch: 2` if consumed on guard). |
| **Tracker** (`Crew`) | **Keep Core (`No Change`)** | Clean, well-balanced info role; consider slightly earlier entry (`9+` instead of `10+` optional). |
| **Crew Member** (`Crew`) | **Keep · Fix Silence + `vote_echo` Check (`Recommend`)** | Fix silence burning `instinctCardUsed`; verify/upgrade `vote_echo` (`actionResolver.ts:338-347`) if desired so it reports an anonymized real vote pattern (e.g., *"X votes landed on the top suspect yesterday"* rather than relying on `lastNightClueFallback`). |
| **Joker** (`Independent`) | **Keep Core (`Reject Changes`)** | Balanced, high-drama role that benefits directly from Option A vote totals. |

---

## 3. Balance & Distribution Observations (`6–20` Players, `Discrepancy I`)

1. **Unify `ROLE_PRESETS` vs `BALANCED_ROLE_COMPOSITIONS`:** `ROLE_PRESETS` is unused dead reference data drifting from `BALANCED_ROLE_COMPOSITIONS` at `15` and `20` players. Stage E should either remove unused `ROLE_PRESETS` or synchronize them strictly with `getBalancedRoleCounts`.
2. **Assassin Promotion vs Instant Crew Win Policy (`Discrepancy A`):**
   - Today (`victoryChecker.ts:105-108`), killing Assassin wins instantly for Crew even in a `17`-player match where `Manipulator`, `Silencer`, and `Accomplice` are all alive! Combined with Night 1 Truce, Imposters have a steep survival bottleneck around Assassin.
   - **Ask Human Gate:** Keep current **Instant Crew Win on Assassin death** (fast, decisive rounds, matches current Narrator audio clips) **OR** activate `maybePromoteAssassin` (`Manipulator -> Silencer -> Accomplice`) cleanly in Stage E?
3. **Updated Independent Rotation (`6–20`):** Once Executioner is repaired, `BALANCED_ROLE_COMPOSITIONS` can rotate `joker`, `survivor`, and `executioner` cleanly (or let `10–20` mix two Independents) and adjust `Psychic` / `Accomplice` thresholds so players encounter them in typical `8–14` player lobbies rather than only `16–20`.
