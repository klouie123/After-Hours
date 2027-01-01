# AFTER HOURS — Stage 8B.2 Local Playtest Corrections Report

**Date:** 2027-01-01  
**Scope:** Controlled bug fixes from physical-device local preview playtesting (Stage 8A + 8B baseline).  
**Hard Stop:** Stage 8B.2 complete only. Stage 8C (Bob 3D asset pipeline) not started. No 2D page edits, no SQL migrations, no gameplay rule changes, no deployments or Git pushes.

---

## Fixes Delivered (7/7)

1. **Narrator voice line playback & autoplay unlock**
   - Added `mutedDeferredEvent`, `unlocked`, `lastPlaybackDiagnostic`, `warnDiag()`, and `resumeDeferredNarratorAfterUnmute()` in `src/services/audio.ts`, with Promise-based unlock confirmation and `NotAllowedError` retry preservation.
   - Wired top-level `audioEngine.setMuted(...)` and `audioEngine.playNarratorEvent(state.narrator)` plus persistent multi-gesture unlock listeners (`pointerdown`, `touchend`, `click`, `keydown`) in both `src/pages/Game3DPage.tsx` and `src/pages/Lobby3DPage.tsx` so narration works reliably across landscape HUD and Display Mode even when `CinematicNarrator` is unmounted.

2. **Landscape chat drawer vertical space**
   - Exported `CHANNEL_LABELS` and added `hideChannelTabs?: boolean` plus compact sheet spacing in `src/components/chat/ChatPanel.tsx`.
   - Rebuilt `src/components/three/LandscapeChatDrawer.tsx` with a single-row unified header combining channel tabs and a `>=44px` close button, expanding the scrollable message feed cleanly inside the drawer.

3. **Joystick & card deck overlap**
   - Anchored `src/components/three/LandscapeCardDeck.tsx` to the bottom-right (`bottom-2.5 right-3`, `data-deck-anchor="bottom-right"`), spreading cards leftwards.
   - Lowered `VirtualJoystick` on the bottom-left (`bottomOffsetPx={16}`) in `src/pages/Game3DPage.tsx`, eliminating touch target overlap.

4. **Stray bottom-right button / notices**
   - Removed the stray `fixed bottom-3 right-3` `NoticeOverlayLayer` wrapper from `src/pages/Game3DPage.tsx`.
   - Filtered portrait-only assignment/briefing notices out of landscape and rendered legitimate non-blocking notices top-center beneath `LandscapeNarratorBanner` (`data-landscape-notice-banner="true"`).

5. **Foyer freeze on Discussion / Council transition**
   - Updated `AfterHoursGameManager.getMovementSnapshot()` (`server/gameManager.ts`) to call `this.syncMovementPhase(room, now)` before building snapshots, eliminating transition races.
   - Updated `CouncilCharacterManager.setActiveZone()` (`src/3d/councilCharacters.ts`) to re-apply known targets for the new zone or fall back to council seat targets when entering `'council'` without a fresh packet, preventing rigs from freezing at stale foyer coordinates.

6. **Public overhead character nametags**
   - Added overhead `THREE.Sprite` (`CanvasTexture`) nametags displaying strictly public `player.name` (truncated gracefully for long names, zero role/faction leaks) in `src/3d/councilCharacters.ts`.
   - Passed `this.camera` from `src/3d/manorEngine.ts` into `animateMovement()` for distance-scaled sizing kept compact for 20-player Council seating (`0.78 × 0.195` base, scale clamped `0.75..1.35`).
   - Added shared `syncNametags()` synced with `rig.group.visible` across normal rendering, `reducedMotion`, and `refreshZoneVisibility()` (strictly respecting Ghost Realm, Bedroom, and Exile fade isolation), and avoided unsafe `THREE.Sprite` shared geometry disposal.

7. **Supine sleeping orientation**
   - Added exported `computeSupineSleepTransform()` in `src/3d/councilCharacters.ts` shared by `animateMovement()`, `snapRigToTarget()`, and `syncNametags()`.
   - Uses Euler order `'YXZ'` with `rotX = -Math.PI / 2` and `rotY = anchor.yaw` so the head rests squarely on the north pillow (`BEDROOM_BED_ANCHOR.pillowZ`), feet extend toward the foot of the bed (`+Z` south at `yaw = 0`), face points upward (`+Y` supine), and the back of the torso rests flush at `BED_MATTRESS_TOP_Y` (`0.62`) with zero mattress or headboard clipping across arbitrary bed rotations.
   - Updated the legacy Stage 7C sleeping rotation assertion in `tests/stage7cPrivateBedroomsAndNight.test.ts` from `+Math.PI / 2` (prone) to `-Math.PI / 2` (supine, head toward north pillow).

---

## Verification

- `npm test` (`tsx tests/runAllTests.ts`): **All 301 test suites passed** (295 baseline + 6 Stage 8B.2 suites in `tests/stage8b2LocalPlaytestCorrections.test.ts`).
- `npm run lint` (`tsc --noEmit`): **Passed (0 errors)** (co-verified via `lint_applet`).
- `npm run build` (`vite build` + `esbuild server.ts`): **Passed** (`dist/` built in `1.41s`, `server.js` `482.1kb` built in `35ms`).
- `CLEAN_2D_BUNDLE` | `CLEAN_2D_PAGES` | `SECRET_CHECK_CLEAN` | `ZERO_BLUR_CLEAN`.
- Note: Physical-device touch, live audio playback hardware, and WebGL visual inspection remain recommended for final playtest sign-off before production release.
