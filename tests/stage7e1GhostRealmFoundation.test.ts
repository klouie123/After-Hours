import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import { SupabasePersistenceStore } from '../server/persistence/supabaseStore.ts';
import { createDefaultSettings, ROLE_REGISTRY } from '../game/roles/roleRegistry.ts';
import {
  EXILE_CINEMATIC_MS,
  GHOST_REALM_OBSTACLES,
  GHOST_REALM_WALKABLE_BOUNDS,
  GHOST_REALM_WAYPOINTS,
  VOTING_RESULTS_REVEAL_MS,
  buildBedroomZoneId,
  canViewerObserveActor,
  clampAndSlideGhostRealmStep,
  computeGhostSpawnPosition,
  getSceneZoneForPhase,
  isValidGhostRealmPosition,
} from '../shared/manorMovement.ts';
import type { AvatarId, ClientGameState, PublicPlayer } from '../shared/types.ts';
import { mergeMovementMessageIntoSnapshot } from '../src/services/movementCache.ts';
import { buildProceduralGhostRealm } from '../src/3d/proceduralGhostRealm.ts';
import { CouncilCharacterManager } from '../src/3d/councilCharacters.ts';
import { ManorEngine, type ManorRendererLike } from '../src/3d/manorEngine.ts';
import { buildPublicManorSceneInput } from '../src/3d/sceneInput.ts';
import { resolveZoneLightingPreset } from '../src/3d/lightingChoreography.ts';
import { Game3DPage } from '../src/pages/Game3DPage.tsx';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

const AVATARS: AvatarId[] = [
  'lantern',
  'mask',
  'raven',
  'hourglass',
  'key',
  'quill',
  'mirror',
  'crown',
  'rose',
  'compass',
  'chalice',
  'candle',
  'moth',
  'dagger',
  'moon',
  'chess',
  'owl',
  'pocketwatch',
  'spectacles',
  'seal',
];

function makeRendererHarness(width = 1280, height = 720) {
  const children: unknown[] = [];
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
    appendChild: (node: unknown) => {
      children.push(node);
      return node;
    },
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

function createRoomWithPlayers(options: {
  gameMode: '2d' | '3d';
  preset?: 6 | 10 | 20;
  humanNames?: string[];
  baseTime?: number;
}) {
  const store = new InMemoryPersistenceStore();
  const gm = new AfterHoursGameManager(store);
  const baseTime = options.baseTime ?? 2_000_000;
  const { room, host, sessionToken: hostToken } = gm.createRoom({
    hostName: 'Host',
    hostAvatar: 'lantern',
    preset: options.preset ?? 6,
    gameMode: options.gameMode,
    now: baseTime,
  });
  room.settings.roleCounts = { assassin: 1, doctor: 1, detective: 1, crew_member: 3 };
  room.settings.enabledRoles = ['assassin', 'doctor', 'detective', 'crew_member'];
  const hostSession = gm.authenticateToken(room.code, hostToken)!;
  const joined: Array<{
    player: Extract<ReturnType<AfterHoursGameManager['joinRoom']>, { ok: true }>['player'];
    token: string;
    session: NonNullable<ReturnType<AfterHoursGameManager['authenticateToken']>>;
  }> = [];

  for (let i = 0; i < (options.humanNames ?? []).length; i++) {
    const res = gm.joinRoom({
      roomCode: room.code,
      name: options.humanNames![i],
      avatar: AVATARS[(i + 1) % AVATARS.length],
      now: baseTime + 10 + i,
    });
    if (!res.ok) throw new Error(res.error);
    const session = gm.authenticateToken(room.code, res.sessionToken)!;
    joined.push({ player: res.player, token: res.sessionToken, session });
  }

  return { gm, store, room, host, hostToken, hostSession, joined, baseTime };
}

function advanceThroughNightToDawn(
  gm: AfterHoursGameManager,
  room: ReturnType<AfterHoursGameManager['createRoom']>['room'],
  hostSession: NonNullable<ReturnType<AfterHoursGameManager['authenticateToken']>>,
  baseTime: number
) {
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
}

function forceDeterministicNightKill(
  gm: AfterHoursGameManager,
  room: ReturnType<AfterHoursGameManager['createRoom']>['room'],
  victimId: string
): void {
  let killerEntry = Array.from(room.roles.values()).find((r) => ROLE_REGISTRY[r.roleId].faction === 'imposter')!;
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
    const swapQueue = room.nightQueue.find((q) => q.actorId === swapTarget.playerId && q !== killerQueue);
    if (swapQueue) swapQueue.actorId = victimId;
    killerEntry = swapRole;
  }
  const actualKiller = Array.from(room.roles.values()).find((r) => ROLE_REGISTRY[r.roleId].faction === 'imposter')!;
  let killerPrompt = room.nightQueue.find((q) => q.actorId === actualKiller.playerId && q.actionType === 'role_ability');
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
  assert.equal(submitRes.ok, true, `Expected deterministic night kill submission to succeed`);
  // Prevent bot Doctor from randomly saving the test victim
  const doctorIds = new Set(
    Array.from(room.roles.values())
      .filter((r) => r.roleId === 'doctor')
      .map((r) => r.playerId)
  );
  room.nightActions = room.nightActions.filter((a) => !doctorIds.has(a.actorId) || a.targetId !== victimId);
}

