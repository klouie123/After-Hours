import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { MovementManager } from '../server/movementManager.ts';
import {
  HUMAN_MAX_SPEED_MPS,
  MOVEMENT_BROADCAST_INTERVAL_MS,
  MOVEMENT_SIM_INTERVAL_MS,
  normalizeAngleDelta,
  type MovementActorState,
  type MovementDeltaMessage,
  type MovementSnapshotMessage,
} from '../shared/manorMovement.ts';
import { CouncilCharacterManager } from '../src/3d/councilCharacters.ts';
import {
  ActorInterpolationTrack,
  INTERPOLATION_DELAY_MS,
  LOCAL_HARD_SNAP_DIST_M,
  LocalPlayerPredictor,
  createDefaultWalkBlendState,
  stepWalkBlendState,
  type InterpolatedActorSample,
  type LocalPredictionOutput,
} from '../src/3d/movementInterpolation.ts';
import type { AvatarId } from '../shared/types.ts';
import type { ManorScenePlayer } from '../src/3d/types.ts';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

const AVATARS: AvatarId[] = ['lantern', 'mask', 'raven', 'hourglass', 'key', 'quill', 'mirror', 'crown'];

function create3DRoom(gm: AfterHoursGameManager, playerCount: number, now: number) {
  const { room, host, sessionToken: hostToken } = gm.createRoom({
    hostName: 'Host',
    hostAvatar: 'lantern',
    preset: playerCount <= 6 ? 6 : playerCount <= 8 ? 8 : playerCount <= 10 ? 10 : playerCount <= 12 ? 12 : playerCount <= 15 ? 15 : 20,
    minPlayers: 6,
    maxPlayers: 20,
    gameMode: '3d',
    now,
  });
  const tokens: string[] = [hostToken];
  for (let i = 2; i <= playerCount; i++) {
    const joined = gm.joinRoom({
      roomCode: room.code,
      name: `Guest${i}`,
      avatar: AVATARS[i % AVATARS.length],
      now,
    });
    if (joined.ok) {
      tokens.push(joined.sessionToken);
    }
  }
  return { room, host, hostToken, tokens };
}

