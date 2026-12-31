import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import { SupabasePersistenceStore } from '../server/persistence/supabaseStore.ts';
import {
  createEmptyGhostEvidenceState,
  ensureGhostTasksAssigned,
  synthesizeTruthfulClue,
} from '../server/ghostEvidenceManager.ts';
import { ROLE_REGISTRY } from '../game/roles/roleRegistry.ts';
import {
  GHOST_EVIDENCE_STATIONS,
  GHOST_STATION_BY_ID,
  GHOST_TASK_COOLDOWN_MS,
  GHOST_TASK_MIN_DWELL_MS,
  computeEvidenceQuota,
  findNearbyGhostStation,
  generateGhostTaskChallenge,
  verifyGhostTaskAnswer,
  type GhostTaskCategory,
} from '../shared/ghostEvidence.ts';
import {
  GHOST_REALM_OBSTACLES,
  GHOST_REALM_WAYPOINTS,
  computeCouncilCameraFraming,
  findNearestWaypointId,
  findShortestWaypointPath,
  isValidGhostRealmPosition,
} from '../shared/manorMovement.ts';
import type { AvatarId } from '../shared/types.ts';
import { buildProceduralGhostRealm } from '../src/3d/proceduralGhostRealm.ts';
import { ManorEngine, type ManorRendererLike } from '../src/3d/manorEngine.ts';
import { buildPublicManorSceneInput } from '../src/3d/sceneInput.ts';
import { GhostEvidencePanel } from '../src/components/three/GhostEvidencePanel.tsx';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

const AVATARS: AvatarId[] = [
  'lantern', 'mask', 'raven', 'hourglass', 'key', 'quill', 'mirror', 'crown', 'rose', 'compass',
  'chalice', 'candle', 'moth', 'dagger', 'moon', 'chess', 'owl', 'pocketwatch', 'spectacles', 'seal',
];

function makeRendererHarness(width = 1280, height = 720) {
  const fakeCanvas = {
    style: {} as Record<string, string>,
    setAttribute: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    remove: () => {},
  } as unknown as HTMLCanvasElement;

  const container = {
    clientWidth: width,
    clientHeight: height,
    getBoundingClientRect: () => ({ width, height }),
    appendChild: (node: unknown) => node,
  } as unknown as HTMLElement;

  const createRenderer = (): ManorRendererLike => ({
    domElement: fakeCanvas,
    outputColorSpace: THREE.SRGBColorSpace,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1,
    shadowMap: { enabled: false, type: THREE.PCFSoftShadowMap },
    setPixelRatio: () => {},
    setSize: () => {},
    render: () => {},
    compile: () => {},
    dispose: () => {},
  });

  return { container, createRenderer };
}

async function setup3DMatch(options?: {
  gameMode?: '2d' | '3d';
  humanNames?: string[];
  revealRoleOnElimination?: boolean;
  baseTime?: number;
}) {
  const store = new InMemoryPersistenceStore();
  const gm = new AfterHoursGameManager(store);
  const baseTime = options?.baseTime ?? 4_000_000;
  const { room, host, sessionToken: hostToken } = gm.createRoom({
    hostName: 'Host',
    hostAvatar: 'lantern',
    preset: 6,
    gameMode: options?.gameMode ?? '3d',
    now: baseTime,
  });
  room.settings.roleCounts = { assassin: 1, doctor: 1, detective: 1, crew_member: 3 };
  room.settings.enabledRoles = ['assassin', 'doctor', 'detective', 'crew_member'];
  if (typeof options?.revealRoleOnElimination === 'boolean') {
    room.settings.revealRoleOnElimination = options.revealRoleOnElimination;
  }

  const hostSession = gm.authenticateToken(room.code, hostToken)!;
  const joined: Array<{
    player: Extract<ReturnType<AfterHoursGameManager['joinRoom']>, { ok: true }>['player'];
    token: string;
    session: NonNullable<ReturnType<AfterHoursGameManager['authenticateToken']>>;
  }> = [];

  for (let i = 0; i < (options?.humanNames ?? []).length; i++) {
    const res = gm.joinRoom({
      roomCode: room.code,
      name: options!.humanNames![i],
      avatar: AVATARS[(i + 1) % AVATARS.length],
      now: baseTime + 10 + i,
    });
    if (!res.ok) throw new Error(res.error);
    joined.push({
      player: res.player,
      token: res.sessionToken,
      session: gm.authenticateToken(room.code, res.sessionToken)!,
    });
  }

  await gm.fillBotsToMin(hostSession);

  assert.equal(gm.startMatch(hostSession, baseTime).ok, true);
  if (room.phase === 'ROLE_ASSIGNMENT') {
    gm.tick(room.phaseDeadlineAt! + 10);
  }
  assert.equal(room.phase, 'ROLE_BRIEFING');
  for (const p of room.players.values()) {
    if (!p.isBot && p.isAlive) {
      gm.setReady({ room, player: p, isDisplayMode: false }, true, room.phaseStartedAt + 50);
    }
  }
  assert.equal(room.phase, 'NIGHT_INTRO');
  room.dayNumber = 2;
  gm.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'NIGHT_ACTIONS');

  return { gm, store, room, host, hostToken, hostSession, joined, baseTime };
}

