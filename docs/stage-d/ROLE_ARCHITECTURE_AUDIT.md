# AFTER HOURS — Stage D Role Architecture Audit (`CHK-D1`)

> **Epistemic Tags:** `VERIFIED` (directly observed in code / test inventory), `INFERRED` (derived directly from verified mechanics), `PROPOSED` (recommended Stage E update — not implemented), `UNKNOWN` (requires live human playtesting).  
> **Scope:** Strictly **READ-ONLY** audit of all 15 roles across `game/roles/roleRegistry.ts`, `game/engine/roleDistributor.ts`, `game/engine/actionResolver.ts`, `game/engine/victoryChecker.ts`, `game/engine/stateMachine.ts`, `server/gameManager.ts`, `server/bots/*`, `src/components/game/roleUx.ts`, `src/components/roles/PrivateRoleCard.tsx`, and `tests/`.

---

## 1. Global Architecture Overview (`VERIFIED`)

1. **Live Role Registry (`game/roles/roleRegistry.ts:10-374`):** Defines **15 roles**:
   - **Imposter (`4`):** `assassin`, `manipulator`, `silencer`, `accomplice`.
   - **Crew (`8`):** `detective`, `sheriff`, `doctor`, `bodyguard`, `tracker`, `psychic`, `mayor`, `crew_member`.
   - **Independent (`3`):** `joker`, `survivor`, `executioner`.
2. **Pre-Game Role Selection Reality (`VERIFIED`):**
   - `ROLE_PRESETS` (`game/roles/roleRegistry.ts:376-477`) defines preset buckets (`6, 8, 10, 12, 15, 20`), whereas `BALANCED_ROLE_COMPOSITIONS` (`482-660`) defines exact per-count tables for `6..20`.
   - **Critical Finding:** Neither `CreateRoomPage.tsx`, `LobbyPage.tsx`, nor `HostSettingsDrawer.tsx` lets the host choose a preset or custom role mix; all three call `getBalancedRoleCounts(count)` (`roleRegistry.ts:682-686`). Moreover, `server/gameManager.ts:945-948` and `1426` ignore client-submitted `roleCounts` and strictly enforce `getBalancedRoleCounts(players.size)`.
   - Consequently, **only roles present in `BALANCED_ROLE_COMPOSITIONS[6..20]` ever appear in live matches** (`executioner` appears in **0** presets and **0** balanced compositions — completely unreachable in production gameplay today).
3. **Turn & Phase Structure (`game/engine/stateMachine.ts:4-20`):**
   - `LOBBY → ROLE_ASSIGNMENT (6s) → ROLE_BRIEFING (20s or all ready) → NIGHT_INTRO (15s) → NIGHT_ACTIONS (30s / early close when all active actors confirm or skip) → NIGHT_RESOLUTION (5s) → MORNING_ANNOUNCEMENT (15s) → VICTORY_CHECK → DISCUSSION (120s default, skip-vote supported) → VOTING (untimed until all connected non-abandoned living players vote or host force-advances) → EXECUTION (12s) → VICTORY_CHECK → GAME_OVER | NIGHT_INTRO`.