function makeScenePlayers(count: number, deadIds: Set<string> = new Set()): PublicPlayer[] {
  return Array.from({ length: count }, (_, idx) => {
    const id = `p-${idx + 1}`;
    const alive = !deadIds.has(id);
    return {
      id,
      name: `Guest ${idx + 1}`,
      avatar: AVATARS[idx % AVATARS.length],
      isHost: idx === 0,
      isReady: true,
      isAlive: alive,
      isConnected: true,
      seatIndex: idx,
      joinedAt: 100 + idx,
      revealedRole: alive ? undefined : 'detective',
      revealedFaction: alive ? undefined : 'crew',
    };
  });
}

function makeGhostClientState(overrides: Partial<ClientGameState> = {}): ClientGameState {
  const players = overrides.players ?? makeScenePlayers(6, new Set(['p-2']));
  return {
    roomCode: 'GHO7E1',
    roomId: 'room-ghost-7e1',
    phase: 'DISCUSSION',
    dayNumber: 1,
    revision: 14,
    serverTime: 2_000_000,
    phaseStartedAt: 1_990_000,
    phaseDeadlineAt: 2_050_000,
    isDisplayMode: false,
    settings: createDefaultSettings(6, { gameMode: '3d' }),
    players,
    self: players[1],
    pause: {
      isPaused: false,
      pausedAt: null,
      pausedByPlayerId: null,
      pausedByName: null,
      pausedFromPhase: null,
      pausedRemainingMs: null,
      pauseVersion: 0,
      canResume: false,
      initiatorConnected: false,
    },
    narrator: {
      id: 'nar-ghost-7e1',
      type: 'phase_change',
      dayNumber: 1,
      phase: 'DISCUSSION',
      title: 'Council Discussion',
      lines: ['The manor murmurs behind closed shutters.'],
      scene: 'voting_hall',
      timestamp: 1_990_000,
    },
    narratorHistory: [],
    privateRole: {
      roleId: 'detective',
      roleName: 'Detective',
      faction: 'crew',
      description: 'Investigate one guest each night.',
      abilityName: 'Case File',
      abilityDescription: 'Inspect one guest.',
      winCondition: 'Identify all Imposters.',
      specialInstructions: 'Keep your findings sharp.',
    },
    activePrompt: null,
    privateEvents: [],
    voteStatus: null,
    judgment: null,
    allowedChatChannels: ['ghost'],
    chat: {
      lobby: [],
      public: [],
      imposter: [],
      ghost: [
        {
          id: 'gm-1',
          channel: 'ghost',
          senderId: 'p-2',
          senderName: 'Guest 2',
          senderAvatar: 'mask',
          body: 'Quiet beyond the veil.',
          timestamp: 1_995_000,
          isSystem: false,
        },
      ],
    },
    victory: null,
    hasNightActionPending: false,
    isQaBotMatch: false,
    ...overrides,
  };
}

