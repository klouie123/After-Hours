# AFTER HOURS — Stage 2: Core Dual-Mode Contract, Entry Flow & Mode-Locked Plumbing

> **Stage:** 2 of 5  
> **Mode:** IMPLEMENTATION — LIMITED SCOPE  
> **Hard Stop:** **STOP AFTER STAGE 2.** Do not begin Stage 3 (`three`, Three.js 3D manor rendering, shaders, or spatial transforms) until explicit human approval is granted.

---

## Epistemic Status Tags
- **`[VERIFIED]`** — Directly observed in source files, test outputs, TypeScript compiler checks, or `dist/` build artifacts in this workspace.
- **`[UNKNOWN]`** — Not run in headless container (real mobile Safari/Chrome WebGL/browser QA, live deployed Vercel + Render + Supabase environment).

---

## 1. Summary of Stage 2 Objectives & Results

Stage 2 introduces the authoritative dual-mode contract (`GameMode = '2d' | '3d'`), pre-creation lobby mode selection from Home & Create Room, server-enforced post-creation mode immutability, defensive backward-compatible hydration defaulting legacy rooms to `'2d'`, and strict lazy-loaded frontend routing separation—while keeping the existing 2D experience (`LobbyPage.tsx`, `GamePage.tsx`), gameplay rules, timers, voting secrecy, Display Mode isolation, and audio pipeline completely unchanged.

---

## 2. Files Added & Modified

| Area | File | Change Summary (`[VERIFIED]`) |
| --- | --- | --- |
| **Shared Contract** | `shared/types.ts` | Added `export type GameMode = '2d' \| '3d'`, pure `normalizeGameMode(mode: unknown): GameMode` helper defaulting non-`'3d'` values to `'2d'`, and `gameMode: GameMode` on `RoomSettings`. |
| **Defaults & Registry** | `game/roles/roleRegistry.ts` | Updated `createDefaultSettings()` to accept `bounds.gameMode` and normalize `gameMode: normalizeGameMode(bounds?.gameMode)`. |
| **Authoritative Server Engine** | `server/gameManager.ts` | Updated `createRoom()` to set `gameMode`; hardened `hydrateRoom()` to merge `{ ...createDefaultSettings(), ...rawSettings, gameMode: normalizeGameMode(rawSettings.gameMode) }`; locked `gameMode` inside `updateSettings()`; normalized `settings.gameMode` in `buildClientState()`. |
| **API Validation & Routes** | `server.ts` | Extended `createRoomSchema` with `gameMode: z.enum(['2d', '3d']).optional().default('2d')`, returning HTTP `400` (`"Invalid game mode. Choose either 2d or 3d."`) for invalid modes; added strict `updateSettingsSchema.strip()` on `POST /api/rooms/settings` excluding `gameMode`, `enabledRoles`, `roleCounts`, and `allowLateJoin`. |
| **Persistence Hydration** | `server/persistence/supabaseStore.ts` | Added `cleanSettings.gameMode = normalizeGameMode(rawSettings.gameMode)` during `loadActiveRoomSnapshots()`. |
| **Client API Client** | `src/services/gameApi.ts` | Added optional `gameMode?: GameMode` payload field in `gameApi.createRoom()`. |
| **Landing Entry Flow** | `src/pages/HomePage.tsx` | Changed `onGoCreate` to `(mode?: GameMode) => void`. Mobile Play section renders side-by-side **`Create 2D Lobby`** and **`Create 3D Lobby`**. Desktop top bar (`Create Room`) and Desktop hero (`Create Private Room`) open the Midnight Pixel **Choose Room Mode** chooser modal offering `Create 2D Lobby` and `Create 3D Lobby`. |
| **Create Setup Flow** | `src/pages/CreateRoomPage.tsx` | Added `initialMode?: GameMode` prop (default `'2d'`), header mode `StatusTag` (`2D Classic` / `3D Preview`), pre-creation `2D Lobby \| 3D Lobby` switcher, preserved `Open Private Room` submit CTA, and forwarded selected `gameMode` to `onCreate()`. |
| **3D Preview Placeholders** | `src/pages/Lobby3DPage.tsx` *(NEW)*, `src/pages/Game3DPage.tsx` *(NEW)* | Zero-dependency Stage 2 placeholder shells clearly communicating Stages 3–4 roadmap status while preserving `ChatPanel`, Ready/Start/Leave, `useServerCountdown`, Pause/Resume/End/Restart, Display badge/exit, and public narrator/outcome views with zero secret role, prompt, or private chat leaks. |
| **Lazy Mode Router** | `src/App.tsx` | Added `createMode` state, `React.lazy()` boundaries (`LazyLobby3DPage`, `LazyGame3DPage`), `ErrorBoundary` + `Suspense` (`Mode3DLoadingShell`), and `normalizeGameMode(gameState.settings?.gameMode)` dispatch preserving `LobbyPage` and `GamePage` untouched for `'2d'`. |
| **Verification Tests** | `tests/stage2DualMode.test.ts` *(NEW)*, `tests/runAllTests.ts`, `tests/phaseDeadlineReconciler.test.ts`, `tests/stageBMobileSkillDeck.test.ts`, `tests/stageCAdaptiveTargetUx.test.ts` | Updated test `RoomSettings` fixtures for `gameMode: '2d'`; added 7 test suites covering 14 contract, live HTTP API, immutability, compatibility, Display/match parity, UI, privacy, and zero-3D-bundle checks. |

