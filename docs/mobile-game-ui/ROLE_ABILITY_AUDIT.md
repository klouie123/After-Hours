# AFTER HOURS — Complete Role & Ability Audit (All 15 Existing Roles)

> **Stage:** Read-Only Audit — Verified Against Live Source Code  
> **Date:** 2026-12-25  
> **Authoritative Files Inspected:** `game/roles/roleRegistry.ts`, `game/engine/roleDistributor.ts`, `game/engine/actionResolver.ts`, `game/engine/victoryChecker.ts`, `server/gameManager.ts`, `server/bots/botEngine.ts`, `server/persistence/supabaseStore.ts`, `src/components/roles/PrivateRoleCard.tsx`, `src/components/player/NightActionPanel.tsx`, `src/components/voting/VotingPanel.tsx`, `tests/*`.  
> **Status Tags:** `VERIFIED`, `INFERRED`, `UNKNOWN`. No changes have been made to any role.

---

## 1. Cross-Cutting Verified Findings (Code vs. Copy/Docs)

| Finding | Status | Exact Source Location | Impact |
| --- | --- | --- | --- |
| **Dead Assassin succession code:** `maybePromoteAssassin` & `leadershipPriority` exist, and `PrivateRolePayload.promotedToAssassin` is rendered in UI, **but live gameplay ends immediately when Assassin dies.** | `VERIFIED` | `game/engine/roleDistributor.ts:87-120`, `game/engine/victoryChecker.ts:105-108`, `server/gameManager.ts:2572` | Helpers never inherit Assassin in current live rules; copy matches live behavior (`ROLE_REGISTRY.assassin.specialInstructions`), while dead code remains. |
| **Night 1 Assassin truce undocumented on role card:** `resolveNight` blocks Assassin's kill on `nightNumber === 1` (`First Night Truce`), yet `buildNightQueue` still prompts Assassin on Night 1 and role text omits it. | `VERIFIED` | `game/engine/actionResolver.ts:174-181`, `server/gameManager.ts:2086-2131`, `game/roles/roleRegistry.ts:11-33` | Confusing UX when Assassin selects a target on Night 1 only to receive `blocked`. |
| **`silencedThisNight` timing lag:** `room.nightSilenceIds` is populated during `NIGHT_RESOLUTION` and cleared at `enterNightIntro`, so `privateRole.silencedThisNight` actually reports whether you were silenced **last resolved night**, not during the active night. | `VERIFIED` | `server/gameManager.ts:2448, 2549, 2860` | Cannot warn a player during `NIGHT_ACTIONS` (intentionally secret during action phase); naming is slightly misleading. |
| **Bodyguard consumes its single charge even on a miss:** `usesRemaining` decrements for any valid non-skipped submission at resolution, even if the ward was NOT attacked. | `VERIFIED` | `server/gameManager.ts:2538-2540` | Major impact on Bodyguard feel; spending 1/1 use on a quiet night leaves Bodyguard passive for the rest of the match. |
| **Bodyguard survives if protected by Doctor/Self Defense:** `!protectedPlayerIds.has(guardId)` spares the Bodyguard while still blocking the Assassin attack. | `VERIFIED` | `game/engine/actionResolver.ts:240-260` | Strong synergy, currently undocumented in Bodyguard role description. |
| **Executioner absent from all presets & balanced compositions (6–20):** Role exists across registry, distributor, persistence, victory checker, bots, and UI, yet zero presets or `BALANCED_ROLE_COMPOSITIONS` include it. | `VERIFIED` | `game/roles/roleRegistry.ts:318-338, 376-660` | Effectively unreachable in standard play without custom room overrides. |
| **Executioner victory check ignores `p.isAlive`:** `evaluateVictory` awards Executioner win if their target is voted out even if Executioner was already eliminated. | `VERIFIED` | `game/engine/victoryChecker.ts:61-76` | Subtle rule detail (`UNKNOWN` whether intentional or oversight). |
| **Psychic immune to Manipulator:** `manipulatedPlayerIds` inverts Detective, Sheriff, Tracker, and Observation, but Psychic (`dead_any`) ignores it. | `VERIFIED` | `game/engine/actionResolver.ts:285-329` | Intentional/consistent with dead targets not being visited (`INFERRED`). |
| **`Observation` counts non-visiting Instinct Cards:** `Observation` returns active if target used `last_witness`, `self_defense`, `observation`, or `anonymous_tip`. | `VERIFIED` | `game/engine/actionResolver.ts:351-355` | Guest using Self Defense appears active to Observation (subtle interaction). |
| **Severe test coverage gaps for `psychic` & `mayor`:** Only 1 grep hit each in `tests/`. `joker` (8), `survivor` (5), `executioner` (4), `tracker` (10) also have light coverage. | `VERIFIED` | `tests/` word-count scan | Must expand regression tests before modifying any role. |
| **Single prompt per player per night:** `buildClientState` finds only the first queue item (`room.nightQueue.find(q => q.actorId === player.id)`). | `VERIFIED` | `server/gameManager.ts:2909` | Any role with 2 concurrent night abilities would require `activePrompts[]`. |
| **Shared Night timer & Skip finality:** All night actors act simultaneously on one shared countdown; valid changes replace prior pending choice before deadline; `skip: true` is final and preserves `usesRemaining`/cooldown. | `VERIFIED` | `server/gameManager.ts:1661-1871`, `game/engine/actionResolver.ts:71-130` | Core invariant preserved for all future card UX. |