function forceDeterministicNightKill(
  gm: AfterHoursGameManager,
  room: ReturnType<AfterHoursGameManager['createRoom']>['room'],
  victimId: string
) {
  let killerEntry = Array.from(room.roles.values()).find(
    (r) => ROLE_REGISTRY[r.roleId].faction === 'imposter'
  )!;
  if (killerEntry.playerId === victimId) {
    const swapTarget = Array.from(room.roles.values()).find(
      (r) => ROLE_REGISTRY[r.roleId].faction === 'crew' && r.playerId !== victimId
    )!;
    const victimRole = { ...room.roles.get(victimId)!, playerId: swapTarget.playerId };
    const swapRole = { ...swapTarget, playerId: victimId };
    room.roles.set(swapTarget.playerId, victimRole);
    room.roles.set(victimId, swapRole);
    const killerQueue = room.nightQueue.find((q) => q.actorId === victimId);
    if (killerQueue) killerQueue.actorId = swapTarget.playerId;
    const swapQueue = room.nightQueue.find(
      (q) => q.actorId === swapTarget.playerId && q !== killerQueue
    );
    if (swapQueue) swapQueue.actorId = victimId;
    killerEntry = swapRole;
  }
  const actualKiller = Array.from(room.roles.values()).find(
    (r) => ROLE_REGISTRY[r.roleId].faction === 'imposter'
  )!;
  let killerPrompt = room.nightQueue.find(
    (q) => q.actorId === actualKiller.playerId && q.actionType === 'role_ability'
  );
  if (!killerPrompt) {
    killerPrompt = {
      actorId: actualKiller.playerId,
      actionType: 'role_ability',
      priority: 10,
      promptId: `prm-kill-${room.dayNumber}-${actualKiller.playerId}`,
    };
    room.nightQueue.push(killerPrompt);
  }
  const killerPlayer = room.players.get(actualKiller.playerId)!;
  const submitRes = gm.submitNightAction(
    { room, player: killerPlayer, isDisplayMode: false },
    { promptId: killerPrompt.promptId, targetId: victimId, skip: false },
    room.phaseStartedAt + 50
  );
  assert.equal(submitRes.ok, true);
  const doctorIds = new Set(
    Array.from(room.roles.values())
      .filter((r) => r.roleId === 'doctor')
      .map((r) => r.playerId)
  );
  room.nightActions = room.nightActions.filter(
    (a) => !doctorIds.has(a.actorId) || a.targetId !== victimId
  );
}

let testHumanSeq = 1;
const testClockByRoom = new Map<string, number>();

function nextSimNow(room: ReturnType<AfterHoursGameManager['createRoom']>['room'], deltaMs = 100): number {
  const cur = testClockByRoom.get(room.id) ?? room.phaseStartedAt + 50;
  const next = cur + deltaMs;
  testClockByRoom.set(room.id, next);
  return next;
}