---

## 3. Data Flow & Mode-Locking Invariants

1. **Creation (`HomePage` → `CreateRoomPage` → `POST /api/rooms/create`):**
   - Players pick `'2d'` (`Create 2D Lobby`) or `'3d'` (`Create 3D Lobby`) on Mobile Home or via Desktop's **Choose Room Mode** dialog, and may switch before opening the room inside `CreateRoomPage`.
   - `server.ts` validates `gameMode` with `createRoomSchema` (`z.enum(['2d', '3d']).optional().default('2d')`), rejecting malformed modes with HTTP `400`.
2. **Post-Creation Immutability (`POST /api/rooms/settings` & `manager.updateSettings()`):**
   - `updateSettingsSchema` in `server.ts` uses `.strip()` and omits `gameMode`.
   - Inside `AfterHoursGameManager.updateSettings()`, `lockedGameMode = normalizeGameMode(room.settings?.gameMode)` is preserved and re-applied before saving `room.settings`. Neither Host nor Guest can change a room's mode after creation.
3. **Propagation (`joinRoom`, `joinDisplay`, `reconnect`, `/ws`, `restartToLobby`):**
   - Every response and WebSocket `state` snapshot runs `buildClientState()`, normalizing and emitting `settings.gameMode`. Joining guests, `?room=CODE` deep links, Shared Displays (`?view=display`), reconnects, and post-match `restartToLobby()` all inherit and preserve the room's locked mode automatically.
4. **Legacy Compatibility (`0` SQL Migrations Needed):**
   - Legacy `rooms.settings` JSONB objects missing `gameMode` are normalized cleanly to `'2d'` in four layers: `normalizeGameMode()`, `createDefaultSettings()`, `SupabasePersistenceStore.loadActiveRoomSnapshots()` + `AfterHoursGameManager.hydrateRoom()` (merging full defaults without discarding existing `discussionDurationSec` or custom values), and `src/App.tsx`.

---

## 4. Verification Results (`[VERIFIED]`)

Executed freshly after final edits:

| Check | Command / Tool | Result | Notes |
| --- | --- | --- | --- |
| Full Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **All 154 test suites passed** | `147` existing suites + `7` new suites in `tests/stage2DualMode.test.ts` (including live spawned Express server validation). |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) + `lint_applet` | **0 errors** | Clean strict typecheck across `src/`, `server/`, `game/`, `shared/`, and `tests/`. |
| Production Build | `npm run build` + `compile_applet` | **Passed** (`dist/` `1.15s`, `server.js` `259.4kb`) | Clean Vite client bundle + esbuild backend output. |
| Lazy Chunk Isolation | `ls -lh dist/assets` + `grep` on `dist/assets/*.js` | **Verified** | `Game3DPage-CbPimxY7.js` (`8.60 kB`) and `Lobby3DPage-Cuw6VzUq.js` (`9.79 kB`) emit as separate lazy chunks; 2D `index-BsmPbz1T.js` contains zero 3D placeholder views or 3D engine code. |
| Zero 3D Libraries in Stage 2 | `tests/stage2DualMode.test.ts` (`Stage 2 (14)`) | **Verified** | `package.json`, `src/`, `server/`, `game/`, `shared/` contain zero imports of `three`, `@react-three/*`, or `@babylonjs/*`. |
| Protected Audio Integrity | `diff -rq public/audio dist/audio` & `diff -rq archive/narrator/ai-charon dist/audio-ai` | **Intact** | `32/32` human MP3s + `33/33` AI Charon MP3s bit-for-bit identical in `dist/`. |
| Live Browser / Production Deploy QA | Mobile Safari/Chrome + Vercel/Render/Supabase | **NOT RUN** `[UNKNOWN]` | No interactive browser runtime or live production deployment attached in container. |

---

## 5. Deviations & Known Limitations

- **Desktop Hero Button Copy Preserved (`DEC-026`):** Retained `Create Private Room` on the `md+` desktop Hero section (and `Create Room` in the desktop top bar), both opening the **Choose Room Mode** modal with `Create 2D Lobby` and `Create 3D Lobby`, preserving all existing homepage copy tests (`tests/roleEncyclopedia.test.ts`, `tests/stageBMobileSkillDeck.test.ts`) without breaking Stage 2 discovery.
- **3D Shells Are Placeholder Only:** `Lobby3DPage.tsx` and `Game3DPage.tsx` intentionally render Midnight Pixel placeholder status views with public controls only until Three.js scene work begins in Stages 3–4.
- **Pre-Existing `Vite` Large Chunk Warning:** Main `index-*.js` remains `~1,090 kB` (`297.75 kB` gzip) as in prior releases; `Game3DPage` and `Lobby3DPage` add `0` bytes to it.

---

## 6. Stage 2 Completion Status & Hard Stop

Stage 2 implementation, regression verification, and bundle-split validation are **COMPLETE**.  
Per governance rules, **Stage 3 (`three` library installation, gothic manor scene geometry, camera framing, lighting, seated avatars, and interactive HUD integration) is strictly locked pending explicit human approval.**
