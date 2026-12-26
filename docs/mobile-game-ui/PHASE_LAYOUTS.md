# AFTER HOURS — Phase-by-Phase Mobile Layouts

> **Stage:** Layout Specification — **PROPOSED** (Zero code changes made).  
> **Date:** 2026-12-25  
> **Shared Invariant:** Every active gameplay phase uses the same fixed shell (`CompactGameHeader` + `FixedNarratorStage` + `PlayerRosterStage` + contextual `SkillDeck` + `BottomGameDock`), avoiding jarring full-page reflows.

---

## 1. Phase Matrix Overview

| Phase (`GamePhase`) | Timer Type | Narrator Mode | Player Roster State | SkillDeck / Action Surface | Chat Writable (`VERIFIED`) |
| --- | --- | --- | --- | --- | --- |
| `LOBBY` | None | N/A (LobbyPage) | Full Lobby list | Host settings / Bots | `lobby` |
| `ROLE_ASSIGNMENT` | `18s` default | Fixed scene | Dimmed/neutral seats | Prompt card: **Open My Role** | None (public read) |
| `ROLE_BRIEFING` | Untimed (human ready) | Compact header cue | Readiness dots on seats | Sealed **My Role** card + **I'm Ready** CTA | None (public read) |
| `NIGHT_INTRO` (*Nightfall*) | **`15s`** default | Atmospheric focus | Night-tinted seats | Passive/Objective cards visible; Imposter Chat dot unlocks | `imposter` only (living Imposters) |
| `NIGHT_ACTIONS` | `30s` default shared | Compact scene + timer | **Active drop/tap targets** | **Active SkillCard(s) + Skip Tonight** + `ActionConfirmDock` | `imposter` only (living Imposters) |
| `NIGHT_RESOLUTION` | Instant | Brief resolving state | Locked | Locked (clear any drag ghost) | None |
| `MORNING_ANNOUNCEMENT` | `12s` default | Expanded caption focus | Victim(s) update to Eliminated | Private Notes badge pulses if new clue arrived | `public`, `imposter` |
| `DISCUSSION` | `120s` default | Compact scene + timer | Tappable for info | Passive/Objective cards + quick **Chat** CTA | `public`, `imposter` |
| `VOTING` | Untimed (`Untimed` chip) | Compact hall scene | **Active ballot targets** | `Cast Your Vote` bar + **Seal Final Vote** / **Abstain** | `public`, `imposter` |
| `EXECUTION` | `12s` default | Verdict focus | Executed guest dimmed | `tallySummary` card inside stage (sealed count hidden!) | `public`, `imposter` |
| `VICTORY_CHECK` | Instant | Transitional | Unchanged | Locked | None |
| `GAME_OVER` | None | End dossier overlay | Full reveal list (internal scroll) | Return to Lobby / Save Archive / Leave Room | `public`, `lobby` (`ghost` readable) |
| *Any Phase (`isPaused`)* | Frozen (`pausedRemainingMs`) | Dimmed paused backdrop | Read-only live status | All action cards disabled; **PauseOverlay** sheet with live Chat & Resume | `public` ALWAYS open when paused (+ `imposter` / `ghost`) |

---

## 2. Key Phase Details

### A. `ROLE_BRIEFING` (Untimed)
- Shows `readyCount / eligibleHumans` progress pill in the header/top strip.
- Launches **`PrivateRoleOverlay`** CTA prominently; on mobile it opens sealed (tap-to-reveal) with WebKit-safe flip (`PrivateRoleCard.tsx`).
- Desktop (`>= 768px`) keeps `inlineMode={true}` non-flipping card.
- **`I'm Ready`** button stays anchored in the thumb zone until confirmed (`Ready — Waiting for Others`).

### B. `NIGHT_INTRO` — Nightfall (`15s`)
- Displays the newly adjusted **15-second authoritative countdown** in both `CompactGameHeader` and `FixedNarratorStage` (single `useServerCountdown` instance).
- Gives players time to hear/read the Nightfall narration, check their **Passive / Objective** cards, and lets living Imposters coordinate in `ChatBottomSheet` (`Imposters` channel opens at `NIGHT_INTRO`).
- Active night skill cards display a subtle `"Unlocks in 00:XX"` locked preview (`drag` disabled until `NIGHT_ACTIONS`).

### C. `NIGHT_ACTIONS` (Shared `30s` Default)
- **Active actors** see their role card (and/or Instinct card for Crew Guests) + `Skip Tonight` chip in `SkillDeck`.
- Dragging or tapping an eligible player stages them and reveals `ActionConfirmDock` (`Confirm Action` / `Update Target`).
- **Low time (`<= 10s`):** Header/timer border shifts to `#8F353B` crimson with `AlertTriangle` icon + subtle tick cue (`<= 5s`, existing `CountdownTimer.tsx:46`).
- **After `Skip Tonight`:** Card locks into **`Night Action Passed`** state; player can still browse roster, check Imposter chat (if living Imposter), or open Private Notes until shared countdown reaches `00:00`.
- **Passive roles** (Accomplice, Mayor, Joker, Survivor, Executioner today) see a calm *"Quiet Hour — No action tonight"* indicator alongside their Passive/Objective card so they never wonder if the game froze!

### D. `DISCUSSION` (`120s` Default)
- `SkillDeck` collapses to compact **Notes / Objective** chips (maximizing vertical room for the player roster and story).
- Floating quick-open **Chat** pill/badge on `BottomGameDock` displays unread count so players open `ChatBottomSheet` over the live stage and keep seeing who is connected/alive.
- Eliminated guests see their **Ghost** indicator + Ghost Chat unread dot.

### E. `VOTING` (Untimed, Immutable)
- Live sealed progress (`X of Y sealed`) displays in the voting bar while `!voteStatus.tallySummary`.
- Tapping any alive other player highlights them in crimson (`#B0464E`) and surfaces `Seal Final Vote` + `Abstain` in `ActionConfirmDock`.
- Living Imposters see the existing non-blocking `Imposter Ally` warning if selecting a teammate (`VotingPanel.tsx:181-185`).
- Mayor sees their private `2× Vote Weight` badge.
- Once cast (`hasVoted`), targets lock immediately (`Ballot Sealed`), preserving `Abstain` / selection privacy.

### F. **Shared Display Mode (`state.isDisplayMode === true`)**
- Completely bypasses the mobile game shell, `SkillDeck`, `ActionConfirmDock`, `BottomGameDock`, `PrivateRoleOverlay`, and `ChatBottomSheet`.
- Preserves the full-screen public-only `CinematicNarrator` stage (`GamePage.tsx:241-301`) with live authoritative timer and zero private role/action exposure.
