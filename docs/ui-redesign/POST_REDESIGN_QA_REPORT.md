# AFTER HOURS — Post-Redesign Mobile & Gameplay Regression QA Report

> **Stage:** Read-Only Post-Redesign QA Audit (Midnight Pixel UI Redesign)  
> **Date:** 2026-12-25  
> **Overall Verdict:** **`PASS WITH LIMITATIONS`**  
> **Source Changes Made:** **None** (strictly read-only inspection; only this report file was created).

---

## 1. Executive Summary

The completed **Midnight Pixel** UI redesign passes all automated acceptance tests (**85/85**), TypeScript type checking (`tsc --noEmit`), full frontend/backend production build (`npm run build`), audio byte-integrity checks (**32/32 MP3s match `/tmp/audio_baseline.sha256`**, `dist/audio` exact match), and client secret/speech hygiene checks.

It is rated **`PASS WITH LIMITATIONS`** rather than unconditional `PASS` because:
1. **No headless browser or physical mobile device testing** could be executed in this sandbox (no Chromium/Chrome/Playwright installed; no Android/iOS devices).
2. **Git metadata (`.git/`) is absent**, so an independent `git diff` / `git status` verification of modified files cannot be performed here.
3. **Several non-blocking UI/audio/resilience findings** were identified during line-by-line inspection (logged below as **D-01** through **D-09**, **not modified** during this read-only audit).

---

## 2. Baseline Documents & Modified-File Verification

All six redesign documents under `docs/ui-redesign/` were read and compared against the live workspace:
- `BASELINE.md` — Read; verified framework, scripts, and protected source-contract inventory.
- `UX_AUDIT.md` — Read; verified P1/P2/P3 findings against current implementation.
- `DESIGN_SYSTEM.md` — Read; verified color tokens, typography roles, framing, and reduced-motion rules.
- `COMPONENT_INVENTORY.md` — Read; verified `PixelUI.tsx` primitives and upgraded components.
- `IMPLEMENTATION_REPORT.md` — Read; cross-checked claimed updates against actual source files.
- `REGRESSION_REPORT.md` — Read; cross-checked prior verification results and remaining QA gaps.

**Git Diff Verification:** **`NOT RUN`** — `.git/` directory does not exist in this container snapshot (`NO_GIT_DIR`), so an independent Git diff of every modified file cannot be verified in this stage. File scope was verified against the redesign docs and direct source inspection.

**Protected Assets Check:** The 6 legacy unused photorealistic JPGs remain untouched in `src/assets/images/` (alongside the 6 new `pixel_*.jpg` assets). No MP3 files, source files, database schemas, dependencies, or deployment configs were modified.

---

## 3. Automated Verification Results

Inspected `package.json` scripts first:
- `"test": "tsx tests/runAllTests.ts"`
- `"lint": "tsc --noEmit"` *(Note: `npx tsc --noEmit` is identical to `npm run lint`, not a separate script.)*
- `"build": "npm run build:frontend && npm run build:backend"`

