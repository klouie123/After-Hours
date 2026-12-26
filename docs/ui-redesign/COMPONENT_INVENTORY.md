# AFTER HOURS — Component Inventory (Phase 2)

> Maps existing components and new reusable Midnight Pixel UI primitives under `src/components/ui/`.

---

## 1. New Reusable Design-System Primitives (`src/components/ui/PixelUI.tsx`)
All primitives are strictly presentational—zero game logic, timers, audio triggers, or network calls.

| Component | Variants / Props | Purpose |
| --- | --- | --- |
| `PixelPanel` | `tone: 'slate' \| 'surface' \| 'deep' \| 'brass' \| 'crimson' \| 'info'`, `padded` | Stepped retro frame container with subtle inner bevel highlight and dark edge shadow. |
| `PixelSectionHeader` | `kicker`, `title`, `rightSlot`, `icon` | Consistent terminal kicker + display title + optional right-side metadata/action slot. |
| `PixelButton` | `variant: 'primary' \| 'secondary' \| 'danger' \| 'ghost'`, `size: 'sm' \| 'md' \| 'lg'`, `fullWidth` | Tactile stepped button (`>= 44px` touch target for `md`/`lg`), crisp active press, clear disabled & `focus-visible` states. |
| `StatusTag` | `tone: 'neutral' \| 'brass' \| 'crimson' \| 'success' \| 'info' \| 'muted'`, `icon` | Square retro terminal label pairing **icon + text** (never color-only). Used for faction, alive/eliminated, ready, connected, and QA states. |
| `FactionBadge` | `faction: 'crew' \| 'imposter' \| 'independent'` | Standardizes Crew (`Shield`), Imposter (`Flame`), and Independent (`Compass`) emblem + text pairing. |
| `TerminalReadout` | `label`, `value`, `tone` | Compact monospace metadata display for room codes, counts, and countdowns (`tabular-nums`). |
| `PixelNotice` | `tone: 'error' \| 'info' \| 'brass' \| 'success'`, `icon` | Alert/empty/system notice banner using full hairline border + icon (no thick left stripe). |
| `PixelDivider` | `tone: 'subtle' \| 'brass' \| 'crimson'` | Crisp stepped hairline divider between sections inside panels. |

---

## 2. Existing Components Upgraded In-Place (Contracts Preserved)