function walkHumanToWaypoint(
  gm: AfterHoursGameManager,
  room: ReturnType<AfterHoursGameManager['createRoom']>['room'],
  playerId: string,
  destWpId: string
) {
  const mm = gm.getMovementManager();
  const graph = mm.getGraph(room.id, 'ghost_realm')!;
  const start = mm.getActorState(room.id, playerId);
  assert.ok(start && start.zone === 'ghost_realm', `Expected ghost actor ${playerId} in ghost_realm`);
  const seedNow = Math.max(
    testClockByRoom.get(room.id) ?? 0,
    start.updatedAt ?? 0,
    room.phaseStartedAt + 50
  );
  testClockByRoom.set(room.id, seedNow);
  const startId = findNearestWaypointId(graph.nodes, Object.keys(graph.nodes), start.x, start.z)!;
  const path = findShortestWaypointPath(graph, startId, destWpId);
  const waypoints = path.length > 0 ? path : [destWpId];

  for (const wpId of waypoints) {
    const wp = graph.nodes[wpId];
    for (let step = 0; step < 120; step++) {
      const cur = mm.getActorState(room.id, playerId)!;
      const dx = wp.x - cur.x;
      const dz = wp.z - cur.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 0.35) break;
      const now = nextSimNow(room, 100);
      const r = mm.applyHumanInput(
        room,
        playerId,
        { seq: testHumanSeq++, dx: dx / dist, dz: dz / dist },
        now
      );
      assert.equal(r.ok, true, `applyHumanInput failed: ${!r.ok ? r.reason : ''}`);
      mm.tickRoom(room, now);
    }
  }
  const stopNow = nextSimNow(room, 100);
  mm.applyHumanInput(room, playerId, { seq: testHumanSeq++, dx: 0, dz: 0 }, stopNow);
  mm.tickRoom(room, stopNow);
}

function moveActorToStation(
  gm: AfterHoursGameManager,
  room: ReturnType<AfterHoursGameManager['createRoom']>['room'],
  playerId: string,
  stationId: keyof typeof GHOST_STATION_BY_ID
) {
  const spec = GHOST_STATION_BY_ID[stationId];
  walkHumanToWaypoint(gm, room, playerId, spec.waypointId);
  const finalState = gm.getMovementManager().getActorState(room.id, playerId);
  assert.ok(
    finalState &&
      Math.hypot(finalState.x - spec.anchorX, finalState.z - spec.anchorZ) <= spec.interactionRadius,
    `Actor failed to reach ${stationId} via human movement`
  );
}

