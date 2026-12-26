# AFTER HOURS — Current Architecture Baseline

> **Stage:** Read-Only Mobile Game & Role Ability Architecture Audit  
> **Date:** 2026-12-25  
> **Authorization:** Documentation and planning only. Zero source, test, CSS, database, audio, or deployment modifications.  
> **Status Tags:** `VERIFIED` (confirmed directly in workspace code), `INFERRED` (derived from verified code structure), `UNKNOWN` (not verifiable inside this sandbox), `PROPOSED` (future design only).

---

## 1. Runtime Stack & Build Architecture (`VERIFIED`)

| Layer | Technology / Entry Point | Key Files |
| --- | --- | --- |
| Frontend | React 19 SPA on Vite 8 + Tailwind CSS v4 (`@import "tailwindcss";`) | `src/App.tsx`, `src/index.css`, `src/pages/*`, `src/components/*` |
| Animation & Icons | `framer-motion` ^15.0.3, `lucide-react` ^0.546.0 | `package.json` |
| Backend Server | Node.js + Express 4 + `ws` WebSocket server (mounted via `tsx server.ts` in dev, `esbuild` → `server.js` in prod) | `server.ts`, `server/gameManager.ts`, `server/rateLimiter.ts` |
| Bot Automation | Deterministic host-controlled QA bots inside the 500ms server tick | `server/bots/botEngine.ts`, `server/bots/botObservation.ts` |
| Persistence | Supabase PostgreSQL via `SupabasePersistenceStore` (with `InMemoryPersistenceStore` for tests) | `server/persistence/supabaseStore.ts`, `server/persistence/inMemoryStore.ts`, `supabase/migrations/001_after_hours_schema.sql` |
| Shared Contracts | TypeScript DTOs and enums shared between client, server, and engine | `shared/types.ts` |
| Game Engine | Pure deterministic modules (no React/Express imports) | `game/roles/roleRegistry.ts`, `game/engine/roleDistributor.ts`, `game/engine/actionResolver.ts`, `game/engine/victoryChecker.ts`, `game/engine/stateMachine.ts`, `game/engine/pauseManager.ts`, `game/narration/narratorTemplates.ts` |
| Audio & Localization | Pre-recorded EN/FIL MP3 registry + Web Audio API mixer + localized captions (no `speechSynthesis`) | `src/services/audio.ts`, `src/services/audioRegistry.ts`, `src/services/narrationLocalization.ts`, `public/audio/` (32/46 clips ready) |
| Test & Lint | `npm test` (`tsx tests/runAllTests.ts`), `npm run lint` (`tsc --noEmit`), `npm run build` (`vite build` + `esbuild`) | `package.json`, `tests/*.test.ts` (101 passing test suites baseline) |

**No extra dependencies exist for drag-and-drop** (`dnd-kit`, `react-dnd`, etc. are not installed in `package.json`). Future drag-and-drop should use native Pointer Events (`onPointerDown` / `onPointerMove` / `onPointerUp` / `onPointerCancel` + `touch-action: none` on draggable cards only) to avoid bundle bloat and iOS/Android drag-API quirks (`PROPOSED`).

---

## 2. Current Match Flow & Authoritative Phase Machine (`VERIFIED`)

Defined in `game/engine/stateMachine.ts` (`ALLOWED_TRANSITIONS`) and driven by `server/gameManager.ts` (`tickRoom`, lines 2143–2212):

```text
LOBBY
  └─▶ ROLE_ASSIGNMENT (18s default, host can advance)
        └─▶ ROLE_BRIEFING (untimed; waits for all living human players; bots auto-ready)
              └─▶ NIGHT_INTRO ("Nightfall", 15s default — recently raised from 10s)
                    └─▶ NIGHT_ACTIONS (30s default shared simultaneous countdown; never ends early)
                          └─▶ NIGHT_RESOLUTION (instant server-side 12-step pure resolver)
                                └─▶ MORNING_ANNOUNCEMENT (12s default; cameFromMorning = true)
                                      └─▶ VICTORY_CHECK (instant)
                                            ├─▶ GAME_OVER ─▶ LOBBY (host restart)
                                            └─▶ DISCUSSION (120s default)
                                                  └─▶ VOTING (untimed; immutable ballots; 60s disconnect grace)
                                                        └─▶ EXECUTION (12s default)
                                                              └─▶ VICTORY_CHECK
                                                                    ├─▶ GAME_OVER
                                                                    └─▶ NIGHT_INTRO (dayNumber + 1)
```

