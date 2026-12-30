# Stage 5 — 3D Audio & Lighting Choreography Report

**Date:** 2026-12-29  
**Stage:** 5 of 5 (Controlled Scope)  
**Status:** **COMPLETE — HARD STOP**

---

## 1. Implementation Summary

Stage 5 upgrades the atmospheric cohesion of the existing 3D gothic manor across all 12 server-driven `GamePhase` states by coordinating phase-locked lighting choreography in `src/3d/` with restrained, non-duplicative audio choreography in `src/services/audio.ts`, wired into `Lobby3DPage.tsx` and `Game3DPage.tsx`.

Key goals achieved with zero new dependencies, zero additional lights, zero extra draw calls, and zero modifications to gameplay rules, server authority, database schema, or 2D pages:
- Smooth exponential damping across all 5 existing manor lights (intensity + RGB), stained-glass window emissive tint/intensity, candle flame tint/breath, scene background, and matching `FogExp2` color/density.
- Restrained, non-flashing one-shot `EXECUTION` transition dip (`1.8s` single cosine arch, minimum `0.74×`, disabled on mount/reconnect/pause/reduced motion).
- Unified public-only phase audio cue mapping (`audioEngine.playPhaseCue`) with tracked delayed-cue timers (`pendingCueTimers`), hidden-tab silence/stop/restore (`setDocumentHidden`), unlocked ambience sync (`syncAmbienceIfUnlocked`), and strict unmount cleanup in both 3D pages.
- Real bug caught and fixed during verification: `ManorEngine.renderFrame(dtSec = 0)` previously snapped lighting immediately on `updateScene()`/`handleResize()`, bypassing exponential damping when reduced motion was off. Fixed so lighting snaps only under `prefersReducedMotion` (or initial mount/headless construction) and damps smoothly across `dtSec > 0` frames.
- Hidden-tab narrator protection added in `AfterHoursAudioEngine`: `setDocumentHidden(true)` stops active `HTMLAudioElement` narrator playback and `playNarratorEvent()` skips playback while hidden so voice audio never plays out of context in a backgrounded tab.

---

## 2. Audio Choreography Details

Implemented in `src/services/audio.ts` (reusing the existing 3-bus Web Audio mixer, `PHASE_ATMOSPHERE` in `src/services/audioRegistry.ts`, and existing verified EN/FIL MP3 assets untouched):

| Phase | Ambience Bed | Transition Cue (`playPhaseCue`) | Notes |
| --- | --- | --- | --- |
| `LOBBY` | Restrained warm manor bed | `playNeutralTransition()` | `Lobby3DPage` now explicitly calls `applyPhaseAtmosphere('LOBBY', false)` so returning from `GAME_OVER` resets the drone |
| `ROLE_ASSIGNMENT`, `ROLE_BRIEFING` | Hushed subtle bed | `playSuspenseCue()` | Neutral two-note undertone (`146.83 Hz` sine → `174.61 Hz` triangle); zero role info |
| `NIGHT_INTRO` | Descending darker night bed | `playNightfallCue()` | Restrained descending phrase (`196 Hz` → `146.83 Hz`) |
| `NIGHT_ACTIONS`, `NIGHT_RESOLUTION` | Darker night bed | `playNeutralTransition()` | Neutral across all roles & Shared Display |
| `MORNING_ANNOUNCEMENT` | Brighter dawn ambience | `playRevealChord()` | Distinct warm dawn triad |
| `DISCUSSION` | Clear chamber bed | `playNeutralTransition()` | Restrained neutral transition |
| `VOTING` | Controlled tension bed | `playVotingTensionCue()` | Subtle tension interval (`164.81 Hz` → `155.56 Hz`) |
| `EXECUTION` | Solemn low bed | `playExecutionImpact()` | Brief low impact (`110 Hz` / `73.42 Hz`) |
| `VICTORY_CHECK` | Poised transition bed | `playNeutralTransition()` | Neutral pending verdict |
| `GAME_OVER` | Settled conclusion bed | `playVictoryChord()` | Dignified warm 3-note chord (`196` → `246.94` → `293.66 Hz`) |

Additional hardening in `AfterHoursAudioEngine`:
- **Pause scaling:** Preserves `PAUSED_AMBIENCE_MULTIPLIER` (`0.4×`) on ambience drone/wind when `isPaused` is true.
- **No duplicates:** `startAmbience()` and `syncAmbienceIfUnlocked()` guard against duplicate oscillators/noise buffers on repeated renders, phase updates, or reconnects.
- **Tracked cue timers:** Replaced raw `setTimeout` calls in `playNeutralTransition`, `playPauseCue`, `playRevealChord`, `playTestSfx`, and new cue helpers with `scheduleTone(...)` tracked in `pendingCueTimers`, cleared immediately by `setMuted(true)`, `setDocumentHidden(true)`, `clearPendingCues()`, and `dispose()`.
- **Hidden-tab silence/stop:** `setDocumentHidden(true)` clears pending timers, stops active voice `HTMLAudioElement`, stops ambience (recording `wasAmbienceRunningBeforeHidden`), and suspends `AudioContext`. Returning visible resumes context and restores ambience only if it was previously running and unmuted.
- **Narrator dedup preserved:** `CinematicNarrator` remains the sole caller of `audioEngine.playNarratorEvent(event)` with existing `playedEventIds` deduplication.