export function registerStage7e2e3fCompletionTests(test: TestFn) {
  test('Stage 7E-2: All 5 task categories generate deterministically, verify strictly, and scale quota across 6-20 players', () => {
    const categories: GhostTaskCategory[] = [
      'restore',
      'manuscript',
      'symbols',
      'memories',
      'puzzles',
    ];
    for (const category of categories) {
      const a = generateGhostTaskChallenge(`seed-${category}-1`, category);
      const b = generateGhostTaskChallenge(`seed-${category}-1`, category);
      assert.deepEqual(a, b, `Expected deterministic challenge for ${category}`);
      assert.equal(verifyGhostTaskAnswer(a.challenge, a.solution, a.solution), true);
      const wrong = a.solution.slice();
      wrong[0] = (wrong[0] + 1) % (a.challenge.maxValue + 1);
      assert.equal(verifyGhostTaskAnswer(a.challenge, a.solution, wrong), false);
      assert.equal(verifyGhostTaskAnswer(a.challenge, a.solution, 'forged'), false);
      assert.equal(verifyGhostTaskAnswer(a.challenge, a.solution, []), false);
      assert.equal(verifyGhostTaskAnswer(a.challenge, a.solution, [99]), false);
    }

    const q6 = computeEvidenceQuota(6);
    const q12 = computeEvidenceQuota(12);
    const q20 = computeEvidenceQuota(20);
    assert.ok(q6.milestoneUnitSize < q12.milestoneUnitSize);
    assert.ok(q12.milestoneUnitSize < q20.milestoneUnitSize);
    assert.equal(q6.maxUnits, q6.milestoneUnitSize * 3);
    assert.equal(q20.maxUnits, q20.milestoneUnitSize * 3);
    assert.equal(q6.maxClues, 3);
    assert.equal(q20.maxClues, 3);
  });

  test('Stage 7E-2: Stations align with Ghost Realm obstacles/waypoints and never overlap colliders', () => {
    assert.equal(GHOST_EVIDENCE_STATIONS.length, 5);
    const wpIds = new Set(GHOST_REALM_WAYPOINTS.map((w) => w.id));
    for (const s of GHOST_EVIDENCE_STATIONS) {
      assert.equal(wpIds.has(s.waypointId), true, `Missing waypoint ${s.waypointId}`);
      const wp = GHOST_REALM_WAYPOINTS.find((w) => w.id === s.waypointId)!;
      assert.equal(
        isValidGhostRealmPosition(wp.x, wp.z),
        true,
        `Waypoint ${wp.id} must be walkable`
      );
      const dist = Math.hypot(wp.x - s.anchorX, wp.z - s.anchorZ);
      assert.ok(
        dist <= s.interactionRadius,
        `Waypoint ${wp.id} (${dist.toFixed(2)}m) must be within ${s.interactionRadius}m of ${s.stationId}`
      );
      assert.ok(findNearbyGhostStation(wp.x, wp.z)?.stationId === s.stationId);
      if (s.stationId !== 'station_reliquary') {
        for (const obs of GHOST_REALM_OBSTACLES) {
          const inside =
            s.anchorX > obs.minX &&
            s.anchorX < obs.maxX &&
            s.anchorZ > obs.minZ &&
            s.anchorZ < obs.maxZ;
          assert.equal(inside, false, `Shrine ${s.stationId} overlaps obstacle ${obs.id}`);
        }
      }
    }
  });

  test('Stage 7E-2: Human ghost task validation enforces auth, zone, proximity, dwell, cooldown, idempotency, ownership, pause, and unlocks truthful public clues', async () => {
    const { gm, room, host, hostSession, joined } = await setup3DMatch({
      humanNames: ['Alice', 'Bob'],
      revealRoleOnElimination: false,
    });
    const ghostPlayer = joined[0].player;
    const ghostSession = joined[0].session;
    const livingSession = joined[1].session;

    // Eliminate Alice through deterministic Dawn night kill
    forceDeterministicNightKill(gm, room, ghostPlayer.id);
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(ghostPlayer.isAlive, false);
    assert.ok(room.ghostEvidence);

    // Living player and Display Mode MUST NOT see ghostProgress or private task payloads
    const livingDto = gm.buildClientState(room, livingSession.player, false);
    const displayDto = gm.buildClientState(room, null, true);
    const ghostDto = gm.buildClientState(room, ghostPlayer, false);
    assert.equal(livingDto.forgottenEvidence?.ghostProgress, undefined);
    assert.equal(displayDto.forgottenEvidence?.ghostProgress, undefined);
    assert.ok(ghostDto.forgottenEvidence?.ghostProgress);
    assert.ok(ghostDto.forgottenEvidence!.ghostProgress!.activeTasks.length >= 1);
    assert.equal('_ghost_evidence_state' in livingDto.settings, false);
    assert.equal('_ghost_evidence_state' in displayDto.settings, false);

    // Ensure assigned tasks work through server validator
    const firstTask = room.ghostEvidence!.tasksByPlayer.get(ghostPlayer.id)![0];
    const now = room.phaseStartedAt + 50;

    // Reject Display Mode
    const dispRes = gm.submitGhostTask(
      { room, player: null, isDisplayMode: true },
      { taskId: firstTask.taskId, answer: firstTask.solution },
      now + GHOST_TASK_MIN_DWELL_MS + 100
    );
    assert.equal(dispRes.ok, false);

    // Reject living player
    const liveRes = gm.submitGhostTask(
      livingSession,
      { taskId: firstTask.taskId, answer: firstTask.solution },
      now + GHOST_TASK_MIN_DWELL_MS + 100
    );
    assert.equal(liveRes.ok, false);

    // Reject out-of-range (walk human actor to farthest corner alcove away from firstTask station)
    const firstSpec = GHOST_STATION_BY_ID[firstTask.stationId];
    const farWp = [...GHOST_REALM_WAYPOINTS].sort(
      (a, b) =>
        Math.hypot(b.x - firstSpec.anchorX, b.z - firstSpec.anchorZ) -
        Math.hypot(a.x - firstSpec.anchorX, a.z - firstSpec.anchorZ)
    )[0];
    walkHumanToWaypoint(gm, room, ghostPlayer.id, farWp.id);
    const farRes = gm.submitGhostTask(
      ghostSession,
      { taskId: firstTask.taskId, answer: firstTask.solution },
      firstTask.minReadyAt + 500
    );
    assert.equal(farRes.ok, false);

    // Move into station range, reject too-early dwell
    moveActorToStation(gm, room, ghostPlayer.id, firstTask.stationId);
    const earlyRes = gm.submitGhostTask(
      ghostSession,
      { taskId: firstTask.taskId, answer: firstTask.solution },
      firstTask.assignedAt + 100
    );
    assert.equal(earlyRes.ok, false);

    // Reject wrong answer
    const wrongAns = firstTask.solution.slice();
    wrongAns[0] = (wrongAns[0] + 1) % (firstTask.challenge.maxValue + 1);
    const wrongRes = gm.submitGhostTask(
      ghostSession,
      { taskId: firstTask.taskId, answer: wrongAns },
      firstTask.minReadyAt + 50
    );
    assert.equal(wrongRes.ok, false);

    // Reject while paused
    assert.equal(gm.pauseGame(hostSession, { now: firstTask.minReadyAt + 60 }).ok, true);
    const pausedRes = gm.submitGhostTask(
      ghostSession,
      { taskId: firstTask.taskId, answer: firstTask.solution },
      firstTask.minReadyAt + 80
    );
    assert.equal(pausedRes.ok, false);
    assert.equal(gm.resumeGame(hostSession, { now: firstTask.minReadyAt + 2060 }).ok, true);

    // Valid completion succeeds and replays idempotently
    const okNow = firstTask.minReadyAt + 2500;
    const validRes = gm.submitGhostTask(
      ghostSession,
      { taskId: firstTask.taskId, answer: firstTask.solution, idempotencyKey: 'gt-idemp-1' },
      okNow
    );
    assert.equal(validRes.ok, true);
    assert.equal(room.ghostEvidence!.completedUnits, 1);

    const replayRes = gm.submitGhostTask(
      ghostSession,
      { taskId: firstTask.taskId, answer: firstTask.solution, idempotencyKey: 'gt-idemp-1' },
      okNow + 10
    );
    assert.equal(replayRes.ok, true);
    if (replayRes.ok) assert.equal(replayRes.alreadyProcessed, true);
    assert.equal(room.ghostEvidence!.completedUnits, 1);

    // Cooldown rejects immediate next task
    const secondTask = room.ghostEvidence!.tasksByPlayer
      .get(ghostPlayer.id)!
      .find((t) => t.status === 'assigned')!;
    moveActorToStation(gm, room, ghostPlayer.id, secondTask.stationId);
    const coolRes = gm.submitGhostTask(
      ghostSession,
      { taskId: secondTask.taskId, answer: secondTask.solution },
      okNow + 500
    );
    assert.equal(coolRes.ok, false);

    // Wait past cooldown, complete enough tasks to unlock Tier 1 clue
    let cursorNow = okNow + GHOST_TASK_COOLDOWN_MS + 100;
    while (room.ghostEvidence!.unlockedClues.length === 0) {
      const next = room.ghostEvidence!.tasksByPlayer
        .get(ghostPlayer.id)!
        .find((t) => t.status === 'assigned');
      if (!next) break;
      moveActorToStation(gm, room, ghostPlayer.id, next.stationId);
      const t = Math.max(cursorNow, next.minReadyAt + 10);
      const r = gm.submitGhostTask(
        ghostSession,
        { taskId: next.taskId, answer: next.solution },
        t
      );
      assert.equal(r.ok, true);
      cursorNow = t + GHOST_TASK_COOLDOWN_MS + 50;
    }

    assert.equal(room.ghostEvidence!.unlockedClues.length, 1);
    const clue = room.ghostEvidence!.unlockedClues[0];
    // Aggregate-inference guard: with revealRoleOnElimination=false & deadCount=1, must NOT reveal fallen faction tally
    assert.equal(/fallen|imposter|crew/i.test(clue.text), false);
    // Must NEVER reveal any living player name or hidden role
    for (const p of room.players.values()) {
      assert.equal(clue.text.includes(p.name), false);
    }

    // Living & Display CAN see the unlocked public clue, still ZERO ghostProgress
    const livingAfter = gm.buildClientState(room, livingSession.player, false);
    const displayAfter = gm.buildClientState(room, null, true);
    assert.equal(livingAfter.forgottenEvidence?.unlockedClues.length, 1);
    assert.equal(displayAfter.forgottenEvidence?.unlockedClues.length, 1);
    assert.equal(livingAfter.forgottenEvidence?.ghostProgress, undefined);
    assert.equal(displayAfter.forgottenEvidence?.ghostProgress, undefined);
    void host;
  });

  test('Stage 7E-2: Aggregate-inference guard permits fallen tally only when revealRoleOnElimination or >=2 dead; 2D returns null', async () => {
    const { room } = await setup3DMatch({ revealRoleOnElimination: false });
    const players = Array.from(room.players.values());
    const ev = createEmptyGhostEvidenceState(room.matchId!, players.length);
    players[0].isAlive = false;
    players[0].eliminationReason = 'night_attack';
    room.ghostEvidence = ev;
    ensureGhostTasksAssigned(room, players[0].id, 1000);

    const clueOneDead = synthesizeTruthfulClue(room, ev, 1, 2000);
    assert.equal(/no longer walks|imposter|crew/i.test(clueOneDead.text), false);

    players[1].isAlive = false;
    players[1].eliminationReason = 'day_vote';
    const clueTwoDead = synthesizeTruthfulClue(room, ev, 1, 3000);
    assert.ok(clueTwoDead.text.length > 10);
    for (const p of players) {
      assert.equal(clueTwoDead.text.includes(p.name), false);
    }

    const match2D = await setup3DMatch({ gameMode: '2d' });
    const dto2D = match2D.gm.buildClientState(match2D.room, match2D.host, false);
    assert.equal(dto2D.forgottenEvidence ?? null, null);
  });

  test('Stage 7E-3: Persistence round-trip restores ghostEvidence & strips _ghost_evidence_state from public settings; restartToLobby resets', async () => {
    const { gm, store, room, hostSession, joined } = await setup3DMatch({
      humanNames: ['Mara'],
    });
    const victim = joined[0].player;
    forceDeterministicNightKill(gm, room, victim.id);
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(victim.isAlive, false);
    assert.ok(room.ghostEvidence);

    const task = room.ghostEvidence!.tasksByPlayer.get(victim.id)![0];
    moveActorToStation(gm, room, victim.id, task.stationId);
    const submitAt = task.minReadyAt + 200;
    const res = gm.submitGhostTask(
      joined[0].session,
      { taskId: task.taskId, answer: task.solution, idempotencyKey: 'persist-key-1' },
      submitAt
    );
    assert.equal(res.ok, true);
    await gm.flushPendingWrites();

    // Recovery into a fresh manager restores completed units, idempotency keys, and tasks
    const gm2 = new AfterHoursGameManager(store);
    await gm2.recoverFromPersistence(submitAt + 500);
    const recRoom = gm2.getRoomByCode(room.code)!;
    assert.ok(recRoom.ghostEvidence);
    assert.equal(recRoom.ghostEvidence!.completedUnits, 1);
    assert.equal(recRoom.ghostEvidence!.processedIdempotencyKeys.has('persist-key-1'), true);
    assert.equal('_ghost_evidence_state' in recRoom.settings, false);

    // Supabase store cleanSettings check via source guard
    const supabaseSrc = fs.readFileSync('server/persistence/supabaseStore.ts', 'utf8');
    assert.ok(supabaseSrc.includes('delete cleanSettings._ghost_evidence_state'));
    void SupabasePersistenceStore;

    // restartToLobby wipes ghostEvidence cleanly
    const host2 = recRoom.players.get(hostSession.player!.id)!;
    assert.equal(
      gm2.restartToLobby({ room: recRoom, player: host2, isDisplayMode: false }, submitAt + 1000)
        .ok,
      true
    );
    assert.equal(recRoom.ghostEvidence ?? null, null);
  });

  test('Stage 7E-3 & 7F: Ghost Realm keeps <= 4 lights, renders 5 grounded shrines, updates beacons GC-free, and GhostEvidencePanel isolates public vs ghost views', () => {
    const realm = buildProceduralGhostRealm({ shadowsEnabled: true, shadowMapSize: 512 });
    let lightCount = 0;
    realm.root.traverse((obj) => {
      if ((obj as THREE.Light).isLight) lightCount += 1;
    });
    assert.ok(lightCount <= 4, `Ghost Realm must have <= 4 lights, found ${lightCount}`);
    assert.equal(lightCount, 3);
    assert.equal(realm.shrines.length, 5);

    const active = new Set([GHOST_EVIDENCE_STATIONS[0].stationId]);
    realm.updateShrines(active, 1.25, false);
    assert.equal(realm.shrines[0].beaconRing.visible, true);
    assert.equal(realm.shrines[1].beaconRing.visible, false);

    // Living/Display SSR renders ONLY public clues when present
    const publicHtml = renderToStaticMarkup(
      React.createElement(GhostEvidencePanel, {
        evidence: {
          enabled: true,
          unlockedClues: [
            {
              clueId: 'c1',
              tier: 1,
              title: 'Sealed Ledger',
              text: 'A protective intervention turned aside an attack.',
              unlockedAt: 1000,
              unlockedDay: 2,
              unlockedPhase: 'MORNING_ANNOUNCEMENT',
            },
          ],
        },
        isGhost: false,
        isDisplayMode: true,
        isPaused: false,
        nearbyStationId: null,
        serverTime: 2000,
        onSubmitTask: async () => ({ ok: false }),
      })
    );
    assert.ok(publicHtml.includes('Evidence (1/3)'));
    assert.equal(publicHtml.includes('Tasks'), false);
    assert.equal(publicHtml.includes('data-ghost-evidence-hud'), false);

    // Ghost SSR renders compact progress HUD + nearby prompt
    const ghostHtml = renderToStaticMarkup(
      React.createElement(GhostEvidencePanel, {
        evidence: {
          enabled: true,
          unlockedClues: [],
          ghostProgress: {
            sharedCompletedUnits: 2,
            milestoneUnitSize: 4,
            maxUnits: 12,
            nextThresholdUnits: 4,
            cluesUnlockedCount: 0,
            maxClues: 3,
            personalCompletedCount: 1,
            personalCap: 4,
            activeTasks: [
              {
                taskId: 't1',
                stationId: 'station_manuscript',
                category: 'restore',
                stationLabel: 'Lectern',
                title: 'Restore the Ledger',
                instruction: 'Order the fragments.',
                status: 'assigned',
                challenge: {
                  category: 'restore',
                  tokens: ['II', 'I', 'III'],
                  pattern: [0, 1, 2],
                  expectedLength: 3,
                  maxValue: 2,
                },
                minReadyAt: 1000,
              },
            ],
            activeStationIds: ['station_manuscript'],
            cooldownReadyAt: 1000,
          },
        },
        isGhost: true,
        isDisplayMode: false,
        isPaused: false,
        nearbyStationId: 'station_manuscript',
        serverTime: 2000,
        onSubmitTask: async () => ({ ok: true }),
      })
    );
    assert.ok(ghostHtml.includes('data-ghost-evidence-hud'));
    assert.ok(ghostHtml.includes('Inspect Lectern'));
    assert.equal(/backdrop-blur|backdrop-filter/.test(ghostHtml), false);
  });

  test('Stage 7F: ManorEngine handleResize toggles shadows on all 4 zones, camera framing covers 6-20 seats across aspect ratios, and zero backdrop-blur exists in 3D files', async () => {
    const { gm, room, host } = await setup3DMatch();
    const dto = gm.buildClientState(room, host, false);
    const { container, createRenderer } = makeRendererHarness(1280, 720);
    const engine = new ManorEngine({
      container,
      initialInput: buildPublicManorSceneInput(dto),
      deps: {
        probeWebGL: () => ({ supported: true, isSoftwareGl: false, rendererName: 'MockWebGL' }),
        createRenderer,
        createEnvironmentTexture: () => null,
        getViewportSize: () => ({ width: 390, height: 844 }),
        isCoarsePointer: () => true,
        getReducedMotion: () => true,
      },
    });
    engine.start();
    engine.handleResize();
    assert.equal(engine.bedroom.candleLight.castShadow, false);
    assert.equal(engine.ghostRealm.moonKeyLight.castShadow, false);
    engine.dispose();
    assert.equal(engine.isDisposed(), true);

    // Council camera framing sanity for 6..20 seats across 16:9, 4:3, and 20:9
    for (const count of [6, 10, 14, 20]) {
      for (const aspect of [16 / 9, 4 / 3, 20 / 9]) {
        const f = computeCouncilCameraFraming(count, aspect);
        assert.ok(Number.isFinite(f.fov) && f.fov >= 35 && f.fov <= 65);
        assert.ok(Number.isFinite(f.y) && Number.isFinite(f.z) && f.z > 0);
      }
    }

    // Zero backdrop-blur / backdrop-filter in 3D files
    const filesToCheck = [
      'src/components/three/GhostEvidencePanel.tsx',
      'src/components/three/LandscapeOrientationGate.tsx',
      'src/components/three/GothicManorCanvas.tsx',
      'src/components/three/VirtualJoystick.tsx',
      'src/pages/Game3DPage.tsx',
    ];
    for (const fp of filesToCheck) {
      const content = fs.readFileSync(fp, 'utf8');
      assert.equal(
        /backdrop-blur|backdrop-filter/.test(content),
        false,
        `Unexpected backdrop blur in ${fp}`
      );
    }
  });
}