### Key Timing Facts (`VERIFIED`)
- **All default durations** live in `game/roles/roleRegistry.ts:698-735` (`createDefaultSettings`):
  - `roleRevealDurationSec`: `18` (clamp `10–60`)
  - `nightIntroDurationSec`: `15` (clamp `5–30`, updated in prior task)
  - `nightActionDurationSec`: `30` (clamp `15–120`, exposed in `HostSettingsDrawer.tsx`)
  - `morningDurationSec`: `12` (clamp `6–45`)
  - `discussionDurationSec`: `120` (clamp `30–600`, exposed in `HostSettingsDrawer.tsx`)
  - `votingDurationSec`: `60` (legacy setting field; live `VOTING` is untimed with `phaseDeadlineAt = null`)
  - `executionDurationSec`: `12` (clamp `6–45`)
- **Client deadline recovery (`D-01` fix, `VERIFIED`):** `src/services/phaseDeadlineReconciler.ts` + `src/App.tsx` enforce bounded sequential backoff (`[600, 1200, 2000, 3500, 5000, 8000]` ms, max `8000` ms interval, `90s` window, `18` attempts) with single-flight deduplication and generation invalidation. Reaching `00:00` locally never advances the phase.

---

## 3. Current Mobile UI Architecture & Scrolling Behavior (`VERIFIED`)

The current `GamePage.tsx` uses the **Midnight Pixel** design system (`src/index.css`) with a **document-scrolling, tab-switched layout on mobile (`< 768px`)**:
- Outer wrapper: `min-h-[100dvh] bg-[#17191F] flex flex-col pb-mobile-nav md:pb-8` (`GamePage.tsx:666`). **Vertical page scrolling IS currently used** during active gameplay (e.g., Narrator + Night Action Panel + Private Notes stack vertically).
- Sticky top bar (`h-12 md:h-14`), mobile tab bar fixed at bottom (`min-h-[60px] pb-safe`, 4 tabs: `Story`, `Role`, `Chat`, `Players`).
- Switching away from `Role` (or switching phases / hiding tab) forces `setIsRoleRevealed(false)` and removes secret text from the DOM (`PrivateRoleCard.tsx:243-252`).
- Desktop/tablet (`>= 768px`): `md:grid-cols-12` two-column workspace with sticky right rail (`Chat` / `Guests` / `My Role`).
- Shared Display Mode (`state.isDisplayMode`): full-screen public-only `CinematicNarrator` with zero private roles, prompts, ally indicators, or hidden chat.

### Structural Gaps vs. Approved Mobile Game Target (`VERIFIED`)
1. **Document scrolling:** Mobile gameplay currently scrolls the document vertically instead of using a locked `h-[100dvh] overflow-hidden` game shell.
2. **Hidden player roster during actions:** On `< md`, players cannot see the guest roster while viewing the Story / Night Action / Voting stage without switching tabs.
3. **Full-screen tab chat:** Opening Chat replaces the entire Story stage instead of opening as a bottom-sheet overlay over live gameplay.
4. **No skill-card deck:** Night actions render as a vertical form (`NightActionPanel.tsx`) rather than an interactive skill-card deck supporting tap-to-select and drag-and-drop onto compact player cards.
5. **Variable narrator height:** `CinematicNarrator.tsx` expands dynamically with caption line count and the expanded Audio Deck menu (`showAudioMenu`), pushing action panels down on small screens.
6. **Pre-existing QA items (`POST_REDESIGN_QA_REPORT.md`):** `D-02` (audio limiter/gain quirks in protected `audio.ts`), `D-03` (sub-44px controls on `>= 640px` landscape & sliders), `D-04` (`<label>` wrapping checkbox+slider in `CinematicNarrator.tsx`), `D-05` (`#94949F` on `#34343D` AA-LARGE only), `D-06` (320px header truncation when disconnected + modal focus trap), `D-07` (unused legacy JPGs + bundle size warning), `D-08` (inner scroll feel on role card), `D-09` (landscape chrome height).

---

## 4. Environment & Verification Notes
- **Git metadata:** `.git/` is absent in this sandbox container (`UNKNOWN` historical diff baseline).
- **Physical device QA:** Browser/device emulation is unavailable in this sandbox (`NOT RUN`).
- **Protected audio baseline:** 32/32 MP3 files match `/tmp/audio_baseline.sha256` (`VERIFIED`).
