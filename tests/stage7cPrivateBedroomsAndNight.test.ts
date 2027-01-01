import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import {
  BED_MATTRESS_TOP_Y,
  BEDROOM_BED_ANCHOR,
  BEDROOM_OBSTACLES,
  BEDROOM_ROAM_NODE_IDS,
  BEDROOM_SPAWN_POS,
  BEDROOM_WALKABLE_BOUNDS,
  NIGHT_ACTION_CUTOFF_MS,
  buildBedroomZoneId,
  canViewerObserveActor,
  clampAndSlideBedroomStep,
  getSceneZoneForPhase,
  getZoneForPhase,
  isBedroomZone,
  isMovementAllowedInPhase,
  isValidBedroomPosition,
  parseBedroomZone,
} from '../shared/manorMovement.ts';
import { buildProceduralPrivateBedroom } from '../src/3d/proceduralBedroom.ts';
import { CouncilCharacterManager } from '../src/3d/councilCharacters.ts';
import { buildSkillDeckCards } from '../src/components/game/SkillDeck.tsx';
import { ROLE_REGISTRY } from '../game/roles/roleRegistry.ts';
import type { ClientGameState, GamePhase } from '../shared/types.ts';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

function create3DRoomWithBots(preset: 6 | 10 | 20 = 6, baseTime = 500_000) {
  const gm = new AfterHoursGameManager();
  const created = gm.createRoom({
    hostName: 'Host',
    hostAvatar: 'lantern',
    preset,
    gameMode: '3d',
    now: baseTime,
  });
  const hostSession = gm.authenticateToken(created.room.code, created.sessionToken)!;
  return { gm, room: created.room, host: created.host, hostSession, baseTime };
}

function advanceToNightActions(
  gm: AfterHoursGameManager,
  room: ReturnType<AfterHoursGameManager['createRoom']>['room'],
  hostSession: NonNullable<ReturnType<AfterHoursGameManager['authenticateToken']>>,
  startTime: number
) {
  assert.equal(gm.startMatch(hostSession, startTime).ok, true);
  // ROLE_ASSIGNMENT -> ROLE_BRIEFING
  gm.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'ROLE_BRIEFING');
  // Ready all living humans
  for (const p of room.players.values()) {
    if (!p.isBot && p.isAlive) {
      gm.setReady({ room, player: p, isDisplayMode: false }, true, room.phaseStartedAt + 100);
    }
  }
  assert.equal(room.phase, 'NIGHT_INTRO');
  const nightIntroAt = room.phaseStartedAt;
  // NIGHT_INTRO -> NIGHT_ACTIONS
  gm.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'NIGHT_ACTIONS');
  return { nightIntroAt, nightActionsAt: room.phaseStartedAt };
}

