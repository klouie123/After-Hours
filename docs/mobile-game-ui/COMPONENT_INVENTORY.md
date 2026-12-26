# AFTER HOURS — Component Inventory (Current vs. Proposed Mobile Game Shell)

> **Stage:** Read-Only Mobile Game & Role Ability Architecture Audit  
> **Date:** 2026-12-25  
> **Status Tags:** `VERIFIED` (exists in workspace), `PROPOSED` (future component architecture — not yet built).

---

## 1. Existing UI & Service Inventory (`VERIFIED`)

### Pages (`src/pages/`)
| File | Responsibility | Keep / Refactor Role |
| --- | --- | --- |
| `src/pages/HomePage.tsx` | Landing screen, navigation to Create/Join, Archive modal | **KEEP** (unchanged; out of active match scope) |
| `src/pages/CreateRoomPage.tsx` | Create private room form, emblem picker, player range | **KEEP** |
| `src/pages/JoinRoomPage.tsx` | Join with room code, Player vs. Shared Display toggle | **KEEP** |
| `src/pages/LobbyPage.tsx` | Waiting room, readiness meter, QA bot controls, `HostSettingsPanel` | **KEEP** |
| `src/pages/GamePage.tsx` | Active match orchestrator (`isDisplayMode`, `storyStage`, tabs, pause, victory, role briefing, private notes) | **REFACTOR** into fixed-viewport mobile game shell (preserve Shared Display Mode & all callback props) |

### Game & Shared Components (`src/components/`)
| File | Responsibility | Disposition (`PROPOSED`) |
| --- | --- | --- |
| `src/components/narrator/CinematicNarrator.tsx` | Scene backdrop, phase/day badge, timer badge, typewriter title/captions, expandable audio deck (EN/FIL, mixer, Test Voice/SFX) | **REFINE** — extract compact fixed-height stage mode with reserved caption region + popover audio drawer (preserve all `audioEngine` bindings & `localizeNarratorEvent`) |
| `src/components/player/NightActionPanel.tsx` | Simultaneous night prompt UI, target grid, anonymous tip textarea, Confirm / Update Target / Skip Tonight | **WRAP / REPLACE presentation** inside new `SkillDeck` + `PlayerRosterStage` + `ActionConfirmBar`, reusing `resolveNightActionTargetId` and exact submission semantics |
| `src/components/player/PlayerListPanel.tsx` | Full guest list with status tags, Private Imposter Roster, host transfer, lobby bot controls | **KEEP** for Lobby & expanded `PlayerDetailOverlay`; pair with compact `PlayerRosterStage` during active play |
| `src/components/voting/VotingPanel.tsx` | Secret council ballot, target grid, Imposter Ally warning, `Seal Final Vote`, `Abstain`, `tallySummary` | **REFINE / INTEGRATE** with `PlayerRosterStage` + `VoteConfirmBar` (preserve `!voteStatus.tallySummary` secrecy guard & `onVote(null)` return contract) |
| `src/components/roles/PrivateRoleCard.tsx` | WebKit-safe 3D flip role card, concealed DOM stripping, `inlineMode` for desktop `ROLE_BRIEFING` | **KEEP** inside new `PrivateRoleOverlay` sheet (preserve `backface-hidden` inner scroll structure & DOM-empty concealed state) |
| `src/components/chat/ChatPanel.tsx` | Segmented channel tabs (`lobby`/`public`/`imposter`/`ghost`), message list, send input | **KEEP** inside new `ChatBottomSheet` overlay with internal scrolling and safe-area keyboard handling |
| `src/components/pause/PauseOverlay.tsx` | Frozen match screen with `pausedRemainingMs`, live Chat/Players tabs, Resume button | **REFINE** to fit fixed-viewport shell cleanly without page scrolling |
| `src/components/lobby/HostSettingsDrawer.tsx` | Min/max range, auto-balance preview, Discussion & Shared Night sliders, rule toggles | **KEEP** (unchanged unless future host setting approval) |
| `src/components/shared/CountdownTimer.tsx` | `useServerCountdown` hook + `formatDuration` (single-fire `firedDeadlineRef`, clock-skew offset) | **KEEP UNTOUCHED** (single source of truth for countdowns) |
| `src/components/shared/AvatarGlyph.tsx` | Maps 20 `AvatarId` emblems to Lucide icons | **KEEP** (reuse on compact player cards & drag ghost) |
| `src/components/shared/SceneBackdrop.tsx` | Pixel scene art + vignette/dither overlay | **KEEP** (fixed behind narrator stage) |
| `src/components/ui/PixelUI.tsx` | `PixelPanel`, `PixelButton`, `StatusTag`, `FactionBadge`, `PixelNotice`, `PixelDivider` | **EXTEND** carefully (add skill-card primitives without altering existing button/tag contracts) |

