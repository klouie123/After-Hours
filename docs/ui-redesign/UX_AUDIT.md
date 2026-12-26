# AFTER HOURS — UX & Design Audit (Phase 1)

> Manual Impeccable-equivalent review (`critique`, `audit`, `shape`, `adapt`, `harden`) conducted strictly against the inspected source code prior to editing.

---

## 1. Summary Assessment
The existing interface is **functionally reliable and privacy-hardened**, with strong responsive fundamentals (`100dvh`, safe-area helpers, iOS 16px input guard, WebKit-safe role card). However, visually and ergonomically it reads like a **generic dark SaaS/editorial template** rather than a distinctive **2D dark gothic mystery adventure game** with crisp terminal clarity.

---

## 2. Prioritized Findings

### P0 — Blocking / Dangerous Usability Issues
*No gameplay-blocking defects were found in the pre-edit baseline (85/85 test suites pass).* One high-risk UX clarity gap is raised to P1 below rather than P0 since functionality works cleanly.

### P1 — Major Usability Issues

1. **Weak Phase & Turn-State Signposting on Small Screens (`GamePage.tsx`, `CinematicNarrator.tsx`)**
   - **Affected screens:** Main gameplay on `< 640px` portrait phones.
   - **Evidence:** In `GamePage.tsx:669`, `PHASE_LABELS[state.phase]` is `hidden sm:inline`. On 320px–639px devices, the sticky header shows only `AFTER HOURS` and `Pause`—players who switch to Chat, Players, or Role lose immediate phase context.
   - **Proposed solution:** Render a compact phase label + room code strip or inline phase badge inside the mobile header while preserving single-line truncation and keeping sticky header height compact (`<= 15%` combined with bottom nav).

2. **Sub-44px Touch Targets on Several Mobile Interactive Controls (`LobbyPage.tsx`, `GamePage.tsx`, `CinematicNarrator.tsx`, `PlayerListPanel.tsx`, `PrivateRoleCard.tsx`, `HomePage.tsx`)**
   - **Affected screens:** Lobby, Game, Narrator Audio Controls, Player List, Role Card, Archive Modal.
   - **Evidence:** Multiple interactive buttons/controls use `min-h-[34px]`, `min-h-[36px]`, `min-h-[38px]`, or `min-w-[36px]` (e.g., narrator speed/skip/replay/sliders/captions/mute buttons `p-2 min-w-[36px] min-h-[36px]`, `Copy`/bot controls `min-h-[38px]`, `End Match` `min-h-[38px]`, `Make Host` `min-h-[36px]`, `Test Voice`/`Test SFX` `min-h-[34px]`).
   - **Proposed solution:** Raise mobile interactive hit targets to `>= 44×44px` (`min-h-[44px]`) where space permits without causing horizontal overflow at 320px.

3. **Muted Text Contrast Fails WCAG AA on Dark Surfaces (`src/index.css`, all pages/components)**
   - **Affected screens:** Global (metadata, timestamps, placeholders, inactive states, footer, objective text).
   - **Evidence:** `#6F6B63` on `#18181D` has ~3.1:1 contrast; `#6F6B63` on `#0A0A0C` has ~3.7:1 contrast. Both are below the 4.5:1 WCAG AA requirement for small body/metadata text (`11–13px`).
   - **Proposed solution:** Migrate muted text token to `#A9A9B1` on `#17191F` (~7.5:1) / `#292A31` (~5.8:1) / `#34343D` (~4.9:1), and secondary dim metadata to at least `#93939E` (~4.8:1 on `#292A31` and ~6.0:1 on `#17191F`). Keep brass `#D4AB6A` (or `#C9A05D` for text) checked for AA readability against dark slate.

4. **Color-Only Distinction for Some States & Insufficient Faction Icon+Text Pairing (`HomePage.tsx`, `GamePage.tsx`, `LobbyPage.tsx`, `PlayerListPanel.tsx`)**
   - **Affected screens:** Home Role Registry, Game Over Roster, Lobby Ready Status, Chat Messages.
   - **Evidence:** In `HomePage.tsx:289`, faction labels rely heavily on text color; in `GamePage.tsx:365`, `Won`/`Lost` is mainly color-shifted; in `LobbyPage.tsx`, `Ready` vs `Not ready` lacks a clear visual state chip on the left/status line for instant scanning across 6–20 guests.
   - **Proposed solution:** Pair faction/state badges with geometric retro symbols/icons (e.g., `Shield` Crew, `Flame` Imposter, `Compass` Independent, `Check`/`Clock` Ready, `Skull`/`Eye` Eliminated) plus clear text labels.

