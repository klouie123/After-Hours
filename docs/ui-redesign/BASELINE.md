# AFTER HOURS — UI Redesign Baseline Report (Phase 0)

> Generated before modifying any source files. Every statement is explicitly labeled **VERIFIED**, **INFERRED**, or **UNKNOWN**.

---

## 1. Framework, Runtime & Build System
- **Framework:** React 19.0.1 SPA bundled with Vite 8.3.0 (`@vitejs/plugin-react` 6.1.1) and Tailwind CSS v4.3.3 (`@tailwindcss/vite`). **VERIFIED** (`package.json`, `vite.config.ts`).
- **Backend / Realtime:** Express 4.21.2 + `ws` 8.23.4 bundled via `esbuild` from `server.ts` → `server.js`. **VERIFIED** (`package.json`).
- **Language & Checkers:** TypeScript 7.0.2 (`npm run lint` runs `tsc --noEmit`). **VERIFIED** (`package.json`).
- **Motion & Icons:** `framer-motion` 15.0.3, `lucide-react` 0.546.0. **VERIFIED** (`package.json`).
- **Test Runner:** `npm test` runs `tsx tests/runAllTests.ts` (85 suites, including static source-string contract checks and `react-dom/server` `renderToStaticMarkup` checks). **VERIFIED**.
- **Git Metadata:** `.git/` directory is absent in this container snapshot. Branch/diff commands are unavailable. **VERIFIED** (`docs/coding-loop/STATE.md`, sandbox inspection).
- **Impeccable Slash Commands:** Not installed as a dependency or platform command in Google AI Studio Build. Manual equivalent design review methodology applied (`critique`, `audit`, `document`, `shape`, `adapt`, `harden`). **VERIFIED**.

---

## 2. Existing Design Tokens, Fonts & Visual Assets
- **Global CSS:** `src/index.css` (141 lines). Uses `@import "tailwindcss";` and `@theme` tokens:
  - Colors: `--color-obsidian: #0a0a0c`, `--color-charcoal: #121216`, `--color-slate-card: #18181d`, `--color-slate-elevated: #202027`, `--color-gold: #c9a45c`, `--color-gold-soft: #dfd0ae`, `--color-burgundy: #8b2635`, `--color-burgundy-bright: #b83b4d`, `--color-ivory: #f0ede6`, `--color-ash: #9b968b`, `--color-muted: #6f6b63`. **VERIFIED**.
  - Fonts (via Google Fonts link in `index.html`): `Cormorant Garamond` (display serif), `Plus Jakarta Sans` (body sans), `IBM Plex Mono` (mono). **VERIFIED** (`index.html`, `src/index.css`).
  - Helpers: `.perspective-card`, `.preserve-3d`, `.backface-hidden`, `.card-face-front`, `.card-face-back`, `.pb-safe`, `.pt-safe`, `.px-safe`, `.pb-mobile-nav`, `.landscape-compact-card`, `.landscape-compact-role`, `.film-grain`, `@media (prefers-reduced-motion: reduce)`. **VERIFIED**.
- **Visual Assets (`src/assets/images/` via `src/services/assets.ts`):** 6 photorealistic monochrome/sepia gothic JPGs (`hero_manor_night`, `scene_morning_fog`, `scene_voting_hall`, `scene_paused_hour`, `scene_game_over`, `card_back_emblem`). No pixel-art scene assets exist yet. **VERIFIED** (`src/assets/images/hero_manor_night_1797972755619.jpg` inspected visually; `src/services/assets.ts` inspected).
- **Audio Assets (`public/audio/{en,fil}/`):** 32 MP3 files present (16 EN, 16 FIL; 14 pending out of 46 total manifest slots). Baseline SHA-256 checksums captured in `/tmp/audio_baseline.sha256` (32 lines). **VERIFIED**.
- **Icons:** Lucide line icons via `src/components/shared/AvatarGlyph.tsx` (20 player emblems) and UI action icons across pages/components. **VERIFIED**.

---

## 3. Routes, Screens & Component Ownership