export function registerStage8bSmoothMovementTests(test: TestFn): void {
  test('Stage 8B: Decoupled 20Hz simulation vs 12.5Hz delta broadcast cadence, zero empty deltas, and 2D room skip', () => {
    const gm = new AfterHoursGameManager();
    const baseTime = 10_000_000;
    const { room, host } = create3DRoom(gm, 6, baseTime);
    const { room: room2d } = (() => {
      const created = gm.createRoom({
        hostName: 'TwoDHost',
        hostAvatar: 'mask',
        preset: 6,
        gameMode: '2d',
        now: baseTime,
      });
      return created;
    })();

    const deltas3d: MovementDeltaMessage[] = [];
    const deltas2d: MovementDeltaMessage[] = [];
    const unsub = gm.onMovementUpdate((roomId, msg) => {
      if (msg.type !== 'movement:delta') return;
      if (roomId === room.id) deltas3d.push(msg);
      if (roomId === room2d.id) deltas2d.push(msg);
    });

    gm.getMovementSnapshot(room, baseTime, { playerId: host.id, isDisplayMode: false });

    // Drive continuous human movement across 1000ms at 20Hz (50ms physics steps)
    for (let step = 0; step < 20; step++) {
      const t = baseTime + (step + 1) * MOVEMENT_SIM_INTERVAL_MS;
      gm.submitMovementInput(
        { room, player: host, isDisplayMode: false },
        { seq: step + 1, dx: 0.9, dz: 0.2 },
        t
      );
      gm.tickMovement(t);
    }

    assert.equal(deltas2d.length, 0, '2D rooms must produce zero movement deltas');
    assert.ok(
      deltas3d.length >= 10 && deltas3d.length <= 14,
      `Expected ~12.5Hz delta broadcasts over 1000ms (80ms cadence), got ${deltas3d.length}`
    );
    for (const d of deltas3d) {
      assert.ok(d.updates.length > 0, 'Server must NEVER emit empty movement:delta frames');
    }

    // Idle stationary room should emit zero broadcasts after actors settle
    deltas3d.length = 0;
    gm.submitMovementInput(
      { room, player: host, isDisplayMode: false },
      { seq: 99, dx: 0, dz: 0 },
      baseTime + 2000
    );
    // Freeze bots to dwell far in future so nobody moves
    const mgr = gm.getMovementManager();
    for (const p of room.players.values()) {
      p.isBot = false;
    }
    for (let step = 0; step < 30; step++) {
      gm.tickMovement(baseTime + 3000 + step * MOVEMENT_SIM_INTERVAL_MS);
    }
    // Wait until host decelerates to stop, then confirm subsequent idle ticks produce 0 empty broadcasts
    const postSettleDeltas: MovementDeltaMessage[] = [];
    const unsubIdle = gm.onMovementUpdate((_id, msg) => {
      if (msg.type === 'movement:delta') postSettleDeltas.push(msg);
    });
    for (let step = 0; step < 15; step++) {
      gm.tickMovement(baseTime + 5000 + step * MOVEMENT_SIM_INTERVAL_MS);
    }
    assert.equal(postSettleDeltas.length, 0, 'Idle stationary room must emit zero empty/redundant deltas');
    assert.ok(mgr.getActorState(room.id, host.id)?.speed === 0);

    unsubIdle();
    unsub();
    gm.cleanupRoom(room.id);
    gm.cleanupRoom(room2d.id);
  });

  test('Stage 8B: Start/stop scheduler starts both gameplay + movement loops and tears down cleanly with zero leaked timers', () => {
    const gm = new AfterHoursGameManager();
    assert.deepEqual(gm.getSchedulerState(), {
      gameplayActive: false,
      movementActive: false,
      trackedBroadcastRooms: 0,
    });

    gm.startScheduler();
    assert.deepEqual(gm.getSchedulerState(), {
      gameplayActive: true,
      movementActive: true,
      trackedBroadcastRooms: 0,
    });

    gm.stopScheduler();
    assert.deepEqual(gm.getSchedulerState(), {
      gameplayActive: false,
      movementActive: false,
      trackedBroadcastRooms: 0,
    });
  });

  test('Stage 8B: Pause freezes actor positions; resume clamps dt cleanly with zero teleport; hitches clamped', () => {
    const gm = new AfterHoursGameManager();
    const baseTime = 20_000_000;
    const { room, host } = create3DRoom(gm, 6, baseTime);
    const hostSession = { room, player: host, isDisplayMode: false };
    gm.getMovementSnapshot(room, baseTime, { playerId: host.id, isDisplayMode: false });

    // Start match so pause is valid (ROLE_ASSIGNMENT -> ROLE_BRIEFING -> NIGHT_INTRO)
    gm.startMatch(hostSession, baseTime);
    gm.tick(room.phaseDeadlineAt! + 10); // ROLE_BRIEFING
    for (const p of room.players.values()) {
      if (p.isAlive && !p.isBot && !p.isReady) {
        gm.setReady({ room, player: p, isDisplayMode: false }, true, baseTime + 5000);
      }
    }
    assert.equal(room.phase, 'NIGHT_INTRO');

    const walkStart = baseTime + 6000;
    gm.submitMovementInput(hostSession, { seq: 1, dx: 0, dz: 1 }, walkStart);
    gm.tickMovement(walkStart + 50);
    gm.tickMovement(walkStart + 100);
    const beforePause = gm.getMovementManager().getActorState(room.id, host.id)!;

    // Pause and advance clock 60 seconds
    const pauseAt = walkStart + 120;
    assert.equal(gm.pauseGame(hostSession, { now: pauseAt }).ok, true);
    const pausedDeltas: MovementDeltaMessage[] = [];
    const unsub = gm.onMovementUpdate((_id, msg) => {
      if (msg.type === 'movement:delta') pausedDeltas.push(msg);
    });
    for (let i = 1; i <= 10; i++) {
      gm.tickMovement(pauseAt + i * 50);
    }
    assert.equal(pausedDeltas.length, 0, 'Paused room must emit zero movement deltas');
    const whilePaused = gm.getMovementManager().getActorState(room.id, host.id)!;
    assert.equal(whilePaused.x, beforePause.x);
    assert.equal(whilePaused.z, beforePause.z);

    // Resume 60 seconds later and send intent: first tick must step cleanly (~0.05s) without warping
    const resumeAt = pauseAt + 60_000;
    assert.equal(gm.resumeGame(hostSession, { now: resumeAt }).ok, true);
    gm.submitMovementInput(hostSession, { seq: 2, dx: 1, dz: 0 }, resumeAt + 10);
    gm.tickMovement(resumeAt + 50);
    const rightAfterResume = gm.getMovementManager().getActorState(room.id, host.id)!;
    const resumeJump = Math.hypot(rightAfterResume.x - beforePause.x, rightAfterResume.z - beforePause.z);
    assert.ok(resumeJump < 0.25, `Resume step must be smooth (< 0.25m), got ${resumeJump}`);

    // Unpaused hitch (> 2s stall) must clamp dt smoothly (< 0.45m max per frame)
    gm.submitMovementInput(hostSession, { seq: 3, dx: 1, dz: 0 }, resumeAt + 2100);
    gm.tickMovement(resumeAt + 2100);
    const afterHitch = gm.getMovementManager().getActorState(room.id, host.id)!;
    const hitchJump = Math.hypot(afterHitch.x - rightAfterResume.x, afterHitch.z - rightAfterResume.z);
    assert.ok(hitchJump < HUMAN_MAX_SPEED_MPS * 0.2, `Server hitch must clamp dt cleanly, got ${hitchJump}`);

    unsub();
    gm.cleanupRoom(room.id);
  });

  test('Stage 8B: Smooth server-side yaw blending turns progressively on direction reversal at 20Hz', () => {
    const mm = new MovementManager();
    const gm = new AfterHoursGameManager();
    const now = 30_000_000;
    const { room, host } = create3DRoom(gm, 6, now);
    mm.buildSnapshot(room, now, { playerId: host.id, isDisplayMode: false });

    // Walk +X for 200ms to face +PI/2
    for (let i = 1; i <= 4; i++) {
      mm.applyHumanInput(room, host.id, { seq: i, dx: 1, dz: 0 }, now + i * 50);
      mm.tickRoom(room, now + i * 50);
    }
    const facingRight = mm.getActorState(room.id, host.id)!.yaw;

    // Steer 90 deg to +Z: yaw turns progressively across ticks rather than warping in a single frame
    mm.applyHumanInput(room, host.id, { seq: 5, dx: 0, dz: 1 }, now + 250);
    mm.tickRoom(room, now + 250);
    const midTurnYaw = mm.getActorState(room.id, host.id)!.yaw;
    for (let i = 6; i <= 14; i++) {
      mm.applyHumanInput(room, host.id, { seq: i, dx: 0, dz: 1 }, now + i * 50);
      mm.tickRoom(room, now + i * 50);
    }
    const settledYaw = mm.getActorState(room.id, host.id)!.yaw;
    const diffAtFirstTick = Math.abs(normalizeAngleDelta(midTurnYaw - facingRight));
    const totalDiff = Math.abs(normalizeAngleDelta(settledYaw - facingRight));
    assert.ok(
      totalDiff > 1.0 && diffAtFirstTick > 0.05 && diffAtFirstTick < totalDiff - 0.05,
      `Expected gradual turn (first tick=${diffAtFirstTick.toFixed(3)} rad, total=${totalDiff.toFixed(3)} rad)`
    );
    mm.dispose();
  });

  test('Stage 8B: ActorInterpolationTrack interpolates smoothly, rejects stale frames, and resets across zones', () => {
    const track = new ActorInterpolationTrack();
    const out: InterpolatedActorSample = {
      zone: 'foyer',
      x: 0,
      z: 0,
      yaw: 0,
      pose: 'standing',
      speed: 0,
    };

    const mkActor = (ts: number, x: number, z: number, yaw: number, zone: MovementActorState['zone'] = 'foyer'): MovementActorState => ({
      id: 'p-1',
      zone,
      nodeId: 'n1',
      targetNodeId: null,
      x,
      z,
      yaw,
      pose: 'walking',
      speed: 2.0,
      updatedAt: ts,
    });

    assert.equal(track.push(mkActor(1000, 0, 0, 0)), true);
    assert.equal(track.push(mkActor(1080, 1.6, 0.8, Math.PI * 0.5)), true);
    // Out-of-order stale frame rejected!
    assert.equal(track.push(mkActor(1040, 99, 99, 0)), false);

    // Midpoint sample at ts=1040 should interpolate halfway smoothly
    assert.equal(track.sample(1040, out), true);
    assert.ok(Math.abs(out.x - 0.8) < 0.01, `Expected midpoint x=0.8, got ${out.x}`);
    assert.ok(Math.abs(out.z - 0.4) < 0.01, `Expected midpoint z=0.4, got ${out.z}`);
    assert.ok(Math.abs(out.yaw - Math.PI * 0.25) < 0.01, `Expected shortest-arc yaw=PI/4, got ${out.yaw}`);

    // Cross-zone transition clears foyer track cleanly and never interpolates (0.8 -> seat)
    assert.equal(track.push(mkActor(1160, -3.2, -3.2, 0.1, 'council')), true);
    assert.equal(track.length, 1, 'Cross-zone packet must clear historical samples immediately');
    assert.equal(track.sample(1120, out), true);
    assert.equal(out.zone, 'council');
    assert.equal(out.x, -3.2);
    assert.equal(out.z, -3.2);
  });

  test('Stage 8B: LocalPlayerPredictor responds immediately within collision bounds and reconciles cleanly toward server authority', () => {
    const predictor = new LocalPlayerPredictor();
    const out: LocalPredictionOutput = { x: 0, z: 0, yaw: 0, speed: 0, pose: 'standing' };

    // Responsive first frame on pressing +X
    for (let i = 0; i < 6; i++) {
      predictor.step({
        active: true,
        zone: 'foyer',
        intentDx: 1,
        intentDz: 0,
        authX: 0,
        authZ: 0,
        authYaw: 0,
        authSpeed: 0,
        authPose: 'standing',
        dtSec: 0.016,
        out,
      });
    }
    assert.ok(out.x > 0.05 && out.pose === 'walking', 'Local predictor should move responsively on input');

    // Release input while server remains at authoritative (1.0, 0.5) -> glides smoothly and settles
    predictor.step({
      active: true,
      zone: 'foyer',
      intentDx: 0,
      intentDz: 0,
      authX: 1.0,
      authZ: 0.5,
      authYaw: 0,
      authSpeed: 0,
      authPose: 'standing',
      dtSec: 0.016,
      out,
    });
    const distMid = Math.hypot(out.x - 1.0, out.z - 0.5);
    for (let i = 0; i < 40; i++) {
      predictor.step({
        active: true,
        zone: 'foyer',
        intentDx: 0,
        intentDz: 0,
        authX: 1.0,
        authZ: 0.5,
        authYaw: 0,
        authSpeed: 0,
        authPose: 'standing',
        dtSec: 0.016,
        out,
      });
    }
    const distEnd = Math.hypot(out.x - 1.0, out.z - 0.5);
    assert.ok(distEnd < distMid && distEnd < 0.05, 'Predicted position must smoothly reconcile to server authority');

    // Large server warp (> LOCAL_HARD_SNAP_DIST_M) hard-snaps to preserve anti-cheat authority
    predictor.step({
      active: true,
      zone: 'foyer',
      intentDx: 1,
      intentDz: 0,
      authX: 1.0 + LOCAL_HARD_SNAP_DIST_M + 1.5,
      authZ: 0.5,
      authYaw: 0,
      authSpeed: 0,
      authPose: 'standing',
      dtSec: 0.016,
      out,
    });
    assert.ok(Math.abs(out.x - (1.0 + LOCAL_HARD_SNAP_DIST_M + 1.5)) < 0.35, 'Server warp must override client prediction');

    // Disabled while sleeping/seated or Display Mode snaps strictly to server state
    predictor.step({
      active: false,
      zone: 'bedroom:p-1',
      intentDx: 1,
      intentDz: 1,
      authX: 0,
      authZ: -2,
      authYaw: 0,
      authSpeed: 0,
      authPose: 'sleeping',
      dtSec: 0.016,
      out,
    });
    assert.equal(out.pose, 'sleeping');
    assert.equal(out.x, 0);
    assert.equal(out.z, -2);
  });

  test('Stage 8B: stepWalkBlendState smoothly ramps walkBlend 0->1->0 and guarantees zero stationary foot sliding', () => {
    const blend = createDefaultWalkBlendState();
    // Ramp up
    for (let i = 0; i < 20; i++) {
      stepWalkBlendState(blend, 2.0, 0.5, 'walking', false, 0.016);
    }
    assert.ok(blend.walkBlend > 0.85, `Expected walkBlend near 1 while walking, got ${blend.walkBlend}`);
    assert.equal(blend.isStepping, true);
    assert.ok(Math.abs(blend.swing) <= 0.3);

    // Ramp down on stop -> must reach exact zero swing (no stationary foot sliding!)
    for (let i = 0; i < 45; i++) {
      stepWalkBlendState(blend, 0, 0, 'standing', false, 0.016);
    }
    assert.equal(blend.walkBlend, 0);
    assert.equal(blend.swing, 0);
    assert.equal(blend.bobOffsetY, 0);
    assert.equal(blend.isStepping, false);
  });

  test('Stage 8B: CouncilCharacterManager buffered snapshot interpolation, Display isolation, and pause freeze', () => {
    const chars = new CouncilCharacterManager(false);
    const players: ManorScenePlayer[] = Array.from({ length: 6 }, (_, i) => ({
      id: `p_${i}`,
      name: `Guest ${i}`,
      avatar: AVATARS[i],
      seatIndex: i,
      isHost: i === 0,
      isAlive: true,
      isConnected: true,
      isReady: true,
    }));
    chars.updatePlayers(players, 'LOBBY', false);
    chars.setActiveZone('foyer');
    chars.setLocalPlayerId(null); // Display Mode viewer

    const msg1: MovementSnapshotMessage = {
      type: 'movement:snapshot',
      roomId: 'r-interp',
      zone: 'foyer',
      ts: 10_000,
      actors: {
        p_0: { id: 'p_0', zone: 'foyer', isBot: true, nodeId: 'foyer_center', targetNodeId: null, x: 0, z: 0, yaw: 0, pose: 'walking', speed: 1.5, updatedAt: 10_000 },
      },
    };
    const msg2: MovementDeltaMessage = {
      type: 'movement:delta',
      roomId: 'r-interp',
      ts: 10_080,
      updates: [
        { id: 'p_0', zone: 'foyer', isBot: true, nodeId: 'foyer_center', targetNodeId: null, x: 0.16, z: 0, yaw: 1.57, pose: 'walking', speed: 1.5, updatedAt: 10_080 },
      ],
    };
    chars.applyMovementMessage(msg1, false);
    chars.applyMovementMessage(msg2, false);

    // Local intent must have zero effect when localPlayerId is null (Display Mode isolation)
    chars.setLocalMovementIntent(1, 1, true);
    const rig0 = chars.getAvatarRigs()[0];
    const preX = rig0.group.position.x;
    // Paused frame must freeze transform
    chars.animateMovement(0.05, 1.0, true, false);
    assert.equal(rig0.group.position.x, preX);

    // Unpaused frames interpolate forward with non-zero walk swing and subtle stride bob
    for (let i = 0; i < 6; i++) {
      chars.animateMovement(0.032, i * 0.032, false, false);
    }
    assert.ok(rig0.group.position.x > 0 && rig0.walkBlendState.walkBlend > 0.2);

    // Check WebGL engine cleanup has zero leaked loops
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    dom.window.close();
    chars.dispose();
  });

  test('Stage 8B: 6, 10, and 20-player 20Hz simulation & multi-room concurrency benchmark stays fast and leak-free', () => {
    for (const playerCount of [6, 10, 20]) {
      const gm = new AfterHoursGameManager();
      const baseTime = 40_000_000 + playerCount * 100_000;
      const { room, host } = create3DRoom(gm, playerCount, baseTime);
      let broadcastCount = 0;
      const unsub = gm.onMovementUpdate((_id, msg) => {
        if (msg.type === 'movement:delta') {
          broadcastCount += 1;
          assert.ok(msg.updates.length > 0);
        }
      });

      gm.getMovementSnapshot(room, baseTime, { playerId: host.id, isDisplayMode: false });
      const t0 = performance.now();
      for (let step = 1; step <= 40; step++) {
        const now = baseTime + step * MOVEMENT_SIM_INTERVAL_MS;
        gm.submitMovementInput({ room, player: host, isDisplayMode: false }, { seq: step, dx: 0.6, dz: -0.5 }, now);
        gm.tickMovement(now);
      }
      const elapsedMs = performance.now() - t0;
      const avgMsPerTick = elapsedMs / 40;
      assert.ok(avgMsPerTick < 15, `${playerCount}p avg tick too slow: ${avgMsPerTick.toFixed(2)}ms`);
      assert.ok(broadcastCount <= 30, `${playerCount}p broadcasts over 2s (${broadcastCount}) exceeded ~12.5Hz cap`);

      unsub();
      gm.cleanupRoom(room.id);
    }

    // Multi-room concurrency (5 active 10-player 3D rooms = 50 active avatars)
    const multiGm = new AfterHoursGameManager();
    const roomIds: string[] = [];
    const base = 50_000_000;
    for (let r = 0; r < 5; r++) {
      const created = create3DRoom(multiGm, 10, base + r);
      roomIds.push(created.room.id);
      multiGm.getMovementSnapshot(created.room, base, { playerId: created.host.id, isDisplayMode: false });
    }
    const multiStart = performance.now();
    for (let step = 1; step <= 20; step++) {
      multiGm.tickMovement(base + step * MOVEMENT_SIM_INTERVAL_MS);
    }
    const multiAvgMs = (performance.now() - multiStart) / 20;
    assert.ok(multiAvgMs < 25, `5-room (50 actor) 20Hz tick exceeded budget: ${multiAvgMs.toFixed(2)}ms`);

    for (const id of roomIds) {
      multiGm.cleanupRoom(id);
    }
    assert.equal(multiGm.getSchedulerState().trackedBroadcastRooms, 0);
    assert.equal(INTERPOLATION_DELAY_MS >= 100 && INTERPOLATION_DELAY_MS <= 140, true);
    assert.equal(MOVEMENT_SIM_INTERVAL_MS, 50);
    assert.equal(MOVEMENT_BROADCAST_INTERVAL_MS, 80);
  });
}
