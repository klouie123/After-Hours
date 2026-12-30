# AFTER HOURS — Stage 7D Implementation Report

**Stage:** 7D — *THE MANOR'S JUDGMENT*
**Mode:** Controlled Implementation
**Status:** Complete (verified locally)
**Hard Stop:** Stage 7D only. **Stage 7E has not been started.**

---

## 1. Summary

Stage 7D implements **THE MANOR'S JUDGMENT** for 3D rooms: when Council voting concludes during `EXECUTION`, the manor opens a non-dismissible server-synced voting verdict reveal for exactly **`5,000ms`** (`VOTING_RESULTS_REVEAL_MS = 5000`). On ties or abstentions with no elimination, `EXECUTION` completes at `5,000ms` with zero exile. When a participant (human or bot) is voted out, the manor immediately transitions into an exact **`10,000ms`** exile cinematic (`EXILE_CINEMATIC_MS = 10000`, `15,000ms` total `EXECUTION`): the exiled participant stands from their Council chair (revealing the empty seat), walks through the cleared north aisle and outward-opening oak Council passage doors, cuts via a brief midnight dissolve (`#0d0f15`, disabled under `prefers-reduced-motion: reduce`) to a fixed interior Grand Foyer threshold camera, walks down the crimson runner as the full-height `3.88m` oak front entrance doors swing wide, steps into the midnight mist outside (`EXILE_DOOR_EXIT_Z = 10.4`), fades out, and the entrance doors swing shut.

All existing gameplay rules remain intact:
- Untimed voting, immutable ballots, abstention, Mayor `2x` vote weight, plurality/tie rules, and Option A aggregate-only tallies.
- Role reveals on day elimination and night kills (`revealRoleOnElimination` preserved).
- `VICTORY_CHECK` state machine transitions, night resolution, bots, Stage 7B movement & zone privacy, Stage 7C bedrooms & 10s night cutoff, QA bot archive exclusions, `executionDurationSec`, and **100% unchanged 2D behavior** (`src/pages/GamePage.tsx`, `src/pages/LobbyPage.tsx`).

---

## 2. Changed Files

### Created
- `tests/stage7dTheManorsJudgment.test.ts` — 6 comprehensive Stage 7D test suites covering 3D timing (`5000ms` + `10000ms` = `15000ms`), ties (`5000ms` only), 2D preservation, Option A anonymity, role reveal preservation, pillar clearance, continuous non-teleporting exile path & door bounds, 5-light budget preservation, human & bot exile parity, pause/resume freeze & timestamp shifting, persistence cold recovery (`judgment: undefined` Supabase-compatible reconstruction), `ManorEngine` camera/zone/door/fallback/cleanup verification, SSR HUD/modal/banner checks (`VotingResultsModal`, `Game3DPage`, Display Mode), zero `backdrop-blur`, and 2D isolation.
- `docs/dual-mode-architecture/STAGE7D_IMPLEMENTATION_REPORT.md` — This report.

