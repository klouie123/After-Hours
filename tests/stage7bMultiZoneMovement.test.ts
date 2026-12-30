import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import {
  FOYER_OBSTACLES,
  FOYER_WALKABLE_BOUNDS,
  FOYER_WAYPOINTS,
  buildFoyerWaypointGraph,
  canViewerObserveActor,
  clampAndSlideFoyerStep,
  computeCouncilCameraFraming,
  computeFoyerSpawnPosition,
  getZoneForPhase,
  isMovementAllowedInPhase,
  isValidFoyerPosition,
  type MovementServerMessage,
} from '../shared/manorMovement.ts';
import type { GamePhase } from '../shared/types.ts';
import { ManorEngine, type ManorRendererLike } from '../src/3d/manorEngine.ts';
import { computeKeyboardVector, isEditableTarget } from '../src/hooks/useHumanMovement.ts';

function createMockRenderer(): ManorRendererLike {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const canvas = dom.window.document.createElement('canvas');
  return {
    domElement: canvas,
    outputColorSpace: '',
    toneMapping: 0 as ManorRendererLike['toneMapping'],
    toneMappingExposure: 1,
    shadowMap: { enabled: false, type: 0 as ManorRendererLike['shadowMap']['type'] },
    setPixelRatio: () => undefined,
    setSize: () => undefined,
    render: () => undefined,
    dispose: () => undefined,
  };
}