| Check | Command | Status | Exact Result |
| --- | --- | --- | --- |
| Acceptance Test Suite | `npm test` | **PASS** | Exit 0 — `All 85 test suites passed.` |
| TypeScript / Lint Check | `npm run lint` (`tsc --noEmit`) | **PASS** | Exit 0 — zero errors or warnings. |
| Separate `npx tsc --noEmit` | Same as `npm run lint` | **SKIPPED (duplicate)** | Identical to `npm run lint` per `package.json`. |
| Production Build | `npm run build` | **PASS** | Exit 0 — `dist/index.html` 1.58 kB, `dist/assets/index-Ck1UlJET.css` 47.72 kB (gzip 9.53 kB), `dist/assets/index-6QuTB9kj.js` 842.55 kB (gzip 243.00 kB), `server.js` 239.4 kb. |
| Vite Advisories (non-fatal) | `npm run build` output | **INFO** | Pre-existing `__dirname` warning (`vite.config.ts:81:40`) and >500 kB chunk-size advisory on main JS bundle (`842.55 kB`). |
| Audio SHA-256 Baseline | `sha256sum -c /tmp/audio_baseline.sha256` | **PASS** | 32/32 MP3 files verified (`FAIL_COUNT: 0`). |
| Built Audio Parity | `diff -rq public/audio dist/audio` | **PASS** | `DIST_AUDIO_EXACT_MATCH` (16 EN + 16 FIL MP3s). |
| Client Security / TTS Scan | `grep -rnIE 'speechSynthesis\|GEMINI_API_KEY\|SUPABASE_SERVICE_ROLE_KEY\|SUPABASE_SECRET_KEY' src/` | **PASS** | `CLEAN_NO_MATCHES`. |
| Headless Browser Testing | `which chromium chromium-browser google-chrome firefox playwright puppeteer` | **NOT RUN** | `NO_BROWSERS_FOUND` in sandbox container. |
| Live Physical Device Testing | Android Chrome / iOS Safari | **NOT RUN** | No physical mobile devices or device farm available. |

---

## 4. Gameplay Regression Inspection

Inspected source integration across `src/App.tsx`, `src/pages/*`, `src/components/*`, and verified alignment with the 85 passing test suites:

| Area | Status (Source + Tests) | Notes & Evidence |
| --- | --- | --- |
| Room creation & joining | **PASS (Static + Tests)** | `CreateRoomPage.tsx` and `JoinRoomPage.tsx` enforce min/max range bounds, clean room code input (`A-Z0-9`), and Player vs. Shared Display segmented switch. |
| Lobby readiness & host settings | **PASS (Static + Tests)** | `LobbyPage.tsx` shows stepped readiness meter (`Need X more` / `Ready to start`), QA bot controls, and `HostSettingsDrawer.tsx` preserves auto-balanced role preview and `Untimed` voting note. |
| Player list & player status | **PASS (Static + Tests)** | `PlayerListPanel.tsx` pairs icons + text (`Ready`, `Not ready`, `Alive`, `Eliminated`, `Host`, `Bot`, `Reconnecting`) and preserves `Private Imposter Roster` & `Imposter Ally · <roleName>` gated to living Imposters. |
| Private role assignment & briefing | **PASS (Static + Tests)** | `GamePage.tsx:491-568` preserves `ROLE_BRIEFING` human readiness (`I'm Ready`), desktop `inlineMode`, and mobile sealed flip card. |
| Role-card reveal & conceal | **PASS (Static + Tests)** | `PrivateRoleCard.tsx:243-252` never renders secret strings in the DOM while concealed; `GamePage.tsx` re-conceals on tab switch (`195`, `200`), `VOTING`/`ROLE_BRIEFING` phase switch (`171`), and `visibilitychange` (`211`). WebKit-safe structure preserved (`overflow-y-auto` strictly on inner child `242`). |
| Night action submission & target changes | **PASS (Static + Tests)** | `NightActionPanel.tsx` preserves Confirm vs. Skip (`skip: false` vs. `skip: true`), `Update Target`, `Current Confirmed Target: <name>`, `Skip Tonight`, `Night Action Passed`, and `NightActionDraftKeyTracker` idempotency in `App.tsx:77-82,613-639`. |
| Shared night countdown | **PASS (Static + Tests)** | Single source of truth `remainingMs` passed from `GamePage.tsx:124-133` into both `CinematicNarrator` and `NightActionPanel` (`sharedRemainingMs={remainingMs}` at line `455`). |
| Discussion countdown & transition to voting | **PASS (Static + Tests)** | Uses same `useServerCountdown` hook + `onPhaseDeadlineExpired`; see dedicated countdown analysis below (**D-01**). |
| Immutable voting & manual abstention | **PASS (Static + Tests)** | `VotingPanel.tsx` preserves `Untimed`, `!voteStatus.tallySummary` guard adjacent to sealed counter, `Seal Final Vote`, `Abstain` (`onVote(null)` returning `boolean` via `GamePage.tsx:475`), `Ballot Sealed`, and non-blocking `Imposter Ally` warning. |
| Vote resolution, execution & match-end | **PASS (Static + Tests)** | `VotingPanel.tsx:88-113` renders `tallySummary` safely; `GamePage.tsx:321-429` displays Victory dossier, independent winners, full roster with `FactionBadge` + `Won`/`Lost` `StatusTag`, Return to Lobby (host), Save to Archive (excluded for QA bot matches), and Leave Room. |
| Pause & resume | **PASS (Static + Tests)** | `GamePage.tsx:218,312-320` and `PauseOverlay.tsx` freeze timers, keep chat/player list live, and enforce `pause.canResume`. |
| Reconnection & phase restoration | **PASS (Static + Tests)** | `App.tsx:116-263,342-375` and `src/services/realtime.ts` implement wake-retry loop, `visibilitychange`/`pageshow`/`online` checks, revision pong mismatch refresh, and recovery banner/screen. |
| Shared display mode | **PASS (Static + Tests)** | `GamePage.tsx:241-301` renders public-only narrator stage with zero private role, prompt, ally, or hidden chat components. |