### Modified
- `shared/types.ts` — Added `JudgmentStage`, `JudgmentStateDTO`, and strictly public `judgment?: JudgmentStateDTO | null` on `ClientGameState`.
- `shared/manorMovement.ts` — Added `VOTING_RESULTS_REVEAL_MS = 5_000`, `EXILE_CINEMATIC_MS = 10_000`, `EXILE_DOOR_EXIT_Z = 10.4`, cleared north pillar `i === 4` at `(0, -8.3)` in `isValidManorPosition()`, and added deterministic `ExileTimelineFrame` / `evaluateExileTimeline(rawProgress, seatIndex, playerCount, councilGraph?)`.
- `server/persistence/repository.ts` — Added optional `judgment?: JudgmentStateDTO | null` on `PersistedRoomSnapshot` (JSON-safe, zero SQL migrations required).
- `server/gameManager.ts` — Enforced 3D `EXECUTION` `5,000ms` results reveal + `10,000ms` exile scheduling in `enterExecution()`, `tick()`, and `requestPhaseReconcile()`; shifted `judgment` timestamps across `pauseGame()`/`resumeGame()`; cleared `judgment` in `VICTORY_CHECK`, `GAME_OVER`, `restartToLobby()`, and `endMatchByHost()`; reconstructed `judgment` deterministically during `hydrateRoom()` even when persisted snapshots omit an explicit column; emitted public-only `judgment` in `buildClientState()` strictly during 3D `EXECUTION`. Left 2D `executionDurationSec` unchanged.
- `server/movementManager.ts` — Extended `MovementRoomLike` with optional `judgment` and `pause.pausedAt`; tracked `activeExile` per room; drove deterministic `evaluateExileTimeline` coordinates/zone/pose/yaw for the exiled participant (human or bot) while keeping non-exiled players seated; froze exile progress cleanly while paused; cleared `activeExile` in `resetMatchBedrooms()` and room transitions.
- `src/3d/proceduralManor.ts` — Removed obstructive north pillar `i === 4` (`(0, -8.3)`) so the ceremonial Council aisle stays unobstructed; adjusted lancet window angles (`[Math.PI - Math.PI / 4, Math.PI + Math.PI / 4, Math.PI / 2]`) clear of the north passage; upgraded `FoyerConnectionPassage` with a dark corridor void backing, outward-hinged double oak doors, and `setPassageDoorOpen(progress)` / `getPassageDoorOpen()`.
- `src/3d/proceduralFoyer.ts` — Upgraded `FrontEntranceDoors` to full `3.88m` tall double oak doors with carved stone surround/lintel, brass crest & knockers, iron straps, outward-swinging hinges (`±clamped * 1.45`), dark exterior mist threshold backing, and `setFrontDoorOpen(progress)` / `getFrontDoorOpen()`.
- `src/3d/types.ts` & `src/3d/sceneInput.ts` — Exposed public-only `judgment`, `serverTime`, and `pausedAt` on `ManorSceneInput` via `buildPublicManorSceneInput()`.
- `src/services/audio.ts` — Added `playDoorOpenCue()` and `playDoorCloseCue()` Web Audio SFX cues cleanly respecting mute, reduced volume, and hidden-tab silence.
- `src/3d/councilCharacters.ts` — Added `ExileCharacterOverride` / `setExileOverride()`, pre-allocated zero-GC `exileFadeCloakMat` and `exileFadeHeadMat` transparent materials swapped only during `exteriorFade`, empty-chair visibility while leaving the Council Chamber, and continuous walking stride animation.
- `src/3d/manorEngine.ts` — Added server clock offset tracking, deterministic `evaluateExileTimeline` evaluation inside `applySceneInput()` and `renderFrame()`, clean Council/Foyer zone switching at the `~42%` cut mark, passage & front entrance door animation, normal Lobby/Morning Foyer cameras positioned inside `z <= 8.2` (unoccluded by full-height entrance doors), fixed interior Foyer exile camera (`(1.55, 3.1, -8.3)` looking toward `(0, 1.25, 3.2)`), and inspection helpers `getActiveExileFrame()`, `getPassageDoorOpen()`, `getFrontDoorOpen()`.
- `src/components/voting/VotingResultsModal.tsx` — Added strictly optional `hideCloseButton`, `revealRemainingMs`, and `willExile` props (all defaulting safely so 2D behavior is unchanged).
- `src/pages/Game3DPage.tsx` — Synced `judgmentNowMs` against `state.serverTime` (frozen while paused), gated `VotingResultsModal` strictly to unpaused `stage === 'results'` with non-dismissible countdown tag, rendered unobstructed slim non-blurred verdict banner (`data-exile-banner="true"`) and brief `#0d0f15` cut dissolve (`data-exile-cut-dissolve="true"`) in both Shared Display Mode and Participant Mode, enabled `onPhaseDeadlineExpired` during `EXECUTION`, and triggered deduplicated reconnect-safe door cues.
- `tests/runAllTests.ts` — Registered `registerStage7dTheManorsJudgmentTests`.

### Explicitly Untouched
- `src/pages/GamePage.tsx` and `src/pages/LobbyPage.tsx`
- `game/engine/stateMachine.ts` and `game/roles/*`
- `supabase/migrations/*`
- `package.json`

---

## 3. Architectural Notes

