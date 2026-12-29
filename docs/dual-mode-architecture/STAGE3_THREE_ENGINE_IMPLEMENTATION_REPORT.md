# AFTER HOURS — Stage 3: Three.js Engine & Procedural Gothic Manor Implementation Report

> **Stage:** 3 of 5  
> **Mode:** IMPLEMENTATION — LIMITED SCOPE  
> **Hard Stop:** **STOP AFTER STAGE 3.** Do not begin Stage 4 (full interactive 3D HUD parity, raycast targeting overlays, role/vote UI migration) or Stage 5 (final audio/spatial choreography) until explicit human approval is granted.

---

## Epistemic Status Tags
- **`[VERIFIED FACT]`** — Directly observed in source files, test outputs, TypeScript compiler checks, or `dist/` build artifacts in this workspace.
- **`[IMPLEMENTATION]`** — Implemented directly in Stage 3 deliverables (`src/3d/*`, `src/components/three/GothicManorCanvas.tsx`, `src/pages/Lobby3DPage.tsx`, `src/pages/Game3DPage.tsx`).
- **`[TESTED]`** — Verified via automated headless unit/render tests in `tests/stage3ThreeEngine.test.ts` and `tests/stage2DualMode.test.ts`.
- **`[ASSUMPTION]`** — Expected mobile/desktop GPU and Safari/Chrome WebGL runtime characteristics inferred from Three.js quality tiers and `ResizeObserver` configuration, awaiting device verification.
- **`[UNKNOWN]`** — Not run in headless container (real mobile Safari/Chrome live WebGL visual verification, device FPS telemetry, live Vercel/Render/Supabase deployment checks).
- **`[DEFERRED]`** — Intentionally out of Stage 3 scope and deferred to Stages 4–5 (`.glb` manor/avatar assets, 3D raycast seat selection, full interactive role/voting/chat overlays inside `Game3DPage`, and narrator spatial choreography).

---

## 1. Stage 3 Deliverables & Modified Files