### Dedicated Check: Mobile Countdown Reaching Zero Without Reload
- **Mechanism inspected:** `src/components/shared/CountdownTimer.tsx:34-55`, `src/App.tsx:303-331`, `src/services/realtime.ts:13-56,164-200`.
- **How it works:** When `remainingMs === 0`, `useServerCountdown` fires `onExpire(deadlineAt)` once per deadline. `App.tsx`'s `handlePhaseDeadlineExpired` triggers an immediate `refreshAuthoritativeState()` (`GET /api/state`) and schedules bounded fallback retries at **+600ms, +1500ms, and +3000ms**. Whenever the WebSocket pushes a new state or closes/reconnects, `clearDeadlineReconcile()` stops redundant polls and `applyAuthoritativeState` updates `gameState` if `next.revision >= prev.revision`.
- **Identified resilience edge case (see D-01):** If the backend transition takes longer than 3s after client expiry (e.g., slow mobile cellular RTT, server cold wake, or >3s clock skew) *and* the WebSocket is silently half-open (ping stale timeout is `42s` in `realtime.ts:14`), polling stops after `+3000ms` until the next WS event, visibility change, or manual reconnect. Actual mobile countdown behavior remains **`NOT RUN`** until verified on Android Chrome.

---

## 5. Audio Regression Inspection

| Area | Status | Notes & Evidence |
| --- | --- | --- |
| Audio asset integrity | **PASS** | `/tmp/audio_baseline.sha256` exists (32 entries: 16 EN, 16 FIL); `sha256sum -c` passed with `FAIL_COUNT: 0`; `dist/audio` matches `public/audio` byte-for-byte. |
| Protected audio services untouched | **PASS (Inspection)** | `src/services/audio.ts`, `src/services/audioRegistry.ts`, and `src/services/narrationLocalization.ts` contain expected manifest, localization, and fallback logic with no `speechSynthesis` or API keys. |
| Narrator playback & pause | **PASS WITH LIMITATION** | Automatic single-play per `event.id`, `Replay`, `Skip` (typewriter text only), and `Mute/Unmute` work via `CinematicNarrator.tsx:103-106,426-492`. There is **no dedicated voice Pause/Resume button** — pausing voice requires toggling Mute or Narrator checkbox (see **D-02**). |
| EN/FIL language switching | **PASS (Static + Tests)** | `CinematicNarrator.tsx:231-248` calls `audioEngine.unlock()` and `updatePreferences({ language: lang })`; captions re-localize immediately via `localizeNarratorEvent`. |
| Volume & mixer controls | **PASS WITH LIMITATION** | All three sliders (`Narrator`, `Ambience`, `SFX`) and enable checkboxes update `audioEngine.updatePreferences`. Two **pre-existing** quirks exist in `src/services/audio.ts` (see **D-02**) and a `<label>` wrapping quirk exists in `CinematicNarrator.tsx` (see **D-04**). |
| Captions & missing-recording fallback | **PASS (Static + Tests)** | `buildVoiceLibraryStatus` displays accurate manifest progress (`32 / 46`), and missing assets fall back silently to synchronized captions with zero retry loops. |
| Mobile audio control usability | **PASS WITH LIMITATION** | Main bar icon buttons are `44×44px` on `<640px`, but `Test Voice`/`Test SFX` drop to `38px` at `>=640px` (landscape phones), speed pills are `40px` on mobile, and sliders are `28px` min-height (see **D-03** & **D-04**). |