---

## 2. Role-by-Role Verified Audit (All 15 Roles)

*(All 15 roles share `voteWeight: 1` except Mayor (`2`), and default daytime voting during `VOTING`. Chat access is `public` in permitted phases, plus `imposter` for living Imposters from `NIGHT_INTRO` onward, and `ghost` when dead.)*

### 1. Assassin (`assassin`) — `VERIFIED`
- **Faction / Win:** `imposter`. Reach numerical parity between surviving Imposters and all other living players. **Critical:** If Assassin dies, Crew wins immediately even if helpers survive (`victoryChecker.ts:105-108`).
- **Active Abilities:** `Final Verdict` (`actsAtNight: true`, `nightPriority: 10`, unlimited uses, no cooldown). Eliminates 1 living non-Imposter player (`targetRequirement: 'alive_other'` + friendly-fire rejection). **Blocked on Night 1** (`First Night Truce`, `actionResolver.ts:174-181`).
- **Passive Abilities:** Sees living/dead `fellowImposters` roster while alive; Imposter chat from `NIGHT_INTRO`. `appearsSuspiciousToSheriff: true`. `leadershipPriority: 100`.
- **Conditional Abilities:** None active (legacy `promotedToAssassin` unused).
- **Information Revealed:** `fellowImposters` list + `blocked` / `First Night Truce` private events.
- **UI Presentation:** `PrivateRoleCard` (shows Fellow Imposters), `NightActionPanel` (`alive_other` excluding allies), `VotingPanel` (non-blocking Imposter Ally warning), `PlayerListPanel` (Private Imposter Roster).
- **Server Validation:** Alive, `NIGHT_ACTIONS`, before deadline, friendly-fire lock in `buildClientState`, `submitNightAction`, and `resolveNight`, skip finality, idempotency key.
- **Test Coverage:** Extensive (`163` mentions across `flexibleNightActions`, `imposterIntelligence`, `votingVictory`, `runAllTests`).

