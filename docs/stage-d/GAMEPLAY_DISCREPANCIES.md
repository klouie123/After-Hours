# AFTER HOURS — Stage D Gameplay Discrepancies Audit (`A`–`J` + Newly Discovered Bugs)

> **Epistemic Tags:** `VERIFIED` (exact file + line citations), `INFERRED`, `PROPOSED`.  
> **Scope:** Strictly **READ-ONLY** verification of Discrepancies `A`–`J` and server/UI mechanics discovered during Stage D.

---

## Summary Table

| ID | Area | Severity | Current Code Reality (`VERIFIED`) | Impact on Gameplay / Trust |
| --- | --- | --- | --- | --- |
| **A** | Assassin Promotion vs Instant Crew Win | **High (Dead Mechanic / Copy Drift)** | `victoryChecker.ts:105-108` ends match immediately on Assassin death; `maybePromoteAssassin` (`roleDistributor.ts:83-120`) is never called; `PrivateRoleCard.tsx:47-51` still shows *"Eligible to succeed the Assassin"*. | False tactical expectations for Manipulator/Silencer/Accomplice players & dead DB/DTO fields (`promotedToAssassin`). |
| **B** | Assassin Night 1 Truce Queue & Desktop Actionability | **High (UX Bug)** | `buildNightQueue` (`gameManager.ts:2092`) queues Assassin on Night 1; mobile overlay locks targets, **yet Assassin can still submit on desktop `NightActionPanel.tsx` / skip-or-confirm loop**, only to get blocked at resolution (`actionResolver.ts:174-181`). | Wasted timer waiting or confusing non-kill feedback when Assassin picks a target on desktop/card flow. |
| **C** | Doctor Consecutive-Protection Clarity & Save Feedback | **Low-Medium** | Server enforces `noConsecutiveRepeat` (`gameManager.ts:1818-1824, 2537`, `actionResolver.ts:106-108`); `PrivateRolePayload` passes `lastProtectedTargetId`, `TargetSelectionOverlay` disables target, **but `PrivateRoleCard.tsx` never names the locked player**, and Doctor gets zero save feedback when a save succeeds (`225-234`). | Doctor players checking sealed Role card forget whom they protected last night; zero positive feedback on clutch saves. |
| **D** | Sheriff Cooldown DTO Gap + Silenced Cooldown Burn | **High (DTO Gap + Bug)** | `PrivateRolePayload` (`shared/types.ts:151-184`) omits `cooldownRemainingNights` / `lastUsedNight`. Outside `NIGHT_ACTIONS`, `roleUx.ts:82-88` cannot know recharge state. **AND** silencing Sheriff still triggers `rec.lastUsedNight = room.dayNumber` (`gameManager.ts:2541`)! | Misleading `'Standby'` badge during day phases; unfair double-punishment when Silencer blocks Sheriff (`blocked + forced cooldown`). |
| **E** | Silencer Ally Warning Parity, Lagging `silencedThisNight` & Resource Burn Bug | **Critical (Engine Bug)** | `gameManager.ts:2510-2546` commits `usesRemaining`, `lastUsedNight`, `lastProtectedTargetId`, `instinctCardUsed` **without checking `resolution.silencedPlayerIds`**! Desktop `NightActionPanel.tsx` lacks mobile's Silencer ally caution; `nightSilenceIds` populates *after* night (`2549`), so `silencedThisNight` reflects *last night* during day phases. | **Active exploit/bug:** Silencing Bodyguard/Psychic/Crew Member destroys their 1-time charge for nothing! Silencing Sheriff puts them on cooldown despite failing! |
| **F** | Bodyguard Charge Consumption Semantics | **Medium** | `gameManager.ts:2538-2540` decrements `usesRemaining` unconditionally on any night guard, even when target isn't attacked, Doctor already saved target (`225`), or Bodyguard is silenced (`2538`). | Role description reads like an intercept; single whiffed guard turns Bodyguard into a voiceless passive guest for the entire match. |
| **G** | Psychic 1-Use Clue Redundancy | **High (Design Redundancy)** | `actionResolver.ts:317-329` reveals **only faction** of a dead player. When `revealRoleOnElimination: true` (default `roleRegistry.ts:726`), exact role & faction are already public (`gameManager.ts:2559, 2676`). | Psychic's sole ability is **100% useless** in default lobbies! |
| **H** | Executioner Unreachable, Dead-Win Bug, Single Target & No Fallback | **Critical (Unplayable Role)** | Zero appearances in `ROLE_PRESETS` or `BALANCED_ROLE_COMPOSITIONS`; missing `p.isAlive` in `victoryChecker.ts:61-76`; zero fallback if mark dies at night; single-ID schema only (`executionerTargetId`). | Cannot spawn in live matches; wins while dead; permanently bricked on night kill. |
| **I** | Role Distribution & Balance (`6–20`), Preset Divergence | **Medium-High** | `ROLE_PRESETS[15]` & `[20]` diverge from `BALANCED_ROLE_COMPOSITIONS[15]` & `[20]` (though presets are unused live); `executioner` excluded everywhere; `aliveOthers` counts Independents (`victoryChecker.ts:113`); Night 1 Truce + Instant Assassin Loss punish small Imposter teams (`6–7` players). | Dead preset code confuses code inspection; Imposter win tempo hinges heavily on 1 Assassin surviving all day votes. |
| **J** | Single `activePrompt` Architecture Constraint | **Medium (Architectural Limit)** | `ClientGameState.activePrompt` (`shared/types.ts:345`) returns `.find(...)` (`gameManager.ts:2909`) — max 1 prompt per player per phase. | Blocks any future role from holding 2 active cards/choices simultaneously unless promoted to `activePrompts[]` or separated across phases. |