---

## 3. Lighting Choreography Details

Implemented in `src/3d/lightingChoreography.ts` and consumed by `src/3d/manorEngine.ts` using existing material handles exposed by `src/3d/proceduralManor.ts` (`windowGlassMat`, `flameMat`):

- **Zero extra lights:** Reuses only the existing 5-light rig (`hemiLight`, `keyLight`, `rimLight`, `candelabraGlowLight`, `chandelierLight`) plus `windowGlassMat` emissive, `flameMat` color, `scene.background`, and `scene.fog` (`FogExp2`).
- **Cohesive mood progression across all 12 phases:**
  - `LOBBY`: `warm_subdued` (balanced warm oak candlelight with subtle cool window contrast).
  - `ROLE_ASSIGNMENT` / `ROLE_BRIEFING`: `hushed_suspense` / `intimate_briefing` (slightly hushed key, warm candelabra focus).
  - `NIGHT_INTRO` / `NIGHT_ACTIONS` / `NIGHT_RESOLUTION`: `descending_night` / `deep_night` / `midnight_stillness` (cooler moonlight key/rim, denser fog `0.042–0.045`, warmer hearth contrast).
  - `MORNING_ANNOUNCEMENT` / `DISCUSSION`: `warming_dawn` / `clear_council` (brighter dawn key, lifted window emissive, lighter fog `0.029–0.031`).
  - `VOTING`: `restrained_tension` (tightened key/rim contrast, slightly denser fog `0.039`).
  - `EXECUTION`: `solemn_verdict` (deepened contrast + single smooth non-flashing `1.8s` cosine arch dip down to `>= 0.74×` triggered strictly on live entry).
  - `VICTORY_CHECK`: `suspended_poise`.
  - `GAME_OVER`: `golden_conclusion` (warm dignified illumination, lightest fog `0.028`).
- **Pause scaling:** `PAUSED_LIGHTING_SCALE = 0.84` on key light (scaled softly across hemi/rim/candelabra/chandelier/windows), gently deepened fog (`+0.004`, capped at `0.05`), and `flameBreathAmplitude = 0`.
- **GC-free damping:** Uses module-scope `_tmpColor` and `dampColorHex(...)` inside `applyLightingStep` for zero per-frame allocations.
- **Reduced motion:** Snaps lighting immediately, freezes camera sway and flame breath, and suppresses the `EXECUTION` transition dip.

---

## 4. Lifecycle and Performance Handling

- **Mount / Reconnect safety:** Constructor hydrates `targetLighting` and snaps initial scene lighting to the current phase without triggering the `EXECUTION` dip.
- **Hidden tab:** Both `ManorEngine` (cancels `requestAnimationFrame`/software timer loop) and 3D pages (`audioEngine.setDocumentHidden(document.hidden)`) suspend cleanly when `document.hidden` becomes `true` and resume cleanly when visible.
- **Unmount cleanup:** Both `Lobby3DPage.tsx` and `Game3DPage.tsx` call `audioEngine.stopVoice()`, `audioEngine.stopAmbience()`, `audioEngine.clearPendingCues()`, and `audioEngine.setDocumentHidden(false)` on unmount. `ManorEngine.dispose()` remains idempotent and unbinds all listeners.
- **Privacy & Shared Display preservation:** `resolveManorLightingPreset`, `buildPublicManorSceneInput`, and `audioEngine.playPhaseCue` depend strictly on public `phase` and `isPaused`. Stage 4 Privacy Correction in `Game3DPage.tsx` (unconditional `isRoleRevealed`, overlay, `selectedPlayerId`, and `mobileFocus` resets on `VOTING` / `ROLE_BRIEFING` regardless of `isTyping` or simultaneous pause changes) remains intact.
- **WebGL fallback:** `ManorEngine` safely reports `status: 'unavailable'` without throwing or looping when WebGL is absent.

---

## 5. Exact Files Changed

### Created
- `src/3d/lightingChoreography.ts`
- `tests/stage5AudioLightingChoreography.test.ts`
- `docs/dual-mode-architecture/STAGE5_AUDIO_LIGHTING_CHOREOGRAPHY_REPORT.md`

