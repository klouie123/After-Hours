# AFTER HOURS — Stage 4: 3D Gameplay HUD Parity & Interaction Integration Report

> **Stage:** 4 of 5  
> **Mode:** IMPLEMENTATION — CONTROLLED SCOPE  
> **Hard Stop:** **STOP AFTER STAGE 4.** Do not begin Stage 5 (audio/lighting choreography, `.glb` asset replacement, spatial sync, or deployment) until explicit human approval is granted.

---

## Epistemic Status Tags
- **`[VERIFIED FACT]`** — Directly observed in source files, test execution, TypeScript compiler output, or `dist/` build artifacts in this workspace.
- **`[IMPLEMENTATION]`** — Implemented directly in Stage 4 deliverables (`src/pages/Lobby3DPage.tsx`, `src/pages/Game3DPage.tsx`, backward-compatible optional overlay transparency props on 6 existing UI components).
- **`[TESTED]`** — Verified via automated headless unit/render/end-to-end tests in `tests/stage4ThreeGameplayHud.test.ts`, `tests/stage2DualMode.test.ts`, and `tests/stage3ThreeEngine.test.ts`.
- **`[ASSUMPTION]`** — Expected mobile/desktop GPU WebGL compositing behavior inferred from omitting `backdrop-blur` and isolating Three.js behind `pointer-events-none` viewport shells.
- **`[UNKNOWN]`** — Not run in headless container (real mobile Chrome/Safari interactive touch/drag over live WebGL canvas, iOS WebKit `100dvh` visual inspection, GPU FPS profiling, live Vercel/Render/Supabase runtime check).
- **`[DEFERRED]`** — Intentionally outside Stage 4 scope and deferred to Stage 5 or later authorization (custom `.glb` characters/manor assets, dynamic phase lighting/camera choreography tied to narrator audio events, 3D raycast picking/free-roam spatial sync, deployments).

---

## 1. Stage 4 Deliverables & Modified Files

| Area | File | Status | Summary |
| --- | --- | --- | --- |
| **3D Waiting Lobby HUD** | `src/pages/Lobby3DPage.tsx` | `[IMPLEMENTATION]` / `[TESTED]` | Full 2D `LobbyPage` feature parity layered over `<GothicManorCanvas />`: sticky translucent header (`AFTER HOURS / roomCode`, `3D Manor` tag, connection retry, `Leave`), non-blocking WebGL fallback notice, room banner + Share/Invite copy, readiness bar toward `minPlayers`, Host (`Start Match`) vs Guest (`Mark Ready`/`Ready`) actions, mobile segmented tabs (`Guests`, `Host Settings`/`Room Info`, `Chat`), desktop 12-col workspace, Host-only QA Bot controls (`Add Bot`, `Fill to N`, bot profile), `PlayerListPanel` (`Make Host`, bot edit/remove), `HostSettingsPanel` vs read-only Guest room summary, `ChatPanel` (`lobby`), and `audioEngine` cues. Zero `backdrop-blur`. |
| **3D Active Match & Display HUD** | `src/pages/Game3DPage.tsx` | `[IMPLEMENTATION]` / `[TESTED]` | Full 2D `GamePage` + Shared Display parity over `<GothicManorCanvas sceneInput={buildPublicManorSceneInput(state)} />`: <br>• **Shared Display (`isDisplayMode: true`):** Public header (`Exit Display`, `3D Manor`, `Shared Display`, living/total count), WebGL fallback notice, `PauseOverlay` (no-op actions) or `CinematicNarrator` (`isDisplayMode`, `transparentScene`), zero private role/prompt/ballot/chat/host controls.<br>• **Active Player Match:** Single `useServerCountdown` timing source; `audioEngine` phase ambience/narrator hooks; Desktop `CinematicNarrator`, `NightActionPanel`, `VotingPanel`, `ROLE_ASSIGNMENT`/`ROLE_BRIEFING`, `privateEvents`, `PauseOverlay`, `GAME_OVER` (`Return to 3D Lobby` & `Save to Archive`), and sticky 3-tab sidebar (`Chat`, `Guests` with `End Match` & `Make Host`, `My Role`); Mobile `GameViewportShell`, `CompactGameHeader` (with `3D Manor` badge), `FixedNarratorStage`, `NoticeOverlayLayer`, `SkillDeck` + `useCardDrag` + `ActionConfirmDock` + `TargetSelectionOverlay` + `DragOverlayGhost`, `BottomGameDock`, `PlayerRosterStage`, `PlayerDetailOverlay`, `PrivateRoleOverlay`, `ChatBottomSheet`, Private Notes modal, and `VotingResultsModal`. Zero `backdrop-blur`. |
| **Backward-Compatible HUD Transparency Hooks** | `src/components/game/GameViewportShell.tsx`<br>`src/components/narrator/CinematicNarrator.tsx`<br>`src/components/game/FixedNarratorStage.tsx`<br>`src/components/pause/PauseOverlay.tsx`<br>`src/components/voting/VotingResultsModal.tsx`<br>`src/components/game/CompactGameHeader.tsx` | `[IMPLEMENTATION]` / `[TESTED]` | Added strictly optional boolean / ReactNode props defaulting to existing 2D behavior (`transparentCanvas?: boolean`, `transparentScene?: boolean`, `disableBackdropBlur?: boolean`, `modeBadge?: ReactNode`). When omitted (all 2D paths), rendered output stays identical to 2D. |
| **Verification Suite** | `tests/stage4ThreeGameplayHud.test.ts` *(NEW)*<br>`tests/stage2DualMode.test.ts`<br>`tests/stage3ThreeEngine.test.ts`<br>`tests/runAllTests.ts` | `[TESTED]` | Added 6 Stage 4 parity, privacy, 6–20 player scale, and Display Mode isolation suites (`Stage 4 (1)–(6)`), updated Stage 2 Test 13 & Stage 3 Test 5 assertions for Stage 4 interactive HUD markup, and registered Stage 4 suites in `tests/runAllTests.ts`. |