---

## Detailed Evidence & Traces (`A`–`J`)

### Discrepancy A — Assassin Promotion vs Immediate Crew Victory (`VERIFIED`)
- **Where Promotion Code Exists (Dead):**
  - `shared/types.ts:82, 183`: `AssignedRoleRecord` / `PrivateRolePayload` have `promotedToAssassin?: boolean`.
  - `game/roles/roleRegistry.ts:27, 50, 73, 96`: `leadershipPriority` (`1..4` across `assassin`, `manipulator`, `silencer`, `accomplice`).
  - `game/engine/roleDistributor.ts:83-120`: `maybePromoteAssassin(roles)` promotes living Imposter with lowest `leadershipPriority`.
  - `server/persistence/supabaseStore.ts:201, 552`: persists & restores `promoted_to_assassin`.
  - `src/components/roles/PrivateRoleCard.tsx:47-51`: explicitly tells Imposter helpers (`manipulator`, `silencer`, `accomplice`): *"Promotion: Eligible to succeed the Assassin."* (when `!promotedToAssassin`).
- **Where Promotion Is Actually Bypassed:**
  - `game/engine/victoryChecker.ts:105-108`:
    ```ts
    if (hasAnyAssassin && aliveAssassinCount === 0) {
      return { isGameOver: true, winnerFaction: 'crew', ... };
    }
    ```
  - `server/gameManager.ts:2572` & `2722`: Comments explicitly state *"Assassin elimination ends the match at VICTORY_CHECK instead of promoting a helper."* Zero callers of `maybePromoteAssassin` exist outside `tests/`.
- **Recommendation (`Stage E`):** Either (1) formally keep **Instant Crew Win on Assassin death** and **remove** stale promotion copy (`PrivateRoleCard.tsx`) & consider whether `leadershipPriority`/`maybePromoteAssassin` are deprecated cleanly, **OR** (2) explicitly approve switching to **Helper Promotion** (major balance change — affects win rates & Narrator audio events).

### Discrepancy B — Assassin Night 1 Truce Actionability (`VERIFIED`)
- `game/engine/actionResolver.ts:174-181`: If `rec.roleId === 'assassin' && nightNumber === 1`, emits private event `'First Night Truce'` (`"No blood may be spilled on the opening night. Wait until Night 2 to strike."`) and resolves zero kill.
- `server/gameManager.ts:2092`: `buildNightQueue` **still** queues Assassin on Night 1 without filtering `nightNumber === 1`, and `buildClientState` (`2923-2954`) sends `eligibleTargets` containing all living non-Imposters!
- `src/components/game/TargetSelectionOverlay.tsx:221-223`: Locks all targets as `'Ally · Locked'` when `roleUx.lockAllTargetsReason` is set (`roleUx.ts:137-140`), forcing Skip.
- `src/components/player/NightActionPanel.tsx` (`desktop`): Renders radio/select targets directly from `activePrompt.eligibleTargets` with **zero Night 1 lock** — Assassin can select a target and click Confirm, wasting the night prompt and receiving `'First Night Truce'` after the 30s timer expires.
- **Recommendation (`Stage E`):** Do **not** queue an interactive target prompt for Assassin on Night 1 (or send an explicit non-targeting standby prompt / `nightNumber === 1` guard in `buildNightQueue` + `NightActionPanel`), keeping Assassin clearly informed via `PrivateRolePayload` / `SkillDeck` standby card.