5. **Focus Visibility Missing on Custom Interactive Elements (Global)**
   - **Affected screens:** Buttons, tabs, cards, selects, checkboxes, and range inputs across all pages.
   - **Evidence:** Inputs use `focus:outline-none focus:border-[#C9A45C]`, and many buttons have no explicit `focus-visible` ring styling. Keyboard and switch-control users lack unmistakable stepped focus outlines.
   - **Proposed solution:** Define a consistent global `:focus-visible` rule using a crisp 2px brass outline (`outline: 2px solid #D4A960; outline-offset: 2px;`) in `src/index.css`.

### P2 — Noticeable Improvements

6. **Generic Editorial/SaaS Visual Language Instead of 2D Retro Mystery (`HomePage`, `LobbyPage`, `GamePage`, `src/assets/images/`)**
   - **Affected screens:** All screens.
   - **Evidence:** Heavily rounded `rounded-2xl` / `rounded-xl` cards, soft `backdrop-blur-md` glass chrome, photorealistic B&W backgrounds, and `Cormorant Garamond` serif headings give a modern hotel/luxury-editorial look rather than a crisp **Midnight Pixel** hybrid pixel-art + retro terminal mystery game.
   - **Proposed solution:** Replace scene backgrounds with cohesive 16-bit gothic pixel-art illustrations, introduce crisp stepped pixel-framed panels (`0px–2px` sharp geometry with inset bevels & notched corners), add a pixel display font (`Silkscreen` / `Press Start 2P` with clean fallback, strictly for short titles/headings/badges — never body prose), and use `IBM Plex Mono` for terminal metadata/codes/timers.

7. **Lobby Start-Match Readiness & Requirements Clarity (`LobbyPage.tsx`)**
   - **Affected screens:** Lobby header banner.
   - **Evidence:** When `state.players.length < state.settings.minPlayers`, the `Start Match` button is disabled without an inline requirement readout directly next to the button explaining how many more guests are needed.
   - **Proposed solution:** Display a clear terminal status readout right above/beside the Start button (e.g., `NEED 3 MORE` or `READY TO START`) with a stepped progress bar showing seated players vs min/max.

8. **Archive Modal Lacks Keyboard Escape & Backdrop Click Close + Safe Overflow Padding (`HomePage.tsx`)**
   - **Affected screens:** Home Personal Match Archive modal.
   - **Evidence:** Clicking the backdrop or pressing `Escape` does not close the modal; `max-h-[85vh]` doesn't use `85dvh` for mobile dynamic toolbars.
   - **Proposed solution:** Add Escape key handler, backdrop click-to-dismiss, `role="dialog" aria-modal="true"`, and `max-h-[85dvh]` + `pt-safe pb-safe`.

9. **Narrator Audio Controls Popover Feels Dense on Narrow Phones (`CinematicNarrator.tsx`)**
   - **Affected screens:** Narrator control bar when `showAudioMenu` is toggled open on 320px–390px viewports.
   - **Evidence:** Range sliders, checkboxes, EN/FIL buttons, and library progress text sit inside a tight dark box with `text-[11px]` and small `py-1` controls.
   - **Proposed solution:** Style as a structured retro audio deck with crisp labeled sliders, clear checkbox wrappers with adequate hit area, separated `Language`, `Mixer`, and `Voice Library Status` zones, and `min-h-[44px]` Test Voice / Test SFX buttons.

10. **Mobile Bottom Tab Bar + Sticky Header Aggregate Height & Label Clarity (`GamePage.tsx`)**
    - **Affected screens:** Mobile gameplay (`320px–767px`, especially short landscape).
    - **Evidence:** Top bar `h-12` + bottom bar `min-h-16` plus safe-area insets are close to 15% on short 667px phones (and >15% on 390px–420px landscape). The `Story` / `Role` / `Chat` / `Players` bar uses `rounded-full` floating dot for action-waiting.
    - **Proposed solution:** Make the waiting-action indicator a crisp pulsing-free brass pixel marker + accessible label, and tighten landscape header/nav chrome slightly so primary gameplay always stays prominent.

11. **Long Localized Filipino String Wrapping (`CinematicNarrator.tsx`, `NightActionPanel.tsx`, `VotingPanel.tsx`)**
    - **Affected screens:** Story stage, Action buttons, Voting headers.
    - **Evidence:** Filipino translations in `narrationLocalization.ts` can be 15–30% longer than English strings; `whitespace-nowrap` on wide action buttons could squeeze on 320px screens.
    - **Proposed solution:** Ensure action rows use `flex-wrap` with `min-w-0` / `break-words`, allow button labels to wrap gracefully only below tight widths, and verify all headers/captions wrap cleanly without horizontal scroll.

