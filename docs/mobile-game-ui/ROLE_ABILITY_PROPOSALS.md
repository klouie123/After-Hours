# AFTER HOURS — Role Ability Design Assessment & Proposals (HYBRID Scope)

> **Stage:** Proposal Only — **NO implementation authorized.**  
> **Date:** 2026-12-25  
> **Warning:** Every new ability below is **`PROPOSED`** and **NOT playtest-balanced or verified**. Do NOT finalize charge counts, cooldowns, or tuning numbers without separate human approval and simulation/playtest verification.  
> **Scope Principle:** **HYBRID** — preserve roles that already play well, refine friction/redundancy, expand only roles that feel genuinely passive/incomplete, and **never** invent abilities just to fill empty skill slots.

---

## 1. Summary Disposition Matrix

| # | Role | Faction | Existing Ability Type | Complete Today? | Disposition | Rationale (Summary) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **Assassin** | Imposter | Reusable Active | Yes (with N1 clarity gap) | **REFINE** | Add explicit Night 1 Truce UI state & copy; keep core kill untouched |
| 2 | **Manipulator** | Imposter | Reusable Active | Mostly | **REFINE** | Keep core inversion; optionally add private confirmation without leaking investigator ID |
| 3 | **Silencer** | Imposter | Reusable Active | Mostly | **REFINE** | Keep core block; clarify silent/no-feedback tradeoff vs. optional minor cue |
| 4 | **Accomplice** | Imposter | Passive Only | **No** (no night agency) | **EXPAND** | Concealed operative reads clean to Sheriff, yet has zero interactive decisions after dark |
| 5 | **Detective** | Crew | Reusable Active | Yes | **PRESERVE** | Crisp core deduction loop; already well-balanced |
| 6 | **Sheriff** | Crew | Reusable Active (Cooldown) | Yes (with UI gap) | **REFINE** | Expose cooldown status clearly in `PrivateRolePayload` & Skill Deck |
| 7 | **Doctor** | Crew | Reusable Active (No Repeat) | Yes | **PRESERVE** | Iconic risk/reward protection; surface `lastProtectedTargetId` cleanly in Skill Deck |
| 8 | **Bodyguard** | Crew | Limited-Use Active (1) | **Partially** (feels punishing) | **REFINE** | Evaluate whether charge should only be spent on intercept, or keep 1-use + clear risk copy |
| 9 | **Tracker** | Crew | Reusable Active | Yes | **PRESERVE** | Distinct hallway-watch loop; keep separated from Detective/Observation |
| 10 | **Psychic** | Crew | Limited-Use Active (1, Dead) | **No** (redundant when role reveal is ON!) | **EXPAND / INVESTIGATE** | Under default `revealRoleOnElimination: true`, faction-only clue on dead players adds almost no new info |
| 11 | **Mayor** | Crew | Passive Only (`voteWeight: 2`) | **Partially** (no active moment) | **REFINE / EXPAND** | Strong daytime passive; optional conditional daytime reveal or tie-break cue without bloating night phase |
| 12 | **Guest** | Crew | Limited-Use Active (Instinct Card) | Yes | **PRESERVE** | Random single-use Instinct Card already gives Guests meaningful tactical agency |
| 13 | **Joker** | Independent | Passive Win Condition | **Partially** (social-only) | **PRESERVE / REFINE** | Classic social deception works well without forcing a night card; optional subtle bait note |
| 14 | **Survivor** | Independent | Passive Win Condition | **No** (passive waiting) | **EXPAND** | Currently zero active agency; classic Survivor shines with limited self-protection |
| 15 | **Executioner** | Independent | Passive Assigned Target | **No** (unreachable + dead-end) | **INVESTIGATE / REFINE** | Add target badge on voting/roster UI, decide `p.isAlive` rule, decide fallback if mark dies at night, and evaluate preset inclusion |

---

## 2. Detailed Role-by-Role Assessment (`VERIFIED` Current vs. `PROPOSED` Concepts)

### 1. Assassin — `REFINE`
- **Current Strength:** Clear team leadership, sole faction kill, strong Imposter-chat coordination, clean friendly-fire protection.
- **Current Limitation:** Night 1 `First Night Truce` blocks the kill after the player already picks a target, and copy does not mention it.
- **Additional Ability Needed?** No.
- **`PROPOSED` Refinement:** Surface **Night 1 Truce** lock badge on the Assassin's `Final Verdict` skill card during Night 1 (clearly stating kill unlocks Night 2 — **requires server alignment or explicit `disabledReason`**), while leaving Night 2+ unchanged.
- **Counterplay / Balance / Leak Risk:** Zero balance change; improves comprehension and prevents wasted Night 1 bluffing confusion. **Complexity:** Low.