---

## 6. Responsive & Accessibility Audit (Static Inspection)

> Browser rendering at **320 / 360 / 390 / 412 / 768 / 1280px** (portrait & landscape) is **`NOT RUN`** because no browser automation tool is installed in this sandbox. Findings below are verified from JSX/Tailwind source and exact WCAG luminance calculations.

### WCAG AA Contrast Verification (Computed)
All primary text/accent pairings pass WCAG AA (`>= 4.5:1`), **except** one token edge case:
- `#E8D9B7` on `#17191F` (**12.58:1**) / `#292A31` (**10.23:1**) — **AA-PASS**
- `#F4ECDA` on `#292A31` (**12.15:1**) / `#8F353B` (**6.52:1**) — **AA-PASS**
- `#A9A9B1` on `#17191F` (**7.53:1**) / `#292A31` (**6.12:1**) / `#34343D` (**5.28:1**) — **AA-PASS**
- `#D7B273` on `#17191F` (**8.79:1**) / `#292A31` (**7.15:1**) / `#101217` (**9.37:1**) — **AA-PASS**
- `#101217` on `#B58A4A` (**5.98:1**) — **AA-PASS**
- `#EE8C93` on `#292A31` (**5.99:1**) / `#3B2226` (**6.10:1**) / `#2B2126` (**6.53:1**) — **AA-PASS**
- `#8ED0A6` on `#213329` (**7.47:1**) — **AA-PASS**
- `#95BCE5` on `#222D3B` (**7.04:1**) — **AA-PASS**
- `#94949F` on `#17191F` (**5.85:1**) / `#101217` (**6.24:1**) / `#292A31` (**4.76:1**) — **AA-PASS**
- `#94949F` on `#34343D` (**4.10:1**) — **AA-LARGE** *(not currently rendered directly on `#34343D`, logged as **D-05**)*

### Viewport & Layout Assessment (Static)
- **320px / 360px Portrait:** `NightActionPanel.tsx:157` and `VotingPanel.tsx:134` use `grid-cols-1 min-[380px]:grid-cols-2`, preventing cramped 2-column cards. Lobby tabs use `overflow-x-auto`. Potential tight header truncation in `GamePage.tsx:671-707` when disconnected (see **D-06**).
- **390px / 412px Portrait:** Comfortable 2-column target/ballot grids; `100dvh` + `pb-mobile-nav` + `safe-area-inset-*` preserve thumb reach.
- **Short Landscape (`<= 520px` height):** `landscape-compact-card` and `landscape-compact-role` reduce minimum heights, **but** sticky top header + bottom nav (`~108px+` + safe-area insets) consume ~28–30% of a `375px` tall landscape screen (see **D-09**). Also, `sm:min-h-[36px]` / `sm:min-h-[38px]` shrink touch targets on `>= 640px` landscape phones (see **D-03**).
- **768px / 1280px:** `md:grid-cols-12` two-column layout with sticky right rail (`Chat` / `Guests` / `My Role`) and `xl:col-span-8` primary stage. Role Briefing uses non-flipping `inlineMode`.
- **Keyboard & Focus:** Global `:focus-visible` (`2px solid #D7B273`, `outline-offset: 2px`) is active in `src/index.css:89-92`. Archive modal supports `Escape` and backdrop dismiss (`HomePage.tsx:57-64,360-362`), but lacks a keyboard focus trap and focus return (see **D-06**).
- **Role Privacy Exposure:** Zero secret exposure paths found in `PrivateRoleCard.tsx`, `GamePage.tsx`, `PlayerListPanel.tsx`, `VotingPanel.tsx`, or Shared Display mode.