---

## 2. Preserved Architecture, Privacy & 2D Isolation (`[VERIFIED FACT]`)

- **2D Gameplay Untouched:** `src/pages/LobbyPage.tsx`, `src/pages/GamePage.tsx`, `src/pages/HomePage.tsx`, `src/pages/CreateRoomPage.tsx`, and `src/App.tsx` were **not modified**. Both `LobbyPage.tsx` and `GamePage.tsx` contain zero references to `src/3d/`.
- **Authoritative Server & Gameplay Logic Untouched:** `game/*`, `server/*`, `shared/types.ts`, and `supabase/*` were **not modified**. Both 2D and 3D lobbies share identical rules, timers, roles, voting tallies, and `AfterHoursGameManager` handlers.
- **Role Privacy & Secret Ballot Parity:**
  - `Game3DPage` defaults `isRoleRevealed` to `false` and resets concealment whenever the role overlay closes, `sideTab` leaves `'role'`, `document.hidden` fires, or phase transitions to `VOTING` / `ROLE_BRIEFING`.
  - Concealed `PrivateRoleCard` DOM contains zero secret role names, descriptions, abilities, or fellow imposter data.
  - `ChatPanel` / `ChatBottomSheet` strictly honor `allowedChatChannels` (living players never render unauthorized `'ghost'` or `'imposter'` channels).
  - `buildPublicManorSceneInput(state)` passes strictly public fields to `<GothicManorCanvas />`.
- **Protected Audio Untouched:** `public/audio/*` (`32/32` human MP3s) and `archive/narrator/ai-charon/*` / `public/audio-ai/*` (`33/33` AI Charon MP3s) remain bit-for-bit identical in `dist/`.

---

## 3. Verification Results

| Check | Command / Scope | Outcome | Tag |
| --- | --- | --- | --- |
| Full Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 165 test suites passed** (`159` existing + `6` Stage 4 suites in `tests/stage4ThreeGameplayHud.test.ts`) | `[VERIFIED FACT]` |
| TypeScript & Applet Lint | `npm run lint` (`tsc --noEmit`) + `lint_applet` | **0 errors** across `src/`, `server/`, `game/`, `shared/`, and `tests/` | `[VERIFIED FACT]` |
| Production & Applet Build | `npm run build` (`vite build` + `esbuild server.ts`) + `compile_applet` | **Passed** (`dist/` `1.32s`, `server.js` `259.4kb`) | `[VERIFIED FACT]` |
| Lazy 3D Bundle Isolation | `dist/assets/` inspection & JS symbol check | `index-BwyGGndg.js` (`1,091.32 kB` / `298.12 kB` gzip) contains **0** `WebGLRenderer` or `PerspectiveCamera` symbols. All Three.js code sits in lazy `GothicManorCanvas-D-w3Xdx8.js` (`584.42 kB` / `146.08 kB` gzip) alongside `Lobby3DPage-DMbjtH6Y.js` (`23.39 kB`) and `Game3DPage-DlPpQSlF.js` (`39.05 kB`). | `[VERIFIED FACT]` |
| Protected Audio Dist Sync | `diff -rq public/audio dist/audio` & `diff -rq archive/narrator/ai-charon dist/audio-ai` | `32/32` human MP3s + `33/33` AI Charon MP3s match bit-for-bit (`README.md` only difference in archive folder) | `[VERIFIED FACT]` |
| Live Browser WebGL / Touch QA | Real Chromium/Safari desktop + iOS/Android GPU drag, virtual keyboard, and Display Mode inspection | **NOT RUN** (no interactive GPU browser or physical mobile hardware attached in container) | `[UNKNOWN]` |

---

## 4. Stage 4 Privacy Correction (`[IMPLEMENTATION]` / `[TESTED]`)