4. **Action Engine & Validation (`game/engine/actionResolver.ts:18-396`, `server/gameManager.ts:1767-1870, 2086-2131, 2497-2571`):**
   - **Queueing:** `buildNightQueue` creates at most **one** `NightPromptInternal` per living player (`2086-2131`). Active night roles check `def.actsAtNight`, `usesRemaining`, and `cooldownNights`; `crew_member` receives a 1-time `'instinct_card'` (`allowInstinctCards && !rec.instinctCardUsed`).
   - **Resolution Order (`actionResolver.ts:133-376`):**
     1. Take latest submission per `(actorId, actionType)` preserving earlier valid actions if tampered later (`71-112`).
     2. Gather `silencedPlayerIds` (`silencer` targets `135-145`) and `manipulatedPlayerIds` (`manipulator` targets `147-156`) + mark visits (`visitedByPlayer`).
     3. Validate each non-skipped action; emit `'Blocked by Shadows'` if actor is in `silencedPlayerIds` (`183-193`); reject `assassin` on `nightNumber === 1` with `'First Night Truce'` (`174-181`).
     4. Gather `protectedPlayerIds` (`doctor` + `survivor` `195-210`) and `guardedTargetByBodyguard` (`bodyguard` `212-220`).
     5. Resolve `assassin` kill (`222-254`): Doctor / Survivor vest (`isTargetProtected`) blocks first (`'A Narrow Escape'`); otherwise Bodyguard intercepts (`bodyguard_sacrifice`, dies unless Bodyguard itself is protected by Doctor); otherwise target dies (`night_attack`).
     6. Resolve information roles (`detective`, `sheriff`, `tracker`, `psychic`) and `instinct_card` (`256-360`). Only `detective` and `sheriff` read `manipulatedPlayerIds`; `tracker` and `psychic` ignore Manipulation.
   - **Commit Bug (`VERIFIED`, `server/gameManager.ts:2510-2546`):** After `resolveNight()`, `gameManager.ts` loops over `currentNightActions` and consumes `usesRemaining`, `lastUsedNight`, `lastProtectedTargetId`, and `instinctCardUsed` **without skipping players in `resolution.silencedPlayerIds`**. Thus Silencer currently burns Bodyguard/Psychic/Crew 1-time charges and puts Sheriff on cooldown even though their night action was blocked!
5. **Victory Hierarchy (`game/engine/victoryChecker.ts:22-177`):**
   - Step 1: Independent instant / tracked checks: `joker` (`votedOutPlayerId === p.id`), `executioner` (`votedOutPlayerId === rec.executionerTargetId`, currently **missing `p.isAlive` guard!**), `survivor` (`p.isAlive` evaluated at `GAME_OVER`).
   - Step 2 (`105-108`): `hasAnyAssassin && aliveAssassinCount === 0` → immediate **Crew victory** (`dead` legacy `maybePromoteAssassin` in `roleDistributor.ts:83-120` is never called).
   - Step 3 (`110-120`): `aliveImposters === 0` → Crew victory; `aliveImposters >= aliveOthers` (where `aliveOthers` counts **both Crew and living Independents**) → Imposter victory.

---

## 2. Comprehensive 15-Role Audit

> Legend for columns & sections: Every claim is backed by `roleRegistry.ts`, `actionResolver.ts`, `victoryChecker.ts`, `gameManager.ts`, `roleUx.ts`, `PrivateRoleCard.tsx`, and test file counts (`grep -rl "<roleId>" tests/ | wc -l`).

### 2.1 Master Classification Matrix (`VERIFIED` + `INFERRED` Balance Assessment)