| Area | File | Status | Summary |
| --- | --- | --- | --- |
| **Dependencies** | `package.json`, `package-lock.json` | `[VERIFIED FACT]` | Installed direct `three` (`^0.188.0`) and `@types/three` (`^0.188.0`). Zero `@react-three/fiber`, `@react-three/drei`, or `@babylonjs/*` packages exist. |
| **3D Engine Contracts** | `src/3d/types.ts` *(NEW)* | `[IMPLEMENTATION]` | Defines `ManorQualityTier`, `ManorQualityProfile`, `ManorRendererStatus`, `ManorEngineStatusInfo`, strictly public `ManorScenePlayer` / `ManorSceneInput`, and `SeatTransform`. |
| **Privacy Boundary** | `src/3d/sceneInput.ts` *(NEW)* | `[IMPLEMENTATION]` / `[TESTED]` | Pure `buildPublicManorSceneInput(state: ClientGameState)` extracting only `roomCode`, `phase`, `dayNumber`, `isPaused`, `isDisplayMode`, and sorted public seat metadata (`id`, `name`, `avatar`, `seatIndex`, `isAlive`, `isConnected`, `isHost`, `isReady`). Intentionally drops `privateRole`, `activePrompt`, `privateEvents`, `voteStatus`, `revealedRole`, `revealedFaction`, and `chat`. |
| **Device & WebGL Guard** | `src/3d/qualityProfile.ts` *(NEW)* | `[IMPLEMENTATION]` / `[TESTED]` | `detectWebGLSupport()` checks WebGL2/WebGL availability, detects software renderers (`SwiftShader`, `llvmpipe`, `softpipe`, `Software`, `Basic Render`), and releases the probe context via `WEBGL_lose_context`. `resolveManorQualityProfile()` assigns `desktop` (MSAA on, soft shadows `1024px`, DPR `<= 1.5`), `mobile_conservative` (MSAA off, shadows off, DPR `<= 1.25`), or `software_safe` (DPR `1`, paced cadence). |
| **Procedural Manor** | `src/3d/proceduralManor.ts` *(NEW)* | `[IMPLEMENTATION]` / `[TESTED]` | Procedural low-poly stylized gothic council chamber: octagonal stone dais, crimson carpet with antique brass trim, dark stone floor & perimeter masonry with wood dado, 3 pointed lancet windows with procedural stained-glass diamond muntins, 8 gothic columns with overhead vaulted ribs and brass wall sconces, scalable oak council table with 5-branch centerpiece candelabra + 6 table candles, and a 3-point warm/cool lighting rig (`HemisphereLight`, key `DirectionalLight`, rear window moonlight rim `DirectionalLight`, `candelabraGlowLight`, `chandelierLight`). |
| **Council Characters** | `src/3d/councilCharacters.ts` *(NEW)* | `[IMPLEMENTATION]` / `[TESTED]` | `computeCouncilSeatTransforms()` arranges `6–20` guests symmetrically around the council table (`seatRadius` scales `3.25m` to `3.92m` for guaranteed clearance). `CouncilCharacterManager` renders low-poly gothic high-back chairs and 7-part cloaked guest figures colored deterministically from public ID/avatar with silhouette accessories (`hood`, `brim`, `collar`, `crownlet`) and zero role/faction cues. Eliminated guests render bowed (`rotation.x = 0.28`) in muted ash tones; ready Lobby guests display a small votive candle. |
| **Reusable Engine** | `src/3d/manorEngine.ts` *(NEW)* | `[IMPLEMENTATION]` / `[TESTED]` | `ManorEngine` encapsulates `THREE.Scene` + `FogExp2`, `THREE.PerspectiveCamera` (landscape `FOV 40` / portrait `FOV 50`), `THREE.WebGLRenderer` (`ACESFilmicToneMapping`, `SRGBColorSpace`), `RoomEnvironment` PMREM IBL, subtle phase lighting modulation, damped reduced-motion-safe camera framing, adaptive mobile DPR downscaling on sluggish frames, `ResizeObserver`, `visibilitychange` loop pause, `prefers-reduced-motion` reactivity, `webglcontextlost` / `webglcontextrestored` recovery, and idempotent `disposeSceneResources()` + `dispose()`. |
| **React Canvas Host** | `src/components/three/GothicManorCanvas.tsx` *(NEW)* | `[IMPLEMENTATION]` / `[TESTED]` | StrictMode-safe fixed background viewport host (`fixed inset-0 z-0 pointer-events-none select-none`, `role="img"`, `aria-label="Stylized 3D gothic manor council chamber"`), wiring `ManorEngine` lifecycle cleanup on unmount and forwarding only `ManorSceneInput`. |
| **3D Mode Shells** | `src/pages/Lobby3DPage.tsx`, `src/pages/Game3DPage.tsx` | `[IMPLEMENTATION]` / `[TESTED]` | Mount `<GothicManorCanvas />` behind translucent `z-10` Midnight Pixel HUD panels (zero `backdrop-blur` to protect mobile WebGL fill-rate), render non-blocking WebGL unavailable/context-lost notices while keeping all existing controls (`Ready`, `Start Match`, `ChatPanel`, `Pause`/`Resume`, `End Match`, `Return to 3D Lobby`, `Leave`/`Exit Display`, narrator feed, and server countdown) active. |
| **Verification Suite** | `tests/stage3ThreeEngine.test.ts` *(NEW)*, `tests/stage2DualMode.test.ts`, `tests/runAllTests.ts` | `[TESTED]` | Added 5 Stage 3 test suites covering privacy stripping, WebGL probes & adaptive profiles, 6–20 procedural chamber/character scaling, headless `ManorEngine` lifecycle/fallback/disposal, and 3D HUD rendering without 2D leakage; updated Stage 2 assertions to enforce `three` import isolation exclusively inside `src/3d/`. |

---

## 2. Privacy, Authoritative Engine & Scope Preservation (`[VERIFIED FACT]`)