### 2. Manipulator — `REFINE`
- **Current Strength:** High skill ceiling (self-frame, ally-frame, town-frame); creates doubt around Detective/Sheriff/Tracker.
- **Current Limitation:** No feedback makes it hard to tell if a frame ever mattered; feels slightly opaque to newer players.
- **Additional Ability Needed?** No second active slot needed.
- **`PROPOSED` Refinement (Optional, Needs Approval):** Show a subtle **"Trail Set"** confirmation state inside Private Notes (strictly confirming *your* action ran, **never** revealing whether an investigator visited the target). Avoid revealing investigator presence to prevent information leaks.
- **Counterplay / Balance / Leak Risk:** Preserves counterplay (Silencer blocks, Detective catches frame over time). Zero power inflation if no visitor info is leaked. **Complexity:** Low.

### 3. Silencer — `REFINE`
- **Current Strength:** Disrupts key investigators/protectors; high synergy with Assassin.
- **Current Limitation:** Like Manipulator, lacks feedback on whether the silence landed vs. was wasted on a passive role. Also allows accidentally silencing an Imposter ally without warning.
- **Additional Ability Needed?** No.
- **`PROPOSED` Refinement:** Non-blocking UI **Imposter Ally** warning on target selection (matching `VotingPanel` behavior); keep accidental ally-silencing possible if intentional. Optional: keep zero "target had an action" feedback so Silencer cannot act as a free role scanner.
- **Counterplay / Balance / Leak Risk:** Preserves balance; zero role-leak risk. **Complexity:** Low.

### 4. Accomplice — `EXPAND`
- **Current Strength:** Reads Clean to Sheriff, participates in Imposter chat, helps steer daytime voting.
- **Current Limitation:** Zero active ability (`actsAtNight: false`) — feels flat on a card-based mobile game when every other Imposter gets a nightly card play.
- **Additional Ability Needed?** Yes — **one** thematic, low-lethality sabotage/intel card.
- **`PROPOSED` Ability (Pick at most ONE if approved):**
  - *Option A — Limited-Use Active (`PROPOSED`):* **"Cover Story"** — Select 1 living Imposter ally (or self) to appear **Clean** to **Detective** as well as Sheriff for that night (limited charges — exact count `TBD`).
  - *Option B — Conditional Active (`PROPOSED`):* **"Clean Break"** — Triggers only after an Imposter is eliminated; gain a 1-time private clue revealing whether any living Crew member holds an *investigative* role (not who/exact role).
- **Counterplay:** Tracker detects visits; limited charges prevent permanent Detective negation; Manipulator + Cover Story cannot stack unfairly if limited.
- **Balance & Leak Risk:** High sensitivity — Option A weakens Detective sharply in 17–20 player games where Accomplice appears. **Requires simulation/playtest before approval.**
- **Complexity:** Medium (requires `actsAtNight` / resolution step + tests).

### 5. Detective — `PRESERVE`
- **Current Strength:** Core Crew anchor, every-night meaningful choice, clean counterplay via Manipulator & Silencer.
- **Current Limitation:** None structurally; Manipulator inversion keeps Detective honest.
- **Additional Ability Needed?** No.
- **Disposition:** **`PRESERVE`** unchanged. Present `Night Inquiry` as a crisp draggable/tap-selectable **Reusable Active** card.

### 6. Sheriff — `REFINE`
- **Current Strength:** Distinct every-other-night cadence and catches Joker as suspicious while missing Accomplice.
- **Current Limitation:** `lastUsedNight` is not exposed in `PrivateRolePayload`, so on recharge nights the player simply sees no prompt with no explanation.
- **Additional Ability Needed?** No.
- **`PROPOSED` Refinement:** Expose neutral `cooldownRemainingNights` (or `nextAvailableNight`) on `PrivateRolePayload` so the Skill Deck displays `Suspicion Check` in a clear **Recharging** locked card state instead of vanishing.
- **Counterplay / Balance / Leak Risk:** Zero balance impact; purely UX clarity. **Complexity:** Low.

