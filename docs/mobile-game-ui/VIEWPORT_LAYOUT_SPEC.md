# AFTER HOURS — Viewport Layout Spec (Zero Document Scroll)

> **Stage:** Layout Architecture Specification — **PROPOSED** (No CSS/JSX changes made).  
> **Date:** 2026-12-25  
> **Core Goal:** During active gameplay (`ROLE_ASSIGNMENT` through `EXECUTION`), mobile viewports render inside a **fixed `h-[100dvh] overflow-hidden` game shell** with **no document-level vertical scrolling**. Only internal regions (player overflow strip when 15–20 players, chat message feed, role card details, audio menu popover) scroll internally.

---

## 1. Vertical Budget — Portrait Mobile (`h-[100dvh]`, `overflow-hidden`)

```text
┌─────────────────────────────────────────────┐  y = 0 (pt-safe)
│ CompactGameHeader           [44px fixed]    │  Day · Phase · Countdown · Pause · Net chip
├─────────────────────────────────────────────┤
│ FixedNarratorStage          [156–184px]     │  Scene art + Phase Title + RESERVED 3-line
│   + fixed caption box + compact icon bar    │  caption box + Replay/Audio/Captions/Mute
├─────────────────────────────────────────────┤
│                                             │
│ PlayerRosterStage           [flex-1, min 0] │  ALWAYS-VISIBLE compact player cards
│   (6–12 players: fit without scrolling!)    │  (13–20 players: compact grid + inner scroll
│   (13–20 players: inner overflow-y-auto)    │   with subtle scroll fade indicator)
│                                             │
├─────────────────────────────────────────────┤
│ SkillDeck                   [92–108px]      │  Contextual horizontal cards (Role, Instinct,
│   (hidden/slender during non-action phases) │  Passive/Objective, Skip Tonight)
├─────────────────────────────────────────────┤
│ ActionConfirmDock           [0 or 54–62px]  │  Shown when staging/confirming/voting
├─────────────────────────────────────────────┤
│ BottomGameDock              [54–56px+safe]  │  Role · Chat(●) · Notes · Audio · Guests
└─────────────────────────────────────────────┘  y = 100dvh (pb-safe)
```

### Exact Pixel Height Verification Across Target Devices (`PROPOSED`)

| Device Profile | Viewport (CSS px) | Safe Areas (est.) | Header | Narrator (Fixed) | SkillDeck | Confirm (if active) | Bottom Dock | **Player Stage Remaining** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Small Android (`360×640`) | `360 × 640` | `0` | `44px` | `144px` | `88px` | `52px` | `54px` | **`258px`** (fits 6–9 cards nicely!) |
| Ultra-Compact (`320×568`) | `320 × 568` | `0` | `44px` | `124px` | `80px` | `50px` | `52px` | **`218px`** (fits 2×3 or 3×2 compact + scroll) |
| Modern Android (`390×844`) | `390 × 844` | `top ~40, bot ~20` | `44px` | `172px` | `102px` | `56px` | `56px` | **`354px`** (fits 6–12 cards without scroll!) |
| Large Android (`412×915`) | `412 × 915` | `top ~36, bot ~16` | `44px` | `184px` | `108px` | `56px` | `56px` | **`415px`** (fits up to 15 cards!) |
| Compact Landscape (`667×375`) | `667 × 375` | `sides ~20` | `40px` | **Left col (42%)** | **Right col bottom** | Right dock | `44px` side/bot | **2-column split — zero scroll!** |
| Wide Landscape (`844×390`) | `844 × 390` | `sides ~44, bot ~16` | `40px` | **Left col (40%)** | **Right col bottom** | Right dock | `44px` | **2-column split — generous room!** |
| Tablet / Desktop (`>= 768px`) | `768×1024` / `1280×720` | `0` | `52px` | Main left stage | Main bottom | Main dock | Persistent side rail | Chat / Guests / Role live side-by-side |

---

## 2. Compact Player Card Sizing Rules (6–20 Players)

**Goal:** Never shrink touch targets below usable mobile ergonomics (`>= 44px` height!). Use **adaptive grid columns** + **internal scroll for large lobbies (13–20)** rather than microscopic unreadable pills.