- **Strict Server Authority Unchanged:** `game/engine/stateMachine.ts`, `game/engine/actionResolver.ts`, `game/engine/victoryChecker.ts`, `game/roles/roleRegistry.ts`, `server.ts`, `server/gameManager.ts`, and `shared/types.ts` were **not modified**.
- **Zero Spatial Networking Added:** No WebSocket/HTTP spatial position, look target, or avatar movement sync exists (`[DEFERRED]` if ever needed; seated diorama remains deterministic from `seatIndex`).
- **2D Experience Untouched:** `src/pages/LobbyPage.tsx`, `src/pages/GamePage.tsx`, `src/pages/HomePage.tsx`, `src/pages/CreateRoomPage.tsx`, `src/App.tsx`, and all 2D HUD components were **not modified**.
- **Protected Audio Untouched:** `public/audio/*` (`32/32` human MP3s), `archive/narrator/ai-charon/*`, and `public/audio-ai/*` (`33/33` AI Charon MP3s) remain bit-for-bit identical in `dist/`.

---

## 3. Verification Results

| Check | Command / Scope | Outcome | Tag |
| --- | --- | --- | --- |
| Full Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 159 test suites passed** (`154` existing/Stage 2 + `5` Stage 3 suites in `tests/stage3ThreeEngine.test.ts`) | `[VERIFIED FACT]` |
| TypeScript Compiler | `npm run lint` (`tsc --noEmit`) | **0 errors** across `src/`, `server/`, `game/`, `shared/`, and `tests/` | `[VERIFIED FACT]` |
| Production Bundle | `npm run build` (`vite build` + `esbuild server.ts`) | **Passed** (`dist/` `1.35s`, `server.js` `259.4kb`) | `[VERIFIED FACT]` |
| Lazy 3D Bundle Isolation | `dist/assets/` inspection & `grep` symbol audit | `index-DgTGo__-.js` (`1,090.74 kB` / `297.88 kB` gzip vs Stage 2 `~1,090 kB` / `297.75 kB` gzip) contains **0** matches for `GothicManorChamber`, `CouncilCharacters`, `WebGLRenderer`, `RoomEnvironment`, or `ManorEngine`. All Three.js + manor code sits inside lazy `GothicManorCanvas-h5dik4WG.js` (`584.41 kB` / `146.08 kB` gzip) alongside `Lobby3DPage-D-hamCg2.js` (`10.48 kB`) and `Game3DPage-DCJqI1iB.js` (`9.37 kB`). | `[VERIFIED FACT]` |
| Protected Audio Sync | `diff -rq public/audio dist/audio` & `diff -rq archive/narrator/ai-charon dist/audio-ai` | `32/32` human MP3s + `33/33` AI Charon MP3s match bit-for-bit (`README.md` only difference in archive dir) | `[VERIFIED FACT]` |
| Live Browser WebGL / Mobile GPU QA | Real browser WebGL visual inspection, 20-player live room FPS, mobile Chrome/Safari `100dvh` & context-loss QA | **NOT RUN** (no GPU browser/device runtime attached in container) | `[UNKNOWN]` |

---

## 4. Risks, Assumptions & Stage 4 Boundary

- **Real Device WebGL Performance (`[ASSUMPTION]` / `[UNKNOWN]`):** Conservative mobile limits (`antialias: false`, `shadowsEnabled: false`, DPR cap `1.25`, adaptive drop to `1.0` after slow frames, zero `backdrop-blur`) are designed for steady thermal headroom on mid-tier phones, but actual frame rates on physical iOS/Android hardware require manual verification.
- **Stage 3 Hard Stop (`[DEFERRED]`):** Full 3D match HUD parity (role card flip, interactive night targeting, secret voting cards, `ChatPanel` inside `Game3DPage`), `.glb` art assets, raycasted seat interactions, and narrator audio/lighting choreography remain intentionally deferred to Stages 4–5 pending human approval.