Following Stage 4 review, a strictly scoped privacy-lifecycle correction was applied to `src/pages/Game3DPage.tsx`:

- **Unconditional Phase-Transition Privacy Resets:** Removed the `isTyping` (`HTMLInputElement` / `HTMLTextAreaElement`) guard that previously skipped privacy resets when entering `VOTING` or `ROLE_BRIEFING`, and decoupled `pauseChanged` from `phaseChanged` so simultaneous pause + phase changes cannot skip the privacy block. On every transition into `VOTING` or `ROLE_BRIEFING`, `Game3DPage` now unconditionally resets `isRoleRevealed` to `false`, closes `PrivateRoleOverlay` (`roleOverlayOpen = false`), closes `ChatBottomSheet` (`chatOverlayOpen = false`), clears `selectedPlayerId`, and returns `mobileFocus` to `'story'`.
- **Preserved Authorized Briefing & Concealment:** The authorized desktop inline `ROLE_BRIEFING` card (`inlineMode={true}`) and `I'm Ready` action remain active; outside the briefing, `My Role` and the mobile flip card stay concealed by default, `visibilitychange` (`document.hidden`) resets `isRoleRevealed` to `false`, and `PlayerDetailOverlay` never reveals another player's secret role.
- **2D & Backend Isolation:** `src/pages/GamePage.tsx`, `src/pages/LobbyPage.tsx`, `game/*`, `server/*`, `shared/types.ts`, and `supabase/*` were **not modified**.
- **React Lifecycle Behavioral Tests (`tests/stage4PrivacyLifecycle.test.ts`):** Added `jsdom` + `@types/jsdom` (`devDependencies` only) and 6 behavioral tests using React 19 `createRoot` + `act` (NOT static SSR markup alone):
  1. `visibilitychange` (`document.hidden = true`) conceals a revealed role in `NIGHT_ACTIONS`.
  2. `DISCUSSION → VOTING` conceals a revealed role and closes `PrivateRoleOverlay`.
  3. `DISCUSSION → VOTING` while a real `<input>` inside `ChatBottomSheet` has focus still conceals the role, closes `ChatBottomSheet` / `PrivateRoleOverlay` / `PlayerDetailOverlay`, and returns mobile dock focus to `Story`.
  4. `ROLE_ASSIGNMENT → ROLE_BRIEFING` with a focused `<textarea>` **and** simultaneous `pause.isPaused: true → false` still resets the flip card and closes overlays while keeping the authorized desktop inline `ROLE_BRIEFING` card visible.
  5. `PlayerDetailOverlay` closes on `VOTING` even when an `<input>` has focus and never leaks any secret role.
  6. Authorized `ROLE_BRIEFING` `I'm Ready` callback fires, and `My Role` stays concealed by default after leaving briefing for `NIGHT_ACTIONS`.
- **Updated Verification Run (Post-Correction):**
  - `npm test` (`tsx tests/runAllTests.ts`): **All 171 test suites passed** (`165` prior + `6` Stage 4 Privacy lifecycle suites). Note: React 19 dev mode emitted one harmless `activeElement$1.attachEvent is not a function` stderr trace inside `jsdom` during Test 3 because `react-dom` probes `oninput` at module load before `jsdom` mounts; all assertions passed cleanly.
  - `npm run lint` (`tsc --noEmit`) + AI Studio `lint_applet` tool: **0 errors** (note: `package.json` has no `npm run lint_applet` / `npm run compile_applet` scripts; verified via the corresponding `lint_applet` and `compile_applet` tools).
  - `npm run build` (`vite build` + `esbuild server.ts`) + AI Studio `compile_applet` tool: **Passed** (`dist/` `1.32s`, `server.js` `259.4kb`; `index-BKQdJqpU.js` `1,091.32 kB` contains **0** `WebGLRenderer`/`PerspectiveCamera` symbols; lazy chunks `Lobby3DPage-RLpfUX_S.js` `23.39 kB`, `Game3DPage-ViopqCY8.js` `38.96 kB`, `GothicManorCanvas-IYAPfNSy.js` `584.42 kB`).
  - **Live Browser / Mobile Device QA:** **NOT RUN** (no real Chromium/Safari GPU browser or physical iOS/Android device available in this headless container).

---

## 5. Known Assumptions & Stage 5 Hard Stop

- **Headless vs Live Browser Boundary (`[UNKNOWN]`):** Headless Node/jsdom React lifecycle tests verify DOM state transitions, `useEffect` resets, overlay closures, `visibilitychange`, and focus-independent privacy concealment. Live WebGL shader rendering, real mobile virtual keyboard viewport shifts, touch drag (`useCardDrag`) over `<canvas>`, and GPU frame rates still require interactive browser verification.
- **Stage 4 Hard Stop (`[DEFERRED]`):** Work stops after this privacy correction. Stage 5 (audio/lighting choreography, `.glb` asset polish, spatial camera beats) must wait for explicit human approval.