### Client Services (`src/services/`)
| File | Role | Protected? |
| --- | --- | --- |
| `src/services/gameApi.ts` | REST client, memory token, `NightActionDraftKeyTracker`, wake-retry, error helpers | **PROTECTED** (reuse directly) |
| `src/services/realtime.ts` | WebSocket subscription, ping/pong (`42s` stale), revision mismatch refresh | **PROTECTED** (reuse directly) |
| `src/services/phaseDeadlineReconciler.ts` | D-01 bounded server-authoritative deadline polling controller | **PROTECTED** (reuse directly) |
| `src/services/audio.ts` | Web Audio mixer, ambience, SFX, narrator playback, dedupe | **STRICTLY PROTECTED** |
| `src/services/audioRegistry.ts` | 46-entry manifest (32 ready MP3s) | **STRICTLY PROTECTED** |
| `src/services/narrationLocalization.ts` | EN/FIL caption localization | **STRICTLY PROTECTED** |
| `src/services/assets.ts` | Scene & card-back image imports | **KEEP** |
| `src/services/apiConfig.ts` | API/WS origin builder | **KEEP** |
| `src/services/matchArchive.ts` | Match archive persistence | **KEEP** |
| `src/services/supabaseAuth.ts` | Optional Google/Supabase sign-in | **KEEP** |

---

## 2. Proposed New Mobile Game UI Components (`PROPOSED`)

| Component (Suggested Path) | Purpose | Notes |
| --- | --- | --- |
| `src/components/game/GameViewportShell.tsx` | Fixed `h-[100dvh] overflow-hidden` flex/grid frame with safe-area padding & zero document scroll | Host for active match (`>= LOBBY` exit, excludes `GAME_OVER` if scroll summary preferred or scrolls internally) |
| `src/components/game/CompactGameHeader.tsx` | Single-row `44–48px` header: Day/Phase label, authoritative countdown badge, connection chip, Pause, Host Next | Fixes `D-06` truncation by moving room code to Player/Menu overlay on `< 380px` |
| `src/components/game/FixedNarratorStage.tsx` | Fixed-height scene frame + reserved 2–3 line caption box + compact Audio/Language/Caption icon bar | Opens Audio Deck as an overlay sheet/popover so controls never push player stage offscreen |
| `src/components/game/PlayerRosterStage.tsx` | Always-visible compact player cards (6–20 seats), adaptive grid/strip, target-drop zone registration, status badges | Exposes `data-player-id` bounds for pointer drop hit-testing; shows Imposter Ally markers only to living Imposters |
| `src/components/game/PlayerDetailOverlay.tsx` | Tap-on-player inspection sheet (avatar, alive/eliminated, revealed role, connection state, host transfer, Imposter Ally badge if authorized) | Never leaks unrevealed secret role data |
| `src/components/game/SkillCard.tsx` | Unified Midnight Pixel skill/status/objective card (active reusable, limited-use, passive, conditional, utility/info, objective) | Visually distinguishes draggable vs. tap-only vs. info-only cards; enforces `touch-action: none` ONLY on draggable active cards |
| `src/components/game/SkillDeck.tsx` | Horizontal/grid contextual deck housing role card(s), Instinct card (Crew Guest), Pass/Skip chip, and status/objective cards | Collapses cleanly during non-action phases; supports keyboard focus & roving selection |
| `src/components/game/DragOverlayGhost.tsx` | Pointer-tracked floating card clone + target reticle during drag-and-drop | Rendered in a fixed `pointer-events-none` portal layer (`z-50`) using `transform: translate3d(...)` |
| `src/components/game/ActionConfirmDock.tsx` | Fixed bottom confirmation strip showing selected ability + target, anonymous tip input drawer, Confirm / Update Target / Skip Tonight / Seal Vote / Abstain | Keeps primary action inside thumb zone without covering the player roster |
| `src/components/game/ChatBottomSheet.tsx` | Slide-up overlay sheet wrapping `ChatPanel` with internal scrolling & unread badge | Does not unmount Story/SkillDeck; preserves draft when switching back |
| `src/components/game/PrivateRoleOverlay.tsx` | Full/bottom modal sheet wrapping `PrivateRoleCard` | Forces `isRoleRevealed = false` on close, phase shift, or `visibilitychange` |
| `src/components/game/BottomGameDock.tsx` | Fixed bottom action dock (`Role`, `Chat` + unread dot, `Notes`, `Audio`, `Menu/Players`) | Every button `>= 44×44px` on both portrait and landscape touch screens |
