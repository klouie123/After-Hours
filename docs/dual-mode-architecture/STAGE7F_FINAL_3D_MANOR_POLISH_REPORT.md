# Stage 7F Report — Final 3D Manor Polish & Performance

## Scope & Status
- **Status:** Complete (verified locally in headless environment)
- **Hard Stop:** Final stage of the Stage 7E-2 + 7E-3 + 7F consolidated implementation session. No push, deployment, or SQL migrations performed.

## What Was Polished & Fixed
1. **Shadow Toggle Fix on Resize (`src/3d/manorEngine.ts`)**
   - Fixed `ManorEngine.handleResize()` so quality-tier shadow toggles apply to **all 4 zones** (`manor`, `foyer`, `bedroom`, `ghostRealm`) plus `characters`. Previously `bedroom` and `ghostRealm` were omitted on resize transitions.
2. **Landscape Orientation Lock Helper (`src/components/three/LandscapeOrientationGate.tsx`)**
   - Added a guarded best-effort automatic `screen.orientation.lock('landscape')` attempt once per portrait handheld entry, silently catching unsupported/rejected browser promises while preserving the existing `Lock Landscape` + `Continue Anyway` fallback overlay.
3. **Performance, Disposal, Accessibility & Camera Checks**
   - Verified `Ghost Realm` maintains strictly **3 real-time lights** (`<= 4` budget) even with all 5 composite evidence shrines active.
   - Verified `GhostRealm` `updateShrines()` and `ManorEngine` `setActiveGhostStationIds()` perform zero per-frame allocations.
   - Verified `computeCouncilCameraFraming()` returns finite, bounded camera coordinates and FOV (`35–65°`) for `6`, `10`, `14`, and `20` seats across desktop (`16:9`), tablet (`4:3`), and mobile landscape (`20:9`).
   - Verified zero `backdrop-blur` / `backdrop-filter` rules across `src/components/three/GhostEvidencePanel.tsx`, `LandscapeOrientationGate.tsx`, `GothicManorCanvas.tsx`, `VirtualJoystick.tsx`, and `Game3DPage.tsx` (also reworded a JSDoc comment in `GhostEvidencePanel.tsx` to avoid false-positive literal token hits).
   - Verified `ManorEngine.dispose()` cleans up renderer, listeners, characters, and scene resources cleanly.
   - Verified `vite build` lazy isolation keeps 2D entry chunk (`index-CY4x1GWA.js`) 100% free of Three.js / Ghost Realm / Ghost HUD code.

## Local Verification Summary (Stages 7E-2 + 7E-3 + 7F)
- `npm test` (`tsx tests/runAllTests.ts`): **All 271 test suites passed** (0 failures).
- `npm run lint` / `lint_applet` (`tsc --noEmit`): **0 errors**.
- `npm run build` / `compile_applet`: **Passed** (`vite build` `1.35s`, `esbuild server.ts` `38ms`, `server.js` `476.6kb`).
- 2D bundle isolation (`dist/assets/index-CY4x1GWA.js`): **`CLEAN_2D_BUNDLE`** (0 matches).
- Client secret scan (`src/`): **`SECRET_CHECK_CLEAN`**.

## Not Run / Pending Human QA
- Physical Android Chrome & iOS Safari testing (orientation lock, touch joystick + shrine modal ergonomics, safe-area insets, thermal/FPS stability).
- Live browser WebGL visual inspection (shrine silhouette legibility, lighting balance, fog depth, camera cuts).
- Live multi-device WebSocket sync & hosted Supabase PostgreSQL end-to-end validation.
