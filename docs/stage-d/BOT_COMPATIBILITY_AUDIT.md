# AFTER HOURS — Stage D Bot Compatibility & AI Readiness Audit (`CHK-D1`)

> **Scope:** Strictly **READ-ONLY** audit of `server/bots/botObservation.ts` (lines `1–260`), `server/bots/botEngine.ts` (lines `1–458`), and `server/gameManager.ts` bot scheduling (`1317–1396, 1468–1545`) against current mechanics (`A`–`J`) and proposed Stage E expansions (Elimination Status, Option A Voting Results, Accomplice / Psychic / Survivor / Mayor / Executioner / Bodyguard / Silencer updates).

---

## 1. Current Bot Architecture Summary (`VERIFIED`)

1. **Isolation Guarantee (`botObservation.ts:44-259`):**
   - `buildBotObservation(room, botId, memory, now)` filters `room` strictly through public player views + own `AssignedRoleRecord` + fellow Imposters (if Imposter) + `botMemory` (`knownTargets`, `lastProtectedTargetId`, `actedNight`, `votedDay`, etc.) — preserving zero cheating (`no peeking` at hidden crew/independent roles or `room.votes`).
   - **Important Leak Guard (`botObservation.ts:132-135`):** Imposter bots observe `fellowImposters`, just like human Imposters (`gameManager.ts:2885-2898`).
2. **Night Decision Engine (`botEngine.ts:90-241`):**
   - Respects phase & `actedNight === obs.dayNumber` (`91`).
   - Handles: `assassin` (`96-114`, explicitly skips Night 1 Truce!), `manipulator` (`116-127`), `silencer` (`129-139`), `detective` (`141-155`), `sheriff` (`157-170`, checks `cooldownNights`), `doctor` (`172-186`, excludes `lastProtectedTargetId`), `bodyguard` (`188-200`), `tracker` (`202-214`), `psychic` (`216-226`), `survivor` (`228-235`), and `crew_member` `instinct_card` (`237-240`).
   - Memory updates (`349-457`) parse `privateEvents` via substring heuristics (`blocked`, `suspected`, `suspicious`, `confirmed`, `trusted`) (`388-437`).
3. **Day Voting & Discussion (`botEngine.ts:243-347`):**
   - **Imposter bots (`267-277`):** Exclude fellow Imposters, target confirmed Investigators/Doctor (`trustScore`) or `lastLynchTarget`, skip when `passive/defensive` rolls abstain (`320-346`).
   - **Crew bots (`279-302`):** Vote highest `knownImposter` / suspicious target; skip voting fellow `knownInnocent`; random fallback for `aggressive`, higher abstain rate for `defensive`.
   - **Independent bots (`304-316`):**
     - `joker`: votes random living player or abstains to avoid obvious predictability (`305-309`).
     - `executioner`: directly votes `obs.selfRole.executionerTargetId` (`310-314`) if target is alive!
     - `survivor`: votes cautiously or abstains (`315-318`).

---

## 2. Role & Mechanic Compatibility Audit (All 7 Audit Criteria)