export function registerStage7cPrivateBedroomsAndNightTests(test: TestFn): void {
  // === BEDROOMS (Requirements 1–10) ===
  test('Stage 7C (1–4, 6): Every living human and living bot receives a unique private bedroom across 6, 10, and 20 players with zero sharing', async () => {
    for (const count of [6, 10, 20] as const) {
      const { gm, room, hostSession, baseTime } = create3DRoomWithBots(count);
      await gm.fillBotsToMin(hostSession);
      while (room.players.size < count) {
        const res = gm.joinRoom({
          roomCode: room.code,
          name: `Guest${room.players.size + 1}`,
          avatar: 'mask',
          now: baseTime,
        });
        assert.equal(res.ok, true);
      }

      const mm = gm.getMovementManager();
      room.phase = 'NIGHT_INTRO';
      mm.onPhaseTransition(room, baseTime + 1000);

      const assignments = mm.getAllBedroomAssignments(room.id);
      assert.equal(assignments.length, count, `Expected ${count} unique bedrooms for ${count} living participants`);
      const seenIds = new Set<string>();
      const seenOwners = new Set<string>();

      for (const a of assignments) {
        assert.equal(isBedroomZone(a.bedroomId), true);
        assert.equal(seenIds.has(a.bedroomId), false, 'Duplicate bedroom ID detected');
        assert.equal(seenOwners.has(a.playerId), false, 'Duplicate bedroom owner detected');
        seenIds.add(a.bedroomId);
        seenOwners.add(a.playerId);

        const actor = mm.getActorState(room.id, a.playerId)!;
        assert.equal(actor.zone, a.zone);
        assert.equal(isValidBedroomPosition(actor.x, actor.z), true);
      }
      gm.cleanupRoom(room.id);
    }
  });

  test('Stage 7C (5): Bedroom identifiers are scoped to room and match, rotating cleanly on new match', async () => {
    const { gm, room, host, hostSession, baseTime } = create3DRoomWithBots(6);
    await gm.fillBotsToMin(hostSession);
    const mm = gm.getMovementManager();

    room.phase = 'NIGHT_INTRO';
    mm.onPhaseTransition(room, baseTime + 1000);
    const firstMatchBedroom = mm.getBedroomAssignment(room.id, host.id)!;
    assert.ok(firstMatchBedroom);
    const parsed1 = parseBedroomZone(firstMatchBedroom.bedroomId);
    assert.ok(parsed1);
    assert.equal(parsed1.roomId, room.id.replace(/:/g, '_'));
    assert.equal(parsed1.matchId, (room.matchId ?? '').replace(/:/g, '_'));
    assert.equal(parsed1.ownerId, host.id.replace(/:/g, '_'));

    // Restart to lobby & start a second match -> new match-scoped bedroom ID
    assert.equal(gm.restartToLobby(hostSession, baseTime + 5000).ok, true);
    room.phase = 'NIGHT_INTRO';
    mm.onPhaseTransition(room, baseTime + 6000);
    const secondMatchBedroom = mm.getBedroomAssignment(room.id, host.id)!;
    assert.notEqual(secondMatchBedroom.bedroomId, firstMatchBedroom.bedroomId);
    assert.equal(
      canViewerObserveActor(host.id, true, false, firstMatchBedroom.zone, {
        roomId: room.id,
        matchId: room.matchId,
      }),
      false,
      'Previous match bedroom ID must be rejected in new match'
    );
    gm.cleanupRoom(room.id);
  });

  test('Stage 7C (7–10): Strict bedroom privacy — players cannot view/enter other bedrooms, Display Mode & eliminated never enter, forged IDs rejected', async () => {
    const { gm, room, host, hostSession, baseTime } = create3DRoomWithBots(6);
    await gm.fillBotsToMin(hostSession);
    const guestJoin = gm.joinRoom({ roomCode: room.code, name: 'Bob', avatar: 'raven', now: baseTime });
    assert.equal(guestJoin.ok, true);
    const bob = guestJoin.ok ? guestJoin.player : null;
    assert.ok(bob);

    const mm = gm.getMovementManager();
    room.phase = 'NIGHT_INTRO';
    mm.onPhaseTransition(room, baseTime + 1000);

    const hostBedroom = mm.getBedroomAssignment(room.id, host.id)!;
    const bobBedroom = mm.getBedroomAssignment(room.id, bob.id)!;
    assert.notEqual(hostBedroom.bedroomId, bobBedroom.bedroomId);

    // Per-socket snapshot contains ONLY owner's own bedroom actor
    const hostSnap = gm.getMovementSnapshot(room, baseTime + 1000, { playerId: host.id, isDisplayMode: false })!;
    assert.equal(hostSnap.zone, hostBedroom.zone);
    assert.deepEqual(Object.keys(hostSnap.actors), [host.id]);

    const bobSnap = gm.getMovementSnapshot(room, baseTime + 1000, { playerId: bob.id, isDisplayMode: false })!;
    assert.equal(bobSnap.zone, bobBedroom.zone);
    assert.deepEqual(Object.keys(bobSnap.actors), [bob.id]);

    // Display Mode sees ZERO bedroom actors and stays in 'council'
    const displaySnap = gm.getMovementSnapshot(room, baseTime + 1000, { playerId: null, isDisplayMode: true })!;
    assert.equal(displaySnap.zone, 'council');
    assert.equal(Object.keys(displaySnap.actors).length, 0);

    // Direct bedroom request checks
    assert.equal(mm.requestBedroomAccess(room, host.id, hostBedroom.bedroomId, false).ok, true);
    assert.equal(mm.requestBedroomAccess(room, host.id, bobBedroom.bedroomId, false).ok, false);
    assert.equal(mm.requestBedroomAccess(room, null, hostBedroom.bedroomId, true).ok, false);
    assert.equal(
      mm.requestBedroomAccess(room, host.id, buildBedroomZoneId('other-room', 'm99', host.id), false).ok,
      false
    );
    assert.equal(mm.requestBedroomAccess(room, host.id, 'bedroom:a:b:c:d:e', false).ok, false);

    // Eliminated player cannot observe or enter any bedroom
    bob.isAlive = false;
    mm.onPhaseTransition(room, baseTime + 1500);
    assert.equal(mm.requestBedroomAccess(room, bob.id, bobBedroom.bedroomId, false).ok, false);
    const deadSnap = gm.getMovementSnapshot(room, baseTime + 1500, { playerId: bob.id, isDisplayMode: false })!;
    // Stage 7E-1 activated Ghost Realm for eliminated non-exiling participants
    assert.equal(deadSnap.zone, 'ghost_realm');
    assert.equal(
      Object.values(deadSnap.actors).every((a) => !isBedroomZone(a.zone)),
      true
    );

    // Filtered delta never leaks Bob's or Host's bedroom to the other
    const delta = mm.tickRoom(room, baseTime + 2000);
    if (delta) {
      const forHost = gm.filterMovementMessageForViewer(room, delta, host.id, false);
      if (forHost && forHost.type === 'movement:delta') {
        assert.equal(
          forHost.updates.every((u) => !isBedroomZone(u.zone) || u.id === host.id),
          true
        );
      }
      const forDisplay = gm.filterMovementMessageForViewer(room, delta, null, true);
      if (forDisplay && forDisplay.type === 'movement:delta') {
        assert.equal(
          forDisplay.updates.every((u) => !isBedroomZone(u.zone)),
          true
        );
      }
    }
    gm.cleanupRoom(room.id);
  });

  // === MOVEMENT & SLEEPING (Requirements 11–20) ===
  test('Stage 7C (11–16): NIGHT_INTRO enables private bedroom roaming for living humans & bots with strict wall/furniture collisions and pause/resume safety', async () => {
    const { gm, room, host, hostSession, baseTime } = create3DRoomWithBots(6);
    await gm.fillBotsToMin(hostSession);
    const mm = gm.getMovementManager();

    room.phase = 'NIGHT_INTRO';
    assert.equal(isMovementAllowedInPhase('NIGHT_INTRO'), true);
    assert.equal(getSceneZoneForPhase('NIGHT_INTRO', { isAlive: true, isDisplayMode: false }), 'bedroom');
    // Stage 7E-1 routes eliminated viewers into the dedicated Ghost Realm
    assert.equal(getSceneZoneForPhase('NIGHT_INTRO', { isAlive: false, isDisplayMode: false }), 'ghost_realm');
    assert.equal(getSceneZoneForPhase('NIGHT_INTRO', { isAlive: true, isDisplayMode: true }), 'council');
    assert.equal(getZoneForPhase('NIGHT_INTRO'), 'council');

    mm.onPhaseTransition(room, baseTime + 1000);
    const startHost = mm.getActorState(room.id, host.id)!;
    assert.equal(startHost.x, BEDROOM_SPAWN_POS.x);
    assert.equal(startHost.z, BEDROOM_SPAWN_POS.z);
    assert.equal(startHost.pose, 'standing');

    // Human walks west inside bedroom
    let now = baseTime + 1000;
    for (let i = 1; i <= 6; i++) {
      now += 250;
      const res = gm.submitMovementInput(hostSession, { type: 'movement:input', seq: i, dx: -1, dz: 0 }, now);
      assert.equal(res.ok, true);
      mm.tickRoom(room, now);
    }
    const movedHost = mm.getActorState(room.id, host.id)!;
    assert.ok(movedHost.x < startHost.x - 0.5, 'Human must move west inside own bedroom');
    assert.equal(isValidBedroomPosition(movedHost.x, movedHost.z), true);

    // Pushing aggressively past west wall/wardrobe/bed never escapes bounds or penetrates furniture
    const wallClamp = clampAndSlideBedroomStep(-3.2, 0.0, -99, 0.0);
    assert.equal(isValidBedroomPosition(wallClamp.x, wallClamp.z), true);
    assert.ok(wallClamp.x >= BEDROOM_WALKABLE_BOUNDS.minX);
    for (const obs of BEDROOM_OBSTACLES) {
      const cx = (obs.minX + obs.maxX) / 2;
      const cz = (obs.minZ + obs.maxZ) / 2;
      assert.equal(isValidBedroomPosition(cx, cz), false, `Obstacle ${obs.id} interior must be blocked`);
    }

    // Bots also roam inside their own bedroom during NIGHT_INTRO
    const bot = Array.from(room.players.values()).find((p) => p.isBot)!;
    const botDest = BEDROOM_ROAM_NODE_IDS.find((id) => id !== BEDROOM_SPAWN_POS.nodeId)!;
    assert.equal(mm.assignDestination(room, bot.id, botDest, now), true);
    for (let i = 0; i < 6; i++) {
      now += 400;
      mm.tickRoom(room, now);
    }
    const movedBot = mm.getActorState(room.id, bot.id)!;
    assert.equal(isValidBedroomPosition(movedBot.x, movedBot.z), true);
    assert.ok(
      Math.hypot(movedBot.x - BEDROOM_SPAWN_POS.x, movedBot.z - BEDROOM_SPAWN_POS.z) > 0.2,
      'Bot must move inside its bedroom during NIGHT_INTRO'
    );

    // Pause freezes both human & bot; resume never teleports
    room.pause.isPaused = true;
    mm.onPauseChanged(room, now);
    const frozenHost = mm.getActorState(room.id, host.id)!;
    const frozenBot = mm.getActorState(room.id, bot.id)!;
    assert.equal(
      gm.submitMovementInput(hostSession, { type: 'movement:input', seq: 99, dx: 1, dz: 0 }, now + 500).ok,
      false
    );
    assert.equal(mm.tickRoom(room, now + 5000), null);
    assert.deepEqual(
      { x: mm.getActorState(room.id, host.id)!.x, z: mm.getActorState(room.id, host.id)!.z },
      { x: frozenHost.x, z: frozenHost.z }
    );
    room.pause.isPaused = false;
    mm.onPauseChanged(room, now + 5000);
    mm.tickRoom(room, now + 5200);
    const resumedBot = mm.getActorState(room.id, bot.id)!;
    assert.ok(
      Math.hypot(resumedBot.x - frozenBot.x, resumedBot.z - frozenBot.z) < 1.0,
      'Resume step must stay bounded with zero teleport'
    );
    gm.cleanupRoom(room.id);
  });

  test('Stage 7C (17–20): NIGHT_ACTIONS puts every living participant into bed (sleeping pose, movement disabled, no clipping/floating, ChairRig isolated)', async () => {
    const { gm, room, host, hostSession, baseTime } = create3DRoomWithBots(6);
    await gm.fillBotsToMin(hostSession);
    const mm = gm.getMovementManager();

    room.phase = 'NIGHT_INTRO';
    mm.onPhaseTransition(room, baseTime + 1000);
    room.phase = 'NIGHT_ACTIONS';
    mm.onPhaseTransition(room, baseTime + 3000);

    for (const p of room.players.values()) {
      const actor = mm.getActorState(room.id, p.id)!;
      assert.equal(actor.pose, 'sleeping');
      assert.equal(actor.speed, 0);
      assert.equal(actor.nodeId, BEDROOM_BED_ANCHOR.nodeId);
      assert.equal(actor.x, BEDROOM_BED_ANCHOR.x);
      assert.equal(actor.z, BEDROOM_BED_ANCHOR.z);
    }

    // Human & bot movement disabled during NIGHT_ACTIONS
    assert.equal(
      gm.submitMovementInput(hostSession, { type: 'movement:input', seq: 1, dx: 1, dz: 0 }, baseTime + 3500).ok,
      false
    );
    const bot = Array.from(room.players.values()).find((p) => p.isBot)!;
    assert.equal(mm.validateDestination(room, bot.id, 'bedroom_center', baseTime + 3500).ok, false);

    // 3D character manager isolates ONLY local owner inside bedroom and aligns supine above mattress
    const mgr = new CouncilCharacterManager(false);
    const players = Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      seatIndex: p.seatIndex,
      isHost: p.isHost,
      isAlive: p.isAlive,
      isConnected: true,
      isReady: true,
    }));
    mgr.setLocalPlayerId(host.id);
    mgr.setActiveZone('bedroom');
    mgr.updatePlayers(players, 'NIGHT_ACTIONS', true);

    assert.equal(mgr.chairsRoot.visible, false, 'Council chairs must be hidden in bedroom');
    for (const rig of mgr.getAvatarRigs()) {
      assert.equal(
        rig.group.visible,
        rig.playerId === host.id,
        'Only local player avatar may be visible in bedroom'
      );
    }
    const snap = gm.getMovementSnapshot(room, baseTime + 3500, { playerId: host.id, isDisplayMode: false })!;
    mgr.applyMovementMessage(snap, true);
    const hostRig = mgr.getAvatarRigs().find((r) => r.playerId === host.id)!;
    assert.equal(hostRig.pose, 'sleeping');
    assert.ok(hostRig.group.position.y >= BED_MATTRESS_TOP_Y, 'Sleeping avatar must rest on top of mattress');
    assert.ok(Math.abs(hostRig.group.rotation.x + Math.PI / 2) < 0.01, 'Sleeping avatar must lie supine with head toward north pillow');
    mgr.dispose();

    // Reusable procedural bedroom builds cleanly & disposes safely
    const bedScene = buildProceduralPrivateBedroom({ shadowsEnabled: false, shadowMapSize: 512 });
    assert.equal(bedScene.root.name, 'ProceduralPrivateBedroom');
    assert.ok(bedScene.flames.length >= 3);
    gm.cleanupRoom(room.id);
  });

  // === FINAL 10-SECOND CUTOFF (Requirements 21–33) ===
  test('Stage 7C (21–33): 3D Night Actions enforce authoritative final 10-second cutoff for humans & bots while preserving pre-cutoff actions, idempotency, Skip, and Dawn resolution', async () => {
    const { gm, room, hostSession, baseTime } = create3DRoomWithBots(6);
    await gm.fillBotsToMin(hostSession);
    advanceToNightActions(gm, room, hostSession, baseTime);

    // Move to Night 2 so Assassin & Crew abilities are all active (Night 1 Truce still respected separately)
    room.dayNumber = 2;
    const deadlineAt = room.phaseStartedAt + 30_000;
    room.phaseDeadlineAt = deadlineAt;
    const cutoffAt = deadlineAt - NIGHT_ACTION_CUTOFF_MS;

    const assassinEntry = Array.from(room.roles.entries()).find(([, r]) => r.roleId === 'assassin')!;
    const assassin = room.players.get(assassinEntry[0])!;
    const doctorEntry = Array.from(room.roles.entries()).find(([, r]) => r.roleId === 'doctor')!;
    const doctor = room.players.get(doctorEntry[0])!;
    const crewTarget = Array.from(room.players.values()).find(
      (p) => room.roles.get(p.id)?.roleId === 'crew_member'
    )!;
    const detEntry = Array.from(room.roles.entries()).find(([, r]) => r.roleId === 'detective')!;
    const detective = room.players.get(detEntry[0])!;

    room.nightQueue = [
      { actorId: assassin.id, actionType: 'role_ability', priority: 10, promptId: 'prm-assn' },
      { actorId: doctor.id, actionType: 'role_ability', priority: 20, promptId: 'prm-doc' },
      { actorId: detective.id, actionType: 'role_ability', priority: 30, promptId: 'prm-det' },
    ];
    room.nightActions = [];
    room.nightSkippedPromptIds = new Set();

    // 22. Pre-cutoff valid submission succeeds and survives cutoff
    const preRes = gm.submitNightAction(
      { room, player: assassin, isDisplayMode: false },
      { promptId: 'prm-assn', targetId: crewTarget.id, skip: false, idempotencyKey: 'idem-assn-1' },
      cutoffAt - 1
    );
    assert.equal(preRes.ok, true);

    // 27. Skip allowed before cutoff
    const preSkip = gm.submitNightAction(
      { room, player: doctor, isDisplayMode: false },
      { promptId: 'prm-doc', targetId: null, skip: true },
      cutoffAt - 500
    );
    assert.equal(preSkip.ok, true);

    // 21 & 26. Exact cutoff and inside final 10s strictly reject NEW submissions & Skip (HTTP 408)
    const atCutoff = gm.submitNightAction(
      { room, player: detective, isDisplayMode: false },
      { promptId: 'prm-det', targetId: crewTarget.id, skip: false },
      cutoffAt
    );
    assert.equal(atCutoff.ok, false);
    if (!atCutoff.ok) assert.equal(atCutoff.status, 408);

    const lateSkip = gm.submitNightAction(
      { room, player: detective, isDisplayMode: false },
      { promptId: 'prm-det', targetId: null, skip: true },
      cutoffAt + 2000
    );
    assert.equal(lateSkip.ok, false);
    if (!lateSkip.ok) assert.equal(lateSkip.status, 408);

    // 24. Accepted pre-cutoff idempotency retry succeeds without altering choice or reopening window
    const retryRes = gm.submitNightAction(
      { room, player: assassin, isDisplayMode: false },
      { promptId: 'prm-assn', targetId: crewTarget.id, skip: false, idempotencyKey: 'idem-assn-1' },
      cutoffAt + 3000
    );
    assert.equal(retryRes.ok, true);

    // 25. Unauthorized/Display Mode rejected even before cutoff
    assert.equal(
      gm.submitNightAction(
        { room, player: null, isDisplayMode: true },
        { promptId: 'prm-det', targetId: crewTarget.id, skip: false },
        cutoffAt - 5000
      ).ok,
      false
    );

    // 26. Bots obey identical cutoff (never submit at or after cutoffAt)
    detective.isBot = true;
    const actionsBeforeBotTick = room.nightActions.length;
    gm.processBots(room, cutoffAt);
    gm.processBots(room, cutoffAt + 4000);
    assert.equal(room.nightActions.length, actionsBeforeBotTick, 'Bots must obey the final 10s cutoff');

    // 28. Unsubmitted player treated as skipped at dawn; accepted pre-cutoff action resolves normally
    gm.tick(deadlineAt);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(crewTarget.isAlive, false, 'Pre-cutoff Assassin kill must resolve at dawn');
    assert.ok(crewTarget.revealedRole, 'Role reveal after kill must be preserved');
    gm.cleanupRoom(room.id);
  });

  // === SKILL CARD ANIMATIONS & CUTOFF UI (Requirements 34–38) ===
  test('Stage 7C (34–38): 3D SkillDeck locks cards during final 10s cutoff while default 2D mode remains unchanged', () => {
    const baseState: ClientGameState = {
      roomId: 'room-ui',
      roomCode: 'ABCD',
      phase: 'NIGHT_ACTIONS',
      dayNumber: 2,
      revision: 1,
      serverTime: 25_000,
      phaseStartedAt: 5_000,
      phaseDeadlineAt: 35_000,
      isDisplayMode: false,
      settings: {
        preset: 6,
        minPlayers: 6,
        maxPlayers: 6,
        roleCounts: { assassin: 1, doctor: 1, detective: 1, crew_member: 3 },
        enabledRoles: ['assassin', 'doctor', 'detective', 'crew_member'],
        roleRevealDurationSec: 5,
        nightActionDurationSec: 30,
        discussionDurationSec: 120,
        votingDurationSec: 60,
        morningDurationSec: 8,
        nightIntroDurationSec: 5,
        executionDurationSec: 8,
        allowInstinctCards: true,
        revealRoleOnElimination: true,
        tieEliminatesNobody: true,
        allowLateJoin: false,
        imposterChatEnabled: true,
        audioEnabled: true,
        soundEffectsEnabled: true,
        captionsEnabled: true,
        narratorTextSpeed: 'normal',
        gameMode: '3d',
      },
      pause: {
        isPaused: false,
        pausedByPlayerId: null,
        pausedByName: null,
        pausedAt: null,
        pausedFromPhase: null,
        pausedRemainingMs: null,
        pauseVersion: 0,
        canResume: false,
        initiatorConnected: false,
      },
      players: [],
      self: {
        id: 'p1',
        name: 'Host',
        avatar: 'lantern',
        seatIndex: 0,
        isHost: true,
        isAlive: true,
        isConnected: true,
        isReady: true,
        joinedAt: 1000,
      },
      privateRole: {
        roleId: 'doctor',
        roleName: ROLE_REGISTRY.doctor.name,
        faction: 'crew',
        description: ROLE_REGISTRY.doctor.description,
        abilityName: ROLE_REGISTRY.doctor.abilityName,
        abilityDescription: ROLE_REGISTRY.doctor.description,
        winCondition: ROLE_REGISTRY.doctor.winCondition,
        specialInstructions: ROLE_REGISTRY.doctor.specialInstructions,
      },
      activePrompt: {
        promptId: 'prm-1',
        nightNumber: 2,
        title: 'Save a Guest',
        instruction: 'Choose someone to protect.',
        actionType: 'role_ability',
        requiresTarget: true,
        allowsSkip: true,
        eligibleTargets: [],
        deadlineAt: 35_000,
        submitted: false,
      },
      voteStatus: null,
      narrator: {
        id: 'n1',
        type: 'phase_change',
        title: 'Night',
        lines: ['Night'],
        scene: 'manor_night',
        timestamp: 1,
        phase: 'NIGHT_ACTIONS',
        dayNumber: 2,
      },
      narratorHistory: [],
      privateEvents: [],
      allowedChatChannels: ['public'],
      chat: { lobby: [], public: [], imposter: [], ghost: [] },
      victory: null,
      hasNightActionPending: true,
    };

    // Active window (default / 2D behavior): interactive cards enabled
    const activeCards = buildSkillDeckCards(baseState, { armedCardKey: null });
    assert.equal(activeCards.find((c) => c.kind === 'primary')?.disabled, false);
    assert.equal(activeCards.find((c) => c.kind === 'skip')?.disabled, false);

    // Final 10s cutoff (3D behavior): active & skip cards greyed out and disabled
    const closedCards = buildSkillDeckCards(baseState, { armedCardKey: 'night:prm-1', submissionClosed: true });
    assert.equal(closedCards.find((c) => c.kind === 'primary')?.disabled, true);
    assert.equal(closedCards.find((c) => c.kind === 'primary')?.tone, 'muted');
    assert.equal(closedCards.find((c) => c.kind === 'primary')?.badgeText, 'Closed');
    assert.equal(closedCards.find((c) => c.kind === 'skip')?.disabled, true);
  });

  // === REGRESSION & 2D ISOLATION (Requirements 39–44) ===
  test('Stage 7C (39–44): Repeated night cycles stay leak-free, 2D pages never import 3D bedroom/animation code, and zero blur filters appear in 3D overlays', () => {
    // 2D pages untouched
    const game2d = fs.readFileSync(path.resolve('src/pages/GamePage.tsx'), 'utf8');
    const lobby2d = fs.readFileSync(path.resolve('src/pages/LobbyPage.tsx'), 'utf8');
    for (const forbidden of ['proceduralBedroom', 'NightSkillCardFlight', 'BEDROOM_OBSTACLES', 'submissionCutoffMs']) {
      assert.equal(game2d.includes(forbidden), false, `GamePage.tsx must not reference ${forbidden}`);
      assert.equal(lobby2d.includes(forbidden), false, `LobbyPage.tsx must not reference ${forbidden}`);
    }

    // Zero backdrop-blur / blur filter in new 3D overlay
    const flightSrc = fs.readFileSync(path.resolve('src/components/three/NightSkillCardFlight.tsx'), 'utf8');
    assert.equal(flightSrc.includes('backdrop-blur'), false);
    assert.equal(flightSrc.includes('backdropFilter'), false);

    // Repeated night cycles keep exact actor count (zero duplicate bedrooms/actors)
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Solo',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
      now: 10_000,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    const mm = gm.getMovementManager();
    const cyclePhases: GamePhase[] = [
      'NIGHT_INTRO',
      'NIGHT_ACTIONS',
      'MORNING_ANNOUNCEMENT',
      'DISCUSSION',
      'NIGHT_INTRO',
      'NIGHT_ACTIONS',
    ];
    let t = 10_000;
    for (const phase of cyclePhases) {
      room.phase = phase;
      t += 1000;
      mm.onPhaseTransition(room, t);
      assert.equal(mm.getAllBedroomAssignments(room.id).length, 1);
    }
    assert.equal(hostSession.room.id, room.id);
    gm.cleanupRoom(room.id);
  });
}