| Screen / Route | File | Role & Ownership | Status |
| --- | --- | --- | --- |
| Boot / Session Check / Recovery | `src/App.tsx` | State-driven SPA router (`home` \| `create` \| `join` \| `display_join`), reconnect wake-retry loop, `NightActionDraftKeyTracker`, recovery banner & screen. | **VERIFIED** |
| Home / Landing + Archive Modal | `src/pages/HomePage.tsx` | Hero, How to Play, 15-role Registry filter, Privacy promise, optional Supabase Auth & Match Archive modal, footer. | **VERIFIED** |
| Create Room | `src/pages/CreateRoomPage.tsx` | Display name, 20-emblem picker, Min/Max player range (6–20), form validation. | **VERIFIED** |
| Join Room / Shared Display | `src/pages/JoinRoomPage.tsx` | Player vs Shared Display segmented switch, room code input (`?room=` deep-link supported), name, emblem picker. | **VERIFIED** |
| Lobby | `src/pages/LobbyPage.tsx` | Room code & invite link copy, Ready / Start Match controls, QA bot toolbar, mobile tab switcher (`players`/`settings`/`chat`), 2-column desktop workspace, `lobby_welcome` narration trigger. | **VERIFIED** |
| Main Game + Display Mode | `src/pages/GamePage.tsx` | Compact sticky header, Shared Display mode, mobile bottom 4-tab bar (`story`/`role`/`chat`/`players`), tablet/desktop 12-col sticky side panel, `ROLE_BRIEFING`, `ROLE_ASSIGNMENT`, `NIGHT_ACTIONS`, `DISCUSSION`, `VOTING`, `EXECUTION`, `GAME_OVER`, private notes. | **VERIFIED** |

### Shared Components (`src/components/`)
- `src/components/narrator/CinematicNarrator.tsx` — Scene stage, day/phase metadata, phase countdown, typewriter captions, speed/skip/replay/audio-menu/captions/mute controls, `buildVoiceLibraryStatus`. **VERIFIED**.
- `src/components/roles/PrivateRoleCard.tsx` — WebKit-safe 3D flip card (`revealed=false` default, `inlineMode` on desktop `ROLE_BRIEFING`, unmounts secret strings when hidden). **VERIFIED**.
- `src/components/player/NightActionPanel.tsx` — Private night prompt, `Shared Night Countdown`, confirmed target banner, `Update Target`, `Skip Tonight`, locked `Night Action Passed`, anonymous tip textarea. **VERIFIED**.
- `src/components/player/PlayerListPanel.tsx` — Private Imposter Roster (living Imposters only), player rows with seat/host/bot/ready/alive/connected/ally states, bot profile select/remove, host transfer. **VERIFIED**.
- `src/components/voting/VotingPanel.tsx` — Secret Council Ballot, `Untimed` marker, Mayor weight notice, Imposter Ally warning markers (non-blocking), `Seal Final Vote`, `Abstain`, sealed lock card, `tallySummary` verdict panel. **VERIFIED**.
- `src/components/chat/ChatPanel.tsx` — Multi-channel tabs (`lobby`, `public`, `imposter`, `ghost`), message feed, iOS-safe `text-base sm:text-sm` composer. **VERIFIED**.
- `src/components/lobby/HostSettingsDrawer.tsx` — `HostSettingsPanel` (player range, auto-balanced role preview, discussion/night timers, untimed voting note, rule toggles). **VERIFIED**.
- `src/components/pause/PauseOverlay.tsx` — Full-stage suspension overlay with `paused_hour` backdrop, Resume button (`canResume`), live chat + player list. **VERIFIED**.
- `src/components/shared/AvatarGlyph.tsx` — 20 Lucide emblem mappings. **VERIFIED**.
- `src/components/shared/CountdownTimer.tsx` — `useServerCountdown` hook + `formatDuration`. **VERIFIED**.
- `src/components/shared/ErrorBoundary.tsx` — React error boundary fallback screen. **VERIFIED**.
- `src/components/shared/SceneBackdrop.tsx` — Background scene image + scrim + film grain with CSS fallback. **VERIFIED**.

### Components Combining UI Presentation with State/Logic
- `src/App.tsx`: Owns WS subscription, wake-retry loop, auth session, archive calls, idempotency key tracker, and renders boot/recovery screens. **VERIFIED**.
- `src/pages/GamePage.tsx`: Owns countdown hook call, audio unlock/atmosphere triggers, tab auto-switch rules, `inFlightActionsRef` busy scope lock, visibility auto-conceal listener, and `PrivateRoleCard` privacy state. **VERIFIED**.
- `src/pages/LobbyPage.tsx`: Triggers `lobby_welcome` narration, mute sync, clipboard copy, and local tab/bot-profile UI state. **VERIFIED**.
- `src/components/narrator/CinematicNarrator.tsx`: Owns typewriter interval, `audioEngine.playNarratorEvent`, audio prefs subscription, and inline audio settings popover. **VERIFIED**.
- **Rule:** None of those state hooks, audio triggers, or server handlers will be moved or altered during the UI redesign. **VERIFIED**.

