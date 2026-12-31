# Stage 7E-3 Report — Ghost Gameplay Integration

## Scope & Status
- **Status:** Complete (verified locally in headless environment)
- **Prerequisite:** Stage 7E-1 + Stage 7E-2
- **2D Mode:** Untouched (`GamePage.tsx` and `LobbyPage.tsx` receive zero 3D Ghost UI props)

## What Was Implemented
1. **3D Ghost Realm Evidence Shrines (`src/3d/proceduralGhostRealm.ts`)**
   - Added 5 grounded composite shrine groups positioned directly from `GHOST_EVIDENCE_STATIONS`:
     - `station_manuscript`: Archivist's Lectern (stepped plinth, pedestal, slanted desk, open tome, floating rune halo).
     - `station_sigil`: Astral Astrolabe (octagonal pedestal, column, 3 concentric rotating rings + core).
     - `station_reliquary`: Sunken Reliquary (3 orbiting spectral crystal shards above the central basin).
     - `station_memory`: Echoing Mirror (gothic arch frame, silver lintel, luminous reflective plane, crest).
     - `station_lantern`: Vigil Brazier (tripod iron legs, bowl, rim, glowing ember).
   - Added **0 extra real-time lights** (total strictly remains **3** `<= 4` budget).
   - Implemented GC-free `updateShrines(activeStationIds, elapsedSec, reducedMotion)` using uniform neutral silver-blue materials (zero faction cues) and honoring reduced motion.
2. **Engine & Canvas Wiring (`src/3d/manorEngine.ts`, `src/components/three/GothicManorCanvas.tsx`)**
   - Added `setActiveGhostStationIds()` (reuses internal `Set`, zero per-frame allocations) and calls `updateShrines()` inside `renderFrame()` when `activeZone === 'ghost_realm'`.
   - Added `onNearbyGhostStationChange` callback emitted strictly when the local ghost's nearby station ID changes via `findNearbyGhostStation`.
3. **Ghost & Public Evidence HUD (`src/components/three/GhostEvidencePanel.tsx`)**
   - Strictly zero blur filters over WebGL, `>= 44px` touch targets, `Escape`-dismissible dialogs, reduced-motion safe.
   - **Ghost view:** compact top-left status button (shared progress bar, clue seals `X/3`, personal `Y/cap`), nearby shrine quick prompt, expandable Task Drawer, interactive modals for all 5 challenge categories (`restore`, `manuscript`, `symbols`, `memories`, `puzzles`), dwell/cooldown countdowns, feedback banners, and unlocked clues list.
   - **Living / Display view:** renders ONLY a subtle *"Evidence (X/3)"* button and clue drawer when `unlockedClues.length > 0` (zero ghost task counts, names, or positions).
4. **App & Page Wiring (`src/App.tsx`, `src/pages/Game3DPage.tsx`)**
   - `onSubmitGhostTask` wired exclusively to `<LazyGame3DPage />` (never to 2D `<GamePage />`).
   - Ghost HUD mounted cleanly alongside `VirtualJoystick` and `SkillDeck` without obstructing the central 3D sanctuary.
   - Verified uniform neutral spectral ghost materials in `src/3d/councilCharacters.ts` remain untouched and faction-agnostic.

## Defect Caught & Fixed During Verification
- Static geometry test caught `station_manuscript`, `station_sigil`, and `station_memory` anchors initially intersecting `GHOST_REALM_OBSTACLES`. Moved those 3 anchors cleanly in front of their monuments inside `shared/ghostEvidence.ts` so 3D meshes, floor beacons, server proximity checks, and bot waypoints stay in exact 1:1 lockstep with zero collider overlap.

## Local Verification
- `npm test`: **All 271/271 test suites passed** (including SSR public-vs-ghost isolation, persistence round-trip, restart reset, shrine count & light budget checks).
- `tsc --noEmit` / `lint_applet`: **0 errors**.
- `npm run build` / `compile_applet`: **Passed**. (`Game3DPage-eFY3dfo8.js` `70.63 kB`, `useHumanMovement-Bm_8ndNb.js` `658.86 kB`, `index-CY4x1GWA.js` `1,102.04 kB`).
- 2D entry bundle isolation: **`CLEAN_2D_BUNDLE`** (0 matches for `proceduralGhostRealm`, `GhostRealm`, `ManorEngine`, `WebGLRenderer`, `GhostEvidencePanel`, `ghostEvidenceManager`).

## Not Run in This Environment
- Interactive browser WebGL visual inspection, touch interaction on physical phones/tablets, live multi-client WS sessions, and hosted Supabase verification.