### Modified
- `src/3d/proceduralManor.ts` (exposed existing `windowGlassMat` and `flameMat` handles)
- `src/3d/manorEngine.ts` (smooth exponential lighting damping, color/fog matching, one-shot `EXECUTION` accent, reduced-motion handling, `dtSec === 0` non-snap fix)
- `src/services/audio.ts` (`setDocumentHidden`, `isDocumentHidden`, `hasActiveAmbience`, `syncAmbienceIfUnlocked`, `clearPendingCues`, `dispose`, `scheduleTone`, neutral phase cues, `playPhaseCue`, hidden-tab voice guard)
- `src/pages/Lobby3DPage.tsx` (LOBBY atmosphere reset, unlocked sync, `visibilitychange` audio pause, unmount cleanup)
- `src/pages/Game3DPage.tsx` (`syncAmbienceIfUnlocked`, `playPhaseCue(state.phase)` on `phaseChanged && !pauseChanged`, `visibilitychange` audio pause alongside Stage 4 `setIsRoleRevealed(false)`, unmount cleanup)
- `tests/runAllTests.ts` (registered `registerStage5AudioLightingChoreographyTests`)
- `docs/coding-loop/STATE.md`
- `docs/coding-loop/DECISION_LOG.md`
- `docs/coding-loop/REGRESSION_LEDGER.md`

---

## 6. Test Commands and Results

All executed freshly after the final Stage 5 code edits:
- **`npm test` (`tsx tests/runAllTests.ts`):** **PASS — All 176 test suites passed** (`171` prior + `5` new Stage 5 suites in `tests/stage5AudioLightingChoreography.test.ts`).
- **`npm run lint` (`tsc --noEmit`):** **PASS — 0 errors**.
- **`npm run build` (`vite build` + `esbuild server.ts`):** **PASS**:
  - `dist/index.html` `1.62 kB`
  - `dist/assets/index-7xb1qDO2.css` `65.19 kB`
  - `dist/assets/Lobby3DPage-DrQ1O-VD.js` `23.76 kB`
  - `dist/assets/Game3DPage-DjuMVG4Q.js` `39.00 kB`
  - `dist/assets/GothicManorCanvas-iV-yk7dJ.js` `592.68 kB`
  - `dist/assets/index-qkaaOq9W.js` `1,093.66 kB`
  - `server.js` `259.4 kB`
- **2D Entry Bundle Isolation Audit (`dist/assets/`):** **PASS** — `index-qkaaOq9W.js` contains `[]` (0) matches for `WebGLRenderer`, `PerspectiveCamera`, `RoomEnvironment`, `lightingChoreography`, `resolveManorLightingPreset`, `computeExecutionAccentMultiplier`, and `ManorEngine`. `GothicManorCanvas-iV-yk7dJ.js` contains Stage 5 choreography (`true`).
- **Audio Asset Integrity Check:** **PASS** — `diff -rq public/audio dist/audio` returned zero differences (`32/32` protected human MP3s intact); `archive/narrator/ai-charon` vs `dist/audio-ai` differed only by `README.md` (`33/33` AI Charon MP3s verified via SHA-256 test suite).
- **`compile_applet` & `lint_applet`:** Executed cleanly as final platform verification.

---

## 7. Confirmation: 2D Behavior, Server, and Database Untouched

- `src/pages/LobbyPage.tsx` and `src/pages/GamePage.tsx`: **Untouched** (verified zero 3D imports or `lightingChoreography` references).
- `game/*`, `server/*`, `shared/types.ts`, `supabase/*`, `package.json`: **Untouched**.
- Protected MP3 audio files in `public/audio/` and `archive/narrator/ai-charon/` / `public/audio-ai/`: **Untouched**.
- Zero new npm dependencies added.
- Note: `.git/` is absent in this workspace container (`GIT_ABSENT`), so verification relied on explicit file audits, build outputs, and checksum tests rather than `git diff`.

---

## 8. Known Issues & Manual QA Still Required

The following checks are **`NOT RUN` (`UNKNOWN`)** in this headless container and require human verification on real browsers/devices before public release:
- **Live Browser WebGL Visual Inspection:** Verify lighting color temperatures, stained-glass tinting, fog matching, candle breath, and the `EXECUTION` dip feel cohesive and readable behind HUD cards in Chromium and Safari.
- **Live Audio Hardware Playback:** Verify Web Audio ambience levels, phase cue volume balance, pause dimming, mute toggle, autoplay unlock on first tap, hidden-tab suspend/restore, and unmount stop across iOS Safari and Android Chrome speakers/headphones.
- **Mobile GPU Performance & Thermal Check:** Confirm sustained smooth FPS and adaptive DPR fallback on low/mid-tier Android and iOS devices during `20`-player 3D matches.
- **Existing Harmless Warnings:**
  - React 19 dev mode emits one `TypeError: activeElement$1.attachEvent is not a function` stderr trace inside `jsdom` during `stage4PrivacyLifecycle.test.ts` Test 3 (all assertions pass).
  - Vite emits the existing `__dirname` native configLoader notice and chunk-size notice on `index-*.js` / `GothicManorCanvas-*.js`.

**HARD STOP — Stage 5 of 5 is complete.**