| Component Path | Redesign Summary | Protected Contracts Preserved |
| --- | --- | --- |
| `src/index.css` | Midnight Pixel `@theme` tokens, stepped panel/button utility classes, crisp `:focus-visible`, subtle pixel dither overlay, scrollbar & safe-area polish. | `env(safe-area-inset-*)`, `@media (orientation: landscape)`, `overflow-x: hidden`, `-webkit-perspective`, `-webkit-transform-style`, `.card-face-front`, `.card-face-back`. |
| `index.html` | Add `Silkscreen` font (400, 700), update `<meta name="theme-color" content="#17191F">`, update `<body>` base colors to `#17191F` / `#E8D9B7`. | Title, OG meta tags, viewport-fit=cover. |
| `src/services/assets.ts` | Point all 6 scene slots to cohesive gothic 16-bit pixel-art illustrations generated in Phase 2. | Export shape `SCENE_IMAGES` & `SceneImageKey`. |
| `src/components/shared/SceneBackdrop.tsx` | Tuned scrim gradients anchored on `#17191F` / `#101217` + subtle pixel dither overlay. | Zero-broken-image CSS fallback, `referrerPolicy="no-referrer"`, `overlayStrength` API. |
| `src/components/shared/AvatarGlyph.tsx` | Crisp stroke weight and framing support for player emblem tiles. | All 20 `AvatarId` icons mapped. |
| `src/components/shared/ErrorBoundary.tsx` | Midnight Pixel error frame with `PixelPanel` & `PixelButton`. | Error catching and reset handler. |
| `src/components/narrator/CinematicNarrator.tsx` | Retro adventure dialogue stage, crisp phase/day kicker, urgency icon on `<= 10s` countdown, structured retro Audio Deck popover with `44px` controls, clear EN/FIL mixer sliders, and live library progress. | `buildVoiceLibraryStatus`, `getSampleVoiceKey`, `landscape-compact-card`, `sm:grid-cols-4`, no `GEMINI_API_KEY`, single-play `audioEngine.playNarratorEvent`, no speech synthesis. |
| `src/components/roles/PrivateRoleCard.tsx` | Sealed gothic tarot pixel card back, structured dossier hierarchy (`FACTION`, `ABILITY`, `SPECIAL`, `INSTINCT`, `MARK`, `ALLIES`, `OBJECTIVE`), clear `>= 44px` reveal/hide button. | `inlineMode`, `pointerEvents`, `aria-hidden`, `visibility`, `specialInstructions`, `overflow-y-auto` strictly on inner child, `landscape-compact-role`. |
| `src/components/player/NightActionPanel.tsx` | Crisp retro target selection tiles with square emblem wells, explicit selection check + confirmed badge, non-color countdown warning, prominent `Confirm Action` / `Update Target` and `Skip Tonight`, locked `Night Action Passed` dossier. | `min-[380px]:grid-cols-2`, `text-base sm:text-sm`, no `'activate'`, all test strings intact. |
| `src/components/voting/VotingPanel.tsx` | Retro tribunal ballot board with clear `UNTIMED` readout, sealed progress guard, non-blocking `Imposter Ally` crimson warning, unmistakable `Seal Final Vote` vs `Abstain`, and framed `tallySummary` verdict. | `min-[380px]:grid-cols-2`, `!voteStatus.tallySummary` guard, `onVote(null)` handling, all test strings intact. |
| `src/components/player/PlayerListPanel.tsx` | Square pixel-framed guest roster tiles with icon+text Ready/Alive/Eliminated/Connected/Bot/Ally tags, prominent Private Imposter Roster, `44px` mobile bot/host controls. | `Private Imposter Roster`, `Imposter Ally · <roleName>`. |
| `src/components/chat/ChatPanel.tsx` | Retro terminal comms panel with crisp channel tabs, square avatar frames, clean message bubbles, `44px` mobile send button, and iOS-safe composer. | `text-base sm:text-sm`, `enterKeyHint="send"`. |
| `src/components/lobby/HostSettingsDrawer.tsx` | Crisp stepped configuration panel with `44px` selects/toggles, auto-balanced role preview bar, and clear untimed voting explanation. | Full `HostSettingsPanel` props and handlers. |
| `src/components/pause/PauseOverlay.tsx` | Vintage suspended-clock terminal overlay with `Resume Match` prominence and live chat/roster tabs. | `lg:grid-cols-12`, all pause props. |

---

## 3. Page Upgrades In-Place

| Page Path | Redesign Summary |
| --- | --- |
| `src/App.tsx` | Midnight Pixel boot screen, recovery screen, and sticky reconnect banner (all WS/reconnect/idempotency logic untouched). |
| `src/pages/HomePage.tsx` | Full pixel-art gothic manor hero, crisp stepped title/CTA hierarchy, 3 core pillars, filterable Role Registry with faction badges & icons, Privacy card, accessible Archive modal (`Esc` + backdrop close + `85dvh`). |
| `src/pages/CreateRoomPage.tsx` | Framed manor setup card, 20-emblem square selector (`>= 44px`), Min/Max player range readout, clear host-plays-too guidance. |
| `src/pages/JoinRoomPage.tsx` | Framed council hall join card, Player vs Shared Display segmented tabs, bold terminal room-code box, 20-emblem picker. |
| `src/pages/LobbyPage.tsx` | Header room readout, stepped guest-count readiness meter (`min..max`), `Copy Code` / `Invite Link` / `Mark Ready` / `Start Match` hierarchy, QA bot controls, responsive 2-col layout. |
| `src/pages/GamePage.tsx` | Mobile header **now shows active phase label** + pause/reconnect, Shared Display mode styled as gothic retro projection screen, `ROLE_BRIEFING` prominence, `GAME_OVER` victory dossier, crisp bottom thumb nav (`>= 48px` targets) with pixel indicator. |