| Role | Faction | Night / Passive | Limits / Restrictions (`VERIFIED`) | Balanced Presence (`6–20`) | Test Coverage (`tests/` files) | Audit Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| **Assassin** | Imposter | Active (`NIGHT_ACTIONS`, `alive_other`, non-Imposter) | Night 1 Truce (`actionResolver.ts:174`); instant Crew loss on death (`victoryChecker.ts:105`) | `6–20` (`1×` every count) | `10` files | **Keep Core · Fix UI/Truce UX** (Needs clean Night 1 non-submittable UX / decide on Promotion vs Instant-Win) |
| **Manipulator** | Imposter | Active (`NIGHT_ACTIONS`, `alive_other`) | Unlimited uses; inverts Detective & Sheriff only | `8–9, 11–20` (`1×`) | `5` files | **Keep & Polish** (Clarify Detective/Sheriff vs Tracker/Psychic scope; check Manipulator vs Accomplice parity) |
| **Silencer** | Imposter | Active (`NIGHT_ACTIONS`, `alive_other`) | Unlimited; blocks actor at Step 3 (`actionResolver.ts:183`); non-blocking ally caution in mobile UI | `10, 12–20` (`1×`) | `6` files | **Fix Engine Bug · Polish** (Fix charge/cooldown burn on silenced target + decide on self-targeting allies / morning feedback) |
| **Accomplice** | Imposter | **None (`actsAtNight: false`)** | No night ability; pure helper; dead `leadershipPriority: 4` (`roleRegistry.ts:96`) | `17–20` only (`1×`) | `2` files (`roleRegistry` / generic) | **Needs Expansion** (Too passive; only enters at `17–20`; zero unique gameplay loop) |
| **Detective** | Crew | Active (`NIGHT_ACTIONS`, `alive_other`) | Unlimited; exact role & faction; corruptible by Manipulator | `6–20` (`1×`) | `9` files | **Strong Core — Keep** (Balanced by Manipulator false readings) |
| **Sheriff** | Crew | Active (`NIGHT_ACTIONS`, `alive_other`) | `cooldownNights: 1` (every other night); Imposter vs Not Imposter; corruptible; DTO omits cooldown (`PrivateRolePayload`) | `8–20` (`1×`) | `4` files | **Keep · Expose DTO Cooldown** (Add `cooldownRemainingNights` to `PrivateRolePayload` so UI never guesses outside Night) |
| **Doctor** | Crew | Active (`NIGHT_ACTIONS`, `alive_any`) | `noConsecutiveRepeat: true`; blocks Assassin; protects Bodyguard if targeted/intercepted | `6–20` (`1×`) | `9` files | **Keep · Fix Private Feedback** (Show `lastProtectedTargetName` in `PrivateRoleCard`; optional save confirmation feedback) |
| **Bodyguard** | Crew | Active (`NIGHT_ACTIONS`, `alive_other`) | `usesPerMatch: 1`; sacrifices in target's place unless Doctor/Vest protects ward or Doctor protects Bodyguard | `7–20` (`1×`) | `4` files | **Needs Clarity / Rebalance** (Unconditional charge burn on miss & silence; clarify conditional vs expendable guard) |
| **Tracker** | Crew | Active (`NIGHT_ACTIONS`, `alive_other`) | Unlimited; sees whether target visited someone (`visitedByPlayer`); immune to Manipulator | `10–20` (`1×`) | `2` files | **Strong / Underrated — Keep** (Works cleanly; arguably deserves earlier entry or subtle feedback check vs passive visits) |
| **Psychic** | Crew | Active (`NIGHT_ACTIONS`, `dead_any`) | `usesPerMatch: 1`; reveals `faction` only of an eliminated player | `16–20` (`1×`) | `2` files | **Needs Redesign / Buff** (Strictly redundant whenever `revealRoleOnElimination: true` [default]!) |
| **Mayor** | Crew | **None (`actsAtNight: false`)** | Passive `voteWeight: 2` (`gameManager.ts:1895`); `skillCardSpec.maxPhaseActions: 0` | `15, 17–20` (`1×`) | `3` files | **Needs Active/UX Decision** (Zero night action; check Option A weight interaction + optional active ability) |
| **Crew Member** | Crew | Instinct Card (`NIGHT_ACTIONS` once/match) | 1-time `instinct_card` (`vote_echo` / `anonymous_tip`); suppressed if `!allowInstinctCards` | `6–20` (`1–7×`) | `9` files | **Keep & Polish** (Fix Silencer burning Instinct Card; verify `anonymous_tip` & `vote_echo` clarity) |
| **Joker** | Independent | **None (`actsAtNight: false`)** | Must be voted out in `DAY` (`victoryChecker.ts:36`); `abandoned` bots never abstain-lock, humans play socially | `6–11, 14–20` (`1×`) | `5` files | **Keep Core · Watch Tie & Result Screen** (Option A results make near-miss Joker chaos much clearer) |
| **Survivor** | Independent | Active (`NIGHT_ACTIONS`, `self_only`) | `usesPerMatch: 2` vests; wins ONLY if `p.isAlive` at `GAME_OVER`; counts toward `aliveOthers` (`113`) | `12–13, 15–20` (`1×`) | `2` files | **Needs Polish / Mid-Game Agency** (Passive after 2 vests; low stakes in early nights; inspect night/day engagement) |
| **Executioner** | Independent | **None (`actsAtNight: false`)** | Single `executionerTargetId` (`roleDistributor.ts:75`); **0 appearances in presets/balanced tables**; no night-death fallback; no `p.isAlive` check! | **NONE (`0` live matches!)** | `3` files | **Broken / Unreachable — Redesign** (Fix reachability, `p.isAlive`, night-death fallback, & single vs multi-target design) |

---

### 2.2 Detailed Role-by-Role Inspection (`16` Audit Dimensions)