---

## 7. Discovered Defects Log (NOT Fixed — Read-Only Stage)

| ID | Severity | Area | File & Lines | Description |
| --- | --- | --- | --- | --- |
| **D-01** | **Medium** | Countdown / Mobile Sync | `src/App.tsx:312-331`, `src/components/shared/CountdownTimer.tsx:34-55`, `src/services/realtime.ts:14` | `handlePhaseDeadlineExpired` stops retrying `GET /api/state` after `+3000ms` (4 calls total). On slow/flaky mobile networks where the server hasn't transitioned within 3s and the WS is silently half-open (`PONG_STALE_TIMEOUT_MS = 42s`), the UI can sit at `00:00` until the next WS event, visibility wake, or manual retry. Also `offset = serverTime - Date.now()` does not compensate for one-way HTTP/WS transit delay. |
| **D-02** | **Medium** | Audio Service (Pre-Existing) | `src/services/audio.ts:246-260,277,326,513,562` | In the protected `audio.ts`, `masterLimiter` is configured as a no-op (`threshold: 0, ratio: 1`). `voiceBus`/`sfxBus` initialize at `2.0×` gain, yet `syncVoiceGain()` / `syncMixerLevels()` immediately reset `voiceBus` and `sfxBus` to `0..1`, while `playTone()` still applies `* 2.0`—causing inconsistent voice vs. SFX balance. Also `<audio>.volume` floors at `0.1` (`line 513`), preventing `1–9%` voice volume when using the element fallback. No dedicated narrator Pause button exists (only `Mute` or `Skip` animation). |
| **D-03** | **Low–Medium** | Mobile Touch Targets | `GamePage.tsx:259,689,702,783`; `CinematicNarrator.tsx:240,279,312,343,414,430-483`; `HostSettingsDrawer.tsx:149,178`; `PrivateRoleCard.tsx:37,65`; `HomePage.tsx:422,472,528,557,565,573`; `PixelUI.tsx:74` | Several controls remain below `44px`: `GamePage` Pause/reconnect (`40px` mobile, `36px` `>=640px`), `CinematicNarrator` speed buttons (`40px` mobile, `34px` `>=640px`), `CinematicNarrator` & `HostSettingsDrawer` range sliders (`28px`), `PrivateRoleCard` info buttons (`38px`/`40px`), Archive modal auth/sign-out/delete/footer buttons (`36–38px`), and `sm:min-h-[36px|38px]` overrides affecting touch-based landscape phones (`>=640px`). |
| **D-04** | **Low** | Audio Deck UX / Semantics | `src/components/narrator/CinematicNarrator.tsx:252-345` | Each `<label>` wraps both an `<input type="checkbox">` and an `<input type="range">`. In HTML, tapping non-input label text activates the *first* control (the checkbox), which can accidentally mute/unmute Narrator, Ambience, or SFX when aiming for the slider on mobile. |
| **D-05** | **Low** | Color Token Guardrail | `src/index.css:21` | `--color-mp-dim` (`#94949F`) on `--color-mp-surface` (`#34343D`) yields **4.10:1** (`AA-LARGE` only, below 4.5:1 for normal text). Safe in current placements (`#17191F`/`#101217`/`#292A31`), but risky if reused on `#34343D`. |
| **D-06** | **Low** | Header Truncation & Modal Focus Trap | `GamePage.tsx:671-707`, `LobbyPage.tsx:122-149`, `HomePage.tsx:355-382` | At `320px` width when disconnected, `AFTER HOURS / <Phase> + Reconnecting + Pause` leaves minimal width for the phase label. Archive modal lacks a focus trap and focus restoration on close. |
| **D-07** | **Low** | Build Size / Legacy Assets | `src/assets/images/`, `vite.config.ts` | 6 unused photorealistic JPGs remain on disk (~4.6 MB) and are copied into `dist/src/assets/images/` (`8.6M` total images); main JS bundle is `842.55 kB` (Vite >500 kB warning). |
| **D-08** | **Info** | Role Card Scrolling | `src/components/roles/PrivateRoleCard.tsx:191,242` | Compact fixed min-heights (`395px` portrait / `290px` landscape) require inner scrolling for roles with `specialInstructions` + `instinctCard` + `fellowImposters`; confirm smooth touch scroll on Android Chrome / iOS Safari without outer page hijack. |
| **D-09** | **Info** | Landscape Chrome Height | `src/pages/GamePage.tsx:668-669,826` | On short landscape phones (`~375px` tall), sticky header (`48px`+) + bottom nav (`60px`+) take ~28–30% of viewport height. |