### Discrepancy C — Doctor Consecutive-Protection Guard & Feedback (`VERIFIED`)
- `submitNightAction` (`server/gameManager.ts:1818-1824`) returns `400` if targeting `rec.lastProtectedTargetId`; `buildClientState:2934` omits `lastProtectedTargetId` from `eligibleTargets`; `actionResolver.ts:106-108` ignores tampered invalid submissions while preserving an earlier valid submission from the same night (`71-112`); committed at resolution (`2537`).
- **UI Gap:** `PrivateRolePayload.lastProtectedTargetId` is delivered (`shared/types.ts:179`), yet `PrivateRoleCard.tsx` never resolves `lastProtectedTargetId` to a player name (only `roleUx.ts:67-73` & `TargetSelectionOverlay.tsx` show `"Locked: <Name>"`). Also, Doctor gets no private confirmation when a protection actually stops an Assassin attack (`actionResolver.ts:229-234` notifies victim only).
- **Precedence Note (`VERIFIED`):** If Doctor protects target AND Bodyguard guards target (`actionResolver.ts:225-239`), Doctor protection resolves first — target survives, Bodyguard survives, **yet Bodyguard's `usesPerMatch: 1` is still consumed (`gameManager.ts:2538`)**.

### Discrepancy D — Sheriff Cooldown DTO Omission & Silenced Cooldown Burn (`VERIFIED`)
- `gameManager.ts:2110-2112`: Omits Sheriff from `nightQueue` when `room.dayNumber - rec.lastUsedNight <= def.cooldownNights`.
- `shared/types.ts:151-184`: `PrivateRolePayload` contains `usesRemaining` and `lastProtectedTargetId`, **but NO `cooldownRemainingNights` or `lastUsedNight`**.
- Result (`roleUx.ts:82-88`): Sheriff accurately displays `'Recharging'` during `NIGHT_ACTIONS` via inference (`alive && !silencedThisNight && !activePrompt`), but outside `NIGHT_ACTIONS` (`DISCUSSION`, `VOTING`, `MORNING_ANNOUNCEMENT`) `roleUx` falls back to `'Standby'` with no indication whether the next night is available or recharging.
- **Additional Bug (`gameManager.ts:2541`):** If Sheriff is silenced on Night `N`, `rec.lastUsedNight = room.dayNumber` STILL executes at line `2541`, pushing Sheriff onto Night `N+1` cooldown even though Silencer blocked their investigation!

### Discrepancy E — Silencer: Silenced-Resource-Burn Bug, Desktop Ally Caution & `silencedThisNight` Semantics (`VERIFIED`)
1. **Critical Bug (`gameManager.ts:2510-2546`):**
   - `resolveNight()` computes `resolution.silencedPlayerIds` at Step 2 (`actionResolver.ts:138`) and discards silenced actors' actions at Step 3 (`183-193`).
   - Then `gameManager.ts:2511-2546` iterates `currentNightActions` **without checking `resolution.silencedPlayerIds.has(action.actorId)`**, decrementing `usesRemaining` (Bodyguard, Psychic), setting `lastUsedNight` (Sheriff), setting `lastProtectedTargetId` (Doctor), and setting `instinctCardUsed = true` (Crew Member).
2. **Desktop vs Mobile Ally Caution (`GamePage.tsx:462-475` vs `roleUx.ts:285-296`):** Mobile warns Silencer (`'Ally Caution'`, non-blocking); desktop `NightActionPanel.tsx` has no ally awareness.
3. **`silencedThisNight` Lag (`gameManager.ts:2448, 2549, 2756, 2860`):** `nightSilenceIds` is populated in `enterNightResolution` (`2549`) and cleared in `enterNightIntro` (`2448`) / `checkVictoryAfterExecution` (`2756`). During `MORNING_ANNOUNCEMENT` through `EXECUTION`, `silencedThisNight` is `true` for the *just-ended* night; during `NIGHT_ACTIONS`, it is always `false`. Field naming suggests tonight when it represents the last resolved night.

