# Stage 8A — 3D Landscape Game HUD Redesign Report

**Status:** COMPLETE (verified locally)  
**Mode:** Controlled Implementation (`Stage 8A + 8B` consolidated turn; Hard Stop before Stage 8C)  
**Baseline:** Stage 7G (`278/278` suites)  
**Result:** **All `295/295` test suites pass** (includes `8` new Stage 8A tests in `tests/stage8aLandscapeHud.test.ts` + `9` new Stage 8B tests in `tests/stage8bSmoothMovement.test.ts`), **`tsc --noEmit` 0 errors**, **`npm run build` green**, **`CLEAN_2D_BUNDLE`**, **`CLEAN_2D_PAGES`**, **`SECRET_CHECK_CLEAN`**, **`ZERO_BLUR_CLEAN`**.

---

## 1. Viewport Detection & Dual-Layout Isolation

Stage 8A introduces a genuine fixed-viewport (`h-[100dvh] w-full overflow-hidden`) dark-gothic touch landscape game HUD exclusively for **3D mode (`Game3DPage.tsx`)** when viewed on touch landscape devices or narrow landscape viewports (`useIsLandscapeHud` + pure `detectLandscapeHudMode()` in `src/components/three/landscapeHudLayout.ts`), while preserving:
- Desktop (`width >= 1024px`, `pointer: fine`) 3D layout (`layoutOverride` available for deterministic testing).
- All 2D pages (`src/pages/GamePage.tsx`, `src/pages/LobbyPage.tsx`, `index-*.js` entry bundle) completely untouched (`CLEAN_2D_PAGES`, `CLEAN_2D_BUNDLE`).

### `detectLandscapeHudMode(...)` Decision Matrix
| Viewport / Context | `width × height` | `coarsePointer` | `layoutOverride` | Result |
| --- | --- | --- | --- | --- |
| SSR / Headless initial (`width === 0`) | `0 × 0` | `true` | `undefined` | `false` |
| Phone 20:9 Landscape | `844 × 390` | `true` | `undefined` | `true` |
| Wide Phone 20:9 Landscape | `915 × 412` | `true` | `undefined` | `true` |
| Compact Touch/Landscape Viewport | `640 × 360` | `false` | `undefined` | `true` |
| Tablet 4:3 Landscape | `1024 × 768` | `true` | `undefined` | `true` |
| Phone Portrait / Tablet Portrait | `390 × 844`, `768 × 1024` | `true` | `undefined` | `false` |
| Desktop Browser | `1280 × 720` | `false` | `undefined` | `false` |
| Explicit Override (`landscape` / `desktop`) | Any | Any | `'landscape'` / `'desktop'` | `true` / `false` |

---

## 2. HUD Architecture & Component Hierarchy

| Component | File | Purpose & Key Constraints |
| --- | --- | --- |
| Viewport / Layout Detector | `src/components/three/landscapeHudLayout.ts` | Pure `detectLandscapeHudMode()`, `LANDSCAPE_DECK_CLEARANCE_PX = 104`, reactive `useIsLandscapeHud()`. |
| Compact Top Bar | `src/components/three/LandscapeTopBar.tsx` | Single horizontal dark-gothic brass strip (`44px`+ controls): room code, phase tag, day badge, server countdown (`tabular-nums`), Host Pause/Advance, Players (`alive/total`), Chat (unread badge), Settings, Reconnect retry, Display exit. |
| Floating Narrator Bar | `src/components/three/LandscapeNarratorBanner.tsx` | Non-blocking top-center subtitle banner (`pointer-events-none` outer shell, `>=44px` expand/collapse toggle for multi-line scripts), hidden while paused or when captions disabled. |
| Bottom-Left Card Deck | `src/components/three/LandscapeCardDeck.tsx` | Collapsed-by-default stacked trigger (`data-landscape-deck-trigger`, `Action Ready` indicator when pending); spreads fan of selectable night/vote/role/notes/ready cards (`data-landscape-deck-spread`) + inline confirm bars for `Skip Tonight`, `Abstain`, and self-targeted actions. |
| Right-Edge Drawers (Mutually Exclusive) | `LandscapeChatDrawer.tsx`, `LandscapePlayersDrawer.tsx`, `LandscapeSettingsDrawer.tsx` | Closed by default; slide cleanly over right edge (`top-[3.35rem]`, internal `overflow-y-auto`, `Escape` dismiss, zero outer scroll, `>=44px` buttons including `FullscreenToggleButton minTouchTarget` & `ChatPanel` `sheet` tabs). |
| Joystick Clearance | `src/components/three/VirtualJoystick.tsx` | Added `bottomOffsetPx` (`104` when interactive deck present, `18` otherwise) + `allowWide` so wide touch landscape phones render the floating joystick cleanly above the deck trigger with zero overlap. |
| Landscape Orientation Gate | `src/components/three/LandscapeOrientationGate.tsx` | Updated Dismiss/Enter Fullscreen buttons from `min-h-[42px]` → `min-h-[44px]` to eliminate `LOW-03` from Stage 7 Final Acceptance Audit. |
| Role / Target / Evidence Adaptation | `PrivateRoleOverlay.tsx`, `TargetSelectionOverlay.tsx`, `GhostEvidencePanel.tsx` | Added `landscapeMode` support so wide mobile landscape screens keep accessible touch modals & compact Ghost shrine station pill without scrolling `document.body`. |
| Main Integration | `src/pages/Game3DPage.tsx` | Added fixed `100dvh overflow-hidden` landscape HUD branch (`isLandscapeHud`), mutually exclusive drawers, Display Mode strict isolation (omits private cards, chat drawer, players drawer, target modals, joystick), and `layoutOverride` prop for testing. |

