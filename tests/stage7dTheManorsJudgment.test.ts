import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import {
  EXILE_CINEMATIC_MS,
  EXILE_DOOR_EXIT_Z,
  VOTING_RESULTS_REVEAL_MS,
  buildManorWaypointGraph,
  computeCouncilCameraFraming,
  evaluateExileTimeline,
  isValidManorPosition,
} from '../shared/manorMovement.ts';
import { buildProceduralGothicManor } from '../src/3d/proceduralManor.ts';
import { buildProceduralGrandFoyer } from '../src/3d/proceduralFoyer.ts';
import { ManorEngine, type ManorRendererLike } from '../src/3d/manorEngine.ts';
import { buildPublicManorSceneInput } from '../src/3d/sceneInput.ts';
import { VotingResultsModal } from '../src/components/voting/VotingResultsModal.tsx';
import { Game3DPage } from '../src/pages/Game3DPage.tsx';
import { createDefaultSettings } from '../game/roles/roleRegistry.ts';
import type { AvatarId, ClientGameState, PublicPlayer } from '../shared/types.ts';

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
  fillBots?: boolean;
  baseTime?: number;
}) {
  const store = new InMemoryPersistenceStore();
  const gm = new AfterHoursGameManager(store);
  const baseTime = options.baseTime ?? 1_000_000;
  const { room, host, sessionToken: hostToken } = gm.createRoom({
    hostName: 'Host',
    hostAvatar: 'lantern',
    preset: options.preset ?? 6,
    gameMode: options.gameMode,
    now: baseTime,
  });
  const hostSession = gm.authenticateToken(room.code, hostToken)!;
  return { gm, store, room, host, hostToken, hostSession, baseTime };
}

async function advanceToVoting(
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
  gm.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'NIGHT_ACTIONS');
  gm.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
  gm.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'DISCUSSION');
  const adv = gm.requestAdvance(hostSession, room.phaseStartedAt + 100);
  assert.equal(adv.ok, true);
  assert.equal(room.phase, 'VOTING');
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

function make3DClientState(overrides: Partial<ClientGameState> = {}): ClientGameState {
  const players = overrides.players ?? makeScenePlayers(6, new Set(['p-2']));
  return {
    roomCode: 'JDG7D0',
    roomId: 'room-stage7d',
    phase: 'EXECUTION',
    dayNumber: 1,
    revision: 12,
    serverTime: 2_000_000,
    phaseStartedAt: 1_995_000,
    phaseDeadlineAt: 2_010_000,
    isDisplayMode: false,
    settings: createDefaultSettings(6, { gameMode: '3d' }),
    players,
    self: players[0],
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
      id: 'nar-7d',
      type: 'vote_outcome',
      dayNumber: 1,
      phase: 'EXECUTION',
      title: 'Council Verdict',
      lines: ['Guest 2 has been judged by the manor.'],
      scene: 'voting_hall',
      timestamp: 1_995_000,
    },
    narratorHistory: [],
    privateRole: null,
    activePrompt: null,
    privateEvents: [],
    voteStatus: {
      votingOpen: false,
      myVoteTargetId: 'p-2',
      hasVoted: true,
      votesCastCount: 6,
      eligibleVotersCount: 6,
      voteWeight: 1,
      tallySummary: {
        dayNumber: 1,
        eliminatedPlayerId: 'p-2',
        eliminatedPlayerName: 'Guest 2',
        revealedRoleName: 'Detective',
        wasTie: false,
        totalVotes: 6,
        abstainCount: 0,
        candidateResults: [
          {
            playerId: 'p-2',
            playerName: 'Guest 2',
            avatar: 'mask',
            seatIndex: 1,
            votes: 4,
            isEliminated: true,
          },
          {
            playerId: 'p-3',
            playerName: 'Guest 3',
            avatar: 'raven',
            seatIndex: 2,
            votes: 2,
            isEliminated: false,
          },
        ],
      },
    },
    judgment: {
      stage: 'results',
      eventId: 'exec-d1-p-2',
      exilePlayerId: 'p-2',
      resultsStartedAt: 1_995_000,
      resultsEndsAt: 2_000_000,
      exileStartsAt: 2_000_000,
      exileEndsAt: 2_010_000,
      exileDurationMs: EXILE_CINEMATIC_MS,
    },
    allowedChatChannels: ['public'],
    chat: { lobby: [], public: [], imposter: [], ghost: [] },
    victory: null,
    hasNightActionPending: false,
    isQaBotMatch: false,
    ...overrides,
  };
}