---

## 8. Android Chrome Manual Device QA Checklist

> **All items default to `NOT RUN`.** Do not mark `PASS` without actually running on a physical Android Chrome device.

| # | Test Scenario | Exact Actions | Expected Result | Status |
| --- | --- | --- | --- | --- |
| 1 | Create & join across 2 devices | On Phone A, tap **Create Private Room**, enter name, pick emblem, set min 6. On Phone B, tap **Join with Code**, enter code & name. | Both devices enter Lobby showing identical room code, guest count, and readiness meter (`Need 4 more`). | `NOT RUN` |
| 2 | Start a complete match | Fill remaining seats (friends or QA bots to 6) and tap **Start Match** on host. Play through to Victory screen. | All devices transition to `ROLE_BRIEFING` and eventually `GAME_OVER` with matching winner and roster reveal. | `NOT RUN` |
| 3 | Reveal & conceal private role | Tap **Reveal My Role** (or card). Tap **Hide My Role**, then re-reveal and switch to **Chat** tab, then return to **Role**. Also lock/background Chrome and return. | Card shows faction, ability, and objective when revealed. Switching tabs or backgrounding automatically conceals the card with no flash of secret text. | `NOT RUN` |
| 4 | Complete a night action | During `NIGHT_ACTIONS`, tap a target, tap **Confirm Action**. Select a different target and tap **Update Target** (or test **Skip Tonight**). | Confirmed banner updates to chosen target (`Update Target` / `Night Action Passed` displays accurately) with single **Shared Night Countdown** visible. | `NOT RUN` |
| 5 | Let shared night timer expire naturally | Wait without pressing Skip or Refresh as **Shared Night Countdown** reaches `00:00` (check `<= 10s` warning icon/tint too). | Warning icon + crimson border appear at `<= 10s`. Controls disable cleanly at `00:00`. | `NOT RUN` |
| 6 | Confirm next phase without reloading | Observe Phone A & B for 1–5s after `00:00` (both Night → Dawn and Discussion → Voting) without pulling to refresh. | Both devices automatically transition to Dawn / Voting without manual page reload and without getting stuck at `00:00`. | `NOT RUN` |
| 7 | Complete discussion & voting | Chat during Discussion, wait for Voting. Confirm `Untimed` badge. Select a player and tap **Seal Final Vote** (or test **Abstain** on Phone B). | Ballot locks (`Ballot Sealed`), cannot be changed, sealed count updates accurately, and individual choices stay secret. | `NOT RUN` |
| 8 | Confirm correct elimination result | Finish all remaining eligible votes (and bots). Observe Execution / Verdict screen. | Correct player is eliminated (or tie/no-elimination shown), `tallySummary` hides live `X of Y sealed` count, and victory triggers if win condition met. | `NOT RUN` |
| 9 | Pause & resume | Tap **Pause** on Phone A during timed phase. Verify Phone B sees frozen timer and live Chat. Tap **Resume Match** on Phone A. | Timer freezes cleanly on both devices, chat works during pause, and countdown resumes from exact held time. | `NOT RUN` |
| 10 | Reconnect disconnected player | Toggle Airplane Mode on Phone B for 10–15s during an active phase, then disable Airplane Mode (or force-reload Phone B). | Reconnect indicator appears; player restores directly into current phase with role/action/vote state intact and no replayed past narration audio. | `NOT RUN` |
| 11 | Narrator controls & EN/FIL switching | Open Audio Deck (sliders icon), toggle **EN ↔ FIL**, adjust Narrator/Ambience/SFX sliders & checkboxes, tap **Test Voice** and **Test SFX**, toggle Captions and Mute. | Text localizes immediately, EN/FIL audio plays cleanly without clipping or unintended checkbox toggles when aiming at sliders, and controls are easy to tap. | `NOT RUN` |
| 12 | Repeat key screens in landscape | Rotate Android Chrome to landscape on Lobby, Role Briefing/Card, Night Actions, Voting, and Audio Deck. | No horizontal overflow, buttons remain reachable, role card scrolls internally, and narrator/action panels remain usable despite compact height. | `NOT RUN` |