- **Judgment Timing Separation:** 2D `EXECUTION` continues to use `settings.executionDurationSec * 1000`. In 3D `EXECUTION`, `enterExecution()` sets `resultsEndsAt = now + 5000` (`VOTING_RESULTS_REVEAL_MS`), and when `eliminatedPlayerId !== null`, schedules `exileStartsAt = resultsEndsAt` and `exileEndsAt = resultsEndsAt + 10000` (`EXILE_CINEMATIC_MS`). Ties/no-elimination end `EXECUTION` directly at `resultsEndsAt` (`5,000ms`).
- **Deterministic Non-Teleporting Exile Path (`evaluateExileTimeline`):** Both server (`MovementManager`) and client (`ManorEngine` / `Game3DPage`) evaluate the exact same continuous curve across normalized `progress ∈ [0, 1]`:
  - `0.00–0.42` (`'council'`): Rise from `seat_i` -> `stand_i` -> center/north aisle past cleared pillar `i === 4` (`(0, -8.3)`) through north Council oak doors (swinging `0 → 1`) up to `z = -10.8`.
  - `0.415–0.435` (`inCutTransition`): Brief `#0d0f15` cut transition between fixed Council camera and fixed Foyer threshold camera (`(1.55, 3.1, -8.3)`).
  - `0.42–1.00` (`'foyer'`): Spawn north of Foyer runner (`z = -7.6`), walk south along runner toward entrance threshold (`z = 9.0`) as `3.88m` oak front doors swing wide (`0.50–0.65`), exit into midnight mist (`z → 10.4`), fade opacity (`1 → 0`), and close front doors cleanly (`0.84–0.98`).
- **Pause & Reconnect Integrity:** `pauseGame`/`resumeGame` shift `resultsStartedAt`, `resultsEndsAt`, `exileStartsAt`, and `exileEndsAt` by the exact paused duration while freezing client/engine exile progress. Reconnecting mid-results or mid-exile (even across server restarts without extra SQL columns) reconstructs the exact stage and progress without replaying past door audio cues.

---

## 4. Verification Results (Executed Locally)

| Check | Command / Tool | Result |
| --- | --- | --- |
| Full Automated Test Suite | `npm test` (`tsx tests/runAllTests.ts`) | **PASS — All 259 test suites passed** (253 prior + 6 Stage 7D suites) |
| TypeScript Check | `npm run lint` (`tsc --noEmit`) | **PASS — 0 errors** |
| Production Build | `npm run build` (`vite build` + `esbuild server.ts`) | **PASS — `dist/` built in `1.42s`; `server.js` `422.3kb` (`35ms`)** |
| 2D Entry Bundle Isolation | `grep -oE 'WebGLRenderer\|PerspectiveCamera\|proceduralFoyer\|proceduralBedroom\|VirtualJoystick\|LandscapeOrientationGate\|NightSkillCardFlight\|evaluateExileTimeline\|FOYER_OBSTACLES\|BEDROOM_OBSTACLES\|exile-banner' dist/assets/index-BE3Pw9Aa.js` | **PASS — `ZERO_MATCHES`** |

### Bundle Sizes (from `npm run build`)
- `dist/index.html`: `1.62 kB` (gzip `0.78 kB`)
- `dist/assets/index-BdGXhquE.css`: `68.84 kB` (gzip `13.22 kB`)
- `dist/assets/Lobby3DPage-CfXgPBPH.js`: `22.29 kB` (gzip `5.44 kB`)
- `dist/assets/Game3DPage-Dd6PRVaH.js`: `48.83 kB` (gzip `12.07 kB`)
- `dist/assets/useHumanMovement-BdMzOt6K.js`: `642.30 kB` (gzip `163.01 kB`)
- `dist/assets/index-BE3Pw9Aa.js`: `1,100.93 kB` (gzip `300.48 kB`)
- `server.js`: `422.3kb`

### Pre-Existing / Non-Blocking Test Observations
- `THREE.Material: parameter 'map' has value of undefined.` in headless Node test runs (expected when `CanvasTexture` runs outside a browser `<canvas>`).
- `tests/stage6eFinalBotIntegration.test.ts:1475` (`Stage 6E (23)`) uses a 12-second fixed loop (`60 * 200ms`) where a freshly spawned bot with randomized RNG occasionally rolls two consecutive idle pauses (~5.8% chance across runs); re-run passed cleanly with `All 259 test suites passed`.

---

## 5. Checks NOT RUN (Headless Environment)

- Real-device WebGL rendering, camera framing review, & GPU FPS profiling (Android Chrome / iOS Safari) — **NOT RUN**.
- Live multi-device WebSocket gameplay, mid-exile browser refresh, & audio hardware playback verification — **NOT RUN**.
- Live hosted Supabase PostgreSQL / Render / Vercel production verification — **NOT RUN**.

---

## 6. Hard Stop Confirmation

Stage 7D (*THE MANOR'S JUDGMENT*) is complete and verified locally. **Stage 7E has not been started.** No git pushes, deployments, database resets, SQL migrations, new dependencies, or external AI integrations were performed.