#### 1. Assassin (`assassin` — Imposter Leader)
- **Registry (`roleRegistry.ts:12-33`):** `actsAtNight: true`, `targetRequirement: 'alive_other'`, `usesPerMatch: undefined`, `cooldownNights: undefined`, `leadershipPriority: 1`.
- **Execution (`actionResolver.ts:170-182, 222-254`):** Rejects friendly-fire on Imposters (`170-173`, also rejected `400` in `submitNightAction:1807-1816`). Enforces **First Night Truce** on `nightNumber === 1` (`174-181`), resolving with private event `"First Night Truce"`. Otherwise kills target unless `isTargetProtected` (Doctor/Survivor vest) or intercepted by Bodyguard.
- **Victory & Promotion (`victoryChecker.ts:105-108`):** Death ends match immediately (`Crew wins`). `leadershipPriority: 1` and `maybePromoteAssassin` (`roleDistributor.ts:83-120`) are unused.
- **Client UX (`roleUx.ts:60-64, 136-141`, `TargetSelectionOverlay.tsx:221-223`, `NightActionPanel.tsx`):** Mobile `TargetSelectionOverlay` locks all non-allies on Night 1 (`Ally · Locked`), **yet still lets Assassin stay in the `nightQueue` and submit `skip: false` on desktop `NightActionPanel` (`gameManager.ts:2092`)**, and `SkillDeck` still renders the interactive card with Night 1 truce subtext.
- **Edge Cases & Bot Support:** `botEngine.ts:96-114` explicitly skips Night 1 for Assassin (`actedNight = nightNumber === 1 ? true : ...` -> submits `skip: true`). Bots never pick allies.
- **Verdict:** **Balanced core, fix Night 1 Truce UI friction & settle Promotion vs Instant-Crew-Win policy.**