function makeScenePlayers(count: number) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p_${idx}`,
    name: `Guest ${idx}`,
    avatar: 'lantern' as const,
    seatIndex: idx,
    isAlive: true,
    isConnected: true,
    isHost: idx === 0,
    isReady: true,
  }));
}

export function registerStage7bMultiZoneMovementTests(
  test: (name: string, fn: () => void | Promise<void>) => void
): void {
  // Requirements 1, 2, 3, 4: Human & bot phase-based movement policy + DISCUSSION seats all
  test('Stage 7B (1–4): Human movement allowed in LOBBY/MORNING_ANNOUNCEMENT, rejected elsewhere, bots match, DISCUSSION seats all', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({
      hostName: 'HumanHost',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });

    const mm = gm.getMovementManager();
    let now = 50_000;

    // LOBBY: human moves smoothly with intent
    const initialSnap = gm.getMovementSnapshot(room, now)!;
    const hostStart = initialSnap.actors[host.id];
    assert.equal(hostStart.zone, 'foyer');
    const acceptLobby = gm.submitMovementInput(hostSession, { type: 'movement:input', seq: 1, dx: 0, dz: -1 }, now);
    assert.equal(acceptLobby.ok, true, 'LOBBY must accept human movement intent');
    for (let i = 0; i < 6; i++) {
      now += 250;
      gm.submitMovementInput(hostSession, { type: 'movement:input', seq: i + 2, dx: 0, dz: -1 }, now);
      gm.processMovement(room, now);
    }
    const hostAfterLobbyWalk = mm.getActorState(room.id, host.id)!;
    assert.ok(hostAfterLobbyWalk.z < hostStart.z - 0.5, 'Human avatar must move north on server in LOBBY');

    // Prohibited council-seated phases reject human input strictly
    // Note: NIGHT_INTRO (bedroom roaming) and NIGHT_ACTIONS (sleeping) are tested in Stage 7C.
    const prohibited: GamePhase[] = [
      'ROLE_ASSIGNMENT',
      'ROLE_BRIEFING',
      'DISCUSSION',
      'VOTING',
      'EXECUTION',
      'GAME_OVER',
    ];
    for (const phase of prohibited) {
      room.phase = phase;
      assert.equal(isMovementAllowedInPhase(phase), false);
      assert.equal(getZoneForPhase(phase), 'council');
      const rejected = gm.submitMovementInput(hostSession, { type: 'movement:input', seq: 99, dx: 1, dz: 0 }, now);
      assert.equal(rejected.ok, false, `${phase} must reject human movement intent`);
      mm.onPhaseTransition(room, now);
      const snap = gm.getMovementSnapshot(room, now)!;
      assert.equal(snap.zone, 'council');
      for (const actor of Object.values(snap.actors)) {
        assert.equal(actor.zone, 'council', `${phase} must place ${actor.id} in council`);
        assert.equal(actor.pose, 'seated', `${phase} must seat ${actor.id}`);
        assert.equal(actor.speed, 0);
      }
    }

    // MORNING_ANNOUNCEMENT returns everyone living to Grand Foyer and allows free roam again
    room.phase = 'MORNING_ANNOUNCEMENT';
    mm.onPhaseTransition(room, now);
    const mornSnap = gm.getMovementSnapshot(room, now)!;
    assert.equal(mornSnap.zone, 'foyer');
    assert.equal(mornSnap.actors[host.id].zone, 'foyer');
    const acceptMorn = gm.submitMovementInput(hostSession, { type: 'movement:input', seq: 200, dx: 1, dz: 0 }, now);
    assert.equal(acceptMorn.ok, true, 'MORNING_ANNOUNCEMENT must allow human free roam in foyer');

    // DISCUSSION automatically seats ALL living humans and bots
    room.phase = 'DISCUSSION';
    mm.onPhaseTransition(room, now + 500);
    const discSnap = gm.getMovementSnapshot(room, now + 500)!;
    assert.equal(discSnap.zone, 'council');
    assert.equal(Object.values(discSnap.actors).every((a) => a.pose === 'seated' && a.zone === 'council'), true);

    gm.cleanupRoom(room.id);
  });

  // Requirements 5 & 6: Unique seating for 6, 10, 20 participants with zero duplicates
  test('Stage 7B (5–6): Unique Council Chamber seating and collision-free Foyer spawns for 6, 10, and 20 participants', async () => {
    for (const count of [6, 10, 20] as const) {
      const gm = new AfterHoursGameManager();
      const { room, sessionToken } = gm.createRoom({
        hostName: `Host${count}`,
        hostAvatar: 'lantern',
        preset: count,
        gameMode: '3d',
      });
      for (let i = 2; i <= count; i++) {
        const joined = gm.joinRoom({ roomCode: room.code, name: `Guest${i}`, avatar: 'mask' });
        assert.equal(joined.ok, true);
      }
      const hostSession = gm.authenticateToken(room.code, sessionToken)!;
      gm.startMatch(hostSession, 10_000);
      room.phase = 'DISCUSSION';
      gm.getMovementManager().onPhaseTransition(room, 11_000);
      const snap = gm.getMovementSnapshot(room, 11_000)!;
      const actors = Object.values(snap.actors);
      assert.equal(actors.length, count, `Expected ${count} tracked actors`);

      const seatIds = new Set(actors.map((a) => a.nodeId));
      assert.equal(seatIds.size, count, `Seat node IDs must be strictly unique for ${count} players`);

      // Verify pairwise seat distance never overlaps
      for (let i = 0; i < actors.length; i++) {
        for (let j = i + 1; j < actors.length; j++) {
          const dist = Math.hypot(actors[i].x - actors[j].x, actors[i].z - actors[j].z);
          assert.ok(dist > 0.85, `Seats ${actors[i].nodeId} and ${actors[j].nodeId} overlap (${dist.toFixed(3)}m) for ${count}p`);
        }
      }

      // Every foyer spawn slot must also be strictly walkable and obstacle-free
      for (let slot = 0; slot < count; slot++) {
        const spawn = computeFoyerSpawnPosition(slot, count);
        assert.equal(
          isValidFoyerPosition(spawn.x, spawn.z),
          true,
          `Foyer spawn slot ${slot} must be valid for ${count} players`
        );
      }

      gm.cleanupRoom(room.id);
    }
  });

  // Requirements 7 & 8: Pause freezes humans & bots; resume does not teleport
  test('Stage 7B (7–8): Pause freezes human movement immediately and resume continues without teleporting', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({
      hostName: 'PauseHuman',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);
    room.phase = 'MORNING_ANNOUNCEMENT';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 180_000;
    const mm = gm.getMovementManager();
    let now = 20_000;
    mm.onPhaseTransition(room, now);

    gm.submitMovementInput(hostSession, { type: 'movement:input', seq: 1, dx: 0, dz: -1 }, now);
    now += 400;
    gm.processMovement(room, now);
    const movingBeforePause = mm.getActorState(room.id, host.id)!;

    assert.equal(gm.pauseGame(hostSession, { now }).ok, true);
    const pausedInput = gm.submitMovementInput(hostSession, { type: 'movement:input', seq: 2, dx: 1, dz: 0 }, now + 100);
    assert.equal(pausedInput.ok, false, 'Paused room must reject human movement input');

    for (let i = 0; i < 6; i++) {
      now += 500;
      gm.tick(now);
    }
    const stillPaused = mm.getActorState(room.id, host.id)!;
    assert.equal(stillPaused.x, movingBeforePause.x);
    assert.equal(stillPaused.z, movingBeforePause.z);

    // Resume after 60s pause — zero teleport jump
    const resumeAt = now + 60_000;
    assert.equal(gm.resumeGame(hostSession, { expectedPauseVersion: room.pause.pauseVersion, now: resumeAt }).ok, true);
    gm.processMovement(room, resumeAt + 500);
    const afterResume = mm.getActorState(room.id, host.id)!;
    assert.ok(Math.hypot(afterResume.x - movingBeforePause.x, afterResume.z - movingBeforePause.z) < 0.8);
    gm.cleanupRoom(room.id);
  });

  // Requirements 9 & 10: Anti-spoofing (positions, zones, playerId, out-of-order seq, NaN)
  test('Stage 7B (9–10): Server rejects/ignores spoofed position, zone, playerId, invalid seq, and NaN vectors', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const guestJoin = gm.joinRoom({ roomCode: room.code, name: 'Guest', avatar: 'mask' });
    assert.equal(guestJoin.ok, true);
    if (!guestJoin.ok) return;

    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    const guestSession = gm.authenticateToken(room.code, guestJoin.sessionToken)!;
    const mm = gm.getMovementManager();
    const now = 30_000;
    gm.getMovementSnapshot(room, now);
    const beforeHost = mm.getActorState(room.id, host.id)!;
    const beforeGuest = mm.getActorState(room.id, guestSession.player!.id)!;

    // Guest tries spoofing x, z, zone, playerId — server derives strictly from session & ignores extras
    gm.submitMovementInput(
      guestSession,
      {
        type: 'movement:input',
        seq: 1,
        dx: 0,
        dz: 0,
        x: 999,
        z: -999,
        zone: 'ghost_realm',
        playerId: host.id,
      } as unknown as Record<string, unknown>,
      now
    );
    gm.processMovement(room, now + 200);
    const afterHost = mm.getActorState(room.id, host.id)!;
    const afterGuest = mm.getActorState(room.id, guestSession.player!.id)!;
    assert.equal(afterHost.x, beforeHost.x, 'Host position must never be spoofed by guest');
    assert.equal(afterHost.zone, 'foyer');
    assert.equal(afterGuest.x, beforeGuest.x, 'Client x/z fields must be ignored');
    assert.equal(afterGuest.zone, 'foyer', 'Client zone field must be ignored');

    // NaN / Infinity / invalid seq rejected
    assert.equal(gm.submitMovementInput(hostSession, { type: 'movement:input', seq: 1, dx: Number.NaN, dz: 0 }, now).ok, false);
    assert.equal(gm.submitMovementInput(hostSession, { type: 'movement:input', seq: -1, dx: 1, dz: 0 }, now).ok, false);
    assert.equal(gm.submitMovementInput(hostSession, { type: 'movement:input', seq: 10, dx: 1, dz: 0 }, now).ok, true);
    assert.equal(gm.submitMovementInput(hostSession, { type: 'movement:input', seq: 9, dx: -1, dz: 0 }, now + 50).ok, false, 'Stale seq must be rejected');
    gm.cleanupRoom(room.id);
  });

  // Requirements 11, 12, 13: Strict zone filtering (zero cross-zone leaks on delta/snapshot/reconnect)
  test('Stage 7B (11–13): Restricted zones (bedroom:<id>, ghost_realm) NEVER leak to unauthorized viewers or displays', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({
      hostName: 'Alice',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const bobJoin = gm.joinRoom({ roomCode: room.code, name: 'Bob', avatar: 'mask' });
    const carolJoin = gm.joinRoom({ roomCode: room.code, name: 'Carol', avatar: 'owl' });
    assert.equal(bobJoin.ok && carolJoin.ok, true);
    if (!bobJoin.ok || !carolJoin.ok) return;

    const bob = room.players.get(bobJoin.player.id)!;
    const carol = room.players.get(carolJoin.player.id)!;
    carol.isAlive = false; // Ghost viewer

    const mm = gm.getMovementManager();
    const now = 40_000;
    gm.getMovementSnapshot(room, now);

    // Server places Alice in private bedroom and Carol in ghost_realm
    mm.setActorZone(room, host.id, `bedroom:${host.id}`, now);
    mm.setActorZone(room, carol.id, 'ghost_realm', now);

    // Verify viewer authorization matrix directly
    assert.equal(canViewerObserveActor(host.id, true, false, `bedroom:${host.id}`), true);
    assert.equal(canViewerObserveActor(bob.id, true, false, `bedroom:${host.id}`), false);
    assert.equal(canViewerObserveActor(null, true, true, `bedroom:${host.id}`), false);
    assert.equal(canViewerObserveActor(carol.id, false, false, 'ghost_realm'), true);
    assert.equal(canViewerObserveActor(bob.id, true, false, 'ghost_realm'), false);
    assert.equal(canViewerObserveActor(null, true, true, 'ghost_realm'), false);

    // Snapshot filtering (including reconnect recovery)
    const bobSnap = gm.getMovementSnapshot(room, now, { playerId: bob.id, isDisplayMode: false })!;
    assert.equal(bobSnap.actors[host.id], undefined, 'Bob must NEVER see Alice inside her private bedroom');
    assert.equal(bobSnap.actors[carol.id], undefined, 'Living Bob must NEVER see Ghost Carol');
    assert.ok(bobSnap.actors[bob.id], 'Bob must still see himself');

    const aliceSnap = gm.getMovementSnapshot(room, now, { playerId: host.id, isDisplayMode: false })!;
    assert.ok(aliceSnap.actors[host.id], 'Alice must see herself in her bedroom');
    assert.equal(aliceSnap.actors[carol.id], undefined, 'Living Alice must NEVER see Ghost Carol');

    const carolSnap = gm.getMovementSnapshot(room, now, { playerId: carol.id, isDisplayMode: false })!;
    assert.ok(carolSnap.actors[carol.id], 'Eliminated Carol must see ghost_realm actors');
    assert.equal(carolSnap.actors[host.id], undefined, 'Carol must NEVER see Alice private bedroom');

    const displaySnap = gm.getMovementSnapshot(room, now, { playerId: null, isDisplayMode: true })!;
    assert.equal(displaySnap.actors[host.id], undefined, 'Display mode must NEVER see private bedrooms');
    assert.equal(displaySnap.actors[carol.id], undefined, 'Display mode must NEVER see ghost_realm');

    // Delta filtering
    const fakeDelta: MovementServerMessage = {
      type: 'movement:delta',
      roomId: room.id,
      ts: now,
      updates: [
        mm.getActorState(room.id, host.id)!,
        mm.getActorState(room.id, carol.id)!,
      ],
    };
    assert.equal(gm.filterMovementMessageForViewer(room, fakeDelta, bob.id, false), null);
    assert.equal(gm.filterMovementMessageForViewer(room, fakeDelta, null, true), null);
    const aliceFiltered = gm.filterMovementMessageForViewer(room, fakeDelta, host.id, false);
    assert.ok(aliceFiltered && aliceFiltered.type === 'movement:delta' && aliceFiltered.updates.length === 1);
    assert.equal(aliceFiltered.updates[0].id, host.id);

    // Reconnect preserves authorized foyer position for Bob
    const bobBeforeReconnect = mm.getActorState(room.id, bob.id)!;
    const bobSession = gm.authenticateToken(room.code, bobJoin.sessionToken)!;
    gm.markConnection(bobSession, false, now + 100);
    gm.markConnection(bobSession, true, now + 200);
    const bobReconnectedSnap = gm.getMovementSnapshot(room, now + 200, { playerId: bob.id, isDisplayMode: false })!;
    assert.equal(bobReconnectedSnap.actors[bob.id].x, bobBeforeReconnect.x);
    assert.equal(bobReconnectedSnap.actors[bob.id].z, bobBeforeReconnect.z);

    void sessionToken;
    gm.cleanupRoom(room.id);
  });

  // Requirements 14, 15, 16: Keyboard typing guard, vector normalization, stop-on-release
  test('Stage 7B (14–16): Keyboard vector math, editable input gating, and phase-exit input cancellation work cleanly', async () => {
    assert.deepEqual(computeKeyboardVector(new Set()), { dx: 0, dz: 0 });
    assert.deepEqual(computeKeyboardVector(new Set(['KeyW', 'ArrowUp'])), { dx: 0, dz: -1 });
    const diag = computeKeyboardVector(new Set(['KeyW', 'KeyD']));
    assert.ok(Math.abs(Math.hypot(diag.dx, diag.dz) - 1) < 0.0001, 'Diagonal movement must be unit-normalized');

    assert.equal(isEditableTarget({ tagName: 'INPUT' } as unknown as EventTarget), true);
    assert.equal(isEditableTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget), true);
    assert.equal(isEditableTarget({ tagName: 'SELECT' } as unknown as EventTarget), true);
    assert.equal(isEditableTarget({ isContentEditable: true } as unknown as EventTarget), true);
    assert.equal(isEditableTarget({ tagName: 'DIV' } as unknown as EventTarget), false);

    // Verify VirtualJoystick handles pointercancel & blur to stop touch movement cleanly
    const joystickSrc = fs.readFileSync('src/components/three/VirtualJoystick.tsx', 'utf8');
    assert.equal(joystickSrc.includes('onPointerCancel'), true);
    assert.equal(joystickSrc.includes('onLostPointerCapture'), true);
    assert.equal(joystickSrc.includes('backdrop-blur'), false, 'VirtualJoystick must never use backdrop-blur');

    const hookSrc = fs.readFileSync('src/hooks/useHumanMovement.ts', 'utf8');
    assert.equal(hookSrc.includes("addEventListener('blur'"), true);
    assert.equal(hookSrc.includes('visibilitychange'), true);

    const gateSrc = fs.readFileSync('src/components/three/LandscapeOrientationGate.tsx', 'utf8');
    assert.equal(gateSrc.includes('orientation.lock'), true);
    assert.equal(gateSrc.includes('backdrop-blur'), false, 'LandscapeOrientationGate must never use backdrop-blur');
  });

  // Requirement 17: Grand Foyer collision & waypoint integrity
  test('Stage 7B (17): Grand Foyer obstacles, walls, fireplace, sofas, staircases, and waypoints match walkable bounds', () => {
    const foyerGraph = buildFoyerWaypointGraph(10);
    assert.equal(foyerGraph.zone, 'foyer');

    for (const wp of FOYER_WAYPOINTS) {
      assert.equal(
        isValidFoyerPosition(wp.x, wp.z),
        true,
        `Foyer waypoint ${wp.id} (${wp.x}, ${wp.z}) must be valid and obstacle-free`
      );
    }

    // Center of every obstacle must be blocked
    for (const obs of FOYER_OBSTACLES) {
      const cx = (obs.minX + obs.maxX) / 2;
      const cz = (obs.minZ + obs.maxZ) / 2;
      assert.equal(isValidFoyerPosition(cx, cz), false, `Obstacle ${obs.id} center must block movement`);
    }

    // Walls clamped cleanly
    const clamped = clampAndSlideFoyerStep(0, 0, 50, -50);
    assert.ok(clamped.x <= FOYER_WALKABLE_BOUNDS.maxX);
    assert.ok(clamped.z >= FOYER_WALKABLE_BOUNDS.minZ);
    assert.equal(isValidFoyerPosition(clamped.x, clamped.z), true);
  });

  // Requirement 19 & 20: 2D bundle isolation + Fixed cinematic Council Chamber camera framing (zero sway)
  test('Stage 7B (19–20): Fixed Council camera frames 6–20 seats with zero sway across aspect ratios; 2D stays isolated', () => {
    const aspects = [
      { label: '16:9 desktop', ratio: 16 / 9 },
      { label: '4:3 tablet', ratio: 4 / 3 },
      { label: '667x375 landscape mobile', ratio: 667 / 375 },
      { label: '844x390 landscape mobile', ratio: 844 / 390 },
    ];
    for (const playerCount of [6, 10, 20]) {
      for (const a of aspects) {
        const framing = computeCouncilCameraFraming(playerCount, a.ratio);
        assert.ok(framing.z >= 7.8 && framing.y >= 4.65);
        assert.equal(framing.x, 0, `Council camera must stay centered for ${playerCount}p @ ${a.label}`);
      }
      const fWide = computeCouncilCameraFraming(playerCount, 16 / 9);
      const fTablet = computeCouncilCameraFraming(playerCount, 4 / 3);
      assert.ok(fTablet.z >= fWide.z - 0.01, 'Narrower 4:3 framing must stay far enough back to avoid clipping side seats');
    }

    // Verify ManorEngine switches visibility cleanly & keeps Council camera rock-solid across frames
    const dom = new JSDOM('<!doctype html><html><body><div id="mount"></div></body></html>');
    const mount = dom.window.document.getElementById('mount')!;
    const engine = new ManorEngine({
      container: mount,
      initialInput: {
        roomCode: 'S7B001',
        phase: 'LOBBY',
        dayNumber: 0,
        isPaused: false,
        isDisplayMode: false,
        localPlayerId: 'p_0',
        players: makeScenePlayers(10),
      },
      deps: {
        probeWebGL: () => ({ supported: true, rendererName: 'Mock GL', isSoftwareGl: false }),
        createRenderer: () => createMockRenderer(),
        createEnvironmentTexture: () => null,
        getViewportSize: () => ({ width: 844, height: 390 }),
        getReducedMotion: () => false,
      },
    });
    engine.start();
    assert.equal(engine.getActiveZone(), 'foyer');
    assert.equal(engine.foyer.root.visible, true);
    assert.equal(engine.manor.root.visible, false);
    assert.equal(engine.characters.chairsRoot.visible, false);

    // Transition into DISCUSSION -> Council Chamber visible, Foyer hidden, zero camera sway
    engine.updateScene({
      roomCode: 'S7B001',
      phase: 'DISCUSSION',
      dayNumber: 1,
      isPaused: false,
      isDisplayMode: false,
      localPlayerId: 'p_0',
      players: makeScenePlayers(10),
    });
    assert.equal(engine.getActiveZone(), 'council');
    assert.equal(engine.manor.root.visible, true);
    assert.equal(engine.foyer.root.visible, false);
    assert.equal(engine.characters.chairsRoot.visible, true);
    const cam0 = engine.camera.position.clone();
    // Advance multiple render ticks -> fixed cinematic camera MUST NOT drift/sway
    (engine as unknown as { renderFrame: (dt: number) => void }).renderFrame(0.5);
    (engine as unknown as { renderFrame: (dt: number) => void }).renderFrame(0.5);
    (engine as unknown as { renderFrame: (dt: number) => void }).renderFrame(0.5);
    assert.equal(engine.camera.position.x, cam0.x, 'Council camera must have zero horizontal sway');
    assert.equal(engine.camera.position.y, cam0.y, 'Council camera must have zero vertical sway');
    assert.equal(engine.camera.position.z, cam0.z, 'Council camera must have zero depth sway');
    engine.dispose();

    // 2D pages never import 3D controls, foyer, joystick, or orientation gate
    const lobby2d = fs.readFileSync('src/pages/LobbyPage.tsx', 'utf8');
    const game2d = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    for (const token of ['proceduralFoyer', 'VirtualJoystick', 'LandscapeOrientationGate', 'useHumanMovement', 'manorMovement']) {
      assert.equal(lobby2d.includes(token), false, `LobbyPage must never reference ${token}`);
      assert.equal(game2d.includes(token), false, `GamePage must never reference ${token}`);
    }
  });
}
