# AFTER HOURS — Regression, Balance & Mobile QA Plan

> **Stage:** Test Strategy Specification — **PROPOSED** (Zero tests modified in this audit stage).  
> **Date:** 2026-12-25  
> **Current Baseline:** `npm test` **101/101 PASS**, `npm run lint` (`tsc --noEmit`) **0 errors**, `npm run build` **PASS**, audio SHA-256 **32/32 MATCH**.

---

## 1. Existing Automated Regression Gates (Must Stay Green After Every Stage)

| Command / Check | Baseline | Critical Coverage |
| --- | --- | --- |
| `npm test` (`tsx tests/runAllTests.ts`) | **101 suites PASS** | State machine, persistence recovery, bots, voting secrecy/ties/abstentions, Imposter intelligence, friendly-fire protection, flexible night actions, idempotency, D-01 reconciler, 15s Nightfall countdown, audio registry & localization |
| `npm run lint` (`tsc --noEmit`) | **0 errors** | Full TypeScript strict type-safety across client, server, engine, and tests |
| `npm run build` | **PASS** | `vite build` (`dist/`) + `esbuild server.ts` → `server.js` |
| `sha256sum -c /tmp/audio_baseline.sha256` | **32/32 MATCH** | Guarantees zero unintentional MP3 alterations |
| `diff -rq public/audio dist/audio` | **EXACT MATCH** | Guarantees built audio parity |

---

## 2. New Automated Tests Required by Stage

### Stage A — Fixed-Viewport Shell & Overlays
- Shared Display Mode still renders zero private role/prompt/ally/chat content.
- `PrivateRoleOverlay` DOM contains zero secret strings while concealed and resets `revealed = false` on close, phase shift, and `visibilitychange`.
- `ChatBottomSheet` respects `allowedChatChannels` and write restrictions (`public` closed during active `NIGHT_ACTIONS`, open when paused; `imposter` opens strictly at `NIGHT_INTRO`; `ghost` dead-only).
- Only **one** `useServerCountdown` timer instance runs during `NIGHT_ACTIONS` and `DISCUSSION`.
- Audio Deck `D-04` fix: checkbox and range `<input>` have separate `<label>` elements so clicking slider text cannot toggle mute.

### Stage B — Skill-Card Deck & Dual Input
- **Tap-to-select parity:** Tap card → tap eligible target → Confirm sends exact `{ promptId, targetId, message, skip: false, idempotencyKey }`.
- **Drag-and-drop parity:** Simulated `pointerdown → pointermove (>10px) → pointerup` over valid `[data-player-drop-id]` stages target **without auto-submitting**, then Confirm sends identical payload.
- **Invalid drop / cancel safety:** Dropping outside eligible targets or firing `pointercancel`, `isPaused = true`, or phase change clears `DragOverlayGhost` with zero API calls.
- **Skip finality:** Confirming `Skip Tonight` sends `skip: true, targetId: null` and locks card into `Night Action Passed` without consuming charges/cooldowns.
- **Target update:** Changing target before `00:00` sends `Update Target` with a fresh idempotency key; transient retry reuses the same key.
- **Doctor / Assassin / Psychic filters:** Locked cards visually refuse drop & tap targeting (Doctor last-guarded, Assassin Imposter allies, Psychic living guests).
- **`anonymous_tip` flow:** Staging target reveals 180-char input before Confirm; draft survives non-destructive re-renders.

### Stage C — Existing Role Coverage Gaps to Close FIRST
Based on verified test counts in `ROLE_ABILITY_AUDIT.md`, add baseline tests **before** modifying any role mechanics:
- **Psychic (`1` existing hit):** Dead-only eligibility, `hasDeadPlayers = false` prompt suppression, `usesPerMatch = 1`, Manipulator immunity, `revealRoleOnElimination = true` vs. `false` behavior.
- **Mayor (`1` existing hit):** `voteWeight = 2` on elimination vote, `voteWeight = 2` on abstention, tie-breaking impact, private vote-weight display only to Mayor.
- **Tracker (`10` existing hits):** Visits vs. stayed home, Silenced target, Manipulated target inversion, non-detection of Instinct Cards.
- **Joker (`8` existing hits) / Survivor (`5` existing hits) / Executioner (`4` existing hits):** Daytime win vs. night-death failure, Sheriff suspicion on Joker, Executioner target persistence and `p.isAlive` behavior.

### Stage E — Faction-Balance & Counterplay Tests (For Any Approved `PROPOSED` Ability)
> **Notice:** No balance claim is valid until simulated and playtested!
- Run deterministic multi-seed bot simulations (e.g., 500–1,000 matches per player count for `6, 8, 10, 12, 15, 20`) measuring:
  - Crew win rate vs. Imposter win rate vs. Independent win rate (compare baseline vs. proposed changes).
  - Average match length (days) — flag runaway stalling (e.g., Survivor/Bodyguard chains).
  - Information leak audit — assert zero private target/visitor/role strings appear in another player's `ClientGameState` or public narrator events.
  - Bot compatibility — verify `botEngine` handles any newly added charges, self-shields, or conditional cards without stalling `NIGHT_ACTIONS`.

---

## 3. Manual Mobile Device QA Matrix (All Currently `NOT RUN`)

Execute on **Android Chrome (portrait + landscape)**, **small 360×640 viewport**, and **iOS Safari** (WebKit flip + safe-area + keyboard):
1. **Zero document scroll** during `NIGHT_INTRO` (15s), `NIGHT_ACTIONS` (30s), `MORNING_ANNOUNCEMENT`, `DISCUSSION`, `VOTING`, `EXECUTION`.
2. **Always-visible player roster** at 6, 10, 12, and 20 players (20 players scrolls **internally** with readable `>= 44px` cards).
3. **Drag-and-drop feel** with thumb offset (ghost visible above finger, eligible highlights crisp, drop stages without auto-submit, Android pull-to-refresh/notification cancel clears ghost).
4. **Tap-to-select parity** for every targeted role + `anonymous_tip` soft-keyboard positioning.
5. **Overlays:** `ChatBottomSheet` (live message feed + keyboard resize + unread badge), `PrivateRoleOverlay` (flip reveal, auto-conceal on close/background), `PlayerDetailOverlay`, `AudioMenuSheet` (EN/FIL swap, Test Voice/SFX, slider accuracy without unintended mute toggles).
6. **Natural countdown expiry (D-01)** on slow/flaky cellular: `NIGHT_INTRO` (`15s`) → `NIGHT_ACTIONS` (`30s`) → Dawn → Discussion → Voting with no manual reload.
7. **Pause & resume** mid-drag and mid-Nightfall (`15s`).
8. **Landscape ergonomics** (`667×375` & `844×390`): two-column layout, zero overflow, all touch targets `>= 44px`.
9. **Accessibility pass:** TalkBack / VoiceOver card selection, `prefers-reduced-motion`, keyboard Tab/Escape focus trap.