### 7. Doctor — `PRESERVE`
- **Current Strength:** Classic tension with `noConsecutiveRepeat: true` and self-heal option.
- **Current Limitation:** `lastProtectedTargetId` is sent by the server but not shown cleanly on the player/skill card UI, and Doctor gets no confirmation when a save occurred.
- **Additional Ability Needed?** No.
- **Disposition:** **`PRESERVE`** gameplay mechanics. (UI shell displays a **"Guarded Last Night — Locked"** badge on the previous ward's compact player card using existing `lastProtectedTargetId`.)

### 8. Bodyguard — `REFINE`
- **Current Strength:** Dramatic high-stakes intercept; survives when Doctor heals them.
- **Current Limitation:** Spending its **only** charge on a quiet night (`server/gameManager.ts:2538-2540`) leaves Bodyguard completely inert for the rest of the match — feels punishing in 12–20 player matches.
- **Additional Ability Needed?** Not a new ability; refine charge semantics **if approved**.
- **`PROPOSED` Refinement:**
  - *Option A:* Keep `usesPerMatch: 1`, **but** only consume the charge when an attack is **actually intercepted** (still vulnerable to Silencer while guarding).
  - *Option B:* Keep current consume-on-use rule if tests/balance prefer high risk, and clearly display *"Charge is consumed even if unattacked"* on the card.
- **Counterplay & Balance Risk:** Option A significantly buffs Crew survival in mid-size games (9–16 players), effectively becoming a repeatable "wait for Assassin" shield until hit. Needs careful approval before changing! **Complexity:** Low–Medium.

### 9. Tracker — `PRESERVE`
- **Current Strength:** Strong deduction foil to visits without exposing exact targets/roles; unaffected by Accomplice's Sheriff mask.
- **Current Limitation:** Doesn't detect Instinct Card actions (consistent with hallway visits), lightly tested (`10` hits).
- **Additional Ability Needed?** No.
- **Disposition:** **`PRESERVE`** unchanged; add regression tests.

### 10. Psychic — `EXPAND / INVESTIGATE`
- **Current Strength:** Only role interacting with eliminated players; immune to Manipulator.
- **Current Limitation:** **Major verified redundancy** — when `revealRoleOnElimination: true` (the default!), everyone **already sees** the eliminated player's exact role and faction publicly. Psychic's `Lingering Echo` then spends a 1-time charge just to re-tell their faction!
- **Additional Ability Needed?** Yes — **only if** `revealRoleOnElimination: true` remains default.
- **`PROPOSED` Ability Concepts (Pick ONE if approved):**
  - *Option A — Replace Clue Content:* `Lingering Echo` reveals **one non-identifying trace** about the dead player's final night (e.g., *"Were they visited by more than one guest?"* or *"Did an Imposter act upon them directly?"* — never naming the killer directly).
  - *Option B — Reusable Echo (`TBD`):* Let Psychic sense one residual clue on **each** newly eliminated player when role reveal is OFF, or inspect 1 dead player's **last visited status** (did they act before dying?).
- **Counterplay & Balance Risk:** Must **never** directly output the Assassin's name (would break Crew/Imposter balance immediately). **Complexity:** Medium.

### 11. Mayor — `REFINE / EXPAND`
- **Current Strength:** Clean, impactful passive (`voteWeight: 2`); high political leverage.
- **Current Limitation:** Zero active skill moment; only sees a single sentence in `VotingPanel`.
- **Additional Ability Needed?** Optional daytime-only decision; **do not** force a night ability onto Mayor.
- **`PROPOSED` Concept (Optional):**
  - Display `Decisive Ballot (2×)` as a crisp **Passive / Daytime Status** card in the Skill Deck.
  - *Optional Conditional Daytime Active (`PROPOSED`):* **"Declare Office"** — Once per match during `DISCUSSION`/`VOTING`, publicly reveal as Mayor to verify your double vote (risks immediate Assassin targeting next night!).
- **Counterplay & Balance Risk:** Publicly revealing invites Assassin kill; strongly favors Crew coordination late-game if Assassin is narrowed down. **Complexity:** Low–Medium.

### 12. Guest (`crew_member`) — `PRESERVE`
- **Current Strength:** Random single-use Instinct Cards (`last_witness`, `self_defense`, `observation`, `anonymous_tip`) already give vanilla Guests exciting, varied decisions.
- **Current Limitation:** None structurally; clarify on `Observation` whether Instinct Cards intentionally trigger "activity."
- **Additional Ability Needed?** No.
- **Disposition:** **`PRESERVE`** unchanged. Render the dealt Instinct Card as a draggable/tap-selectable **Limited-Use** card (or no-target **Self/Confirm** card for `self_defense` / `last_witness`).

### 13. Joker — `PRESERVE / REFINE`
- **Current Strength:** Iconic risk-reward bluff role; Sheriff suspicion synergy is clever.
- **Current Limitation:** Zero night buttons — intentional for a pure social-deception role.
- **Additional Ability Needed?** No — do **not** invent a fake night card just to fill slots.
- **`PROPOSED` Refinement:** Show a non-draggable **Objective Card** (`Last Laugh: Be Voted Out by Day`) in the Skill Deck with a concise reminder *"Night kills do not count"* and subtle daytime-suspicion tips. **Complexity:** UI-only (Low).

### 14. Survivor — `EXPAND`
- **Current Strength:** Simple, tense independent win condition.
- **Current Limitation:** Purely passive (`actsAtNight: false`, zero abilities). Players assigned Survivor have no interactive moments at night and feel disconnected from the card-game UI.
- **Additional Ability Needed?** Yes — **one** classic, limited-use self-preservation card.
- **`PROPOSED` Ability:**
  - **"Lock the Door"** (*Limited-Use Self Active, `TBD` charges — commonly 1–2 in genre; final number requires approval!*): During `NIGHT_ACTIONS`, protect **yourself only** from tonight's Assassin strike (blocked if Silenced; `requiresTarget: false`, confirms self-shield).
- **Counterplay:** Assassin can bait out shields or target later; Silencer blocks it; Crew may distrust a Survivor claiming shields.
- **Balance & Leak Risk:** Low–Moderate; can slightly delay Imposter parity by 1 night if Survivor is attacked while shielded. Needs playtest verification. **Complexity:** Low–Medium (reuses `protectedPlayerIds` pattern in `actionResolver.ts`).

### 15. Executioner — `INVESTIGATE / REFINE`
- **Current Strength:** Deep social manipulation loop tied to a secret Crew mark.
- **Current Limitation:** (1) Unreachable in all default presets/auto-balance (`6–20`), (2) no fallback or notification if mark dies at night, (3) `victoryChecker.ts` lacks `p.isAlive` guard, (4) mark isn't visually badged in `PlayerListPanel`/`VotingPanel`.
- **Additional Ability Needed?** No new night kill/attack ability needed; clarify lifecycle rules first.
- **`PROPOSED` Decisions for Human Approval:**
  1. Keep `p.isAlive` required or allow posthumous Executioner win?
  2. If marked target dies at night, convert Executioner to **Joker** (or **Survivor**) OR explicitly notify `"Contract Failed"`?
  3. Show private **Marked Target** badge on `PlayerRosterStage` & `VotingPanel` (strictly to Executioner only, matching Imposter Ally pattern!).
  4. Decide whether Executioner should enter balanced compositions (e.g., 13–20 player pools) or remain custom-only.
- **Complexity:** Low (UI mark badge) to Medium (night-death fallback + presets).

---

## 3. Reusable vs. Limited-Use vs. Passive vs. Conditional Summary

| Category | Existing (`VERIFIED`) | `PROPOSED` Candidates |
| --- | --- | --- |
| **Reusable Active** | Assassin, Manipulator, Silencer, Detective, Sheriff (`cooldownNights: 1`), Doctor (`noConsecutiveRepeat`), Tracker | None newly added (avoids night clutter) |
| **Limited-Use Active** | Bodyguard (`1`), Psychic (`1`, dead-only), Guest Instinct Cards (`1`) | Accomplice *Cover Story* (`TBD`), Survivor *Lock the Door* (`TBD`), Bodyguard refund-on-miss evaluation |
| **Passive Indicator** | Accomplice (*Alibi*), Mayor (*Decisive Ballot 2×*), Imposter Ally Roster | Sheriff *Recharging* badge, Doctor *Last Guarded* lock, Assassin *Night 1 Truce* badge |
| **Conditional Active** | Psychic (only when dead players exist), Sheriff (only off cooldown) | Accomplice *Clean Break* (alt option after ally death), Mayor *Declare Office* (optional daytime reveal) |
| **Objective / Info Card** | Win conditions, Executioner *Marked Name*, Private Notes | Joker *Last Laugh* objective card, Survivor *Stay Alive* objective card, Executioner *Marked Name* tracker |

> **Critical Reminder:** None of the `PROPOSED` abilities above have been implemented, simulated, or balanced.
