# Stage 7F.1 — Ghost Evidence Reliability Corrections Report

**Status:** COMPLETE (verified locally)  
**Mode:** Targeted Implementation (Hard Stop after Stage 7F.1)  
**Baseline:** Stages 7E-2 + 7E-3 + 7F (`271/271` test suites, `tsc --noEmit` 0 errors, green builds)  
**Result:** **`278/278` test suites passed**, **`tsc --noEmit` 0 errors**, **`vite build` + `esbuild server.ts` + `compile_applet` succeeded**, **`CLEAN_2D_BUNDLE`**, **`SECRET_CHECK_CLEAN`**, **`ZERO_BLUR_CLEAN`**.

---

## Summary of Targeted Corrections

### Objective 1 — WebSocket Ghost Task Rate Limiting
- **Files modified:** `server/rateLimiter.ts`, `server/ghostEvidenceManager.ts`, `server.ts`.
- Added `deleteByPrefix(prefix: string): number` on `FixedWindowRateLimiter` for targeted room cleanup alongside bounded `maxEntries`, periodic expiration pruning, and `disposeAll()` on shutdown. Zero rate-limit timestamps are persisted to Supabase.
- Added a dedicated bounded `ghostTask` limiter (`windowMs: 10_000`, `max: 8`, `maxEntries: 10_000`) to `RateLimitSuite`, plus shared `GHOST_TASK_RATE_LIMIT_MESSAGE` and `buildGhostTaskRateLimitKey(roomId, playerId)` helpers.
- Exported the shared `ghostTaskPayloadSchema` and generic `processGhostTaskWsSubmission(...)` helper from `server/ghostEvidenceManager.ts` so both HTTP `POST /api/game/ghost-task` and WebSocket `ghost:task_submit` enforce:
  - Server-authenticated `(roomId, playerId)` keying (ignoring any client-supplied identity fields in payloads).
  - Shared rate-limit buckets across multiple simultaneous sockets, reconnections, and HTTP+WS alternating attempts for the same player.
  - Rate-limit checks **before** payload schema parsing and `submitGhostTask()`, rejecting rapid repeated or invalid attempts with `{ type: 'ghost:task_result', ok: false, status: 429, error, retryAfterSec }` without bypassing `submitGhostTask()`.
  - Independent buckets per player and per room, preserving immediate valid task completion.
  - Consistent `401` / `400` / `404` / `429` status and validation behavior across HTTP and WebSocket.

### Objective 2 — Living Assembly Census Clue Correction
- **File modified:** `server/ghostEvidenceManager.ts:344–348`.
- Replaced `"${count} living guests remain seated within the Council Chamber."` with the truthful, phase-independent, singular/plural-safe statement:
  - `1 living guest remains in the manor.` (when `aliveCount === 1`)
  - `${aliveCount} living guests remain in the manor.` (otherwise)
- Makes zero location/seating claims, reveals zero player names, roles, factions, bedrooms, or coordinates, and preserves clue unlocking and deduplication. Voting, victory, and elimination rules are untouched.

### Objective 3 — Observe-and-Recall Ghost Puzzles
- **Files modified:** `shared/ghostEvidence.ts`, `src/components/three/GhostEvidencePanel.tsx`.
- Added pure client-pacing helpers in `shared/ghostEvidence.ts` (zero breaking changes to `GhostTaskChallengeDTO`, bot validation, or persistence hydration):
  - `GHOST_OBSERVE_REPEEK_COOLDOWN_MS = 4000`
  - `doesGhostTaskRequireRecall(category)` (`true` for `manuscript`, `puzzles`, `symbols`, `memories`; `false` for `restore`)
  - `getGhostObservationDurationMs(challenge)` (`5000ms` for length 2, `6000ms` for length 3, `7500ms` for length 4)
  - `formatGhostPatternStepLabels(challenge)`
- Updated `GhostEvidencePanel.tsx` and exported pure `GhostTaskModalContent`:
  - Recall categories (`manuscript`, `puzzles`, `symbols`, `memories`) open in an **Observe** stage (`data-ghost-pattern-observe="true"`) showing the numbered pattern cleanly for a calm reading window (paused when `isPaused` is true) with an explicit **"I'm Ready — Enter Pattern"** button (`>=44px`). Input controls and `Seal Shrine` are not rendered during Observe.
  - During the **Recall** stage, the reference pattern and inline `Reference:` / `Sequence:` hints are **not rendered in the DOM** beside the input controls. A **"View Pattern Again"** button (`data-ghost-repeek="true"`, `>=44px`) enforces a short 4-second cooldown and clears the draft entry upon re-inspection.
  - `restore` keeps shuffled parchment fragments directly playable with no answer reveal beside it.
  - Preserved zero blur filters (`ZERO_BLUR_CLEAN`), `>=44px` touch targets, `Escape` dismissal, `aria-live="polite"` feedback, and zero continuous motion animations (`prefers-reduced-motion` safe).
  - **Honesty note on client payload:** `GhostTaskChallengeDTO` continues to deliver `pattern` to the owning ghost client for local display, so client-side hiding improves puzzle playability rather than replacing server authority. `task.solution` remains strictly server-side, and `submitGhostTaskAction()` / `verifyGhostTaskAnswer()` remain authoritative.

---

## Verification Results (Executed Locally)

| Check | Result |
| --- | --- |
| `npm test` (`tsx tests/runAllTests.ts`) | **All 278 test suites passed** (0 failures; includes 7 new Stage 7F.1 suites in `tests/stage7f1GhostEvidenceReliability.test.ts`) |
| `lint_applet` (`tsc --noEmit`) | **0 errors** |
| `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`index-LoyoBT_5.js` `1,102.05 kB`, `Lobby3DPage-YIowq13B.js` `22.29 kB`, `Game3DPage-CWOea7Zv.js` `75.00 kB`, `useHumanMovement-DpNjb73i.js` `659.26 kB`, `server.js` `478.3kb`) |
| `compile_applet` | **Succeeded** |
| 2D entry bundle isolation (`dist/assets/index-*.js`) | **`CLEAN_2D_BUNDLE`** (0 matches for `proceduralGhostRealm`, `GhostEvidencePanel`, `THREE.`, `three.module`) |
| Client secret scan (`src/`) | **`SECRET_CHECK_CLEAN`** |
| Blur filter scan (`GhostEvidencePanel.tsx`) | **`ZERO_BLUR_CLEAN`** |

## Not Verified in a Live Environment
- Live multi-device WebSocket throttling/reconnection against a running Render backend.
- Real mobile browser touch interactions, landscape orientation locking, and GPU rendering cadence.
- Hosted Supabase PostgreSQL persistence under live production traffic.

## Hard Stop
Stage 7F.1 is complete locally. No commits pushed, no deployments triggered, no SQL migrations created, and no production data modified.