---

## 4. Responsive Breakpoints & Modal/Notification Systems
- **Breakpoints used:** Tailwind defaults (`sm: 640px`, `md: 768px`, `lg: 1024px`, `xl: 1280px`) plus custom `min-[380px]:` for 2-col target/ballot grids and `(orientation: landscape) and (max-height: 520px)`. **VERIFIED**.
- **Modals / Drawers / Overlays:**
  - Personal Match Archive modal in `HomePage.tsx` (centered fixed overlay, `max-h-[85vh] overflow-y-auto`). **VERIFIED**.
  - Inline audio settings panel inside `CinematicNarrator.tsx` (expands in-flow). **VERIFIED**.
  - `PauseOverlay.tsx` (replaces story stage in-flow, not a global portal modal). **VERIFIED**.
- **Toasts / Notifications:** No global toast manager; inline error banners in `LobbyPage`, `GamePage`, `CreateRoomPage`, `JoinRoomPage`, `ChatPanel`, and sticky `recoveryBanner` in `App.tsx`. **VERIFIED**.
- **Loading / Error / Empty / Disconnected states:**
  - Boot check screen (`App.tsx`). **VERIFIED**.
  - Full-screen reconnect/expired recovery screen + active-game sticky `recoveryBanner` (`App.tsx`). **VERIFIED**.
  - Inline connection status retry chip in `LobbyPage` and `GamePage` headers. **VERIFIED**.
  - Empty states in `ChatPanel` and `HomePage` archive modal. **VERIFIED**.
  - `ErrorBoundary` fallback. **VERIFIED**.

---

## 5. Major User Journey Map (18/18 Mapped)
1. Open application → `App.tsx` boot check → `HomePage.tsx`. **VERIFIED**.
2. Create a room → `CreateRoomPage.tsx` → `gameApi.createRoom`. **VERIFIED**.
3. Configure room settings → `CreateRoomPage.tsx` (range) & `HostSettingsPanel` inside `LobbyPage.tsx`. **VERIFIED**.
4. Join a room → `JoinRoomPage.tsx` (also `?room=CODE` & `?view=display`). **VERIFIED**.
5. Manage lobby and ready status → `LobbyPage.tsx` + `PlayerListPanel.tsx` (+ host bot controls). **VERIFIED**.
6. Start a match → `LobbyPage.tsx` `Start Match` button (host only, min/max bounds). **VERIFIED**.
7. View and reveal role information → `PrivateRoleCard.tsx` (Role tab or `ROLE_BRIEFING`). **VERIFIED**.
8. Complete role briefing → `GamePage.tsx` `ROLE_BRIEFING` banner (`I'm Ready`) + `PrivateRoleCard`. **VERIFIED**.
9. Perform night actions → `NightActionPanel.tsx` inside `GamePage.tsx` story stage. **VERIFIED**.
10. Use Skip Tonight and change pending target → `NightActionPanel.tsx` (`Update Target`, `Skip Tonight`, `Night Action Passed`). **VERIFIED**.
11. Night resolution & morning announcement → `CinematicNarrator.tsx` (`scene_morning_fog` / `morning_deaths` / `morning_peaceful` / `morning_key_crew_loss`). **VERIFIED**.
12. Participate in discussion → `CinematicNarrator.tsx` + `ChatPanel.tsx` (`public` channel). **VERIFIED**.
13. Vote or abstain → `VotingPanel.tsx` (`Seal Final Vote`, `Abstain`). **VERIFIED**.
14. Execution & role reveal → `VotingPanel.tsx` `tallySummary` + `CinematicNarrator.tsx`. **VERIFIED**.
15. Continue or victory/defeat → `GamePage.tsx` `GAME_OVER` section (`fullRoster`, `independentWinners`, Return to Lobby, Save to Archive, Leave). **VERIFIED**.
16. Reconnect after temporary disconnect → `App.tsx` `startWakeRetryLoop` + `recoveryNotice` + header reconnect button. **VERIFIED**.
17. Pause and resume → `GamePage.tsx` header `Pause` + `PauseOverlay.tsx` `Resume Match`. **VERIFIED**.
18. Access settings and narrator controls → `CinematicNarrator.tsx` controls bar & inline Audio/Language mixer popover. **VERIFIED**.