| Audit Area | Current Compatibility (`VERIFIED`) | Risk / Gap Found | Required Stage E Action |
| --- | --- | --- | --- |
| **1. Persistent Elimination Status (`KILLED` vs `VOTED OUT`)** | `botObservation.ts:62-71` copies `id, name, seatIndex, isAlive, revealedRole, revealedFaction, isHost, isBot` — **omits `eliminationReason` & `eliminatedDay`**. | **Low risk today; valuable opportunity:** Psychic bots (`botEngine.ts:216-226`) don't filter dead targets by elimination reason, and `botEngine` doesn't leverage `KILLED` vs `VOTED OUT` signals cleanly. | Add optional `eliminationReason` & `eliminatedDay` to `BotPublicPlayerView` (`botObservation.ts`) for parity with `PublicPlayer`. No secret leak. |
| **2. Option A Anonymous Vote Results** | `BotObservationVoteStatus` (`botObservation.ts:230-243`) **completely omits `tallySummary`** (`candidateResults`). `botMemory` only tracks `lastLynchTarget` from *own* vote or private events (`434`). | **Safe by default (zero identity leak).** However, smart/social bots (`aggressive` / `defensive`) could look robotic if they completely ignore a tie or near-tie vote bandwagon from yesterday. | Keep `room.votes` strictly isolated. Optionally pass sanitized aggregate `tallySummary` (`candidateResults` — candidate totals only, zero voters) to `BotObservation` if day-over-day vote-bandwagon reasoning is desired in Stage E/F. |
| **3. Accomplice (Proposed New Ability)** | `botEngine.ts:90-241` has **no `case 'accomplice'`**. `accomplice` falls through `default` and takes no night action. | If Accomplice gains an active night or pre-vote ability in Stage E (e.g., *Cover Story* / *Scout* / *Sabotage*), Accomplice bots will 100% idle/skip unless updated. | **Mandatory in Stage E:** Add dedicated `case 'accomplice'` decision logic + `PrivateEvent` memory parsing in `botEngine.ts` + unit tests in `tests/`. |
| **4. Psychic (Proposed Redesign)** | `botEngine.ts:216-226` checks `activePrompt?.actionType === 'role_ability'`, selects a random `dead` target (`eligibleTargets`) `55%/75%/35%` of the time, and parses `"crew" / "imposter"` (`416-423`). | If Psychic shifts to a living-player aura/echo/truth-sense or dead-player *connection* ability (`roles_that_visited` or *true role when hidden*), **string parsing in `syncBotMemory` (`416-423`) and `dead` target filter (`219`) will break!** | Update `botEngine.ts` `case 'psychic'` and `syncBotMemory` simultaneously with any Psychic redesign; handle both `revealRoleOnElimination: true/false`. |
| **5. Survivor (Proposed Improvement)** | `botEngine.ts:228-235` vests early/mid-game (`35%/65%/25%` chance when `Night >= 2`). `vote` (`315-318`) abstains `70%` (`defensive`) / `35%` (`aggressive`). | Safe for existing 2-vest mechanic; if Survivor gains a secondary card (e.g., *Quiet Pact* or *Scout*) or vest count changes, `botEngine` needs matching case + threshold update. | Keep `self_only` check and update `usesRemaining` thresholds if Survivor changes. |
| **6. Mayor (Proposed Ability / Option A)** | `botEngine.ts` has no special `case 'mayor'`; inherits normal Crew voting (`weight: 2` handled server-side at `gameManager.ts:1895`). | Wait: **Check `mayor` in `botObservation` / `botEngine`:** Mayor bots currently risk voting impulsively in `aggressive` profile (`75%` vote rate) using `2×` weight on random suspects (`295-301`)! Also if Mayor gains a 1-time daytime ability (*Veto*, *Pardon*, *Tiebreak*, or *Reveal*), bots must support it. | Tune Mayor bot voting caution (`defensive` prefers confirmed targets over random `2×` mislynches) + add handler if Mayor receives an active ability. |
| **7. Executioner (Live Balance + Proposed Multi-Target / Fallback)** | `botEngine.ts:310-314` strictly reads `obs.selfRole.executionerTargetId` (single ID!). | **Three blockers if Executioner enters live play:**<br>1. **Zero fallback:** If `executionerTargetId` dies at night, `botEngine` stops voting coherently.<br>2. **Single ID only:** If Stage E moves to multi-target marks (`executionerTargetIds[]`), `botEngine:310-314` will fail or ignore targets `2..N`.<br>3. If Executioner converts to Joker on night-death fallback, `roleId` changes mid-match (`botObservation` reads `rec.roleId` cleanly, **so bot switches strategy automatically if `rec.roleId` mutates!**). | Update `botEngine` for live `executionerTargetIds` array / quota OR `roleId` conversion fallback + update `botObservation` DTO! |

---

## 3. Bot Reliability Bugs Found During Stage D (`VERIFIED`)

1. **Silencer Resource-Burn Hits Bots Equally (`gameManager.ts:2510-2546`):** Because silenced Sheriff/Bodyguard/Psychic bots still lose cooldown/charges server-side while `botEngine` tracks `lastUsedNight` or receives `PrivateRolePayload` back on reconnect, fixing `gameManager.ts:2510-2546` automatically protects bot fairness too.
2. **Assassin Night 1 Truce Bot Handling (`botEngine.ts:96-114`):** `botEngine` explicitly passes `{ skip: true }` when `obs.dayNumber === 1`. If Stage E removes Assassin from Day 1 `nightQueue` cleanly (`buildNightQueue`), ensure `botEngine` also handles `activePrompt === null` gracefully (already does — line `91` checks `if (!obs.activePrompt) return null`) so no crash or spurious skip call happens!
3. **Instinct Card Parsing (`botEngine.ts:237-240` & `424-432`):** Crew Member bots always submit `{ skip: false, actionType: 'instinct_card' }` cleanly with short tip templates (`"Stay alert tonight."`, etc.) for `anonymous_tip`. Clean.
4. **Disconnected Human / Bot Deadlock Safety (`gameManager.ts:1942-1969`):** Bots always have `isBot: true` and are never treated as disconnected (`isConnected: true`). `canFillWithBots` works up to `maxPlayers`.

---

## 4. Stage E Bot Test Mandate

Every Stage E gameplay or role modification MUST expand `tests/` bot integration tests to simulate 100+ randomized 6–20 player all-bot matches validating:
- Zero unhandled exceptions or stuck phases (`NIGHT_ACTIONS` / `VOTING` deadlocks).
- Crew / Imposter / Independent win-rate distribution across `6, 8, 10, 12, 15, 17, 20` player tables.
- Executioner live spawn, fallback / multi-target victory, and alive-only check.
- Silenced actors retaining unspent `usesRemaining` & zero false `lastUsedNight` cooldown.
- Option A `candidateResults` generated cleanly in bot matches with zero `voterId` fields anywhere in bot observations.