---

## 9. Exact Recommended Next Actions (Do Not Execute Until Approved)

1. **Run the 12-item Android Chrome manual checklist above** (plus one quick iOS Safari spot-check for WebKit role-card flip & 16px input zoom), specifically observing Test #5/#6 (natural countdown expiry → next phase without refresh) and Test #11 (Audio Deck EN/FIL loudness & slider tapping).
2. **Prioritize approved follow-up fixes (after human review):**
   - **High priority (if observed on mobile):** Address **D-01** (`handlePhaseDeadlineExpired` bounded continuation while `ms === 0` until phase advances + gentler RTT skew handling).
   - **Audio pass (separate approval required since `audio.ts` is protected):** Reconcile **D-02** (`masterLimiter` vs. `2.0×` initial gain vs. `syncMixerLevels`, and `0.1` floor on HTMLAudioElement volume) and fix **D-04** (separate `<label>` from checkbox/range inside `CinematicNarrator.tsx`).
   - **Polish pass:** Raise remaining sub-44px targets noted in **D-03** (especially on `>= 640px` touch landscape), lighten `#94949F` if ever used on `#34343D` (**D-05**), add focus trap to Home Archive modal (**D-06**), and optionally compact landscape header/nav chrome (**D-09**).
   - **Optional cleanup:** Approve removing the 6 unreferenced legacy photorealistic JPGs (~4.6 MB) in `src/assets/images/` (**D-07**).
3. **Do not commit, push, or deploy** until manual Android Chrome checks are recorded and any approved fixes are re-verified.

---

## 10. D-01 Resolution Addendum (Mobile Phase Transition Reliability Fix)

> **Date:** 2026-12-25  
> **Scope:** Narrowly scoped client-side reliability fix for **D-01** only. **D-02** through **D-09**, protected gameplay/server/database/audio code, UI redesign styling, and legacy JPG assets were **not** modified.

### 10.1 Root Causes Identified
1. **3-second hard polling cutoff:** `handlePhaseDeadlineExpired` stopped retrying `GET /api/game/state` after `[600, 1500, 3000]` ms (4 attempts total). On slow cellular links or silently half-open WebSockets (`PONG_STALE_TIMEOUT_MS = 42_000`), clients could remain at `00:00` until a later WS event, visibility wake, or manual retry.
2. **No single-flight request deduplication:** Overlapping `refreshAuthoritativeState` calls could pile up on slow cellular latency.
3. **No room-scope guard on background refresh:** Late `GET /api/game/state` responses lacked an `expectedRoomCode` check after leaving or switching rooms.
4. **Premature cancellation on same-phase WS frames:** Unrelated same-phase WebSocket updates (e.g., chat or disconnect status changes) called `clearDeadlineReconcile()`, terminating deadline recovery while still waiting at `00:00`.