### P3 — Visual Polish

12. **Inconsistent Card Radius, Border Opacity & Panel Hierarchy (Global)**
    - **Evidence:** Components mix `rounded-lg`, `rounded-xl`, `rounded-2xl`, `border-white/5`, `border-white/8`, `border-white/10`, `border-white/12`, `border-white/15`.
    - **Proposed solution:** Standardize on the **Midnight Pixel** border/panel tokens (`--mp-border`, `--mp-border-strong`, `--mp-border-brass`, `--mp-border-crimson`, crisp stepped `0–2px` panel geometry).

13. **Countdown Urgency Feedback (`CinematicNarrator.tsx`, `NightActionPanel.tsx`)**
    - **Evidence:** Timer shifts color at `<= 10s` (`text-[#E06C7C]`) without an explicit non-color cue (e.g., warning icon/state label).
    - **Proposed solution:** Pair low-time state with an `AlertTriangle` / `Clock` icon + crisp brass/crimson terminal framing (`10s` or less), keeping zero distracting flicker/flashing.

14. **Visual Craft of `PrivateRoleCard.tsx` Face-Up & Face-Down Hierarchy**
    - **Evidence:** Face-up card works safely on WebKit, but faction emblem, title, ability, instinct card, and win condition can feel flat and text-heavy during a quick glance in `ROLE_BRIEFING`.
    - **Proposed solution:** Frame with subtle retro dossier sections (`FACTION`, `ABILITY`, `SPECIAL`, `OBJECTIVE`), distinct pixel-art sealed card-back artwork, and clear brass divider lines while strictly preserving the WebKit-safe DOM structure (`visibility`, `pointerEvents`, `aria-hidden`, inner scroll child only).

---

## 3. Screen-by-Screen 13-Point Audit Matrix

| Screen | New Player Clarity | Phase Clarity | Primary vs Secondary CTA | Timer Clarity | Player Status Scan | Target Confirm | Disabled / Eliminated Obvious | Role Privacy | Mobile Reach | No Clip/Overflow | Portrait + Landscape | Dialogs/Drawers | Long/FIL Wrapping |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Home | Pass | N/A | Pass | N/A | N/A | N/A | N/A | N/A | Needs P1 hit-target | Pass | Pass | Needs P2 Esc/dvh | Pass |
| Create/Join | Pass | N/A | Pass | N/A | N/A | Pass (Emblem) | Pass | N/A | Pass | Pass | Pass | N/A | Pass |
| Lobby | Pass (add P2 min bar) | Pass | Pass | N/A | Needs P1 badges | N/A | Pass | N/A | Needs P1 hit-target | Pass | Pass | N/A | Pass |
| Role Briefing | Pass | Needs P1 mobile phase | Pass | N/A | Pass | N/A | Pass | Pass | Pass | Pass | Pass | N/A | Pass |
| Night Actions | Pass | Needs P1 mobile phase | Pass | Pass (add P3 cue) | Pass | Pass | Pass | Pass | Pass | Pass | Pass | N/A | Needs P2 wrap |
| Discussion/Voting | Pass | Needs P1 mobile phase | Pass | Pass (`Untimed`) | Needs P1 badges | Pass | Pass | Pass | Pass | Pass | Pass | N/A | Needs P2 wrap |
| Execution/Ending | Pass | Pass | Pass | N/A | Needs P1 icon+text | N/A | Pass | Pass | Pass | Pass | Pass | N/A | Pass |
| Settings/Narrator | Pass | Pass | Needs P2 hierarchy | Pass | N/A | N/A | Pass | N/A | Needs P1 hit-target | Needs P2 reflow | Pass | Inline panel | Needs P2 wrap |

---

## 4. Non-Negotiable Preservation Constraints Verified
- Zero edits to `game/`, `server/`, `shared/`, `supabase/`, `scripts/`, `public/audio/`, `src/services/audio.ts`, `src/services/audioRegistry.ts`, `src/services/narrationLocalization.ts`, `src/services/gameApi.ts`, `src/services/realtime.ts`, or deployment configs.
- Zero changes to `VICTORY_CHECK`, Night 1 truce, Confirm vs Skip semantics, immutable voting, Imposter intelligence, pause/resume, or `buildClientState`.
- All 85 automated test suite contracts (including static source-string assertions) preserved.