### 2. Manipulator (`manipulator`) — `VERIFIED`
- **Faction / Win:** `imposter`. Parity victory (loses immediately if Assassin falls).
- **Active Abilities:** `False Trail` (`actsAtNight: true`, `nightPriority: 20`, unlimited uses, no cooldown, `targetRequirement: 'alive_any'`, `canTargetSelf: true`). Inverts Detective, Sheriff, Tracker, and Observation results targeting that player tonight (fails if Manipulator is silenced).
- **Passive Abilities:** `fellowImposters` roster + Imposter chat; `appearsSuspiciousToSheriff: true`; `leadershipPriority: 80`.
- **Conditional Abilities:** None (legacy promotion inactive).
- **Information Revealed:** `fellowImposters` roster; no feedback indicating whether an investigator actually hit the framed target.
- **UI Presentation:** Standard `PrivateRoleCard` + `NightActionPanel` (includes self as valid target!).
- **Server Validation:** Alive, `NIGHT_ACTIONS`, allows targeting self & allies (framing allies is explicitly permitted & tested).
- **Test Coverage:** Moderate (`30` mentions; `imposterIntelligence.test.ts` explicitly tests ally framing).

### 3. Silencer (`silencer`) — `VERIFIED`
- **Faction / Win:** `imposter`. Parity victory (loses immediately if Assassin falls).
- **Active Abilities:** `Quiet Hour` (`actsAtNight: true`, `nightPriority: 30`, unlimited uses, no cooldown, `targetRequirement: 'alive_other'`, `canTargetSelf: false`). Adds target to `silencedPlayerIds`, blocking their role ability and Instinct card tonight and sending them `An Unseen Interference` private event.
- **Passive Abilities:** `fellowImposters` roster + Imposter chat; `appearsSuspiciousToSheriff: true`; `leadershipPriority: 60`.
- **Conditional Abilities:** None (legacy promotion inactive).
- **Information Revealed:** `fellowImposters` roster; **no confirmation** whether the target actually had an action to block.
- **UI Presentation:** Standard `PrivateRoleCard` + `NightActionPanel`.
- **Server Validation:** Alive, `NIGHT_ACTIONS`, `alive_other` (can technically target an Imposter ally; no friendly-fire block).
- **Test Coverage:** Light–Moderate (`11` mentions).

### 4. Accomplice (`accomplice`) — `VERIFIED`
- **Faction / Win:** `imposter`. Parity victory (loses immediately if Assassin falls).
- **Active Abilities:** **None** (`actsAtNight: false`, `nightPriority: 999`, `targetRequirement: 'none'`).
- **Passive Abilities:** `Alibi` — `appearsSuspiciousToSheriff: false` (reads Clean to Sheriff, though **Detective still reads Imposter!**). Also sees `fellowImposters` roster + Imposter chat while alive. `leadershipPriority: 40`.
- **Conditional Abilities:** None (legacy promotion inactive).
- **Information Revealed:** `fellowImposters` roster only.
- **UI Presentation:** `PrivateRoleCard` + Imposter Ally indicators; **zero night prompt**.
- **Server Validation:** Excluded from `buildNightQueue` (`!def.actsAtNight`). Friendly-fire protected from Assassin.
- **Test Coverage:** Moderate (`23` mentions, mostly Imposter intelligence & friendly-fire protection).

### 5. Detective (`detective`) — `VERIFIED`
- **Faction / Win:** `crew`. Eliminate Assassin or all Imposters.
- **Active Abilities:** `Night Inquiry` (`actsAtNight: true`, `nightPriority: 40`, unlimited uses, no cooldown, `targetRequirement: 'alive_other'`, `canTargetSelf: false`). Learns whether target belongs to `imposter` faction (inverted if target is Manipulated; catches Accomplice unless Manipulated).
- **Passive Abilities:** `appearsSuspiciousToSheriff: false`; `isMvpCore: true`.
- **Conditional Abilities:** None.
- **Information Revealed:** Private `investigation` note at dawn (does not reveal exact role name, only Imposter vs. non-Imposter).
- **UI Presentation:** Standard `PrivateRoleCard` + `NightActionPanel` + Private Notes card.
- **Server Validation:** Alive, `NIGHT_ACTIONS`, `alive_other`, blocked if Silenced.
- **Test Coverage:** Strong (`76` mentions).

