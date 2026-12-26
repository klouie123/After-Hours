# AFTER HOURS — Persistent Player Elimination Status Proposal (`ALIVE` / `KILLED` / `VOTED OUT`)

> **Stage D Status:** `PROPOSED` (design proposal awaiting human approval for Stage E).  
> **Approved UX Need:** Players must be able to immediately distinguish players who were **killed at night** (`KILLED`) from players eliminated through **daytime voting** (`VOTED OUT`), rather than seeing generic `"Eliminated"` / `"Out"` labels.

---

## 1. Existing Backend Support (`VERIFIED`)

The good news from inspecting `shared/types.ts`, `server/gameManager.ts`, `server/persistence/*`, and `supabase/migrations/002_persistence_and_archive.sql`: **the server and database ALREADY track and transmit the exact cause and day of death!**

1. **Shared Types (`shared/types.ts:140-141`):**
   - `PublicPlayer.eliminationReason?: 'night_attack' | 'day_vote' | 'bodyguard_sacrifice'`
   - `PublicPlayer.eliminatedDay?: number`
2. **Server Lifecycle (`server/gameManager.ts`):**
   - Night deaths (`2556-2558`): sets `isAlive = false`, `eliminationReason = d.reason` (`'night_attack'` or `'bodyguard_sacrifice'`), `eliminatedDay = room.dayNumber`.
   - Day votes (`2673-2675`): sets `isAlive = false`, `eliminationReason = 'day_vote'`, `eliminatedDay = room.dayNumber`.
   - Public player serialization (`2812-2813`): `toPublicPlayer()` ALREADY emits both `eliminationReason` and `eliminatedDay` to every client (`ClientGameState.players[]`)!
   - Persistence (`supabaseStore.ts:128-129, 465-466` & `002_persistence_and_archive.sql:12-13`): `elimination_reason` & `eliminated_day` ALREADY persist across server restarts and reset cleanly on rematch/lobby reset (`1449-1450, 1524-1525`).
3. **Where the Gap Exists (`VERIFIED`):**
   - **Frontend UI ignores `eliminationReason`:**
     - `PlayerRosterStage.tsx:307-310`: renders `eliminatedRoleLabel ?? 'Out'`.
     - `PlayerListPanel.tsx:159-162`: renders `Eliminated · <Role>` (or `Eliminated`).
     - `PlayerDetailOverlay.tsx:102-104`: renders generic `Eliminated`.
     - `TargetSelectionOverlay.tsx`: marks dead players generically (`Eliminated`).
   - **`victoryChecker.ts` `fullRoster` (`shared/types.ts:311-320`, `victoryChecker.ts:154-170`):** `VictorySummary.fullRoster[]` omits `eliminationReason` and `eliminatedDay`.
   - **Client disconnect vs death clarity:** Disconnect/abandoned states (`isConnected === false`, `votingAbandoned === true`) stay independent of `isAlive` (`gameManager.ts:1239-1267`), which is correct, though UI chips must clearly separate `Reconnecting` from `KILLED` / `VOTED OUT`.

---

## 2. Proposed Stage E Taxonomy & Display Rules (`PROPOSED`)

### 2.1 Canonical Player Status Mapping

Create a pure shared helper (`src/components/game/playerStatus.ts` or export in `shared/types.ts`):

| Condition (`PublicPlayer`) | Primary Badge (`label`) | Visual Tone | Optional Detail (`PlayerDetailOverlay` / Subtext) |
| --- | --- | --- | --- |
| `p.isAlive === true` | `ALIVE` | Muted emerald / warm slate (normal active styling) | Independent sub-chips if needed: `Reconnecting` (`!p.isConnected`), `Excused` (`p.votingAbandoned`) |
| `!p.isAlive && p.eliminationReason === 'night_attack'` | `KILLED` | Crimson (`#8F353B` border / `#EE8C93` text) | `Killed · Night ${eliminatedDay}` |
| `!p.isAlive && p.eliminationReason === 'bodyguard_sacrifice'` | `KILLED` (`KILLED` primary badge, `SACRIFICED` or `Killed (Protected Ally)` detail) | Crimson (`#8F353B` border / `#EE8C93` text) | `Killed defending an ally · Night ${eliminatedDay}` (or `KILLED` badge in compact tiles + Sacrifice detail in overlay!) |
| `!p.isAlive && p.eliminationReason === 'day_vote'` | `VOTED OUT` | Burnished amber / rusted ochre (`#B58A4A` / `#D7B273`) | `Voted Out · Day ${eliminatedDay}` |
| `!p.isAlive && !p.eliminationReason` (legacy fallback) | `OUT` / `ELIMINATED` | Neutral muted gray | `Eliminated` |