#### 2. Manipulator (`manipulator` — Imposter Deceiver)
- **Registry (`roleRegistry.ts:35-56`):** `actsAtNight: true`, `targetRequirement: 'alive_other'`, unlimited uses, `leadershipPriority: 2`.
- **Execution (`actionResolver.ts:147-156, 260-303`):** Adds target to `manipulatedPlayerIds` (`visitedByPlayer` set `161`). Corrupts **only** `detective` (displays inverted Crew/Imposter role name `'Crew Member'` vs `'Assassin'`, `'Manipulated'` vs honest role if independent? Actually `265-272`: if target is Imposter -> lies `'Crew Member'` / `'crew'`, else lies `'Assassin'` / `'imposter'`) and `sheriff` (inverts `isSuspicious = !actualImposter`). **Does NOT affect Tracker or Psychic.**
- **Client UX:** `roleUx.ts:285-296` does not show `"Ally Caution"` to Manipulator (only Silencer gets ally caution in `roleUx.ts`), thoughManipulator CAN legally target allies (`submitNightAction` doesn't block Manipulator targeting fellow Imposters — useful to invert a Sheriff check on an Imposter ally so the Imposter reads innocent!).
- **Bot Support:** `botEngine.ts:116-127` prioritizes known Crew / non-Imposters cleanly.
- **Verdict:** **Strong core role — retain.** Ensure copy clarifies exact scope (Detective + Sheriff only).

#### 3. Silencer (`silencer` — Imposter Disruptor)
- **Registry (`roleRegistry.ts:58-79`):** `actsAtNight: true`, `targetRequirement: 'alive_other'`, unlimited uses, `leadershipPriority: 3`.
- **Execution (`actionResolver.ts:135-145, 183-193`):** Adds target to `silencedPlayerIds` and sets `visitedByPlayer(actor)`. Blocks target's night action cleanly with `"Blocked by Shadows"`. **CRITICAL BUG (`gameManager.ts:2510-2546`):** Server commits `usesRemaining`, `lastUsedNight`, `lastProtectedTargetId`, and `instinctCardUsed` for silenced actors, burning their limited charges/cooldown despite blocking them!
- **Client/Server State (`gameManager.ts:2549, 2860`):** Sets `room.nightSilenceIds` AFTER resolution (`MORNING_ANNOUNCEMENT`..`EXECUTION`), clearing on `enterNightIntro`. Client field `silencedThisNight` is therefore `true` during the following *day*, not the *next night*.
- **UI Gap:** Mobile `TargetSelectionOverlay`/`ActionConfirmDock` warns Silencer about fellow Imposters (`Ally Caution`, non-blocking); desktop `NightActionPanel.tsx` does NOT pass `fellowImposters` (`GamePage.tsx:462-475`). Also, `roleRegistry.ts:66` does NOT prohibit silencing the same player consecutively (unlockable stunlock risk in late-game 1vN).
- **Verdict:** **Fix silenced charge/cooldown burn bug (`gameManager.ts:2510-2546`) cleanly; consider consecutive-silence guard & desktop ally caution.**

#### 4. Accomplice (`accomplice` — Imposter Helper)
- **Registry (`roleRegistry.ts:81-101`):** `actsAtNight: false`, `targetRequirement: 'none'`, `leadershipPriority: 4`, `skillCardSpec.maxPhaseActions: 0`.
- **Execution:** Appears **only at 17–20 players** (`roleRegistry.ts:617-659`). Zero night actions, zero day abilities, shares Imposter night intel & chat, plus stale `PrivateRoleCard.tsx:47-51` text claiming *"Promotion: Eligible to succeed the Assassin"* when `promotedToAssassin` is false and promotion is disabled (`victoryChecker.ts:105-108`)!
- **Verdict:** **HIGH PRIORITY EXPANSION CANDIDATE.** Currently a passive seat-filler restricted to 17–20 player lobbies.

#### 5. Detective (`detective` — Crew Investigator)
- **Registry (`roleRegistry.ts:103-124`):** `actsAtNight: true`, `targetRequirement: 'alive_other'`, unlimited.
- **Execution (`actionResolver.ts:256-277`):** Returns exact role name & faction (unless `manipulatedPlayerIds.has(targetId)` flips `Crew <-> Assassin`).
- **Bot Support:** `botEngine.ts:141-155` records findings into `knownTargets` (`bot_memory`) for voting!
- **Verdict:** **Well-balanced core role — keep intact.**

#### 6. Sheriff (`sheriff` — Crew Deputy)
- **Registry (`roleRegistry.ts:126-147`):** `actsAtNight: true`, `targetRequirement: 'alive_other'`, `cooldownNights: 1`.
- **Execution (`actionResolver.ts:279-304`):** Binary suspicious check (`faction === 'imposter'`, inverted if manipulated). Enforced in `buildNightQueue:2110-2112` and `submitNightAction:1787-1791`.
- **UX/DTO Gap (`shared/types.ts:151-184`):** `PrivateRolePayload` lacks `lastUsedNight` / `cooldownRemainingNights`. Outside `NIGHT_ACTIONS`, `roleUx.ts:82-88` cannot display whether Sheriff is recharging or ready (`DEC-017`).
- **Bot Support:** `botEngine.ts:157-170` writes findings to `knownTargets`.
- **Verdict:** **Solid core role — keep; add `cooldownRemainingNights` to `PrivateRolePayload` in Stage E + fix silence-cooldown bug.**

#### 7. Doctor (`doctor` — Crew Protector)
- **Registry (`roleRegistry.ts:149-170`):** `actsAtNight: true`, `targetRequirement: 'alive_any'` (can self-protect), `noConsecutiveRepeat: true`.
- **Execution (`actionResolver.ts:106-108, 195-204, 225-234`):** Protects self or ally; consecutive repeat rejected (`400` in API + omitted from `eligibleTargets`). On a successful save, only the victim receives `'A Narrow Escape'` (`230`), not the Doctor. Note: Protecting the Bodyguard ALSO prevents Bodyguard's sacrifice death (`240`)!
- **UI Minor Gap:** `PrivateRoleCard.tsx` does not display the name of `lastProtectedTargetId` (though `roleUx.ts:67-73` & `TargetSelectionOverlay` do).
- **Bot Support:** `botEngine.ts:172-186` excludes `lastProtectedTargetId`, sometimes protects self.
- **Verdict:** **Strong core role — keep.** Minor polish: show `lastProtectedTargetName` inside `PrivateRoleCard`.

#### 8. Bodyguard (`bodyguard` — Crew Guardian)
- **Registry (`roleRegistry.ts:172-192`):** `actsAtNight: true`, `targetRequirement: 'alive_other'`, `usesPerMatch: 1`.
- **Execution (`actionResolver.ts:212-220, 236-247` + `gameManager.ts:2538-2540`):** Unconditionally consumes `usesRemaining` (1→0) on **any** submitted night guard, whether an attack occurs or not — **AND** consumes it even if silenced (`2538`). If target is Doctor-protected (`225`), Doctor blocks first and Bodyguard survives, yet charge is STILL burned (`2538`).
- **UX Issue (`Discrepancy F`):** Copy (`roleRegistry.ts:185`: *"Once per match, guard a player. If they are attacked tonight, you intercept the strike"*) feels wasted when guarding a non-attacked player or being silenced leaves Bodyguard powerless for the rest of the match.
- **Verdict:** **Adjust / clarify (`Discrepancy F`).** Fix silence charge burn immediately; decide whether unused guard preserves charge (trigger-on-intercept) vs stays 1-night active shield (`usesPerMatch: 1` or `2`).

#### 9. Tracker (`tracker` — Crew Observer)
- **Registry (`roleRegistry.ts:194-215`):** `actsAtNight: true`, `targetRequirement: 'alive_other'`, unlimited, immune to Manipulator.
- **Execution (`actionResolver.ts:306-315`):** Checks `visitedByPlayer.get(targetId)`. Note: Silencer (`142`), Manipulator (`153`), Assassin (`223`), Detective (`257`), Sheriff (`280`), Doctor (`196`), Bodyguard (`213`), Psychic (`318`), and Survivor? Let's verify Survivor: `actionResolver.ts:206-210` does **NOT** set `visitedByPlayer` for Survivor (correctly self-only!). `crew_member` `instinct_card` also does not set visit (`332-360`).
- **Distribution (`roleRegistry.ts:535-659`):** Enters at `10+` players (`10..20`), omitted in `6–9` and omitted in `ROLE_PRESETS[20]` (`447-476`).
- **Verdict:** **Well-engineered role — keep.**

#### 10. Psychic (`psychic` — Crew Spirit Medium)
- **Registry (`roleRegistry.ts:217-237`):** `actsAtNight: true`, `targetRequirement: 'dead_any'`, `usesPerMatch: 1`, `skillCardSpec.disabledReasons: ['no_eliminated_players']`.
- **Execution (`actionResolver.ts:317-329`):** Reveals **only** faction (`Crew` / `Imposter` / `Independent`) of a dead player.
- **Severe Design Flaw (`Discrepancy G`):**
  1. Cannot act on Night 1 (0 dead players).
  2. When default `revealRoleOnElimination === true` (`roleRegistry.ts:726`), **every dead player's exact role AND faction are already public (`gameManager.ts:2559-2562, 2676-2679`)!** Psychic's 1-time ability discovers already-known public information.
  3. Appears only at `16–20` players (`602-659`).
- **Verdict:** **REDESIGN REQUIRED.** Needs a genuinely valuable ability when `revealRoleOnElimination: true` (and fix silence burn on `usesRemaining`).

#### 11. Mayor (`mayor` — Crew Civic Leader)
- **Registry (`roleRegistry.ts:239-258`):** `actsAtNight: false`, `targetRequirement: 'none'`, `skillCardSpec.maxPhaseActions: 0`.
- **Execution (`gameManager.ts:1895`):** Vote weight is `2` (`weight = rec?.roleId === 'mayor' ? 2 : 1`), shown in `VoteStatusDTO.voteWeight`. Zero night ability, zero special daytime power beyond silent double vote. Enters at `15, 17–20` (`590-659`).
- **Option A Interaction (`VERIFIED RISK`):** Showing candidate vote totals in Option A can make an odd sum vs voter count (`totalVotes > votesCastCount`) signal that a living Mayor's `2×` ballot landed somewhere (without naming who Mayor is!).
- **Verdict:** **CANDIDATE FOR OPTIONAL ACTIVE / REVEALED CIVIC ABILITY** (or retain simple passive 2× vote with explicit balance rules for Option A).

#### 12. Crew Member (`crew_member` — Standard Crew + Instinct Cards)
- **Registry (`roleRegistry.ts:260-281`):** `actsAtNight: false`, gets 1-time `instinct_card` (`vote_echo` OR `anonymous_tip`) if `settings.allowInstinctCards` (`roleDistributor.ts:68-72`, `gameManager.ts:2120-2128`).
- **Execution (`actionResolver.ts:331-360`):**
  - `vote_echo`: reveals latest daytime vote count note if `dayNumber > 1`, else generic warning (`338-347`). Wait: look at `actionResolver.ts:342`: reads `lastNightClueFallback`! Which was set on previous night as `resolution.lastNightSummaryClue` or whatever clue fallback — actually `anonymous_tip` sets `lastNightSummaryClue` (`352`)! Wait: `vote_echo` emits *"No clear echo reached you tonight"* unless `lastNightClueFallback` was already non-empty; it does **not** actually query vote counts! (`VERIFIED` in `actionResolver.ts:338-347`!)
  - `anonymous_tip`: lets player type up to `120` chars (`actionResolver.ts:348-358`, `gameManager.ts:1833-1838`), setting `lastNightSummaryClue` for the morning report.
- **Verdict:** **Keep & fix minor bugs:** (a) fix silence consuming `instinctCardUsed`; (b) inspect why `vote_echo` doesn't actually show an anonymized vote echo or align its flavor copy.

#### 13. Joker (`joker` — Independent Trickster)
- **Registry (`roleRegistry.ts:283-305`):** `actsAtNight: false`, wins if `votedOutPlayerId === p.id` (`victoryChecker.ts:36-46`).
- **Execution:** Appears at `6–11, 14–20`. Shares win / co-wins cleanly at `EXECUTION` and `GAME_OVER` (`independentWinners`). Night kill eliminates Joker normally without victory.
- **Verdict:** **Strong, proven Independent role — retain intact.** Option A vote counts heighten Joker tension significantly.

#### 14. Survivor (`survivor` — Independent Pragmatist)
- **Registry (`roleRegistry.ts:307-328`):** `actsAtNight: true`, `targetRequirement: 'self_only'`, `usesPerMatch: 2`.
- **Execution (`actionResolver.ts:206-210`, `victoryChecker.ts:79-85`):** Vests protect from Assassin attack (`isTargetProtected`). Wins if alive at `GAME_OVER` alongside whichever faction wins. Note: counts in `aliveOthers` against Imposter parity (`victoryChecker.ts:96, 113`), giving Imposters a subtle incentive to eliminate Survivor late-game rather than leave them alive.
- **Playability Note (`INFERRED`):** Once 2 vests are spent (or if held indefinitely), Survivor has zero non-voting engagement and often plays passively ("stay quiet, don't vote").
- **Verdict:** **Works mechanically — minor clarity/engagement boost optional (Stage E candidate).**

#### 15. Executioner (`executioner` — Independent Hunter)
- **Registry (`roleRegistry.ts:330-352`):** `actsAtNight: false`, assigned one living non-self, non-Assassin (preferring Crew `roleDistributor.ts:75-78`) target `executionerTargetId`.
- **Broken Mechanics (`Discrepancy H`):**
  1. **Unreachable:** Absent from every entry in `ROLE_PRESETS` and `BALANCED_ROLE_COMPOSITIONS` (`0` live matches).
  2. **Missing `p.isAlive` Check (`victoryChecker.ts:61-76`):** `evaluateVictory` awards Executioner victory if `rec.executionerTargetId === votedOutPlayerId` even if the Executioner is **already dead**!
  3. **No Night-Death Fallback:** If `executionerTargetId` dies to Assassin (or Bodyguard sacrifice) at night, Executioner loses all win paths forever without notice or conversion (e.g., to Joker/Survivor) or replacement mark.
  4. **Single-Target Limitation:** Schema (`supabaseStore.ts:197` `executioner_target_id uuid`), `AssignedRoleRecord`, and `PrivateRolePayload` store strictly one ID — incompatible with multi-target objectives unless explicitly extended.
- **Verdict:** **DO NOT ENABLE UNTIL REDESIGNED & FIXED IN STAGE E.**