### Discrepancy F — Bodyguard Charge Consumption (`VERIFIED`)
- `roleRegistry.ts:182, 185`: `usesPerMatch: 1`; description reads *"If they are attacked tonight, you intercept the strike"*.
- `gameManager.ts:2538-2540`: Consumes the single use whenever `action.actionType === 'role_ability' && action.targetId !== null`, even if target is untouched, Doctor already blocked the kill, or Bodyguard was silenced.

### Discrepancy G — Psychic 1-Use Clue Redundancy (`VERIFIED`)
- `actionResolver.ts:317-329`: Reveals only `Crew` / `Imposter` / `Independent` for a dead player (`dead_any`), `usesPerMatch: 1`.
- Default settings (`roleRegistry.ts:726`, `HostSettingsDrawer.tsx:189`): `revealRoleOnElimination: true`.
- `gameManager.ts:2559-2562` & `2676-2679` expose exact `revealedRole` and `revealedFaction` publicly in `PublicPlayer` + narrator broadcast upon death/execution.
- Result: In default rooms, Psychic yields **zero secret information**. Only rooms with host-toggled `revealRoleOnElimination: false` make Psychic functional, and even then only once after someone has already died.

### Discrepancy H — Executioner Unreachability, Posthumous Win, Single-Target Cap & Missing Fallback (`VERIFIED`)
1. **Unreachable (`roleRegistry.ts:376-660`):** Present in `0` presets and `0` balanced compositions.
2. **Posthumous Win Bug (`victoryChecker.ts:61-76`):** Checks `rec?.roleId === 'executioner' && rec.executionerTargetId === votedOutPlayerId` without verifying `p.isAlive`. An Executioner killed on Night 1 or executed on Day 2 still triggers independent victory if their mark is later voted out!
3. **No Night-Death Handling (`gameManager.ts:2551-2563`):** If `executionerTargetId` dies to `night_attack` or `bodyguard_sacrifice`, no event fires, no replacement target is picked, and no Joker/Survivor fallback activates.
4. **Single-Target Persistence (`roleDistributor.ts:13`, `supabaseStore.ts:197`, `shared/types.ts:182`):** Database schema column `executioner_target_id uuid` holds one player UUID, requiring schema/DTO extension if multi-target objectives are adopted.

### Discrepancy I — Distribution, Preset Mismatches & Parity (`VERIFIED`)
- `ROLE_PRESETS[15]` (`psychic: 1`, `mayor: 0`) conflicts with `BALANCED_ROLE_COMPOSITIONS[15]` (`mayor: 1`, `psychic: 0`); `ROLE_PRESETS[20]` omits `tracker`, `psychic`, and `mayor` (`10 crew_member`) while `BALANCED_ROLE_COMPOSITIONS[20]` includes all three (`7 crew_member`). Since live UI & server never use `ROLE_PRESETS`, `ROLE_PRESETS` is misleading dead reference data.
- **Imposter Parity (`victoryChecker.ts:93-98, 113`):** `aliveImposters >= aliveOthers` counts **Crew + Independents** on the `aliveOthers` side. At 15 players (`3 Imposters, 10 Crew, 2 Independents`), Imposters must knock total `Crew + Independents` down to `3` (e.g., if Joker is still alive and Survivor is alive, `3 Imposters vs 1 Crew + 2 Indep = 3 >= 3` — Independents slow Imposter parity until Survivor/Joker get eliminated or parity is hit). Conversely in `6–7` player matches with 1 Assassin + 1 Joker, Night 1 Truce + Instant Assassin Crew-win gives Imposter zero margin for error if early Sheriff/Detective connects.

### Discrepancy J — Single `activePrompt` (`VERIFIED`)
- `ClientGameState.activePrompt: PrivateActionPrompt | null` (`shared/types.ts:345`) + `room.nightQueue.find((q) => q.actorId === player.id)` (`gameManager.ts:2909`) enforce at most 1 queued prompt per player in `buildClientState`.
- Safe while every role has `<= 1` night prompt; becomes a hard blocker if a single role receives concurrent prompts in the same phase (e.g., two separate active cards during `NIGHT_ACTIONS` or simultaneous daytime skill + vote).
