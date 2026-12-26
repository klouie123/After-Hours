# AFTER HOURS — Quick Reliability Fix Report

**Scope:** Targeted bug fixes for four reported gameplay reliability issues (no redesign, no gameplay overhaul, no audio regeneration, no paid API calls, local-only changes).

---

## Summary of Fixes & Root Causes

### FIX A — AI Narrator Silent on Vercel
**Root Causes Found:**
1. **Vercel SPA Rewrite Intercepted `/audio-ai/`:** `vercel.json` excluded `audio/` from the rewrite to `/index.html`, but did **not** exclude `audio-ai/`. Requests for `/audio-ai/{en,fil}/*.mp3` on Vercel would return `/index.html` instead of the MP3 files.
2. **8 Missing Runtime Mirror Copies:** `archive/narrator/ai-charon/` contained all 20 AI Charon MP3s (10 EN + 10 FIL, intact), but `public/audio-ai/` was missing 8 of them (`en/`: `lobby_welcome`, `night_intro_0`, `role_assignment`, `role_briefing`; `fil/`: `lobby_welcome`, `night_intro_0`, `night_intro_1`, `role_assignment`).
3. **False Asset Poisoning & Audio Engine Bugs (`src/services/audio.ts`):**
   - `stopVoice()` cleared `el.src = ''` without first detaching `onerror`/`onended`, which can trigger `onerror` and permanently cache valid clips in `missingAssetPaths`.
   - `el.play().catch()` treated `AbortError` (interruption by pause/switch) as a missing/invalid file and poisoned `missingAssetPaths`.
   - `el.crossOrigin = 'anonymous'` was set unnecessarily on same-origin static MP3s.
   - `syncVoiceGain()` skipped updating `activeVoiceEl.volume` whenever `voiceBus` existed (even though `HTMLAudioElement` is not routed through `voiceBus`), and `playNarratorEvent()` clamped volume to a minimum of `0.1` instead of allowing `0`.
   - `isVoiceAssetReady()` and `getSampleVoiceKey()` checked only Human manifest readiness, ignoring `voiceSource === 'ai'` and `AI_READY_AUDIO_KEYS`.

**Fixes Applied:**
- Copied the 8 missing MP3s verbatim (no-clobber, zero modification to archive originals or human MP3s) from `archive/narrator/ai-charon/` into `public/audio-ai/`.
- Updated `vercel.json` rewrite negative lookahead to exclude `audio-ai/` alongside `audio/`.
- Updated `src/services/audio.ts`:
  - Added `resolveStaticAssetUrl()` (safe `import.meta.env.BASE_URL` handling) and `resolveVoicePath()`.
  - Updated `isVoiceAssetReady()`, `getSampleVoiceKey()`, and added `getAiManifestSummary()` so AI mode honestly reflects `AI_READY_AUDIO_KEYS` (`20/46` ready: `10` EN, `10` FIL, `26` pending) and never silently substitutes Human audio.
  - Preserved `voiceSource: 'human'` as the default.
  - Removed `el.crossOrigin = 'anonymous'`, allowed volume down to `0`, and always synced `activeVoiceEl.volume` in `syncVoiceGain()`.
  - Detached `onerror`/`onended` before clearing `el.src` in `stopVoice()`, guarded `onerror` by `this.activeVoiceEl === el`, ignored `AbortError`/stale promise rejections, and preserved single-retry `NotAllowedError` autoplay recovery on `unlock()`.
- Updated `src/components/narrator/CinematicNarrator.tsx` so the audio settings panel displays honest AI Charon vs Human library counts and resets `sampleNotice` on `voiceSource` switch (keeping Human status text unchanged).

---

### FIX B — Choppy Background Audio
**Root Causes Found:**
1. **Audible Seam in Brown-Noise Loop:** `startAmbience()` applied a `2048`-sample cosine fade to **zero** at both ends of the 10-second loop buffer, causing a periodic volume dip/thump every 10 seconds.
2. **Incomplete Teardown:** `stopAmbience()` stopped oscillators/noise but did not disconnect Web Audio nodes (`ambientSource`, `ambientOsc`, `ambientHarmonicOsc`, `ambientOscFilter`, `ambientGain`, `ambientWindFilter`, `ambientWindGain`). Partial failure during `startAmbience()` could also leave a dangling `ambientGain` blocking retries.
3. **Bypassed Limiter / Excess Bus Gain:** `masterLimiter` was effectively disabled (`threshold: 0, knee: 0, ratio: 1`), while `voiceBus` and `sfxBus` initialized at `volume * 2.0`.

**Fixes Applied (`src/services/audio.ts`):**
- Replaced end fades with an equal-power overlap-add crossfade (`sin`/`cos` over up to 1s) so the 10-second brown-noise buffer loops seamlessly with zero dip.
- Added full `.disconnect()` cleanup in `stopAmbience()` and invoked `stopAmbience()` in the `startAmbience()` `catch` block to avoid leaving stuck partial state.
- Configured a gentle master limiter (`threshold: -3, knee: 6, ratio: 4, attack: 0.005, release: 0.1`) and normalized bus gain initialization to `volume` (`<= 1`).
- Preserved single ambient instance across repeated `startAmbience()` and `applyPhaseAtmosphere()` calls; zero audio files modified.

---