---

## 6. Baseline Automated Verification Results (Pre-Edit)
- `npm test` (`tsx tests/runAllTests.ts`): **PASS** — **85/85 test suites passed**. **VERIFIED**.
- `npm run lint` (`tsc --noEmit`): **PASS** — 0 errors. **VERIFIED**.
- `npm run build` (`vite build` + `esbuild server.ts` → `server.js`): **PASS** — `dist/` built in 1.01s (`index.html` 1.55 kB, CSS 45.11 kB, JS 827.80 kB); `server.js` 239.4 kb built in 23ms. **VERIFIED**.
- Audio checksum baseline: **32/32 MP3 files hashed** to `/tmp/audio_baseline.sha256` (16 EN, 16 FIL). **VERIFIED**.
- Real physical mobile device testing: **UNKNOWN** (no physical Android/iOS devices in container).
- Headless Chromium browser automation: **UNKNOWN** (not verified in baseline; will check if available during Phase 5).

---

## 7. Existing Test Contracts on UI Source Files (Must Preserve)
Inspected across `tests/runAllTests.ts`, `tests/stageUpdates.test.ts`, `tests/autoBalanceAudio.test.ts`, `tests/imposterIntelligence.test.ts`, and `tests/flexibleNightActions.test.ts`:
- `src/index.css`: `env(safe-area-inset-bottom)`, `env(safe-area-inset-top)`, `env(safe-area-inset-left)`, `@media (orientation: landscape)`, `overflow-x: hidden`, `-webkit-perspective`, `-webkit-transform-style`, `.card-face-front`, `.card-face-back`.
- `src/pages/GamePage.tsx`: `min-h-[100dvh]`, `pb-mobile-nav`, `md:grid-cols-12`, `xl:col-span-8`, `md:hidden fixed bottom-0`, `setIsRoleRevealed(false)`, `inFlightActionsRef`, `key={activePrompt.promptId}`, `sharedRemainingMs={remainingMs}`, `window.addEventListener('pointerdown', unlockOnce`, `audioEngine.unlock()`.
- `src/pages/LobbyPage.tsx`: `min-h-[100dvh]`, `md:grid-cols-12`, `overflow-x-auto`, `audioEngine.playNarratorEvent(state.narrator)`, `[state.narrator.id]`, `audioEngine.setMuted(!state.settings.audioEnabled)`, `window.addEventListener('pointerdown', unlockOnce`, no `CinematicNarrator`, no `speechSynthesis`.
- `src/components/chat/ChatPanel.tsx`: `text-base sm:text-sm`, `enterKeyHint="send"`.
- `src/components/voting/VotingPanel.tsx`: `min-[380px]:grid-cols-2`, `of {voteStatus.eligibleVotersCount} sealed` preceded by `!voteStatus.tallySummary`, `const ok = await onVote(null);`, strings `Untimed`, `Ballot Sealed`, `Votes are final and cannot be changed.`, `Seal Final Vote`, `Abstain`, `Imposter Ally · <roleName>`.
- `src/components/player/NightActionPanel.tsx`: `min-[380px]:grid-cols-2`, `text-base sm:text-sm`, no `'activate'`, strings `Shared Night Countdown`, `Current Confirmed Target: <name>`, `Update Target`, `Skip Tonight`, `Confirm Action`, `Night Action Passed`, no `Decision Sealed`.
- `src/components/player/PlayerListPanel.tsx`: strings `Private Imposter Roster`, `Imposter Ally · <roleName>`.
- `src/components/pause/PauseOverlay.tsx`: `lg:grid-cols-12`.
- `src/components/roles/PrivateRoleCard.tsx`: `overflow-y-auto`, `landscape-compact-role`, `inlineMode`, `pointerEvents:`, `aria-hidden`, `visibility:`, `specialInstructions`, no `overflow-hidden`/`overflow-y-auto` on `.card-face-(front|back)` element itself.
- `src/components/narrator/CinematicNarrator.tsx`: `buildVoiceLibraryStatus`, `getSampleVoiceKey`, `landscape-compact-card`, `sm:grid-cols-4`, no `GEMINI_API_KEY`.
- `src/components/shared/CountdownTimer.tsx`: `onExpire`, `firedDeadlineRef`.
- `src/App.tsx`: `isStaleNightActionError(err)`, `refreshAuthoritativeState()`, `isVotingClosedError(err)`.