### 10.2 Files Changed & Added
- **`src/services/phaseDeadlineReconciler.ts`** *(new)* — Pure, zero-dependency `PhaseDeadlineReconciler` controller enforcing:
  - Server-authoritative transitions only (local `00:00` never advances the game).
  - Bounded sequential backoff: `[600, 1200, 2000, 3500, 5000, 8000]` ms, capped at `8000` ms interval, `90_000` ms total window, and `18` attempts.
  - Strict single-flight `inFlight` deduplication (next backoff timer is scheduled only after the prior request settles) and generation-counter invalidation for late responses.
  - Stops only on room change/null, `pause.isPaused`, `GAME_OVER`/`LOBBY`, `phase` or `phaseDeadlineAt` change, session rejection (`401`/`403`/`404`), `dispose()`, or bounded ceiling. Preserves polling across unrelated same-phase WS updates.
  - Injectable clock/timer hooks for deterministic tests.
- **`src/App.tsx`** *(minimal wiring only)* — Added `activeRoomCodeRef`, coalesced `refreshInFlightRef`, and `deadlineReconcilerRef` instantiated/disposed inside `useEffect` (React StrictMode safe). `applyAuthoritativeState` enforces `expectedRoomCode` and `next.revision >= current.revision` before notifying `onAuthoritativeState`. `handleLeave` and `handleDismissRecoveryToHome` stop reconciliation and clear room refs. Preserved `CountdownTimer.tsx`, WS event handling, visibility wake, and reconnect recovery untouched.
- **`tests/phaseDeadlineReconciler.test.ts`** *(new)* — 11 deterministic unit & contract tests covering immediate transition, >3s delayed server transition, unrelated same-phase WS updates, slow 5s cellular concurrency (zero overlap), transient failures + `401`/`403`/`404` halt, duplicate expiry dedupe, stale old-phase response after newer phase, pause/`GAME_OVER`/`LOBBY` guards, unmount `dispose()`, wake/reconnect stop + bounded ceiling, and `App.tsx`/`CountdownTimer.tsx` source contracts.
- **`tests/runAllTests.ts`** *(updated)* — Registered `registerPhaseDeadlineReconcilerTests(test)`.

### 10.3 Updated Verification Results

| Check | Command | Status | Exact Result |
| --- | --- | --- | --- |
| Acceptance Test Suite | `npm test` | **PASS** | Exit 0 — `All 96 test suites passed.` (85 baseline + 11 new D-01 tests). |
| TypeScript / Lint Check | `npm run lint` (`tsc --noEmit`) | **PASS** | Exit 0 — zero errors (`npx tsc --noEmit` is identical per `package.json`). |
| Applet Compile | `compile_applet` | **PASS** | Build succeeded. |
| Production Build | `npm run build` | **PASS** | Exit 0 — `dist/index.html` 1.58 kB, `dist/assets/index-CqYUFcqz.css` 47.76 kB (gzip 9.54 kB), `dist/assets/index-D5h-HsKK.js` 846.37 kB (gzip 244.10 kB), `server.js` 239.4kb. |
| Audio SHA-256 Baseline | `sha256sum -c /tmp/audio_baseline.sha256` | **PASS** | 32/32 MP3 files verified (`SHA256_ALL_MATCH`). |
| Built Audio Parity | `diff -rq public/audio dist/audio` | **PASS** | `DIST_AUDIO_EXACT_MATCH`. |
| Git Diff Verification | `test -d .git` | **NOT RUN** | `GIT_ABSENT` — `.git/` is not present in this sandbox. |
| Physical Device / Browser QA | Android Chrome / iOS Safari | **NOT RUN** | Checklist items #1–#12 remain `NOT RUN`. |

### 10.4 Remaining Risks & Limitations
- **D-01 clock-skew note:** One-way HTTP/WS transit delay in `offset = serverTime - Date.now()` was not altered to avoid touching shared timing logic; early local `00:00` expiry is now safely absorbed by bounded server-authoritative polling instead of stalling.
- **Unchanged defects:** **D-02** through **D-09** remain open as documented above (outside D-01 scope).
- **Manual verification still pending:** Test #5/#6 on physical Android Chrome (natural `00:00` expiry on flaky/cellular networks) remains `NOT RUN`.

