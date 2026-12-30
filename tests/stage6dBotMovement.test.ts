import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import {
  buildManorWaypointGraph,
  findShortestWaypointPath,
  isMovementAllowedInPhase,
  isValidManorPosition,
  isValidWaypointId,
  type MovementServerMessage,
  type MovementSnapshotMessage,
} from '../shared/manorMovement.ts';
import type { GamePhase } from '../shared/types.ts';
import { CouncilCharacterManager } from '../src/3d/councilCharacters.ts';
import { ManorEngine, type ManorRendererLike } from '../src/3d/manorEngine.ts';
import type { ManorSceneInput } from '../src/3d/types.ts';

function createMockRenderer(): {
  renderer: ManorRendererLike;
  getRenderCount: () => number;
} {
  let renderCount = 0;
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const canvas = dom.window.document.createElement('canvas');
  const renderer: ManorRendererLike = {
    domElement: canvas,
    outputColorSpace: '',
    toneMapping: 0 as ManorRendererLike['toneMapping'],
    toneMappingExposure: 1,
    shadowMap: { enabled: false, type: 0 as ManorRendererLike['shadowMap']['type'] },
    setPixelRatio: () => undefined,
    setSize: () => undefined,
    render: () => {
      renderCount += 1;
    },
    dispose: () => undefined,
  };
  return { renderer, getRenderCount: () => renderCount };
}