> **Recommendation on Bodyguard Sacrifice (`bodyguard_sacrifice`):** Keep the primary roster badge as **`KILLED`** so players scanning the table immediately separate night-time violence from daytime consensus (`VOTED OUT`), while optionally showing *"Shielded Ally · Night X"* in `PlayerDetailOverlay` and `MORNING_ANNOUNCEMENT` (remember morning announcement `role: revealedRoleName` already signals who fell).

### 2.2 Interaction with `revealRoleOnElimination` Setting
- **Critical Rule:** `ALIVE` / `KILLED` / `VOTED OUT` reflects **public cause of death** (everyone saw the morning murder or daytime execution) and MUST remain visible even when `settings.revealRoleOnElimination === false`.
- **When `revealRoleOnElimination === true`:** Show `[VOTED OUT] · Sheriff` or `[KILLED] · Doctor` (respecting compact pixel space: e.g., `KILLED` / `VOTED OUT` badge + revealed role beneath).
- **When `revealRoleOnElimination === false`:** Show `[VOTED OUT] · Identity Hidden` or `[KILLED]` with **zero faction or role leakage**.

### 2.3 Disconnection & Abandonment Orthogonality
- Disconnected living player -> Status remains **`ALIVE`** + subtle **`Reconnecting`** pill (never mislabeled `KILLED` or `VOTED OUT`).
- Disconnected dead player -> Status remains **`KILLED`** or **`VOTED OUT`** (disconnect status is secondary or omitted after elimination).
- Timed-out voter (`votingAbandoned: true`) -> Remains **`ALIVE`** + **`Excused`** in `PlayerListPanel` / `VOTING` context.

### 2.4 Placement Across Every View (`Zero Clutter, Pixel Aesthetics`)

| Component | Compact Mobile (`< md`) Treatment | Desktop (`md+`) Treatment |
| --- | --- | --- |
| **`PlayerRosterStage.tsx`** (Players Dock Sheet) | Replace `{eliminatedRoleLabel ?? 'Out'}` with concise **`KILLED`** (crimson) or **`VOTED OUT`** (amber) chip + `revealedRoleName` if revealed (`[KILLED] · Doctor`). Must fit cleanly at `6–20` players without card inflation. | N/A (mobile component) |
| **`TargetSelectionOverlay.tsx`** (`20`-player adaptive grid) | Living targets keep clickable state; eliminated targets display compact `KILLED` / `VOTED OUT` badge (note: Psychic `dead_any` still unlocks both `KILLED` and `VOTED OUT` dead targets unless redesigned!). | N/A |
| **`PlayerDetailOverlay.tsx`** | Replace `Eliminated` header tag with full **`KILLED · Night X`** or **`VOTED OUT · Day X`** badge + revealed role if public. | N/A |
| **`PlayerListPanel.tsx`** (`md+` sidebar) | Also used in Desktop lobby/sidebar; replace `Eliminated` prefix with `Killed (N#)` / `Voted Out (D#)` badge cleanly. | Same |
| **`GamePage.tsx` `GAME_OVER` Roster + `VictorySummary.fullRoster`** | Include `eliminationReason` & `eliminatedDay` on `VictorySummary.fullRoster[]` (`shared/types.ts` + `victoryChecker.ts`) so both live players & archived/end screens preserve cause + day of elimination cleanly (`Survived` vs `Killed N2` vs `Voted Out D3`). | Same |
| **Shared Display Mode (`GamePage.tsx` `isDisplayMode`)** | Automatically picks up updated `PlayerListPanel` / roster badges. | Same |

---

## 3. Edge Cases Verified (`Stage E` Checklist)

1. **Reconnect Persistence:** Because `elimination_reason` & `eliminated_day` persist in `players` table (`supabaseStore.ts`), reconnecting or refreshing preserves `KILLED` / `VOTED OUT` identically.
2. **Rematch / Play Again:** `startMatch()` & `restartLobby()` (`gameManager.ts:1449-1450, 1524-1525`) already clear `eliminationReason = undefined` and `eliminatedDay = undefined`. Verified safe.
3. **Host Leave / Transfer:** Does not modify `eliminationReason`.
4. **Screen Readers:** `aria-label` on dead player tiles includes full spoken context (e.g., `"Elena, Killed on Night 2"` or `"Marcus, Voted Out on Day 1"`).