export function registerStage7e1GhostRealmFoundationTests(test: TestFn): void {
  test('Stage 7E-1 (Isolation Matrix): bidirectional zone privacy blocks living/Display/unauth from Ghost Realm and blocks Ghosts from living zones', async () => {
    const scopeActive = { roomId: 'r1', matchId: 'm1', phase: 'DISCUSSION' as const, isViewerCurrentlyExiling: false };
    const bobBedroom = buildBedroomZoneId('r1', 'm1', 'bob');

    // Unauthenticated viewer observes NOTHING
    assert.equal(canViewerObserveActor(null, true, false, 'foyer', scopeActive), false);
    assert.equal(canViewerObserveActor(null, false, false, 'ghost_realm', scopeActive), false);

    // Living viewer observes living public zones & own bedroom, NEVER Ghost Realm or others' bedrooms
    assert.equal(canViewerObserveActor('alice', true, false, 'foyer', scopeActive), true);
    assert.equal(canViewerObserveActor('alice', true, false, 'council', scopeActive), true);
    assert.equal(canViewerObserveActor('alice', true, false, 'ghost_realm', scopeActive), false);
    assert.equal(canViewerObserveActor('alice', true, false, bobBedroom, scopeActive), false);
    assert.equal(canViewerObserveActor('alice', true, false, buildBedroomZoneId('r1', 'm1', 'alice'), scopeActive), true);

    // Display Mode observes foyer/council only, NEVER Ghost Realm or bedrooms
    assert.equal(canViewerObserveActor(null, false, true, 'foyer', scopeActive), true);
    assert.equal(canViewerObserveActor(null, false, true, 'council', scopeActive), true);
    assert.equal(canViewerObserveActor(null, false, true, 'ghost_realm', scopeActive), false);
    assert.equal(canViewerObserveActor(null, false, true, bobBedroom, scopeActive), false);

    // Eliminated Ghost observes ONLY Ghost Realm (NEVER foyer, council, or bedrooms)
    assert.equal(canViewerObserveActor('bob', false, false, 'ghost_realm', scopeActive), true);
    assert.equal(canViewerObserveActor('bob', false, false, 'foyer', scopeActive), false);
    assert.equal(canViewerObserveActor('bob', false, false, 'council', scopeActive), false);
    assert.equal(canViewerObserveActor('bob', false, false, bobBedroom, scopeActive), false);

    // Actively exiling ghost during Stage 7D temporarily observes public exile path ONLY, not Ghost Realm yet
    const exileScope = { roomId: 'r1', matchId: 'm1', phase: 'EXECUTION' as const, isViewerCurrentlyExiling: true };
    assert.equal(canViewerObserveActor('bob', false, false, 'foyer', exileScope), true);
    assert.equal(canViewerObserveActor('bob', false, false, 'council', exileScope), true);
    assert.equal(canViewerObserveActor('bob', false, false, 'ghost_realm', exileScope), false);

    // Live MovementManager + client cache quarantine check
    const { gm, room, host, hostSession, joined, baseTime } = createRoomWithPlayers({
      gameMode: '3d',
      preset: 6,
      humanNames: ['Bob'],
    });
    const bob = joined[0].player;
    await gm.fillBotsToMin(hostSession);
    advanceThroughNightToDawn(gm, room, hostSession, baseTime);

    // Force deterministic night kill of Bob so Bob transitions at Dawn
    forceDeterministicNightKill(gm, room, bob.id);
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(bob.isAlive, false);

    const mm = gm.getMovementManager();
    const hostSnap = gm.getMovementSnapshot(room, room.phaseStartedAt + 50, { playerId: host.id, isDisplayMode: false })!;
    const bobSnap = gm.getMovementSnapshot(room, room.phaseStartedAt + 50, { playerId: bob.id, isDisplayMode: false })!;
    const displaySnap = gm.getMovementSnapshot(room, room.phaseStartedAt + 50, { playerId: null, isDisplayMode: true })!;
    const unauthFiltered = gm.filterMovementMessageForViewer(room, hostSnap, null, false);

    assert.equal(unauthFiltered, null);
    assert.equal(hostSnap.zone, 'foyer');
    assert.equal(Object.values(hostSnap.actors).every((a) => a.zone === 'foyer' && a.id !== bob.id), true);
    assert.equal(displaySnap.zone, 'foyer');
    assert.equal(Object.values(displaySnap.actors).every((a) => a.zone === 'foyer' && a.id !== bob.id), true);
    assert.equal(bobSnap.zone, 'ghost_realm');
    assert.deepEqual(Object.keys(bobSnap.actors), [bob.id]);

    // Dead ghost cannot request or enter any bedroom
    assert.equal(mm.requestBedroomAccess(room, bob.id, buildBedroomZoneId(room.id, room.matchId ?? 'm1', bob.id), false).ok, false);

    // Client delta cache strictly quarantines cross-zone updates
    const taintedCache = mergeMovementMessageIntoSnapshot(hostSnap, {
      type: 'movement:delta',
      roomId: room.id,
      ts: room.phaseStartedAt + 100,
      updates: [{ ...bobSnap.actors[bob.id], id: bob.id, zone: 'ghost_realm' }],
    });
    assert.equal(taintedCache?.actors[bob.id], undefined);

    const ghostCacheWithLeak = mergeMovementMessageIntoSnapshot(bobSnap, {
      type: 'movement:delta',
      roomId: room.id,
      ts: room.phaseStartedAt + 100,
      updates: [{ ...hostSnap.actors[host.id], id: host.id, zone: 'foyer' }],
    });
    assert.equal(ghostCacheWithLeak?.actors[host.id], undefined);
    gm.cleanupRoom(room.id);
  });

  test('Stage 7E-1 (Lifecycle & Stage 7D Preservation): voted victim completes full 5s reveal + 10s exile walk before entering Ghost Realm; existing ghosts stay isolated during Exile', async () => {
    const { gm, room, host, hostSession, joined, baseTime } = createRoomWithPlayers({
      gameMode: '3d',
      preset: 6,
      humanNames: ['Bob', 'Carol'],
    });
    const bob = joined[0].player;
    const carol = joined[1].player;
    await gm.fillBotsToMin(hostSession);
    advanceThroughNightToDawn(gm, room, hostSession, baseTime);

    // Night kill Carol first so Carol enters Ghost Realm at Dawn
    forceDeterministicNightKill(gm, room, carol.id);
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(carol.isAlive, false);
    assert.equal(gm.getMovementManager().getActorState(room.id, carol.id)?.zone, 'ghost_realm');

    // Move to DISCUSSION -> VOTING and vote out Bob
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'DISCUSSION');
    assert.equal(gm.requestAdvance(hostSession, room.phaseStartedAt + 100).ok, true);
    assert.equal(room.phase, 'VOTING');

    for (const p of room.players.values()) {
      if (!p.isAlive || p.isBot) continue;
      const target = p.id === bob.id ? null : bob.id;
      gm.submitVote({ room, player: p, isDisplayMode: false }, target, room.phaseStartedAt + 200);
    }
    // Cast bot votes on Bob so Bob achieves decisive majority without waiting on any other candidate
    for (const p of room.players.values()) {
      if (p.isAlive && p.isBot && !room.votes.has(p.id)) {
        gm.submitVote({ room, player: p, isDisplayMode: false }, bob.id, room.phaseStartedAt + 250);
      }
    }

    assert.equal(room.phase, 'EXECUTION');
    assert.equal(bob.isAlive, false);
    assert.ok(bob.revealedRole, 'Role reveal on voting elimination must remain preserved');
    assert.equal(room.judgment?.exilePlayerId, bob.id);
    assert.equal(room.phaseDeadlineAt! - room.phaseStartedAt, VOTING_RESULTS_REVEAL_MS + EXILE_CINEMATIC_MS);

    // During EXECUTION: Bob stays in public exile zones (council -> foyer), NOT Ghost Realm yet
    const midExileTime = room.judgment!.exileStartsAt! + 6_000;
    gm.tick(midExileTime);
    assert.equal(room.phase, 'EXECUTION');
    const bobDuringExile = gm.getMovementManager().getActorState(room.id, bob.id)!;
    assert.notEqual(bobDuringExile.zone, 'ghost_realm');

    // Bob's scene zone during self-exile is 'council' while Carol's (prior ghost) remains 'ghost_realm'
    assert.equal(
      getSceneZoneForPhase('EXECUTION', { isAlive: false, isDisplayMode: false, isActiveExileParticipant: true }),
      'council'
    );
    assert.equal(
      getSceneZoneForPhase('EXECUTION', { isAlive: false, isDisplayMode: false, isActiveExileParticipant: false }),
      'ghost_realm'
    );
    const carolSnapDuringExile = gm.getMovementSnapshot(room, midExileTime, { playerId: carol.id, isDisplayMode: false })!;
    assert.equal(carolSnapDuringExile.zone, 'ghost_realm');
    assert.equal(carolSnapDuringExile.actors[bob.id], undefined);
    assert.equal(carolSnapDuringExile.actors[host.id], undefined);

    // Wait for full 15s JUDGMENT to complete -> VICTORY_CHECK -> NIGHT_INTRO -> Bob transitions into Ghost Realm!
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.notEqual(room.phase, 'EXECUTION');
    if (room.phase !== 'GAME_OVER') {
      assert.equal(room.phase, 'NIGHT_INTRO');
      const bobAfterExile = gm.getMovementManager().getActorState(room.id, bob.id)!;
      const carolAfterExile = gm.getMovementManager().getActorState(room.id, carol.id)!;
      assert.equal(bobAfterExile.zone, 'ghost_realm');
      assert.equal(carolAfterExile.zone, 'ghost_realm');
      assert.equal(isValidGhostRealmPosition(bobAfterExile.x, bobAfterExile.z), true);

      const ghostSnap = gm.getMovementSnapshot(room, room.phaseStartedAt + 50, { playerId: bob.id, isDisplayMode: false })!;
      assert.equal(ghostSnap.zone, 'ghost_realm');
      assert.equal(Boolean(ghostSnap.actors[bob.id]), true);
      assert.equal(Boolean(ghostSnap.actors[carol.id]), true);
      assert.equal(ghostSnap.actors[host.id], undefined);
    }

    // Restarting to LOBBY clears Ghost Realm membership cleanly
    assert.equal(gm.restartToLobby(hostSession, room.phaseStartedAt + 1000).ok, true);
    assert.equal(room.phase, 'LOBBY');
    assert.equal(room.ghostEnteredPlayerIds?.size ?? 0, 0);
    assert.equal(gm.getMovementManager().getActorState(room.id, bob.id)?.zone, 'foyer');
    assert.equal(gm.getMovementManager().getActorState(room.id, carol.id)?.zone, 'foyer');
    gm.cleanupRoom(room.id);
  });

  test('Stage 7E-1 (Geometry, Human/Bot Movement, Pause Freeze & Spectral Avatars): Cloister bounds, uniform spectral cloak (no role cues), <=4 lights & zero 7E-2 tasks', async () => {
    // 1. All shared waypoints & 20 spawn slots pass collision validation
    for (const wp of GHOST_REALM_WAYPOINTS) {
      assert.equal(isValidGhostRealmPosition(wp.x, wp.z), true, `Waypoint ${wp.id} must be walkable`);
    }
    for (let slot = 0; slot < 20; slot++) {
      const sp = computeGhostSpawnPosition(slot, 20);
      assert.equal(isValidGhostRealmPosition(sp.x, sp.z), true, `Spawn slot ${slot} must be valid`);
    }
    for (const obs of GHOST_REALM_OBSTACLES) {
      const cx = (obs.minX + obs.maxX) / 2;
      const cz = (obs.minZ + obs.maxZ) / 2;
      assert.equal(isValidGhostRealmPosition(cx, cz), false, `Obstacle ${obs.id} must reject collision`);
    }
    const clamped = clampAndSlideGhostRealmStep(0, 3.15, 999, -999);
    assert.equal(isValidGhostRealmPosition(clamped.x, clamped.z), true);
    assert.ok(clamped.x <= GHOST_REALM_WALKABLE_BOUNDS.maxX);
    assert.ok(clamped.z >= GHOST_REALM_WALKABLE_BOUNDS.minZ);

    // 2. Human ghost movement + bot ghost roaming + pause freeze without teleport
    const { gm, room, hostSession, joined, baseTime } = createRoomWithPlayers({
      gameMode: '3d',
      preset: 6,
      humanNames: ['Bob'],
    });
    const bob = joined[0].player;
    const bobSession = joined[0].session;
    await gm.fillBotsToMin(hostSession);
    advanceThroughNightToDawn(gm, room, hostSession, baseTime);

    const anyBot = Array.from(room.players.values()).find((p) => p.isBot)!;
    // Eliminate Bob and one bot for Ghost Realm testing (avoid ending match by keeping another living crew + killer)
    bob.isAlive = false;
    anyBot.isAlive = false;
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');

    const mm = gm.getMovementManager();
    const bobStart = mm.getActorState(room.id, bob.id)!;
    assert.equal(bobStart.zone, 'ghost_realm');
    assert.equal(mm.getActorState(room.id, anyBot.id)?.zone, 'ghost_realm');

    // Walk human ghost west/north across Discussion/Night too (unrestricted ghost movement while unpaused)
    let now = room.phaseStartedAt + 50;
    for (let i = 1; i <= 5; i++) {
      now += 200;
      const moveRes = gm.submitMovementInput(bobSession, { type: 'movement:input', seq: i, dx: -1, dz: 0.4 }, now);
      assert.equal(moveRes.ok, true);
      mm.tickRoom(room, now);
    }
    const bobMoved = mm.getActorState(room.id, bob.id)!;
    assert.ok(bobMoved.x < bobStart.x - 0.35, 'Human ghost should glide inside Ghost Realm');
    assert.equal(isValidGhostRealmPosition(bobMoved.x, bobMoved.z), true);

    // Tick bot ghost so it moves inside Ghost Realm bounds
    for (let i = 0; i < 16; i++) {
      now += 250;
      mm.tickRoom(room, now);
    }
    const botGhostMid = mm.getActorState(room.id, anyBot.id)!;
    assert.equal(botGhostMid.zone, 'ghost_realm');
    assert.equal(isValidGhostRealmPosition(botGhostMid.x, botGhostMid.z), true);

    // Pause freezes both human & bot ghosts and rejects human input cleanly
    assert.equal(gm.pauseGame(hostSession, { now }).ok, true);
    const rejectedDuringPause = gm.submitMovementInput(bobSession, { type: 'movement:input', seq: 99, dx: 1, dz: 0 }, now + 100);
    assert.equal(rejectedDuringPause.ok, false);
    mm.tickRoom(room, now + 5000);
    const bobPaused = mm.getActorState(room.id, bob.id)!;
    const botPaused = mm.getActorState(room.id, anyBot.id)!;
    assert.equal(bobPaused.speed, 0);
    assert.equal(botPaused.x, botGhostMid.x);
    assert.equal(botPaused.z, botGhostMid.z);

    // Resume preserves continuity without teleporting
    assert.equal(gm.resumeGame(hostSession, { now: now + 5500 }).ok, true);
    mm.tickRoom(room, now + 5600);
    const botResumed = mm.getActorState(room.id, anyBot.id)!;
    assert.ok(Math.hypot(botResumed.x - botPaused.x, botResumed.z - botPaused.z) < 0.6);

    // 3. ProceduralGhostRealm lighting budget & zero Stage 7E-2 evidence tasks
    const realm = buildProceduralGhostRealm({ shadowsEnabled: false, shadowMapSize: 512 });
    let lightCount = 0;
    let evidenceObjects = 0;
    realm.root.traverse((obj) => {
      if ((obj as THREE.Light).isLight) lightCount += 1;
      if (/evidence|shrine|clue|task/i.test(obj.name)) evidenceObjects += 1;
    });
    assert.ok(lightCount >= 2 && lightCount <= 4, `Expected 2-4 Ghost Realm lights, got ${lightCount}`);
    assert.equal(evidenceObjects, 0, 'Stage 7E-1 must contain zero Stage 7E-2 evidence shrines/tasks');
    const ghostLighting = resolveZoneLightingPreset('ghost_realm', 'DISCUSSION', false);
    assert.ok(ghostLighting.fogDensity > 0);

    // 4. Uniform neutral translucent spectral materials across factions (zero role/cloak cues) + reduced-motion static hover + clean dispose
    const cm = new CouncilCharacterManager(false);
    const scenePlayers = makeScenePlayers(6, new Set(['p-2', 'p-3', 'p-4']));
    // Mark different revealed roles/factions to guarantee zero visual coupling in spectral materials
    scenePlayers[1].revealedRole = 'assassin';
    scenePlayers[1].revealedFaction = 'imposter';
    scenePlayers[2].revealedRole = 'detective';
    scenePlayers[2].revealedFaction = 'crew';
    scenePlayers[3].revealedRole = 'executioner';
    scenePlayers[3].revealedFaction = 'independent';

    cm.updatePlayers(scenePlayers, 'DISCUSSION', false);
    cm.setActiveZone('ghost_realm');
    cm.animateIdle(1.0, false, false);

    const rigImp = cm.getAvatarRigs().find((r) => r.playerId === 'p-2')!;
    const rigCrew = cm.getAvatarRigs().find((r) => r.playerId === 'p-3')!;
    const rigInd = cm.getAvatarRigs().find((r) => r.playerId === 'p-4')!;
    const rigLiving = cm.getAvatarRigs().find((r) => r.playerId === 'p-1')!;

    assert.equal(rigImp.group.visible, true);
    assert.equal(rigCrew.group.visible, true);
    assert.equal(rigInd.group.visible, true);
    assert.equal(rigLiving.group.visible, false, 'Living players must stay invisible inside Ghost Realm view');
    assert.equal(cm.chairsRoot.visible, false);

    // All ghost cloak & head materials must point to the exact same neutral translucent instance (zero hue hint)
    assert.equal(rigImp.cloakMeshes[0].material, rigCrew.cloakMeshes[0].material);
    assert.equal(rigCrew.cloakMeshes[0].material, rigInd.cloakMeshes[0].material);
    assert.equal((rigImp.cloakMeshes[0].material as THREE.MeshStandardMaterial).transparent, true);
    assert.equal(rigImp.headMesh!.material, rigCrew.headMesh!.material);

    // Reduced motion fixes float height cleanly at static 0.14
    cm.animateIdle(2.3, false, true);
    assert.equal(Math.round(rigImp.group.position.y * 100), 14);

    // Outside Ghost Realm, eliminated avatars in council stay hidden and materials cleanly restore
    cm.setActiveZone('council');
    assert.equal(rigImp.group.visible, false);
    assert.equal(rigLiving.group.visible, true);
    assert.equal(rigImp.cloakMeshes[0].material, rigImp.baseCloakMat);

    // ManorEngine switches zone cleanly & cleans up
    const harness = makeRendererHarness();
    const initialInput = buildPublicManorSceneInput(
      makeGhostClientState({ phase: 'DISCUSSION', players: scenePlayers, self: scenePlayers[1] })
    );
    const engine = new ManorEngine({
      container: harness.container,
      initialInput,
      deps: { createRenderer: harness.createRenderer, probeWebGL: () => ({ supported: true, isSoftwareGl: false, rendererName: 'MockWebGL' }) },
    });
    assert.equal(engine.getActiveZone(), 'ghost_realm');
    assert.equal(engine.ghostRealm.root.visible, true);
    assert.equal(engine.manor.root.visible, false);
    assert.equal(engine.foyer.root.visible, false);
    engine.dispose();
    cm.dispose();
    gm.cleanupRoom(room.id);
  });

  test('Stage 7E-1 (Ghost Chat, HUD Controls & Zero-Migration Persistence): isolated ghost chat, pause gating, client HUD gating & JSONB membership round-trip', async () => {
    const { gm, store, room, host, hostSession, joined, baseTime } = createRoomWithPlayers({
      gameMode: '3d',
      preset: 6,
      humanNames: ['Bob'],
    });
    const bob = joined[0].player;
    const bobSession = joined[0].session;
    await gm.fillBotsToMin(hostSession);
    advanceThroughNightToDawn(gm, room, hostSession, baseTime);

    // Night kill Bob via Assassin/Imposter so Bob enters Ghost Realm legitimately at Dawn
    forceDeterministicNightKill(gm, room, bob.id);
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(room.players.get(bob.id)!.isAlive, false);
    assert.equal(room.ghostEnteredPlayerIds?.has(bob.id), true);

    // Send ghost chat from dead Bob: Ghost sees it; Living Host and Display Mode see ZERO ghost messages
    const chatRes = gm.sendChatMessage(bobSession, {
      channel: 'ghost',
      body: 'Whispers from the cloister.',
      now: room.phaseStartedAt + 100,
    });
    assert.equal(chatRes.ok, true);
    const livingState = gm.buildClientState(room, host, false);
    const displayState = gm.buildClientState(room, null, true);
    const ghostState = gm.buildClientState(room, room.players.get(bob.id)!, false);
    assert.equal(livingState.chat.ghost.length, 0);
    assert.equal(displayState.chat.ghost.length, 0);
    assert.equal(ghostState.chat.ghost.length, 1);

    // Public settings must NEVER expose internal _ghost_realm_state or coordinates
    assert.equal((ghostState.settings as unknown as Record<string, unknown>)._ghost_realm_state, undefined);

    // Zero-migration persistence check via InMemoryPersistenceStore + SupabasePersistenceStore mock
    await gm.flushPendingWrites();
    const snap = (await store.loadActiveRoomSnapshots()).find((s) => s.code === room.code);
    assert.ok(snap?.ghostRealmState);
    assert.deepEqual(snap?.ghostRealmState?.ghostPlayerIds, [bob.id]);

    const upsertedRooms: Array<Record<string, unknown>> = [];
    const supa = new SupabasePersistenceStore('https://example.supabase.co', 'fake-service-role-key') as unknown as {
      client: unknown;
      saveRoomSnapshot: SupabasePersistenceStore['saveRoomSnapshot'];
      loadActiveRoomSnapshots: SupabasePersistenceStore['loadActiveRoomSnapshots'];
    };
    supa.client = {
      from: (table: string) => {
        const makeResult = () => {
          if (table === 'rooms') {
            return {
              data: [
                {
                  id: room.id,
                  code: room.code,
                  status: room.phase,
                  settings: upsertedRooms[0]?.settings ?? {},
                  created_at: new Date(room.createdAt).toISOString(),
                },
              ],
              error: null,
            };
          }
          if (table === 'game_sessions') {
            return {
              data: {
                id: room.sessionId,
                room_id: room.id,
                phase: room.phase,
                day_number: room.dayNumber,
                revision: room.revision,
                recovery_lock_version: room.recoveryLockVersion,
                phase_started_at: new Date(room.phaseStartedAt).toISOString(),
                phase_deadline_at: room.phaseDeadlineAt ? new Date(room.phaseDeadlineAt).toISOString() : null,
                came_from_morning: room.cameFromMorning,
                is_paused: room.pause.isPaused,
                pause_version: room.pause.pauseVersion,
                narrator: room.narrator,
                idempotency_keys: [],
                independent_winners: [],
              },
              error: null,
            };
          }
          return { data: [], error: null };
        };
        const chain: Record<string, unknown> = {
          then: (resolve: (v: unknown) => void) => resolve(makeResult()),
          neq: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => makeResult(),
        };
        return {
          upsert: async (payload: unknown) => {
            if (table === 'rooms') {
              upsertedRooms.push(payload as Record<string, unknown>);
            }
            return { error: null };
          },
          insert: async () => ({ error: null }),
          delete: () => chain,
          select: () => chain,
        };
      },
    };
    await supa.saveRoomSnapshot(snap!);
    assert.equal(upsertedRooms.length, 1);
    const savedSettings = upsertedRooms[0].settings as Record<string, unknown>;
    assert.deepEqual(savedSettings._ghost_realm_state, {
      matchId: room.ghostEnteredMatchId ?? room.matchId ?? 'm1',
      ghostPlayerIds: [bob.id],
    });
    // Zero continuous coordinates leaked into persistence
    assert.equal(JSON.stringify(savedSettings).includes('"yaw"'), false);

    // Verify loadActiveRoomSnapshots restores ghostRealmState & cleans _ghost_realm_state from settings
    const loaded = await supa.loadActiveRoomSnapshots();
    assert.equal(loaded.length, 1);
    assert.deepEqual(loaded[0].ghostRealmState?.ghostPlayerIds, [bob.id]);
    assert.equal((loaded[0].settings as unknown as Record<string, unknown>)._ghost_realm_state, undefined);

    // Hydrate into fresh AfterHoursGameManager and verify ghost membership + movement zone recovery without coordinates persisted
    const gmReloaded = new AfterHoursGameManager(store);
    await gmReloaded.recoverFromPersistence();
    const rehydratedRoom = gmReloaded.getRoomByCode(room.code)!;
    assert.equal(rehydratedRoom.ghostEnteredPlayerIds?.has(bob.id), true);
    const postReloadGhostSnap = gmReloaded.getMovementSnapshot(rehydratedRoom, Date.now(), {
      playerId: bob.id,
      isDisplayMode: false,
    })!;
    assert.equal(postReloadGhostSnap.zone, 'ghost_realm');
    assert.equal(isValidGhostRealmPosition(postReloadGhostSnap.actors[bob.id].x, postReloadGhostSnap.actors[bob.id].z), true);

    // Game3DPage SSR HUD check: ghost player sees Ghost Realm status & movement pad when unpaused, NEVER sees Stage 7E-2 evidence text
    const noop = async () => {};
    const ghostHtml = renderToStaticMarkup(
      React.createElement(Game3DPage, {
        state: makeGhostClientState(),
        connectionStatus: 'connected',
        onPause: noop,
        onResume: noop,
        onSubmitAction: noop,
        onVote: noop,
        onSendChat: noop,
        onAdvance: noop,
        onRestart: noop,
        onEndMatch: noop,
        onTransferHost: noop,
        onLeave: noop,
      })
    );
    assert.equal(ghostHtml.includes('Ghost Realm'), true);
    assert.equal(ghostHtml.includes('data-virtual-joystick="true"'), true);
    assert.equal(/evidence progress|repair|lantern shrine/i.test(ghostHtml), false);

    // When paused or actively exiling, movement joystick stays unmounted
    const pausedGhostHtml = renderToStaticMarkup(
      React.createElement(Game3DPage, {
        state: makeGhostClientState({
          pause: { ...makeGhostClientState().pause, isPaused: true, pausedByName: 'Host', pausedFromPhase: 'DISCUSSION' },
        }),
        connectionStatus: 'connected',
        onPause: noop,
        onResume: noop,
        onSubmitAction: noop,
        onVote: noop,
        onSendChat: noop,
        onAdvance: noop,
        onRestart: noop,
        onEndMatch: noop,
        onTransferHost: noop,
        onLeave: noop,
      })
    );
    assert.equal(pausedGhostHtml.includes('data-virtual-joystick="true"'), false);

    const exilingGhostHtml = renderToStaticMarkup(
      React.createElement(Game3DPage, {
        state: makeGhostClientState({
          phase: 'EXECUTION',
          judgment: {
            stage: 'exile',
            eventId: 'exec-d1-p-2',
            exilePlayerId: 'p-2',
            resultsStartedAt: 1_990_000,
            resultsEndsAt: 1_995_000,
            exileStartsAt: 1_995_000,
            exileEndsAt: 2_005_000,
            exileDurationMs: EXILE_CINEMATIC_MS,
          },
        }),
        connectionStatus: 'connected',
        onPause: noop,
        onResume: noop,
        onSubmitAction: noop,
        onVote: noop,
        onSendChat: noop,
        onAdvance: noop,
        onRestart: noop,
        onEndMatch: noop,
        onTransferHost: noop,
        onLeave: noop,
      })
    );
    assert.equal(exilingGhostHtml.includes('data-virtual-joystick="true"'), false);

    gm.cleanupRoom(room.id);
    gmReloaded.cleanupRoom(rehydratedRoom.id);
  });

  test('Stage 7E-1 (2D Isolation): 2D mode runs identically with zero Ghost Realm movement actors or 3D imports in 2D pages', async () => {
    const { gm, room, host, hostSession, joined, baseTime } = createRoomWithPlayers({
      gameMode: '2d',
      preset: 6,
      humanNames: ['Bob'],
    });
    const bob = joined[0].player;
    await gm.fillBotsToMin(hostSession);
    advanceThroughNightToDawn(gm, room, hostSession, baseTime);

    forceDeterministicNightKill(gm, room, bob.id);
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(bob.isAlive, false);
    assert.equal(gm.getMovementManager().hasRoomState(room.id), false);
    assert.equal(gm.getMovementSnapshot(room, Date.now(), { playerId: bob.id, isDisplayMode: false }), null);

    // 2D GamePage & LobbyPage remain completely free of Ghost Realm / Three.js imports
    const game2dSrc = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    const lobby2dSrc = fs.readFileSync('src/pages/LobbyPage.tsx', 'utf8');
    assert.equal(game2dSrc.includes('proceduralGhostRealm'), false);
    assert.equal(lobby2dSrc.includes('proceduralGhostRealm'), false);
    assert.equal(game2dSrc.includes('GHOST_REALM'), false);
    assert.equal(host.isAlive, true);
    gm.cleanupRoom(room.id);
  });
}