---

## 3. Touch Target, Security & Visual Budget Compliance

- **Touch hitboxes:** Every `<button>` rendered in `Game3DPage` landscape HUD (both player and Display Mode), `LandscapeTopBar`, `LandscapeNarratorBanner`, `LandscapeCardDeck`, `LandscapeChatDrawer`, `LandscapePlayersDrawer`, `LandscapeSettingsDrawer`, and `LandscapeOrientationGate` enforces minimum `44px` height (`min-h-[44px]` / `54px` / `88px`).
- **Display Mode strict isolation:** Verified via `tests/stage8aLandscapeHud.test.ts` that Display Mode landscape HUD renders `data-landscape-display-bar="true"` and `Exit Display`, while completely omitting card deck, chat drawer, players drawer, private prompts, and virtual joystick.
- **Zero `backdrop-blur` & zero `animate-pulse`:** Static grep across `src/components/three/`, `src/pages/Game3DPage.tsx`, and `src/pages/Lobby3DPage.tsx` returned **`ZERO_BLUR_CLEAN`**.
- **2D Isolation & Secrets:** Zero `three`, `manorEngine`, `Landscape*`, or `VirtualJoystick` imports in `GamePage.tsx` / `LobbyPage.tsx` / `dist/assets/index-*.js` (`CLEAN_2D_PAGES`, `CLEAN_2D_BUNDLE`), and **`SECRET_CHECK_CLEAN`**.

---

## 4. Defect Fixes Made During Verification

1. **`LandscapeNarratorBanner.tsx`:** Updated multi-line narration chevron button from `min-w-[28px] min-h-[28px]` to `min-w-[44px] min-h-[44px]` after test audit caught sub-44px height.
2. **`FullscreenToggleButton.tsx` & `LandscapeSettingsDrawer.tsx`:** Added optional `minTouchTarget?: boolean` (default `false` so desktop/2D stays unchanged) and passed `minTouchTarget` in `LandscapeSettingsDrawer` so Fullscreen toggle meets `44px × 44px`.
3. **`ChatPanel.tsx`:** Kept `min-h-[44px]` unconditional when `sheet={true}` (instead of shrinking to `sm:min-h-[38px]` on 844px-wide phones).

---

## 5. Verification Status

| Check | Result |
| --- | --- |
| `npm run lint` (`tsc --noEmit`) | **PASS (0 errors)** |
| `npm test` (`tsx tests/runAllTests.ts`) | **PASS — All 295 test suites passed** (including all 8 Stage 8A suites) |
| `npm run build` (`vite build` + `esbuild server.ts`) | **PASS** (`dist/` `1.41s`, `server.js` `482.1kb`) |
| `CLEAN_2D_BUNDLE` / `CLEAN_2D_PAGES` | **PASS** |
| `SECRET_CHECK_CLEAN` / `ZERO_BLUR_CLEAN` | **PASS** |
| Real physical Android/iOS/Tablet touch & GPU rendering QA | **NOT RUN** (headless container) |