### 6. Sheriff (`sheriff`) — `VERIFIED`
- **Faction / Win:** `crew`. Eliminate Assassin or all Imposters.
- **Active Abilities:** `Suspicion Check` (`actsAtNight: true`, `nightPriority: 50`, unlimited total uses, **`cooldownNights: 1`** → usable every other night, `targetRequirement: 'alive_other'`). Checks `appearsSuspiciousToSheriff` (true for Assassin, Manipulator, Silencer, **and Joker**; false for Accomplice & Crew/Survivor/Executioner; inverted if Manipulated).
- **Passive Abilities:** `appearsSuspiciousToSheriff: false`.
- **Conditional Abilities:** Recharges the night after use (`room.dayNumber - rec.lastUsedNight <= 1` blocks prompt in `buildNightQueue` and returns `409` in `submitNightAction`).
- **Information Revealed:** Private `investigation` note (`appears suspicious` vs. `appears clean`).
- **UI Presentation:** Standard `PrivateRoleCard` + `NightActionPanel`; **no visible cooldown indicator on `PrivateRoleCard` during recharge nights** (`VERIFIED` — `PrivateRolePayload` doesn't even expose `lastUsedNight`!).
- **Server Validation:** Cooldown enforced in `buildNightQueue:2110-2112` and `submitNightAction:1787-1791`; committed at resolution (`2541`).
- **Test Coverage:** Light–Moderate (`13` mentions).

### 7. Doctor (`doctor`) — `VERIFIED`
- **Faction / Win:** `crew`. Eliminate Assassin or all Imposters.
- **Active Abilities:** `Emergency Care` (`actsAtNight: true`, `nightPriority: 60`, unlimited uses, **`noConsecutiveRepeat: true`**, `targetRequirement: 'alive_any'`, `canTargetSelf: true`). Protects 1 living player from lethal Assassin attack (and spares Bodyguard from sacrifice if targeting the Bodyguard).
- **Passive Abilities:** `appearsSuspiciousToSheriff: false`; `isMvpCore: true`.
- **Conditional Abilities:** Cannot protect the same player (`lastProtectedTargetId`) two nights in a row.
- **Information Revealed:** Target gets `A Narrow Escape` if attacked while protected; **Doctor gets NO private notification confirming a save** (`VERIFIED` in `actionResolver.ts:225-234`).
- **UI Presentation:** Standard `PrivateRoleCard` + `NightActionPanel` (`lastProtectedTargetId` omitted from `eligibleTargets`). `PrivateRolePayload.lastProtectedTargetId` is sent but **not rendered** in `PrivateRoleCard.tsx`.
- **Server Validation:** Anti-abuse repeat lock enforced in `buildClientState`, `submitNightAction`, and `resolveNight`; only updated on resolution commit.
- **Test Coverage:** Strong (`74` mentions).

### 8. Bodyguard (`bodyguard`) — `VERIFIED`
- **Faction / Win:** `crew`. Eliminate Assassin or all Imposters.
- **Active Abilities:** `Final Intercept` (`actsAtNight: true`, `nightPriority: 70`, **`usesPerMatch: 1`**, `targetRequirement: 'alive_other'`, `canTargetSelf: false`). Intercepts lethal strike on ward; dies with `bodyguard_sacrifice` reason (does NOT trigger `keyCrewLoss` teaser) unless protected by Doctor/Self Defense.
- **Passive Abilities:** `appearsSuspiciousToSheriff: false`.
- **Conditional Abilities:** None.
- **Information Revealed:** On successful intercept, Bodyguard receives `Sworn Duty Fulfilled` (if killed/saved) and ward receives `Shielded in the Dark`. **Charge is spent even if ward was NOT attacked** (`server/gameManager.ts:2538-2540`).
- **UI Presentation:** Standard `PrivateRoleCard` (shows `Uses remaining: 1`/`0`) + `NightActionPanel`.
- **Server Validation:** `usesRemaining <= 0` blocks prompt and rejects with `409`; `alive_other`.
- **Test Coverage:** Moderate–Strong (`42` mentions).

### 9. Tracker (`tracker`) — `VERIFIED`
- **Faction / Win:** `crew`. Eliminate Assassin or all Imposters.
- **Active Abilities:** `Hallway Watch` (`actsAtNight: true`, `nightPriority: 80`, unlimited uses, no cooldown, `targetRequirement: 'alive_other'`, `canTargetSelf: false`). Learns whether target performed a non-silenced role action with a target (`visitedByPlayer.get(id)`), inverted if target is Manipulated. Does **not** detect `instinct_card` actions (unlike Observation).
- **Passive Abilities:** `appearsSuspiciousToSheriff: false`.
- **Conditional Abilities:** None.
- **Information Revealed:** Private `tracking` note (`left their room` vs. `remained inside all night`).
- **UI Presentation:** Standard `PrivateRoleCard` + `NightActionPanel`.
- **Server Validation:** Alive, `NIGHT_ACTIONS`, `alive_other`, blocked if Silenced.
- **Test Coverage:** Light (`10` mentions).

### 10. Psychic (`psychic`) — `VERIFIED`
- **Faction / Win:** `crew`. Eliminate Assassin or all Imposters.
- **Active Abilities:** `Lingering Echo` (`actsAtNight: true`, `nightPriority: 90`, **`usesPerMatch: 1`**, `targetRequirement: 'dead_any'`, `canTargetSelf: false`). Selects 1 eliminated player to learn their faction (`imposter` / `independent` / `crew`). **Unaffected by Manipulator**.
- **Passive Abilities:** `appearsSuspiciousToSheriff: false`.
- **Conditional Abilities:** Only receives a night prompt when `hasDeadPlayers === true` (`server/gameManager.ts:2088, 2113`). Note: if `revealRoleOnElimination` setting is `true` (the default!), eliminated players' exact role & faction are **already publicly revealed on death**, making Psychic's current faction-only clue largely redundant under default settings! (`VERIFIED` in `server/gameManager.ts:2559-2562` and `actionResolver.ts:317-329`!)
- **Information Revealed:** Private `psychic_clue` note.
- **UI Presentation:** Standard `PrivateRoleCard` + `NightActionPanel` (`eligibleTargets` = dead players).
- **Server Validation:** Requires dead target, `usesRemaining > 0`.
- **Test Coverage:** Minimal (`1` mention in `tests/`).

### 11. Mayor (`mayor`) — `VERIFIED`
- **Faction / Win:** `crew`. Eliminate Assassin or all Imposters.
- **Active Abilities:** **None** (`actsAtNight: false`, `nightPriority: 999`, `targetRequirement: 'none'`).
- **Passive Abilities:** `Decisive Ballot` — `voteWeight: 2` on every daytime elimination vote and abstention (`actionResolver.ts:419-424`).
- **Conditional Abilities:** None.
- **Information Revealed:** Private note in `VotingPanel.tsx:75-79` (`As Mayor, your secret ballot counts twice.`).
- **UI Presentation:** `PrivateRoleCard` + `VotingPanel` vote-weight callout; **no night prompt**.
- **Server Validation:** `voteWeight` read strictly from `ROLE_REGISTRY[rec.roleId].voteWeight` on server.
- **Test Coverage:** Minimal (`1` mention in `tests/`).

### 12. Guest / Crew Member (`crew_member`) — `VERIFIED`
- **Faction / Win:** `crew`. Eliminate Assassin or all Imposters.
- **Active Abilities:** **1 random single-use Instinct Card** (`allowInstinctCards: true`, `instinctCardUsed: false`, `nightPriority: 120`):
  - `last_witness` (`requiresTarget: false`): receives `lastNightSummaryClue`.
  - `self_defense` (`requiresTarget: false`): protects self tonight (blocked if Silenced).
  - `observation` (`requiresTarget: true`, `alive_other`): checks if target acted (role visit OR instinct card; inverted by Manipulator).
  - `anonymous_tip` (`requiresTarget: true`, `alive_other`, `allowMessage: true`, max 180 chars): sends unsigned dawn note to target.
- **Passive Abilities:** `appearsSuspiciousToSheriff: false`; `isMvpCore: true`.
- **Conditional Abilities:** Prompt appears only while `instinctCardId` is assigned, unused, and `settings.allowInstinctCards` is true.
- **Information Revealed:** Private `instinct_result` note (recipient receives `anonymous_tip`). Note: `PrivateRolePayload` shows card status (`Available`/`Used`).
- **UI Presentation:** `PrivateRoleCard` + `NightActionPanel` (with `anonymous-tip` textarea for `anonymous_tip`, no-target Confirm for `last_witness`/`self_defense`).
- **Server Validation:** `skip: false` required for no-target cards; `instinctCardUsed` committed only once at resolution; `skip: true` preserves card!
- **Test Coverage:** Strong (`56` mentions).

### 13. Joker (`joker`) — `VERIFIED`
- **Faction / Win:** `independent`. Wins **immediately (non-ending)** if eliminated by daytime vote (`victoryChecker.ts:49-58`). Fails if killed at night.
- **Active Abilities:** **None** (`actsAtNight: false`, `nightPriority: 999`, `targetRequirement: 'none'`).
- **Passive Abilities:** `Last Laugh` daytime-vote win trigger; `appearsSuspiciousToSheriff: true` (looks suspicious to Sheriff!). `isMvpCore: true`.
- **Conditional Abilities:** None.
- **Information Revealed:** None beyond standard public state & role card.
- **UI Presentation:** `PrivateRoleCard` only; no night prompt, no vote-win toast beyond public elimination/victory summary at `GAME_OVER`.
- **Server Validation:** Triggered strictly inside `evaluateVictory({ votedOutPlayerId })`.
- **Test Coverage:** Light (`8` mentions).

### 14. Survivor (`survivor`) — `VERIFIED`
- **Faction / Win:** `independent`. Wins if `isAlive === true` when `GAME_OVER` occurs (`victoryChecker.ts:121-132`).
- **Active Abilities:** **None** (`actsAtNight: false`, `nightPriority: 999`, `targetRequirement: 'none'`).
- **Passive Abilities:** `Self-Preservation` endgame survival check. `appearsSuspiciousToSheriff: false`.
- **Conditional Abilities:** None.
- **Information Revealed:** None beyond role card.
- **UI Presentation:** `PrivateRoleCard` only; zero night interaction.
- **Server Validation:** Checked strictly at `isGameOver`.
- **Test Coverage:** Light (`5` mentions).

### 15. Executioner (`executioner`) — `VERIFIED`
- **Faction / Win:** `independent`. Assigned 1 secret Crew target (`executionerTargetId`, never self). Wins (non-ending) if that target is voted out during the day (`victoryChecker.ts:61-76`).
- **Active Abilities:** **None** (`actsAtNight: false`, `nightPriority: 999`, `targetRequirement: 'none'`).
- **Passive Abilities:** `Marked Name` secret target assignment (`roleDistributor.ts:64-78`). `appearsSuspiciousToSheriff: false`.
- **Conditional Abilities:** None — if target dies at night, there is no conversion/fallback and no failure notification (`VERIFIED`).
- **Information Revealed:** `executionerTargetId` / `executionerTargetName` on `PrivateRoleCard`. (Not currently marked on `PlayerListPanel` or `VotingPanel`!)
- **UI Presentation:** `PrivateRoleCard` (`Assigned Mark`). Not included in any 6–20 auto-balance preset!
- **Server Validation:** Target persisted in `supabaseStore.ts`; checked in `evaluateVictory` (note: lacks `p.isAlive` guard).
- **Test Coverage:** Very light (`4` mentions).