### FIX C — Mobile Chat Keyboard Closes Immediately
**Root Cause Found:**
- In `src/components/game/ChatBottomSheet.tsx`, the focus-management `useEffect` depended on `[open, onClose]`. `GamePage.tsx` passed an inline arrow `onClose={() => setChatOverlayOpen(false)}`. Every parent rerender (countdown tick, WebSocket update, typing draft update, or viewport resize) created a new `onClose` reference, causing React to run the cleanup (`previousFocusRef.current?.focus()`) and immediately re-run the effect (`closeButtonRef.current?.focus()`), **stealing focus from `<input>` and dismissing the mobile keyboard immediately**.
- Additionally, `ChatPanel.tsx` called `bottomRef.current?.scrollIntoView({ behavior: 'smooth' })`, which can scroll the outer mobile viewport instead of only the messages feed, and used a rigid `h-[300px]` in `compact` mode.

**Fixes Applied:**
- `src/components/game/ChatBottomSheet.tsx`: Stored `onClose` in `onCloseRef`, changed `useEffect` dependencies strictly to `[open]`, restored focus only if `previousFocusRef.current?.isConnected` on actual close, and used `flex flex-col` on the panel wrapper.
- `src/components/chat/ChatPanel.tsx`: Replaced `scrollIntoView` with direct `messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight`, added `min-h-0 overscroll-contain`, and changed compact height to `flex-1 min-h-[200px] max-h-[340px]` so the input stays cleanly pinned above the soft keyboard.
- `src/pages/GamePage.tsx`: Memoized `closeChatOverlay` with `useCallback` and passed it to `ChatBottomSheet` as defense-in-depth.

---

### FIX D — Dawn Phase (`MORNING_ANNOUNCEMENT`) Too Fast
**Root Cause Found:**
- `server/gameManager.ts` transitions cleanly on `now >= room.phaseDeadlineAt` and preserves deadlines across pause/resume and reconnect. No premature timer cancellation or narration-completion shortcut was found.
- However, default `morningDurationSec` in `game/roles/roleRegistry.ts` was only **`12` seconds**, while Dawn narration clips run up to `11s` (`morning_key_crew_loss`) plus reveal chord (`~1.7s`) and `slow`/`normal` typing of multiple casualty lines—leaving almost no time to read or react on mobile.

**Fix Applied:**
- Updated `morningDurationSec` in `game/roles/roleRegistry.ts`: **`12`s → `20`s** (before → after).
- Updated the single default assertion in `tests/nightfallCountdown.test.ts` (`12` → `20`).
- Preserved all other durations unchanged: `nightActionDurationSec: 30`, `discussionDurationSec: 120`, `votingDurationSec: 60`, `executionDurationSec: 12`, `roleRevealDurationSec: 18`, `nightIntroDurationSec: 15`. Server authority and existing host early-advance button remain intact.

---

## Modified Files
- `vercel.json`
- `src/services/audio.ts`
- `src/components/narrator/CinematicNarrator.tsx`
- `src/components/game/ChatBottomSheet.tsx`
- `src/components/chat/ChatPanel.tsx`
- `src/pages/GamePage.tsx`
- `game/roles/roleRegistry.ts`
- `public/audio-ai/{en,fil}/*.mp3` (8 missing runtime mirror copies restored verbatim from `archive/narrator/ai-charon/`)
- `tests/nightfallCountdown.test.ts`
- `tests/quickReliabilityFix.test.ts` (new, 6 test suites)
- `tests/runAllTests.ts`
- `docs/quick-reliability-fix/QUICK_FIX_REPORT.md` (new)
- `docs/coding-loop/{STATE,CHECKPOINTS,TASK_BOARD,REGRESSION_LEDGER}.md`

---

## Verification Results (Local)
- **`npm test` (`tsx tests/runAllTests.ts`):** **139 / 139 test suites passed** (including `tests/releasePrepNarrator.test.ts` archive/runtime checksum check, fullscreen toggle tests, and 6 new Quick Reliability Fix tests).
- **`compile_applet`:** Build succeeded.
- **`lint_applet` (`tsc --noEmit`):** 0 errors.
- **`npm run build`:** Passed (`dist/` built in `1.06s`, `server.js` `256.0kb` in `20ms`).
- **Audio & Build Asset Integrity:**
  - `dist/audio`: **32** MP3s (`16` EN + `16` FIL), `diff -rq public/audio dist/audio` clean.
  - `dist/audio-ai`: **20** MP3s (`10` EN + `10` FIL), `diff -rq archive/narrator/ai-charon dist/audio-ai` shows only `archive/narrator/ai-charon: README.md`.
  - Protected archive originals (20 AI) and human MP3s (32) verified intact via SHA-256 in test suite.

---

## Known Browser Limitations & Remaining Live / Device Checks
- **Not run in this container (no live deployment / physical devices):**
  - Live Vercel production HTTP check verifying `/audio-ai/en/lobby_welcome.mp3` returns `200 audio/mpeg` (not `index.html`).
  - Physical iOS Safari & Android Chrome audio autoplay unlock, background/resume audio continuity, soft-keyboard open/typing/send/dismiss inside `ChatBottomSheet`, and Dawn phase feel at `20s`.
- **Browser audio policy:** Browsers require a direct user gesture before audible playback on initial page load; `unlock()` handles retrying a blocked initial narrator clip once after the first tap/click.
- **AI Charon clip inventory:** 20 / 46 clips remain ready (`10` EN, `10` FIL); 26 remain pending prior Gemini quota pause and cleanly display captions without substituting Human voice.