export function registerStage7dTheManorsJudgmentTests(test: TestFn): void {
  test('Stage 7D (Timing 3D vs 2D): 3D elimination runs exact 5000ms results + 10000ms exile (15000ms total); ties run 5000ms only; 2D stays unchanged', async () => {
    assert.equal(VOTING_RESULTS_REVEAL_MS, 5_000);
    assert.equal(EXILE_CINEMATIC_MS, 10_000);

    // 1. 3D elimination (human voters casting ballots against bot target)
    {
      const { gm, room, hostSession, baseTime } = createRoomWithPlayers({
        gameMode: '3d',
        preset: 6,
      });
      await gm.fillBotsToMin(hostSession);
      await advanceToVoting(gm, room, hostSession, baseTime);

      assert.equal(room.phaseDeadlineAt, null, 'Voting remains strictly untimed');
      const living = Array.from(room.players.values()).filter((p) => p.isAlive);
      const botTarget = living.find((p) => p.isBot && p.id !== hostSession.player!.id)!;
      assert.ok(botTarget);

      // Host casts vote and verify ballot immutability
      const v1 = gm.submitVote(hostSession, botTarget.id, room.phaseStartedAt + 50);
      assert.equal(v1.ok, true);
      const revote = gm.submitVote(hostSession, null, room.phaseStartedAt + 80);
      assert.equal(revote.ok, false);

      // Let remaining bots/humans cast against botTarget
      for (const p of living) {
        if (p.id === hostSession.player!.id) continue;
        const tId = p.id === botTarget.id ? null : botTarget.id;
        gm.submitVote({ room, player: p, isDisplayMode: false }, tId, room.phaseStartedAt + 120);
      }

      assert.equal(room.phase, 'EXECUTION');
      assert.ok(room.judgment);
      const execStart = room.phaseStartedAt;
      assert.equal(room.judgment!.stage, 'results');
      assert.equal(Boolean(room.judgment!.exilePlayerId), true);
      assert.equal(room.judgment!.exileDurationMs, EXILE_CINEMATIC_MS);
      assert.equal(room.judgment!.exilePlayerId, botTarget.id);
      assert.equal(room.judgment!.resultsEndsAt - room.judgment!.resultsStartedAt, 5_000);
      assert.equal(room.judgment!.exileStartsAt, execStart + 5_000);
      assert.equal(room.judgment!.exileEndsAt, execStart + 15_000);
      assert.equal(room.phaseDeadlineAt, execStart + 15_000);

      // Role reveal preserved!
      assert.ok(botTarget.revealedRole, 'Voted out player must retain role reveal when enabled');
      assert.ok(room.lastVoteSummary?.revealedRoleName);

      // Just before 5,000ms: still in results reveal
      gm.tick(execStart + 4_999);
      assert.equal(room.phase, 'EXECUTION');
      assert.equal(room.judgment!.stage, 'results');

      // At exact 5,000ms: switches to exile cinematic for next 10,000ms
      gm.tick(execStart + 5_000);
      assert.equal(room.phase, 'EXECUTION');
      assert.equal(room.judgment!.stage, 'exile');
      const clientAfter5s = gm.buildClientState(room, null, true, execStart + 5_000);
      assert.equal(clientAfter5s.judgment?.stage, 'exile');
      assert.equal(clientAfter5s.judgment?.exilePlayerId, botTarget.id);
      // Individual ballots remain strictly secret (Option A: only aggregate candidate totals)
      const rawJsonAfter5s = JSON.stringify(clientAfter5s);
      assert.equal(rawJsonAfter5s.includes('"voterId":'), false);
      assert.equal(rawJsonAfter5s.includes('"voters":'), false);
      assert.equal(rawJsonAfter5s.includes('"ballots":'), false);

      // At 14,999ms: still completing exile closing doors
      gm.tick(execStart + 14_999);
      assert.equal(room.phase, 'EXECUTION');

      // At 15,000ms: completes cleanly into NIGHT_INTRO or GAME_OVER and clears judgment
      gm.tick(execStart + 15_000);
      assert.notEqual(room.phase, 'EXECUTION');
      assert.equal(room.judgment, null);
      gm.cleanupRoom(room.id);
    }

    // 2. 3D tie / abstention -> 5000ms results only, zero exile
    {
      const { gm, room, hostSession, baseTime } = createRoomWithPlayers({
        gameMode: '3d',
        preset: 6,
      });
      for (let i = 2; i <= 6; i++) {
        gm.joinRoom({ roomCode: room.code, name: `P${i}`, avatar: 'mask', now: baseTime });
      }
      await advanceToVoting(gm, room, hostSession, baseTime);

      for (const p of room.players.values()) {
        if (p.isAlive) {
          gm.submitVote({ room, player: p, isDisplayMode: false }, null, room.phaseStartedAt + 50);
        }
      }
      assert.equal(room.phase, 'EXECUTION');
      assert.equal(room.lastVoteSummary?.eliminatedPlayerId, null);
      assert.ok(room.judgment);
      assert.equal(room.judgment!.exilePlayerId, null);
      assert.equal(room.judgment!.exileDurationMs, 0);
      assert.equal(room.phaseDeadlineAt, room.phaseStartedAt + 5_000);

      gm.tick(room.phaseStartedAt + 4_999);
      assert.equal(room.phase, 'EXECUTION');
      gm.tick(room.phaseStartedAt + 5_000);
      assert.notEqual(room.phase, 'EXECUTION');
      assert.equal(room.judgment, null);
      gm.cleanupRoom(room.id);
    }

    // 3. 2D room preserves existing executionDurationSec and emits NO judgment state
    {
      const { gm, room, hostSession, baseTime } = createRoomWithPlayers({
        gameMode: '2d',
        preset: 6,
      });
      for (let i = 2; i <= 6; i++) {
        gm.joinRoom({ roomCode: room.code, name: `H${i}`, avatar: 'mask', now: baseTime });
      }
      await advanceToVoting(gm, room, hostSession, baseTime);
      const living = Array.from(room.players.values()).filter((p) => p.isAlive);
      const target = living[1];
      for (const p of living) {
        gm.submitVote(
          { room, player: p, isDisplayMode: false },
          p.id === target.id ? null : target.id,
          room.phaseStartedAt + 50
        );
      }
      assert.equal(room.phase, 'EXECUTION');
      assert.equal(room.judgment, null);
      assert.equal(
        room.phaseDeadlineAt,
        room.phaseStartedAt + room.settings.executionDurationSec * 1000
      );
      const c2d = gm.buildClientState(room, hostSession.player!, false);
      assert.equal(c2d.judgment, null);
      gm.cleanupRoom(room.id);
    }
  });

  test('Stage 7D (Exile Path, Non-Teleport, Doors & Pillar Clearance): 10s exile walks smoothly through north Council doors, cuts to Foyer crimson runner, opens/closes entrance doors, and hides outside mist', async () => {
    const graph8 = buildManorWaypointGraph(8);
    // North aisle past former pillar i===4 (0, -8.3) must be cleanly walkable
    assert.equal(isValidManorPosition(graph8, 0, -8.3), true);
    assert.equal(isValidManorPosition(graph8, 0, -9.5), true);

    const frame0 = evaluateExileTimeline(0, 2, 8, graph8);
    assert.equal(frame0.zone, 'council');
    assert.equal(frame0.pose, 'seated');
    assert.equal(frame0.passageDoorOpen, 0);
    assert.equal(frame0.frontDoorOpen, 0);

    // Sample monotonically across 0..10s checking continuous progression & zero obstacles/teleport inside each zone
    let prevCouncilFrame = evaluateExileTimeline(0.12, 2, 8, graph8);
    for (let step = 14; step <= 40; step += 2) {
      const f = evaluateExileTimeline(step / 100, 2, 8, graph8);
      assert.equal(f.zone, 'council');
      assert.equal(f.pose, 'walking');
      assert.equal(isValidManorPosition(graph8, f.x, f.z, { allowSeatSlotIndex: 2 }), true);
      const dist = Math.hypot(f.x - prevCouncilFrame.x, f.z - prevCouncilFrame.z);
      assert.ok(dist < 1.2, `Unexpected jump in council step ${step}: ${dist}`);
      prevCouncilFrame = f;
    }
    assert.ok(evaluateExileTimeline(0.35, 2, 8, graph8).passageDoorOpen > 0.9);

    // Transition cut window at ~42%
    const cutFrame = evaluateExileTimeline(0.425, 2, 8, graph8);
    assert.equal(cutFrame.inCutTransition, true);
    assert.equal(cutFrame.zone, 'foyer');

    // Grand Foyer walk south toward massive front entrance doors
    const foyerStart = evaluateExileTimeline(0.45, 2, 8, graph8);
    assert.equal(foyerStart.zone, 'foyer');
    assert.equal(foyerStart.pose, 'walking');
    assert.equal(foyerStart.frontDoorOpen, 0);

    const foyerOpen = evaluateExileTimeline(0.7, 2, 8, graph8);
    assert.equal(foyerOpen.zone, 'foyer');
    assert.ok(foyerOpen.frontDoorOpen > 0.95, 'Front entrance doors must swing fully open');
    assert.ok(foyerOpen.z > foyerStart.z, 'Avatar must walk south toward entrance doors');

    const fading = evaluateExileTimeline(0.82, 2, 8, graph8);
    assert.ok(fading.exteriorFade > 0.3 && fading.exteriorFade < 0.8);

    const departed = evaluateExileTimeline(0.92, 2, 8, graph8);
    assert.equal(departed.z, EXILE_DOOR_EXIT_Z);
    assert.equal(departed.exteriorFade, 1);
    assert.ok(departed.frontDoorOpen < 0.7 && departed.frontDoorOpen > 0);

    const closed = evaluateExileTimeline(1.0, 2, 8, graph8);
    assert.equal(closed.frontDoorOpen, 0);
    assert.equal(closed.exteriorFade, 1);

    // Procedural door handles respect 0..1 clamp cleanly
    const manor = buildProceduralGothicManor();
    const foyer = buildProceduralGrandFoyer();
    manor.setPassageDoorOpen(0.85);
    assert.equal(manor.getPassageDoorOpen(), 0.85);
    manor.setPassageDoorOpen(0);
    assert.equal(manor.getPassageDoorOpen(), 0);
    foyer.setFrontDoorOpen(1);
    assert.equal(foyer.getFrontDoorOpen(), 1);
    foyer.setFrontDoorOpen(0);
    assert.equal(foyer.getFrontDoorOpen(), 0);

    // Verify 5-light budget preserved on both Council & Foyer!
    let manorLights = 0;
    manor.root.traverse((o) => {
      if ((o as THREE.Light).isLight) manorLights += 1;
    });
    let foyerLights = 0;
    foyer.root.traverse((o) => {
      if ((o as THREE.Light).isLight) foyerLights += 1;
    });
    assert.ok(manorLights <= 5);
    assert.ok(foyerLights <= 5);
  });

  test('Stage 7D (Human vs Bot Exile & Pause/Resume Freeze): MovementManager drives exiled victim accurately and freezes cleanly on pause across results & exile', async () => {
    const { gm, room, host, hostSession, baseTime } = createRoomWithPlayers({
      gameMode: '3d',
      preset: 6,
    });
    await gm.fillBotsToMin(hostSession);
    await advanceToVoting(gm, room, hostSession, baseTime);

    const mm = gm.getMovementManager();
    const bystanderBot = Array.from(room.players.values()).find((p) => p.isAlive && p.isBot)!;
    // Vote out human Host so human exile works identically to bot exile!
    for (const p of room.players.values()) {
      if (!p.isAlive) continue;
      gm.submitVote(
        { room, player: p, isDisplayMode: false },
        p.id === host.id ? null : host.id,
        room.phaseStartedAt + 50
      );
    }

    assert.equal(room.phase, 'EXECUTION');
    const execStart = room.phaseStartedAt;

    // Pause during 5s results reveal at +2000ms
    assert.equal(gm.pauseGame( { room, player: bystanderBot, isDisplayMode: false }, { now: execStart + 2_000 }).ok, true);
    assert.equal(room.pause.pausedRemainingMs, 13_000);
    gm.tick(execStart + 50_000);
    assert.equal(room.judgment?.stage, 'results', 'Paused room must stay in results reveal');

    // Resume +50,000ms later -> remaining results is 3,000ms, total remaining is 13,000ms
    const resumedAt1 = execStart + 52_000;
    assert.equal(gm.resumeGame(hostSession, { now: resumedAt1 }).ok, true);
    assert.equal(room.judgment?.resultsEndsAt, resumedAt1 + 3_000);
    assert.equal(room.judgment?.exileStartsAt, resumedAt1 + 3_000);
    assert.equal(room.judgment?.exileEndsAt, resumedAt1 + 13_000);
    assert.equal(room.phaseDeadlineAt, resumedAt1 + 13_000);

    // Advance into EXILE (+6,000ms -> 3s into exile = 30%)
    const exileMidTime = resumedAt1 + 6_000;
    gm.tick(exileMidTime);
    assert.equal(room.judgment?.stage, 'exile');
    const exiledActorBeforePause = mm.getActorState(room.id, host.id)!;
    const seatedBot = mm.getActorState(room.id, bystanderBot.id)!;
    assert.equal(exiledActorBeforePause.pose, 'walking');
    assert.equal(seatedBot.pose, 'seated', 'Non-exiled players must remain seated during exile');

    // Spoof human input during EXECUTION -> rejected
    const spoofed = mm.applyHumanInput(room, host.id, { dx: 1, dz: 0, seq: 1 }, exileMidTime + 10);
    assert.equal(spoofed.ok, false);

    // Pause during Exile -> coordinates must freeze
    assert.equal(gm.pauseGame({ room, player: bystanderBot, isDisplayMode: false }, { now: exileMidTime + 100 }).ok, true);
    gm.tick(exileMidTime + 30_000);
    const frozenActor = mm.getActorState(room.id, host.id)!;
    assert.equal(frozenActor.x, exiledActorBeforePause.x);
    assert.equal(frozenActor.z, exiledActorBeforePause.z);

    // Resume and tick past Foyer cut -> exiled actor transitions to 'foyer' and walks south
    const resumedAt2 = exileMidTime + 30_100;
    assert.equal(gm.resumeGame(hostSession, { now: resumedAt2 }).ok, true);
    gm.tick(resumedAt2 + 3_500); // now ~65% into exile -> Foyer walk!
    const foyerActor = mm.getActorState(room.id, host.id)!;
    assert.equal(foyerActor.zone, 'foyer');
    assert.equal(foyerActor.pose, 'walking');
    assert.equal(mm.buildSnapshot(room, resumedAt2 + 3_500)!.zone, 'foyer');

    gm.cleanupRoom(room.id);
  });

  test('Stage 7D (Persistence Recovery & Reconnect Reconstruction): mid-results and mid-exile recover cleanly even from Supabase-only fields', async () => {
    const { gm, store, room, hostSession, baseTime } = createRoomWithPlayers({
      gameMode: '3d',
      preset: 6,
    });
    await gm.fillBotsToMin(hostSession);
    await advanceToVoting(gm, room, hostSession, baseTime);

    const target = Array.from(room.players.values()).find((p) => p.isAlive && p.isBot)!;
    for (const p of room.players.values()) {
      if (!p.isAlive) continue;
      gm.submitVote(
        { room, player: p, isDisplayMode: false },
        p.id === target.id ? null : target.id,
        room.phaseStartedAt + 50
      );
    }

    const execStart = room.phaseStartedAt;
    // Advance into exile (+7,500ms)
    gm.tick(execStart + 7_500);
    assert.equal(room.judgment?.stage, 'exile');
    await gm.flushPendingWrites();

    // Simulate cold Supabase recovery where explicit `judgment` column wasn't stored separately
    const snapshots = await store.loadActiveRoomSnapshots();
    const rawSnapshot = snapshots.find((s) => s.id === room.id)!;
    assert.ok(rawSnapshot);
    const simulatedSupabaseRow = { ...rawSnapshot, judgment: undefined };
    await store.saveRoomSnapshot(simulatedSupabaseRow);

    const gmRecovered = new AfterHoursGameManager(store);
    await gmRecovered.recoverFromPersistence(execStart + 8_000);
    const recRoom = gmRecovered.getRoomByCode(room.code)!;
    assert.equal(recRoom.phase, 'EXECUTION');
    assert.ok(recRoom.judgment);
    assert.equal(recRoom.judgment!.stage, 'exile');
    assert.equal(recRoom.judgment!.exilePlayerId, target.id);
    assert.equal(recRoom.judgment!.exileEndsAt, execStart + 15_000);

    gm.cleanupRoom(room.id);
    gmRecovered.cleanupRoom(recRoom.id);
  });

  test('Stage 7D (ManorEngine, Sightlines, 20-Player Scale, WebGL Fallback, Cleanup): engine tracks exile frame, switches zones/cameras, and resets cleanly on exit', () => {
    const { container, createRenderer } = makeRendererHarness(1280, 720);
    const stateResults = make3DClientState();
    const engine = new ManorEngine({
      container,
      initialInput: buildPublicManorSceneInput(stateResults),
      deps: {
        probeWebGL: () => ({
          supported: true,
          webgl2: true,
          isSoftwareGl: false,
          rendererName: 'headless-test',
        }),
        createRenderer,
        getReducedMotion: () => false,
      },
    });
    engine.start();

    assert.equal(engine.getActiveZone(), 'council');
    assert.equal(engine.getPassageDoorOpen(), 0);
    assert.equal(engine.getFrontDoorOpen(), 0);

    // Seek to Council exile (+2500ms into exile = 25%) -> passage doors opening, avatar walking in council
    const councilExileState = make3DClientState({
      serverTime: 2_002_500,
      judgment: {
        ...stateResults.judgment!,
        stage: 'exile',
      },
    });
    engine.updateScene(buildPublicManorSceneInput(councilExileState));
    assert.equal(engine.getActiveZone(), 'council');
    assert.ok(engine.getPassageDoorOpen() > 0.9);
    assert.equal(engine.getFrontDoorOpen(), 0);
    const councilChairRig = engine.characters.getChairRigs().find((c) => c.playerId === 'p-2')!;
    const councilExileRig = engine.characters.getAvatarRigs().find((a) => a.playerId === 'p-2')!;
    assert.equal(councilExileRig.group.visible, true);
    const seatDist = Math.hypot(
      councilExileRig.group.position.x - councilChairRig.x,
      councilExileRig.group.position.z - councilChairRig.z
    );
    assert.ok(seatDist > 0.5, 'Exiled avatar must move away from stationary ChairRig');

    // Duplicate identical state update must not crash or regress doors
    engine.updateScene(buildPublicManorSceneInput(councilExileState));
    assert.ok(engine.getPassageDoorOpen() > 0.9);

    // Seek to Foyer exile (+7000ms into exile = 70%) -> camera snaps cleanly to interior threshold (1.55, 3.1, -8.3), front doors open
    const foyerExileState = make3DClientState({
      serverTime: 2_007_000,
      judgment: {
        ...stateResults.judgment!,
        stage: 'exile',
      },
    });
    engine.updateScene(buildPublicManorSceneInput(foyerExileState));
    assert.equal(engine.getActiveZone(), 'foyer');
    assert.equal(engine.manor.root.visible, false);
    assert.equal(engine.foyer.root.visible, true);
    assert.ok(engine.getFrontDoorOpen() > 0.95);
    assert.ok(Math.abs(engine.camera.position.x - 1.55) < 0.05);
    assert.ok(Math.abs(engine.camera.position.z - -8.3) < 0.05);

    // Normal Lobby Foyer overview camera sits inside z <= 8.2 (unoccluded by 3.88m front entrance doors!)
    engine.updateScene(
      buildPublicManorSceneInput(
        make3DClientState({
          phase: 'LOBBY',
          isDisplayMode: true,
          self: undefined,
          judgment: null,
        })
      )
    );
    assert.equal(engine.getActiveZone(), 'foyer');
    assert.equal(engine.getFrontDoorOpen(), 0);
    assert.equal(engine.getPassageDoorOpen(), 0);
    assert.ok(engine.camera.position.z <= 8.2, 'Normal Foyer camera must remain inside entrance doors');

    // 20-player Council camera framing remains stable across desktop & mobile landscape
    const desk20 = computeCouncilCameraFraming(20, 16 / 9);
    const mob20 = computeCouncilCameraFraming(20, 667 / 375);
    assert.ok(desk20.z < 10.6 && mob20.z < 10.6);

    // WebGL context loss does not throw
    engine.simulateContextLost();
    assert.equal(engine.getStatus().status, 'context_lost');
    engine.dispose();
  });

  test('Stage 7D (UI & Modal Rendering, Display Mode, Zero Backdrop-Blur, 2D Bundle Isolation): SSR and static checks pass cleanly', () => {
    // 1. VotingResultsModal shows server-synced countdown and omits close button during 3D reveal
    const modalHtml = renderToStaticMarkup(
      React.createElement(VotingResultsModal, {
        open: true,
        voteStatus: make3DClientState().voteStatus,
        disableBackdropBlur: true,
        hideCloseButton: true,
        revealRemainingMs: 4_200,
        willExile: true,
      })
    );
    assert.equal(modalHtml.includes('Exile in 5s'), true);
    assert.equal(modalHtml.includes('Guest 2 Voted Out'), true);
    assert.equal(modalHtml.includes('Close voting results'), false);
    assert.equal(modalHtml.includes('backdrop-blur'), false);

    // 2. Game3DPage during stage === 'results' shows VotingResultsModal (no exile banner yet)
    const noop = async () => {};
    const noopBool = async () => true;
    const resultsHtml = renderToStaticMarkup(
      React.createElement(Game3DPage, {
        state: make3DClientState(),
        connectionStatus: 'connected',
        onPause: noop,
        onResume: noop,
        onSubmitAction: async () => {},
        onVote: noop,
        onSendChat: noop,
        onAdvance: noop,
        onRestart: noop,
        onEndMatch: noop,
        onTransferHost: noop,
        onLeave: noop,
        onSaveArchive: noopBool,
      })
    );
    assert.equal(resultsHtml.includes('Voting Results Verdict'), true);
    assert.equal(resultsHtml.includes('data-exile-banner="true"'), false);

    // 3. Game3DPage during stage === 'exile' (Display Mode + Participant) shows unobstructed banner & hides results modal
    const exileState = make3DClientState({
      isDisplayMode: true,
      self: undefined,
      serverTime: 2_006_500,
      judgment: {
        ...make3DClientState().judgment!,
        stage: 'exile',
      },
    });
    const exileDisplayHtml = renderToStaticMarkup(
      React.createElement(Game3DPage, {
        state: exileState,
        connectionStatus: 'connected',
        onPause: noop,
        onResume: noop,
        onSubmitAction: async () => {},
        onVote: noop,
        onSendChat: noop,
        onAdvance: noop,
        onRestart: noop,
        onEndMatch: noop,
        onTransferHost: noop,
        onLeave: noop,
      })
    );
    assert.equal(exileDisplayHtml.includes('data-exile-banner="true"'), true);
    assert.equal(exileDisplayHtml.includes('Exiling Guest 2'), true);
    assert.equal(exileDisplayHtml.includes('Revealed Role: Detective'), true);
    assert.equal(exileDisplayHtml.includes('Voting Results Verdict'), false);
    assert.equal(exileDisplayHtml.includes('backdrop-blur'), false);

    // 4. Strictly zero 3D / Stage 7D leaks in 2D GamePage & LobbyPage
    const game2dSrc = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    const lobby2dSrc = fs.readFileSync('src/pages/LobbyPage.tsx', 'utf8');
    assert.equal(/manorEngine|GothicManorCanvas|evaluateExileTimeline|Exile/.test(game2dSrc), false);
    assert.equal(/manorEngine|GothicManorCanvas|evaluateExileTimeline/.test(lobby2dSrc), false);
  });
}