function makeScenePlayers(count: number, aliveOverrides?: Record<number, boolean>) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p_${idx}`,
    name: `Guest ${idx}`,
    avatar: 'lantern' as const,
    seatIndex: idx,
    isAlive: aliveOverrides?.[idx] ?? true,
    isConnected: true,
    isHost: idx === 0,
    isReady: true,
  }));
}

export function registerStage6dBotMovementTests(
  test: (name: string, fn: () => void | Promise<void>) => void
): void {
  // 1 & 2: 3D-only enablement; 2D rooms produce zero movement state or broadcasts
  test('Stage 6D (1): Movement is enabled strictly in 3D rooms; 2D rooms never initialize or broadcast movement', async () => {
    const gm = new AfterHoursGameManager();
    const events: Array<{ roomId: string; msg: MovementServerMessage }> = [];
    const unsub = gm.onMovementUpdate((roomId, msg) => events.push({ roomId, msg }));

    // 2D room with bots
    const room2d = gm.createRoom({
      hostName: 'Host2D',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '2d',
    });
    const host2dSession = gm.authenticateToken(room2d.room.code, room2d.sessionToken)!;
    await gm.fillBotsToMin(host2dSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });

    // 3D room with bots
    const room3d = gm.createRoom({
      hostName: 'Host3D',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const host3dSession = gm.authenticateToken(room3d.room.code, room3d.sessionToken)!;
    await gm.fillBotsToMin(host3dSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });

    const now = 50_000;
    for (let i = 0; i < 30; i++) {
      gm.tick(now + i * 500);
    }

    assert.equal(gm.getMovementSnapshot(room2d.room, now), null, '2D room must return null movement snapshot');
    assert.equal(gm.getMovementManager().hasRoomState(room2d.room.id), false, '2D room must never initialize movement state');
    assert.equal(
      events.filter((e) => e.roomId === room2d.room.id).length,
      0,
      '2D room must emit zero movement broadcasts'
    );

    const snap3d = gm.getMovementSnapshot(room3d.room, now + 15_000);
    assert.ok(snap3d !== null, '3D room must return movement snapshot');
    assert.equal(snap3d.type, 'movement:snapshot');
    assert.ok(Object.keys(snap3d.actors).length >= 5, '3D room bots must be tracked in movement snapshot');
    assert.ok(
      events.some((e) => e.roomId === room3d.room.id && e.msg.type === 'movement:delta'),
      '3D room must emit movement:delta broadcasts during LOBBY'
    );

    unsub();
    gm.cleanupRoom(room2d.room.id);
    gm.cleanupRoom(room3d.room.id);
  });

  // 3–12: Stage 7B updated phase behavior matrix (LOBBY & MORNING_ANNOUNCEMENT roam in foyer; DISCUSSION & all others seated in council)
  test('Stage 6D (2): Only LOBBY and MORNING_ANNOUNCEMENT permit movement; DISCUSSION and all other phases keep bots seated', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'PhaseHost',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });

    const bots = Array.from(room.players.values()).filter((p) => p.isBot);
    const botId = bots[0].id;
    const mm = gm.getMovementManager();

    // Stage 7B permitted free-roam phases: LOBBY and MORNING_ANNOUNCEMENT (Grand Foyer)
    const permitted: GamePhase[] = ['LOBBY', 'MORNING_ANNOUNCEMENT'];
    for (const phase of permitted) {
      room.phase = phase;
      mm.onPhaseTransition(room, 10_000);
      assert.equal(isMovementAllowedInPhase(phase), true);
      const validDest = mm.validateDestination(room, botId, 'foyer_entry', 10_000);
      assert.equal(validDest.ok, true, `${phase} must permit moving to a valid foyer waypoint`);
    }

    // Stationary phases (Council Chamber seated): DISCUSSION + all other council/end phases
    // Note: NIGHT_INTRO (bedroom roaming) and NIGHT_ACTIONS/NIGHT_RESOLUTION (sleeping in bed) moved to private bedrooms in Stage 7C.
    const stationary: GamePhase[] = [
      'ROLE_ASSIGNMENT',
      'ROLE_BRIEFING',
      'DISCUSSION',
      'VOTING',
      'EXECUTION',
      'VICTORY_CHECK',
      'GAME_OVER',
    ];
    let now = 20_000;
    for (const phase of stationary) {
      room.phase = phase;
      assert.equal(isMovementAllowedInPhase(phase), false);
      mm.onPhaseTransition(room, now);
      const denied = mm.validateDestination(room, botId, 'ring_0', now);
      assert.equal(denied.ok, false, `${phase} must reject non-seat bot destinations`);

      const before = mm.getBotState(room.id, botId)!;
      const deltas: MovementServerMessage[] = [];
      const unsub = gm.onMovementUpdate((rid, msg) => {
        if (rid === room.id) deltas.push(msg);
      });
      for (let i = 0; i < 10; i++) {
        now += 500;
        gm.processMovement(room, now);
      }
      unsub();
      const after = mm.getBotState(room.id, botId)!;
      assert.equal(after.zone, 'council', `${phase} must place bot in council zone`);
      assert.equal(after.pose, 'seated', `${phase} must keep bot seated`);
      assert.equal(after.x, before.x, `${phase} must not move bot x`);
      assert.equal(after.z, before.z, `${phase} must not move bot z`);
      assert.equal(deltas.length, 0, `${phase} must emit zero spurious movement deltas while seated`);
    }

    // Verify bots actively walk in LOBBY and MORNING_ANNOUNCEMENT via scheduler
    room.phase = 'LOBBY';
    mm.onPhaseTransition(room, now);
    const initial = gm.getMovementSnapshot(room, now)!;
    const anyMovedInLobby = (() => {
      for (let i = 0; i < 40; i++) {
        now += 500;
        gm.processMovement(room, now);
      }
      const post = gm.getMovementSnapshot(room, now)!;
      return Object.values(post.actors).some((a) => {
        const init = initial.actors[a.id];
        return init && Math.hypot(a.x - init.x, a.z - init.z) > 0.1;
      });
    })();
    assert.equal(anyMovedInLobby, true, 'Bots must visibly walk around Grand Foyer during LOBBY');

    gm.cleanupRoom(room.id);
    const gm2 = new AfterHoursGameManager();
    const r2 = gm2.createRoom({ hostName: 'MorningHost', hostAvatar: 'lantern', preset: 6, gameMode: '3d' });
    const h2 = gm2.authenticateToken(r2.room.code, r2.sessionToken)!;
    await gm2.fillBotsToMin(h2, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    r2.room.phase = 'MORNING_ANNOUNCEMENT';
    r2.room.dayNumber = 1;
    let t2 = 100_000;
    const initMorn = gm2.getMovementSnapshot(r2.room, t2)!;
    for (let i = 0; i < 40; i++) {
      t2 += 500;
      gm2.processMovement(r2.room, t2);
    }
    const postMorn = gm2.getMovementSnapshot(r2.room, t2)!;
    const anyMovedInMorn = Object.values(postMorn.actors).some((a) => {
      const init = initMorn.actors[a.id];
      return init && Math.hypot(a.x - init.x, a.z - init.z) > 0.1;
    });
    assert.equal(anyMovedInMorn, true, 'Bots must visibly walk around Grand Foyer during MORNING_ANNOUNCEMENT');
  });

  // 13, 14, 15: Pause freezes immediately, Resume continues without teleport, phase transitions cancel & smoothly return to seat
  test('Stage 6D (3): Pause freezes movement, resume continues without teleporting, and phase transitions smoothly return bots to seats', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'PauseHost',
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
    const bot = Array.from(room.players.values()).find((p) => p.isBot)!;

    let now = 20_000;
    mm.onPhaseTransition(room, now);
    assert.equal(mm.assignDestination(room, bot.id, 'foyer_entry', now), true);
    now += 500;
    gm.processMovement(room, now);
    const moving = mm.getBotState(room.id, bot.id)!;
    assert.equal(moving.pose, 'walking');
    assert.equal(moving.zone, 'foyer');

    // Pause immediately freezes movement
    const pauseRes = gm.pauseGame(hostSession, { now });
    assert.equal(pauseRes.ok, true);
    const pausedSnap = mm.getBotState(room.id, bot.id)!;
    const pausedDeltas: MovementServerMessage[] = [];
    const unsubPause = gm.onMovementUpdate((rid, msg) => {
      if (rid === room.id) pausedDeltas.push(msg);
    });
    for (let i = 0; i < 6; i++) {
      now += 500;
      gm.tick(now);
    }
    unsubPause();
    const afterPausedTicks = mm.getBotState(room.id, bot.id)!;
    assert.equal(afterPausedTicks.x, pausedSnap.x, 'Pause must freeze x coordinate');
    assert.equal(afterPausedTicks.z, pausedSnap.z, 'Pause must freeze z coordinate');
    assert.equal(pausedDeltas.length, 0, 'Pause must emit zero movement deltas');

    // Resume restores movement cleanly with NO teleport jump (single bounded step)
    const resumeAt = now + 60_000;
    const resumeRes = gm.resumeGame(hostSession, { expectedPauseVersion: room.pause.pauseVersion, now: resumeAt });
    assert.equal(resumeRes.ok, true);
    gm.processMovement(room, resumeAt + 500);
    const resumed = mm.getBotState(room.id, bot.id)!;
    const jumpDist = Math.hypot(resumed.x - pausedSnap.x, resumed.z - pausedSnap.z);
    assert.ok(jumpDist > 0.05 && jumpDist < 1.5, `Resume must continue smoothly without teleporting (moved ${jumpDist.toFixed(3)}m)`);

    // Transition from MORNING_ANNOUNCEMENT (foyer) -> DISCUSSION (council) seats every actor cleanly
    room.phase = 'DISCUSSION';
    const transitionDelta = mm.onPhaseTransition(room, resumeAt + 1000);
    assert.ok(transitionDelta !== null);
    const councilGraph = mm.getGraph(room.id, 'council')!;
    const seatNode = councilGraph.nodes[`seat_${bot.seatIndex}`];
    const seatedState = mm.getBotState(room.id, bot.id)!;
    assert.equal(seatedState.zone, 'council');
    assert.equal(seatedState.pose, 'seated');
    assert.ok(Math.hypot(seatedState.x - seatNode.x, seatedState.z - seatNode.z) < 0.05);
  });

  // 16: Invalid waypoints, table penetration, pillar collision, outer wall, and other-player seat rejected
  test('Stage 6D (4): Invalid waypoints and out-of-bounds/obstacle positions are strictly rejected', async () => {
    const graph = buildManorWaypointGraph(10);
    assert.equal(isValidWaypointId(graph, 'nonexistent_node'), false);
    assert.equal(isValidWaypointId(graph, '__proto__'), false);
    assert.equal(findShortestWaypointPath(graph, 'seat_0', 'bad_node').length, 0);

    // Reject table interior, pillar plinth, outside walls, and NaN
    assert.equal(isValidManorPosition(graph, 0, 0), false, 'Table center must be rejected');
    assert.equal(isValidManorPosition(graph, 8.3, 0), false, 'Pillar plinth must be rejected');
    assert.equal(isValidManorPosition(graph, 10.5, 0), false, 'Outer wall zone must be rejected');
    assert.equal(isValidManorPosition(graph, Number.NaN, 5), false, 'NaN must be rejected');
    assert.equal(isValidManorPosition(graph, 0, 5.05), true, 'Promenade ring position must be valid');

    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'BoundsHost',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    const mm = gm.getMovementManager();
    const bots = Array.from(room.players.values()).filter((p) => p.isBot);

    assert.equal(mm.validateDestination(room, bots[0].id, 'fake_node').ok, false);
    assert.equal(mm.validateDestination(room, bots[0].id, 'seat_0').ok, false, 'Cannot occupy human host seat');
    assert.equal(mm.assignDestination(room, bots[0].id, 'foyer_entry', 10_000), true);
    assert.equal(mm.validateDestination(room, bots[1].id, 'foyer_entry', 10_000).ok, false, 'Cannot assign two bots to same occupied foyer waypoint');
  });

  // 17, 18, 19: Room boundary isolation, zero private data leakage, ClientGameState untouched, reconnect snapshot
  test('Stage 6D (5): Movement stays room-isolated, leaks zero secrets, leaves ClientGameState clean, and hydrates reconnects', async () => {
    const store = new InMemoryPersistenceStore();
    const gm = new AfterHoursGameManager(store);

    const rA = gm.createRoom({ hostName: 'AlphaHost', hostAvatar: 'lantern', preset: 6, gameMode: '3d' });
    const rB = gm.createRoom({ hostName: 'BetaHost', hostAvatar: 'lantern', preset: 6, gameMode: '3d' });
    const hA = gm.authenticateToken(rA.room.code, rA.sessionToken)!;
    const hB = gm.authenticateToken(rB.room.code, rB.sessionToken)!;
    await gm.fillBotsToMin(hA, { difficulty: 'HARD', personality: 'MANIPULATIVE' });
    await gm.fillBotsToMin(hB, { difficulty: 'EASY', personality: 'FRIENDLY' });

    gm.startMatch(hA, 10_000);
    rA.room.phase = 'MORNING_ANNOUNCEMENT';
    rA.room.dayNumber = 1;

    const received: Array<{ roomId: string; msg: MovementServerMessage }> = [];
    const unsub = gm.onMovementUpdate((roomId, msg) => received.push({ roomId, msg }));
    const botA = Array.from(rA.room.players.values()).find((p) => p.isBot)!;
    gm.getMovementManager().onPhaseTransition(rA.room, 20_000);
    gm.getMovementManager().assignDestination(rA.room, botA.id, 'foyer_passage', 20_000);
    gm.processMovement(rA.room, 20_500);
    unsub();

    assert.ok(received.every((e) => e.roomId === rA.room.id), 'Room A movement must never emit under Room B id');
    assert.ok(received.length > 0);
    for (const entry of received) {
      const json = JSON.stringify(entry.msg);
      for (const forbidden of ['role', 'faction', 'assassin', 'detective', 'targetId', 'prompt', 'reasoning', 'personality', 'difficulty', 'vote']) {
        assert.equal(json.toLowerCase().includes(forbidden), false, `Movement message leaked forbidden token: ${forbidden}`);
      }
    }

    // ClientGameState must carry zero movement fields
    const clientState = gm.buildClientState(rA.room, rA.host, false) as unknown as Record<string, unknown>;
    assert.equal('movement' in clientState, false);
    assert.equal('actors' in clientState, false);

    // Persistence snapshot must never store movement coordinates
    await gm.flushPendingWrites();
    const persisted = await store.loadActiveRoomSnapshots();
    const rawPersisted = JSON.stringify(persisted);
    assert.equal(rawPersisted.includes('movement:snapshot'), false);
    assert.equal(rawPersisted.includes('targetNodeId'), false);

    // Reconnect snapshot delivers safe current position
    const reconnectSnap = gm.getMovementSnapshot(rA.room, 21_000)!;
    assert.equal(reconnectSnap.roomId, rA.room.id);
    assert.ok(reconnectSnap.actors[botA.id]);
    assert.equal(reconnectSnap.actors[botA.id].pose, 'walking');
    assert.equal(gm.getMovementSnapshot(rB.room, 21_000)!.actors[botA.id], undefined, 'Cross-room actor must never appear in Room B snapshot');
  });

  // 20 & 21: Bot removal cleans up movement state; room cleanup removes state & listeners
  test('Stage 6D (6): Bot removal and room cleanup release movement state and listeners cleanly', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'CleanHost',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'QUIET' });

    const bots = Array.from(room.players.values()).filter((p) => p.isBot);
    const removeTarget = bots[0];
    gm.getMovementSnapshot(room, 10_000);
    assert.ok(gm.getMovementManager().getBotState(room.id, removeTarget.id) !== null);

    const rmRes = await gm.removeBot(hostSession, removeTarget.id);
    assert.equal(rmRes.ok, true);
    assert.equal(gm.getMovementManager().getBotState(room.id, removeTarget.id), null, 'Removed bot movement state must be deleted');

    const receivedAfterCleanup: MovementServerMessage[] = [];
    const unsub = gm.onMovementUpdate((rid, msg) => {
      if (rid === room.id) receivedAfterCleanup.push(msg);
    });
    gm.cleanupRoom(room.id);
    assert.equal(gm.getMovementManager().hasRoomState(room.id), false, 'Room cleanup must delete room movement state');
    gm.processMovement(room, 20_000);
    unsub();
    assert.equal(gm.getMovementManager().hasRoomState(room.id), false, 'Cleaned-up room must stay deleted on subsequent ticks');
    assert.equal(gm.getMovementSnapshot(room, 20_000), null, 'Cleaned-up room must not re-initialize snapshots');
    assert.equal(receivedAfterCleanup.length, 0);
  });

  // 22, 23, 24: ChairRig/AvatarRig separation, smooth interpolation, reduced motion, WebGL context loss safety, disposal
  test('Stage 6D (7): ChairRig stays anchored while AvatarRig animates smoothly, respects reduced motion, and avoids duplicate loops on WebGL loss', () => {
    const chars = new CouncilCharacterManager(false);
    const players = makeScenePlayers(6, { 5: false }); // player 5 eliminated
    chars.updatePlayers(players, 'LOBBY', false);

    assert.equal(chars.getChairRigs().length, 6);
    assert.equal(chars.getAvatarRigs().length, 6);

    const chair0 = chars.getChairRigs()[0];
    const avatar0 = chars.getAvatarRigs()[0];
    const eliminatedAvatar = chars.getAvatarRigs()[5];
    const origChairX = chair0.group.position.x;
    const origChairZ = chair0.group.position.z;

    // Apply movement snapshot moving living player 0 to promenade ring while chair stays static
    const snap: MovementSnapshotMessage = {
      type: 'movement:snapshot',
      roomId: 'room-1',
      zone: 'council',
      ts: 1000,
      actors: {
        p_0: { id: 'p_0', zone: 'council', isBot: true, nodeId: 'ring_0', targetNodeId: 'ring_1', x: 0, z: 5.05, yaw: Math.PI, pose: 'walking', speed: 1.35, updatedAt: 1000 },
        p_5: { id: 'p_5', zone: 'council', isBot: true, nodeId: 'ring_2', targetNodeId: null, x: 2.0, z: 4.5, yaw: 0, pose: 'walking', speed: 1.35, updatedAt: 1000 },
      },
    };
    chars.setActiveZone('council');
    chars.applyMovementMessage(snap, false);
    for (let i = 0; i < 12; i++) {
      chars.animateMovement(0.05, i * 0.05, false, false);
    }

    assert.equal(chair0.group.position.x, origChairX, 'Static ChairRig must never move when AvatarRig walks');
    assert.equal(chair0.group.position.z, origChairZ, 'Static ChairRig must never move when AvatarRig walks');
    assert.ok(Math.hypot(avatar0.group.position.x - origChairX, avatar0.group.position.z - origChairZ) > 0.5, 'AvatarRig must move smoothly toward target');
    assert.equal(avatar0.standingPose.visible, true, 'Walking AvatarRig must show standingPose');
    assert.equal(avatar0.seatedPose.visible, false, 'Walking AvatarRig must hide seatedPose');
    assert.equal(eliminatedAvatar.seatedPose.visible, true, 'Eliminated avatar must remain seated despite movement payload');

    // Reduced motion snaps immediately with zero head sway or walk bob
    chars.applyMovementMessage(snap, true);
    chars.animateMovement(0.05, 3.0, false, true);
    assert.equal(avatar0.group.position.x, 0);
    assert.equal(avatar0.group.position.z, 5.05);
    assert.equal(avatar0.group.position.y, avatar0.seatY);
    assert.equal(avatar0.headGroup.rotation.y, 0);
    chars.dispose();

    // ManorEngine WebGL context loss/restoration must not create duplicate loops
    const dom = new JSDOM('<!doctype html><html><body><div id="mount"></div></body></html>');
    const mount = dom.window.document.getElementById('mount')!;
    const mock = createMockRenderer();
    const initialInput: ManorSceneInput = {
      roomCode: 'MOV3D1',
      phase: 'LOBBY',
      dayNumber: 0,
      isPaused: false,
      isDisplayMode: false,
      players,
    };
    const engine = new ManorEngine({
      container: mount,
      initialInput,
      deps: {
        probeWebGL: () => ({ supported: true, rendererName: 'Mock GL', isSoftwareGl: false }),
        createRenderer: () => mock.renderer,
        createEnvironmentTexture: () => null,
        getViewportSize: () => ({ width: 1280, height: 720 }),
        getReducedMotion: () => false,
      },
    });
    engine.start();
    engine.applyMovementMessage(snap);
    engine.simulateContextLost();
    assert.equal(engine.isLoopActive(), false, 'WebGL context loss must halt animation loop');
    engine.simulateContextRestored();
    assert.equal(engine.getStatus().status, 'ready');
    engine.dispose();
    assert.equal(engine.isDisposed(), true);
    assert.equal(engine.isLoopActive(), false);

    // Ensure 2D pages never import movement runtime or Three.js
    const lobby2d = fs.readFileSync('src/pages/LobbyPage.tsx', 'utf8');
    const game2d = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    assert.equal(lobby2d.includes('manorMovement'), false);
    assert.equal(game2d.includes('manorMovement'), false);
  });

  // Stage 6D.1: Phase-transition no-teleport regression (actual intermediate coordinates)
  test('Stage 6D.1 (1): Phase transition mid-first-segment preserves coordinates, cancels wander, and smoothly returns bot to seat', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'NoTeleHost',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);

    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 180_000;

    // Stage 6D.1 no-teleport invariant inside Council Chamber: simulate bot physically displaced mid-first-segment
    // (nodeId still seat_*, targetNodeId stand_*) and verify phase transition returns smoothly without snapping
    const mm = gm.getMovementManager();
    const bots = Array.from(room.players.values()).filter((p) => p.isBot);
    const walkingBot = bots[0];
    const seatedBot = bots[1];
    let now = Date.now() + 1000;
    gm.getMovementSnapshot(room, now);
    const graph = mm.getGraph(room.id, 'council')!;
    const walkingSeatId = `seat_${walkingBot.seatIndex}`;
    const walkingStandId = `stand_${walkingBot.seatIndex}`;
    const seatNode = graph.nodes[walkingSeatId];
    const standNode = graph.nodes[walkingStandId];
    const seatedSeatNode = graph.nodes[`seat_${seatedBot.seatIndex}`];

    const initialWalking = mm.getBotState(room.id, walkingBot.id)!;
    assert.equal(initialWalking.nodeId, walkingSeatId);
    assert.equal(initialWalking.x, seatNode.x);
    assert.equal(initialWalking.z, seatNode.z);

    // Put walkingBot physically mid-segment between seat and stand (nodeId still seat_*)
    const internalRooms = (mm as unknown as { rooms: Map<string, { actors: Map<string, { x: number; z: number; nodeId: string; targetNodeId: string | null; pathQueue: string[]; pose: string; speed: number }> }> }).rooms;
    const internalActor = internalRooms.get(room.id)!.actors.get(walkingBot.id)!;
    internalActor.x = seatNode.x + (standNode.x - seatNode.x) * 0.52;
    internalActor.z = seatNode.z + (standNode.z - seatNode.z) * 0.52;
    internalActor.nodeId = walkingSeatId;
    internalActor.targetNodeId = walkingStandId;
    internalActor.pathQueue = [walkingStandId, 'ring_0'];
    internalActor.pose = 'walking';
    internalActor.speed = 1.35;

    const midSegment = mm.getBotState(room.id, walkingBot.id)!;
    const midDistFromSeat = Math.hypot(midSegment.x - seatNode.x, midSegment.z - seatNode.z);
    const midDistFromStand = Math.hypot(midSegment.x - standNode.x, midSegment.z - standNode.z);
    assert.equal(midSegment.nodeId, walkingSeatId, 'Precondition: nodeId must still be seatNodeId during first segment');
    assert.equal(midSegment.targetNodeId, walkingStandId, 'Precondition: targetNodeId must be standing waypoint');
    assert.equal(midSegment.pose, 'walking');
    assert.ok(midDistFromSeat > 0.3, `Precondition: bot must be physically displaced from seat (got ${midDistFromSeat.toFixed(3)}m)`);
    assert.ok(midDistFromStand > 0.05, 'Precondition: bot must not have reached standing waypoint yet');

    // Trigger phase transition to VOTING BEFORE bot reaches standing waypoint
    room.phase = 'VOTING';
    const transitionDelta = mm.onPhaseTransition(room, now);
    assert.ok(transitionDelta !== null, 'Phase transition must emit updated actor states');

    const rightAfterTransition = mm.getBotState(room.id, walkingBot.id)!;
    assert.equal(rightAfterTransition.x, midSegment.x, 'x coordinate must NOT snap to seat on phase transition');
    assert.equal(rightAfterTransition.z, midSegment.z, 'z coordinate must NOT snap to seat on phase transition');
    assert.equal(rightAfterTransition.pose, 'walking', 'Displaced bot must remain walking during return');
    assert.equal(rightAfterTransition.targetNodeId, walkingSeatId, 'Incompatible wander target must be replaced with assigned seat');

    // Stationary bot at its seat must remain completely stationary & seated
    const seatedAfterTransition = mm.getBotState(room.id, seatedBot.id)!;
    assert.equal(seatedAfterTransition.pose, 'seated');
    assert.equal(seatedAfterTransition.speed, 0);
    assert.equal(seatedAfterTransition.targetNodeId, null);
    assert.equal(seatedAfterTransition.x, seatedSeatNode.x);
    assert.equal(seatedAfterTransition.z, seatedSeatNode.z);

    // Advance in small 100ms steps (0.1s * 2.05m/s = 0.205m) to observe genuine intermediate return coordinates
    let prevDist = midDistFromSeat;
    let sawIntermediateReturn = false;
    for (let i = 0; i < 24; i++) {
      now += 100;
      gm.processMovement(room, now);
      const stepState = mm.getBotState(room.id, walkingBot.id)!;
      const dist = Math.hypot(stepState.x - seatNode.x, stepState.z - seatNode.z);
      assert.equal(
        isValidManorPosition(graph, stepState.x, stepState.z, { allowSeatSlotIndex: walkingBot.seatIndex }),
        true,
        'Every return coordinate must stay within valid walkable bounds'
      );
      assert.ok(dist <= prevDist + 0.001, `Return distance must monotonically approach seat (${dist.toFixed(3)} > ${prevDist.toFixed(3)})`);
      if (dist > 0.05 && dist < midDistFromSeat - 0.1) {
        sawIntermediateReturn = true;
        assert.equal(stepState.pose, 'walking');
      }
      prevDist = dist;
    }

    assert.equal(sawIntermediateReturn, true, 'Must observe actual intermediate coordinates returning smoothly to seat');
    const settled = mm.getBotState(room.id, walkingBot.id)!;
    assert.equal(settled.pose, 'seated', 'Bot must eventually sit cleanly at assigned seat');
    assert.equal(settled.targetNodeId, null);
    assert.equal(settled.speed, 0);
    assert.ok(Math.hypot(settled.x - seatNode.x, settled.z - seatNode.z) < 0.01);

    // Ensure zero further movement deltas once both bots are seated
    const postDeltas: MovementServerMessage[] = [];
    const unsub = gm.onMovementUpdate((rid, msg) => {
      if (rid === room.id) postDeltas.push(msg);
    });
    for (let i = 0; i < 5; i++) {
      now += 500;
      gm.processMovement(room, now);
    }
    unsub();
    assert.equal(postDeltas.length, 0, 'Once returned to seats, bots must remain stationary with zero deltas');
  });

  test('Stage 6D.1 (2): Bot interrupted farther along a multi-waypoint path returns smoothly via valid waypoints and sits', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'FarReturnHost',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);

    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 180_000;

    const mm = gm.getMovementManager();
    const bot = Array.from(room.players.values()).find((p) => p.isBot)!;
    let now = Date.now() + 1000;
    const preSnap = mm.buildSnapshot(room, now)!;
    assert.ok(preSnap.actors[bot.id]);
    const graph = mm.getGraph(room.id, 'council')!;
    const seatId = `seat_${bot.seatIndex}`;
    const seatNode = graph.nodes[seatId];

    // Simulate bot physically displaced at promenade ring_8 mid-walk inside Council Chamber
    const internalRooms = (mm as unknown as { rooms: Map<string, { actors: Map<string, { x: number; z: number; nodeId: string; targetNodeId: string | null; pathQueue: string[]; pose: string; speed: number }> }> }).rooms;
    const internalActor = internalRooms.get(room.id)!.actors.get(bot.id)!;
    const ring8 = graph.nodes.ring_8;
    internalActor.nodeId = 'ring_8';
    internalActor.x = ring8.x;
    internalActor.z = ring8.z;
    internalActor.targetNodeId = 'ring_9';
    internalActor.pathQueue = ['ring_9'];
    internalActor.pose = 'walking';
    internalActor.speed = 1.35;

    const farState = mm.getBotState(room.id, bot.id)!;
    const farDist = Math.hypot(farState.x - seatNode.x, farState.z - seatNode.z);
    assert.notEqual(farState.nodeId, seatId, 'Bot must have progressed past its seat node');
    assert.ok(farDist > 1.0, `Bot must be well away from seat (got ${farDist.toFixed(3)}m)`);

    // Also confirm a phase transition detected directly by tickRoom does NOT teleport
    room.phase = 'VOTING';
    now += 250;
    gm.processMovement(room, now);
    const onTransition = mm.getBotState(room.id, bot.id)!;
    assert.equal(onTransition.x, farState.x, 'x must NOT teleport on multi-waypoint phase transition');
    assert.equal(onTransition.z, farState.z, 'z must NOT teleport on multi-waypoint phase transition');
    assert.equal(onTransition.pose, 'walking');
    assert.notEqual(onTransition.targetNodeId, 'ring_8', 'Incompatible far wander target must be cancelled');

    // Step smoothly back until seated; track intermediate waypoints & coordinate bounds
    const maxStepPerTick = 2.05 * 0.6 + 0.05;
    let prevX = onTransition.x;
    let prevZ = onTransition.z;
    let intermediateFrames = 0;
    for (let i = 0; i < 30; i++) {
      now += 350;
      gm.processMovement(room, now);
      const cur = mm.getBotState(room.id, bot.id)!;
      const stepDelta = Math.hypot(cur.x - prevX, cur.z - prevZ);
      assert.ok(stepDelta <= maxStepPerTick, `Step size must stay bounded (jumped ${stepDelta.toFixed(3)}m)`);
      assert.equal(
        isValidManorPosition(graph, cur.x, cur.z, { allowSeatSlotIndex: bot.seatIndex }),
        true,
        'Every intermediate return step must remain in valid manor bounds'
      );
      const dist = Math.hypot(cur.x - seatNode.x, cur.z - seatNode.z);
      if (dist > 0.1 && cur.pose === 'walking') {
        intermediateFrames += 1;
      }
      prevX = cur.x;
      prevZ = cur.z;
    }

    assert.ok(intermediateFrames >= 2, 'Far return must traverse multiple smooth intermediate walking frames');
    const finalState = mm.getBotState(room.id, bot.id)!;
    assert.equal(finalState.pose, 'seated', 'Bot must return cleanly to seated pose');
    assert.equal(finalState.targetNodeId, null);
    assert.equal(finalState.speed, 0);
    assert.ok(Math.hypot(finalState.x - seatNode.x, finalState.z - seatNode.z) < 0.01);
  });
}