| Player Count | Portrait Columns (`360–430px`) | Portrait Columns (`320px`) | Card Min Height | Displayed Info on Card |
| --- | --- | --- | --- | --- |
| **6 players** | `3 cols × 2 rows` (or `2×3`) | `2 cols × 3 rows` | `64–72px` | Avatar glyph, short name (truncate 1 line), alive/dead ring, dot/icon for Host/Bot/Ally/DC/Selected |
| **7–9 players** | `3 cols × 3 rows` | `2 cols × 4–5 rows` | `58–64px` | Same compact set |
| **10–12 players** | `3 cols × 4 rows` | `3 cols × 4 rows` | `52–58px` | Same compact set + inner scroll if viewport `< 700px` tall |
| **13–20 players** | `4 cols × 4–5 rows` (inner scroll) | `3 cols × 5–7 rows` (inner scroll) | `48–52px` (`min 44px`) | Compact avatar + 1-line truncated name + border/corner status icon; full details on tap (`PlayerDetailOverlay`) |

- **Status Indicators on Compact Cards (Zero Text Clutter):**
  - Alive: `#292A31` fill, `#464652` border
  - Eliminated: `#1C1E25` fill, dimmed `opacity-65`, crossed-out name, Skull badge
  - Disconnected / Reconnecting: corner crimson `WifiOff` icon
  - Living Imposter Ally *(strictly living Imposters only)*: `#2B2126` tint, `#8F353B` border + `Flame` icon
  - Executioner Mark *(PROPOSED, Executioner only)*: brass crosshair corner marker
  - Confirmed Night Target: `#213329` tint, `#5F9E78` border + `Check` icon
  - Staged Selection: `#3A3022` fill, `#D7B273` (`2px`) border
  - Locked (e.g., Doctor `lastProtectedTargetId`): dimmed + small `Lock` icon

---

## 3. Landscape Layout (`orientation: landscape` and `max-height: 520px`)

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ CompactGameHeader (40px): Day · Phase · Timer · Pause · Net             │
├────────────────────────────────┬────────────────────────────────────────┤
│ FixedNarratorStage (40% width) │ PlayerRosterStage (60% width, flex-1)  │
│   Scene art + Title            │   4–5 cols compact player cards        │
│   Reserved caption box         ├────────────────────────────────────────┤
│   Compact audio icon bar       │ SkillDeck + ActionConfirmDock          │
└────────────────────────────────┴────────────────────────────────────────┘
```

- Eliminates the `D-09` vertical chrome squeeze (`~28–30%` header+bottom nav loss on short landscape screens) by shifting the bottom navigation actions into compact icons inside the header or thin left/right edge rail on `max-height: 520px`.

---

## 4. Z-Index & Overlay Layer Stack (`PROPOSED`)

| Layer | `z-index` | Element | Scroll Behavior |
| --- | --- | --- | --- |
| Base Game Frame | `z-0` | `GameViewportShell` (`h-[100dvh] overflow-hidden`) | Locked — **zero body scroll** |
| Stage Content | `z-10` | Header, Narrator, PlayerRosterStage, SkillDeck | Internal scroll in PlayerRoster (13–20 only) |
| Sticky Game Docks | `z-20` | `ActionConfirmDock`, `BottomGameDock` | Fixed inside shell |
| Popover / Info | `z-30` | Skill info popover, Audio deck sheet, Private notes sheet | Internal scroll if needed |
| Modal Overlays | `z-40` | `ChatBottomSheet`, `PrivateRoleOverlay`, `PlayerDetailOverlay`, `PauseOverlay` | Dimmed backdrop (`#101217/75`), **internal scroll only** |
| Drag Ghost Portal | `z-50` | `DragOverlayGhost` (`pointer-events-none`) | Follows pointer |
| Critical Banner | `z-60` | Reconnect / Error / Toast | Non-blocking |

- **Exception (`GAME_OVER`):** Match summary contains full 6–20 player reveal roster + winners + actions; render inside a full-height overlay panel with **internal `overflow-y-auto`** while keeping the outer viewport locked at `h-[100dvh]`.
- **Exception (Lobby / Home / Create / Join):** Outside active gameplay; keep standard responsive scrolling.
